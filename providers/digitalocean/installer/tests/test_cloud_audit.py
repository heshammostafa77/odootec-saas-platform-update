import copy
import importlib.util
import json
from pathlib import Path
import re
import subprocess
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[1]
def load(name):
    spec=importlib.util.spec_from_file_location(name,ROOT/'scripts'/(name+'.py'))
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
audit=load('cloud_audit');overlay=load('cloud_overlay')


class CloudAuditTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp=tempfile.TemporaryDirectory();cls.chart=Path(cls.temp.name)/'chart';overlay.render(cls.chart)
        cls.flags=['--set','auth.existingSecret=validation-only']
        cls.rendered=cls.render().stdout
    @classmethod
    def tearDownClass(cls):cls.temp.cleanup()
    @classmethod
    def render(cls,flags=()):
        return subprocess.run(['helm','template','portal',str(cls.chart),'-n','platform',*cls.flags,*flags],capture_output=True,text=True,encoding='utf-8',check=False)
    def mutate_role(self,change):
        documents=re.split(r'(?m)^---\s*$',self.rendered)
        for i,doc in enumerate(documents):
            text='\n'.join(line for line in doc.splitlines() if not line.startswith('#')).strip()
            if text.startswith('{'):
                o=json.loads(text)
                if o['kind']=='ClusterRole':
                    change(o);documents[i]=json.dumps(o);break
        return '\n---\n'.join(documents)
    def test_actual_default_and_nonempty_preview_are_read_only(self):
        self.assertEqual(audit.audit(self.rendered)['roles'],2)
        result=self.render(['--set','github.provisioning.namespace=projects','--set','github.provisioning.existingSecret=connect','--set','github.provisioning.nginxImage=nginx:test'])
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertTrue(audit.audit(result.stdout)['readOnlyPreview'])
        self.assertIn('primary_guard.py',result.stdout)
    def test_mutating_wildcard_and_escalation_verbs_fail(self):
        for verb in ['create','patch','update','delete','deletecollection','*','bind','escalate','impersonate','watch']:
            with self.subTest(verb=verb),self.assertRaises(ValueError):
                audit.audit(self.mutate_role(lambda o:o['rules'][0]['verbs'].append(verb)))
    def test_resource_wildcards_secret_access_and_subresources_fail(self):
        for resource in ['*','secrets','persistentvolumes/status','pods/exec','serviceaccounts/token','roles']:
            with self.subTest(resource=resource),self.assertRaises(ValueError):
                audit.audit(self.mutate_role(lambda o:o['rules'][0]['resources'].append(resource)))
    def test_aggregation_nonresource_and_external_bindings_fail(self):
        for change in [lambda o:o.update(aggregationRule={'clusterRoleSelectors':[]}),
                       lambda o:o['rules'].append({'nonResourceURLs':['/*'],'verbs':['get']}),
                       lambda o:o['rules'][0].update(apiGroups=['*'])]:
            with self.assertRaises(ValueError):audit.audit(self.mutate_role(change))
        with self.assertRaises(ValueError):audit.audit(self.rendered.replace('"kind": "Role",\n    "name": "portal"','"kind": "ClusterRole",\n    "name": "cluster-admin"'))
        with self.assertRaises(ValueError):audit.audit(self.rendered.replace('"kind": "ServiceAccount",\n      "name": "portal"','"kind": "ServiceAccount",\n      "name": "other"'))
    def test_unparsed_extra_yaml_role_cannot_bypass_audit(self):
        with self.assertRaises(ValueError):audit.audit(self.rendered+'\n---\napiVersion: rbac.authorization.k8s.io/v1\nkind: "ClusterRole"\nmetadata: {name: hidden}\nrules: []\n')
    def test_portal_replica_strategy_and_runtime_gates_fail_closed(self):
        for old,new in [('replicas: 1','replicas: 2'),('type: Recreate','type: RollingUpdate'),
                        ('cloudLifecycleEnabled=false','cloudLifecycleEnabled=true'),
                        ('Cloud GitHub lifecycle remains disabled','enabled')]:
            with self.subTest(old=old),self.assertRaises(ValueError):audit.audit(self.rendered.replace(old,new))
    def test_legacy_settings_are_rejected_even_when_false(self):
        flags=['github.enabled=true','github.provisioning.checkLocalCapacity=false','github.provisioning.localVolumeRecycling.enabled=false',
               'github.provisioning.stagingCapacity.enabled=false','github.provisioning.projectCapacity.enabled=false',
               'github.provisioning.capacityPlan.node=worker','github.provisioning.nodeSelector.foo=bar',
               'github.provisioning.buildBackupSize=10Gi','github.provisioning.cloudflareDns.zoneId=example',
               'github.workloadNamespace=old','github.provisioning.backups.enabled=true']
        for flag in flags:
            with self.subTest(flag=flag):self.assertNotEqual(self.render(['--set',flag]).returncode,0)
    def test_executable_scrub_static_volume_and_lab_addresses_are_rejected(self):
        for payload in ['kind: PersistentVolume','kind: VolumeAttachment','kind: Job','kind: CronJob','kind: DaemonSet',
                        'hostPath: /data','volumeName: slot','find /data -mindepth','localVolumeRecycler','10.0.0.52','k8s-w01']:
            with self.subTest(payload=payload),self.assertRaises(ValueError):audit.audit(self.rendered+'\n---\n'+payload+'\n')
    def test_vendor_remains_frozen_and_local_implementation_is_absent(self):
        overlay.verify(ROOT/'vendor/hmlab')
        self.assertFalse((self.chart/'app/volume-recycling.mjs').exists())
        self.assertFalse((self.chart/'templates/project-backups.yaml').exists())
        builder=(self.chart/'app/project-workload.lab.mjs').read_text()
        self.assertNotIn('volumeName',builder);self.assertNotIn('nodeSelector',builder)
        self.assertIn('neutralize_database',builder)
