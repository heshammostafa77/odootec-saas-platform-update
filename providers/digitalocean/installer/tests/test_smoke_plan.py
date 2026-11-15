import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('smoke',ROOT/'scripts/smoke_plan.py');M=importlib.util.module_from_spec(spec);spec.loader.exec_module(M)

class SmokeTests(unittest.TestCase):
    def setUp(self):
        self.c=json.loads((ROOT/'examples/digitalocean.config.json').read_text())
        self.policy=json.loads((ROOT/'examples/installer.policy.json').read_text())
        self.p=M.render(self.c,self.policy,test_id='abcdef012345',cluster_uid='cloud-cluster-uid')
        self.t=tempfile.TemporaryDirectory();self.addCleanup(self.t.cleanup)
        self.j=M.E.Journal(Path(self.t.name)/'smoke.json')
    def values(self):
        can=self.p['canary']
        o={**can,'podUID':'odoo-pod-1','loggedIn':True,'websocketStatus':101,'attachmentStorage':'postgresql','sessionStorage':'postgresql'}
        return {'tls':{'host':self.p['host'],'dnsMatchesGateway':True,'chainTrusted':True,'remainingSeconds':700000,'httpStatus':200},
          'registry':{'image':self.p['image'],'pulled':True,'platform':'linux/amd64'},
          'database':{'workerUIDs':['w1','w2','w3'],'pvcUIDs':['v1','v2','v3'],'readyInstances':3,'primaryUID':'pg-1','endpoint':'probe-db-rw','clusterUID':'original-db'},
          'odoo':o,'odoo-replacement':{**o,'podUID':'odoo-pod-2','sameSession':True},
          'backup':{'backupUID':'b1','phase':'completed','objectReadbackVerified':True,'versionID':'version-1','archiveSHA256':'a'*64,'canariesCommitted':True},
          'restore':{**can,'clusterUID':'separate-restore','sourceBackupUID':'b1','databaseName':'probe-restore','sourceVersionID':'version-1','odooStarted':True,'loggedIn':True},
          'failover':{**can,'newPrimaryUID':'pg-2','endpoint':'probe-db-rw','writeReadbackVerified':True,'rtoSeconds':25,'lostCommittedCanaries':0},
          'partition-recovery':{**can,'oldPrimaryFenced':True,'singleWritablePrimary':True,'faultRemoved':True,'writeReadbackVerified':True,'recoveredInstances':3}}
    def evidence(self,values=None,now=0):
        return {k:{'planSHA256':M.E.sha(self.p),'clusterUID':self.p['clusterUID'],'testID':self.p['testID'],'observedAt':now,'values':v} for k,v in (values or self.values()).items()}
    def provision(self):
        client=M.E.SimulationClient(self.p['context'],self.p['clusterUID'])
        objects=[client.write(o,None,'smoke-provision') for o in self.p['objects']]
        return objects,[M.receipt(self.p,o) for o in objects]

    def test_render_is_isolated_three_plus_one_database_no_secret_bodies(self):
        self.assertFalse(self.p['applyEnabled']);self.assertFalse(self.p['providerAcceptance'])
        self.assertEqual({o['metadata'].get('namespace') for o in self.p['objects'] if o['kind']!='Namespace'},{self.p['namespace']})
        clusters=[o for o in self.p['objects'] if o['kind']=='Cluster'];self.assertEqual([o['spec']['instances'] for o in clusters],[3,1])
        self.assertIn('recovery',clusters[1]['spec']['bootstrap']);self.assertEqual(clusters[0]['spec']['storage']['storageClass'],self.c['storageClass'])
        self.assertFalse(any(o['kind']=='Secret' for o in self.p['objects']));self.assertNotIn('registry.cloud.odootec.com',json.dumps(self.p))
        self.assertFalse(self.p['cleanupPolicy']['deleteObjectVersions'])

    def test_existing_lab_and_invalid_test_ids_refused(self):
        for value in ['hmlab','my-hmlab-live']:
            self.c['context']=value
            with self.assertRaises(M.E.Refused):M.render(self.c,self.policy,test_id='abcdef012345',cluster_uid='new-cluster')
        self.c['context']='new-cloud';self.c['baseDomain']='cloud.odootec.com';self.policy['tls']['dnsZone']='odootec.com'
        with self.assertRaises(M.E.Refused):M.render(self.c,self.policy,test_id='abcdef012345',cluster_uid='new-cluster')

    def test_all_cases_pass_only_as_simulation_and_omit_sensitive_evidence(self):
        evidence=self.evidence();evidence['odoo']['values']['cookie']='DO-NOT-PERSIST'
        state=M.simulate(self.p,self.j,evidence)
        self.assertEqual(state['status'],'simulated-pass');self.assertFalse(state['providerAcceptance'])
        self.assertEqual(len(state['results']),9);self.assertNotIn('DO-NOT-PERSIST',self.j.path.read_text())

    def test_semantic_failure_cases_stop_instead_of_certifying(self):
        changes={'tls':{'chainTrusted':False},'registry':{'image':'foreign-image'},'database':{'workerUIDs':['w1','w1','w3']},
          'odoo':{'attachmentSHA256':'f'*64},'odoo-replacement':{'podUID':'odoo-pod-1'},'backup':{'phase':'running'},
          'restore':{'clusterUID':'original-db'},'failover':{'newPrimaryUID':'pg-1'},'partition-recovery':{'oldPrimaryFenced':False}}
        for case,change in changes.items():
            with self.subTest(case=case),tempfile.TemporaryDirectory() as t:
                vals=self.values();vals[case].update(change)
                r=M.simulate(self.p,M.E.Journal(Path(t)/'j'),self.evidence(vals))
                self.assertEqual(r['status'],'failed');self.assertEqual(r['results'][case],'fail')
                self.assertEqual(list(r['results'])[-1],case)

    def test_restart_wait_timeout_and_evidence_target_freshness(self):
        evidence=self.evidence();evidence.pop('restore')
        r=M.simulate(self.p,self.j,evidence,now=0);deadline=r['deadlines']['restore']
        self.j=M.E.Journal(self.j.path)
        r=M.simulate(self.p,self.j,{},now=100);self.assertEqual(r['deadlines']['restore'],deadline)
        self.assertEqual(M.simulate(self.p,self.j,{},now=deadline)['status'],'timeout')
        self.assertEqual(M.simulate(self.p,self.j,self.evidence(now=deadline+1),now=deadline+1)['status'],'timeout')
        for field,value in [('clusterUID','wrong'),('observedAt',-100),('testID','wrong')]:
            with self.subTest(field=field),tempfile.TemporaryDirectory() as t:
                e=self.evidence();e['tls'][field]=value
                with self.assertRaises(M.E.Refused):M.simulate(self.p,M.E.Journal(Path(t)/'j'),e)

    def test_backup_restore_hash_version_and_committed_canary_checks(self):
        for case,change in [('restore',{'sourceVersionID':'wrong'}),('backup',{'canariesCommitted':False}),('restore',{'attachmentSHA256':'a'*64}),('failover',{'lostCommittedCanaries':1})]:
            with self.subTest(case=case),tempfile.TemporaryDirectory() as t:
                v=self.values();v[case].update(change)
                self.assertEqual(M.simulate(self.p,M.E.Journal(Path(t)/'j'),self.evidence(v))['status'],'failed')

    def test_cleanup_needs_complete_inventory_scope_and_uid_preconditions(self):
        objects,receipts=self.provision()
        for kw in [{'complete_inventory':False,'fault_removed':True},{'complete_inventory':True,'fault_removed':False}]:
            with self.assertRaises(M.E.Refused):M.cleanup(self.p,receipts,objects,cluster_uid=self.p['clusterUID'],**kw)
        def run(items):return M.cleanup(self.p,receipts,items,cluster_uid=self.p['clusterUID'],complete_inventory=True,fault_removed=True)
        intents=run(objects)['intents'];self.assertEqual(len(intents),len(objects)-1)
        self.assertTrue(all(x['preconditions']['uid'] for x in intents));self.assertFalse(any('|Namespace|' in x['key'] for x in intents))
        changed=copy.deepcopy(objects);changed[1]['metadata']['uid']='replacement'
        with self.assertRaises(M.E.Refused):run(changed)
        foreign=copy.deepcopy(objects[1]);foreign['metadata']['name']='foreign'
        with self.assertRaises(M.E.Refused):run(objects+[foreign])
        ns=objects[0];self.assertEqual(len(run([ns])['intents']),0);self.assertEqual(len(M.cleanup(self.p,receipts,[ns],cluster_uid=self.p['clusterUID'],complete_inventory=True,fault_removed=True,storage_inventory_complete=True)['intents']),1);self.assertFalse(run([])['complete']);self.assertTrue(M.cleanup(self.p,receipts,[],cluster_uid=self.p['clusterUID'],complete_inventory=True,fault_removed=True,storage_inventory_complete=True)['complete'])

    def test_operator_pvc_receipts_wait_for_pods_no_force_or_pv_delete(self):
        objects,receipts=self.provision();parent=next(r for r in receipts if '|Cluster|' in r['key'])
        def child(kind,name):return {'apiVersion':'v1','kind':kind,'metadata':{'namespace':self.p['namespace'],'name':name,'uid':name+'-uid','resourceVersion':'1','labels':{M.E.LABEL:self.p['installation'],M.TEST:self.p['testID']},'ownerReferences':[{'kind':'Cluster','name':'probe-db','uid':parent['identity']['uid'],'controller':True}]},'spec':{'storageClassName':self.c['storageClass'],'volumeName':'bound-test-volume'}}
        pvc=child('PersistentVolumeClaim','probe-db-1');pod=child('Pod','probe-db-1')
        with self.assertRaises(M.E.Refused):M.child_receipt(self.p,pvc,parent,storage_class=self.c['storageClass'],reclaim_policy='Retain')
        volume={'name':'bound-test-volume','uid':'pv-uid','claimUID':pvc['metadata']['uid'],'driver':self.p['csiDriver'],'storageClass':self.c['storageClass'],'reclaimPolicy':'Delete'}
        pr=M.child_receipt(self.p,pvc,parent,storage_class=self.c['storageClass'],reclaim_policy='Delete',volume=volume);pd=M.child_receipt(self.p,pod,parent)
        receipts += [pr,pd]
        def run(items):return M.cleanup(self.p,receipts,items,cluster_uid=self.p['clusterUID'],complete_inventory=True,fault_removed=True)
        self.assertFalse(any('|PersistentVolumeClaim|' in i['key'] for i in run([pvc,pod])['intents']))
        self.assertEqual(run([pvc])['intents'][0]['key'],M.E.key(pvc))
        pvc['metadata']['deletionTimestamp']='pending';self.assertEqual(run([pvc])['intents'],[])
        waiting=M.cleanup(self.p,receipts,[],cluster_uid=self.p['clusterUID'],complete_inventory=True,fault_removed=True,storage_inventory_complete=True,remaining_attachment_volume_uids=['pv-uid'])
        self.assertFalse(waiting['complete']);self.assertEqual(waiting['waitingForStorageUIDs'],['pv-uid'])
        # A same-name claim with an unrelated controller may not inherit the receipt.
        bad=child('PersistentVolumeClaim','other');bad['metadata']['ownerReferences'][0]['uid']='foreign'
        with self.assertRaises(M.E.Refused):M.child_receipt(self.p,bad,parent,storage_class=self.c['storageClass'],reclaim_policy='Delete')

    def test_changed_plan_and_sequence_cannot_resume(self):
        M.simulate(self.p,self.j,{})
        self.p['clusterUID']='another-cluster'
        with self.assertRaises(M.E.Refused):M.simulate(self.p,self.j,{})
        self.p['phases'].reverse()
        with self.assertRaises(M.E.Refused):M.simulate(self.p,self.j,{})
