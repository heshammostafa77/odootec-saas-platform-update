import copy,json,unittest
from datetime import datetime,timezone,timedelta
from pathlib import Path
from test_dependencies import load,ROOT
p=load('preflight')
def fixture():
 c=json.loads((ROOT/'examples/digitalocean.config.json').read_text());lock=p.module('dependencies').lock()
 o={'context':c['context'],'clusterUID':'synthetic-future-cluster','capturedAt':datetime.now(timezone.utc).isoformat(),'kubernetesVersion':'1.36.2','tools':{'helm':'3.16.3','kubectl':'1.36.2','python':'3.14.0','node':'26.4.0'},'apis':sorted(p.APIS),'permissions':sorted(p.PERMISSIONS),'storageClass':{'name':c['storageClass'],'driver':'dobs.csi.digitalocean.com','reclaimPolicy':'Delete','volumeBindingMode':'WaitForFirstConsumer','allowVolumeExpansion':True},'quota':{'reviewed':True,'podsFree':30,'pvcFree':20,'storageGiFree':200},'components':{a['id']:{'installation':c['installation'],'version':a['version'],'ready':True,'uid':'synthetic-'+a['id']} for a in lock['artifacts'] if a['kind']=='helm'},'namespaces':{n:{'installation':c['installation'],'uid':'synthetic-'+n} for n in [c['platformNamespace'],c['projectsNamespace']]}}
 return c,o
class PreflightTests(unittest.TestCase):
 def test_owned_ready_inventory_passes_without_apply_permission(self):
  c,o=fixture();r=p.check(c,o);self.assertTrue(r['passed']);self.assertFalse(r['applyReady']);self.assertFalse(r['liveReadExecuted'])
 def test_missing_or_foreign_components_are_never_adopted(self):
  c,o=fixture();o['components'].pop('cert-manager');self.assertIn({'component':'cert-manager','action':'missing-install-review'},p.check(c,o)['actions'])
  o['components']['cloudnative-pg']['installation']='foreign';self.assertFalse(p.check(c,o)['passed'])
 def test_target_freshness_tool_api_quota_storage_version_and_namespace_guards(self):
  c,original=fixture()
  for mutate in [lambda o:o.update(context='other'),lambda o:o.update(clusterUID=None),lambda o:o.update(capturedAt=(datetime.now(timezone.utc)-timedelta(minutes=10)).isoformat()),lambda o:o['tools'].update(helm='2.9.0'),lambda o:o.update(apis=[]),lambda o:o.update(permissions=[]),lambda o:o['storageClass'].update(reclaimPolicy='Retain'),lambda o:o['quota'].update(pvcFree=0),lambda o:o['components']['barman-cloud'].update(version='latest'),lambda o:o['namespaces'][c['platformNamespace']].update(installation='foreign')]:
   with self.subTest(mutate=mutate):
    o=copy.deepcopy(original);mutate(o);self.assertFalse(p.check(c,o)['passed'])
