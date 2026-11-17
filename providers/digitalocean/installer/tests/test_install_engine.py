import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT/'scripts'/f'{name}.py')
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m
E = load('install_engine'); P = load('install_plan')

def obj(name='sample', kind='ConfigMap'):
    return {'apiVersion':'v1','kind':kind,'metadata':{'name':name,'namespace':'sample','labels':{E.LABEL:'demo'}},'data':{'mode':'offline'}}

def plan(objects=None):
    return {'schemaVersion':1,'context':'new-cloud','installation':'demo',
            'configSHA256':'a'*64,'policySHA256':'b'*64,'artifactSHA256':'c'*64,
            'applyEnabled':False,'providerAcceptance':False,'steps':[
                {'id':'base','dependsOn':[],'objects':objects or [obj()], 'secretReferences':[],
                 'timeoutSeconds':30,'ready':{'type':'observed-generation'}}]}

class EngineTests(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.TemporaryDirectory(); self.addCleanup(self.t.cleanup)
        self.j = E.Journal(Path(self.t.name)/'journal.json')
        self.c = E.SimulationClient('new-cloud','cluster-1'); self.p = plan()

    def run_once(self, **kw):
        return E.advance(self.p,self.j,self.c,cluster_uid='cluster-1',reviewed_plan_sha=E.sha(self.p),**kw)

    def prove(self, p=None, c=None, j=None):
        p=p or self.p; c=c or self.c; j=j or self.j
        state=j.read()
        step=next(s for s in p['steps'] if state['steps'].get(s['id'],{}).get('status')!='complete')
        c.ready[step['id']]={'stepSHA256':E.sha(step),'clusterUID':c.cluster_uid,'attempt':state['attempt'],
            'identities':{E.key(o):E.identity(c.read(E.key(o))) for o in step['objects']},
            'secretReceipts':{r['namespace']+'/'+r['name']:c.secret_receipts[r['namespace']+'/'+r['name']] for r in step.get('secretReferences',[])}}

    def finish(self, **kw):
        state=self.run_once(**kw)
        for _ in range(30):
            if state['status']=='complete':return state
            self.prove(); state=self.run_once()
        self.fail('never completed')

    def test_create_restart_noop_and_reviewed_update(self):
        self.finish(); self.assertEqual(len(self.c.writes),1)
        self.run_once(); self.assertEqual(len(self.c.writes),1)
        self.finish(new_attempt=True); self.assertEqual(len(self.c.writes),1)
        self.p['steps'][0]['objects'][0]['data']['mode']='reviewed-change'
        with self.assertRaises(E.Refused):self.run_once()
        self.finish(new_attempt=True); self.assertEqual(len(self.c.writes),2)
        self.assertEqual(self.c.read(E.key(obj()))['data']['mode'],'reviewed-change')

    def test_lost_create_and_update_responses_recover_exact_operation(self):
        self.c.lose_response=True
        with self.assertRaises(ConnectionError):self.run_once()
        # New Journal object models process restart, same durable fake API.
        self.j=E.Journal(self.j.path); self.finish(); self.assertEqual(len(self.c.writes),1)
        self.p['steps'][0]['objects'][0]['data']['mode']='updated'
        self.c.lose_response=True
        with self.assertRaises(ConnectionError):self.run_once(new_attempt=True)
        self.finish(); self.assertEqual(len(self.c.writes),2)

    def test_failed_before_write_resumes_and_replacement_after_lost_create_stops(self):
        original=self.c.write
        def fail(*a):raise ConnectionError('before write')
        self.c.write=fail
        with self.assertRaises(ConnectionError):self.run_once()
        self.c.write=original; self.finish(); self.assertEqual(len(self.c.writes),1)
        self.p=plan([obj('second')]); self.c.lose_response=True
        with self.assertRaises(ConnectionError):self.run_once(new_attempt=True)
        k=E.key(obj('second')); self.c.objects[k]['metadata']['annotations'].pop(E.OP)
        self.c.objects[k]['metadata']['uid']='replacement'
        with self.assertRaises(E.Refused):self.run_once()

    def test_owned_existing_requires_reviewed_identity_and_foreign_is_never_adopted(self):
        o=self.c.write(obj(),None,'external'); k=E.key(o)
        with self.assertRaises(E.Refused):self.run_once()
        self.finish(observations={k:E.identity(o)}); self.assertEqual(len(self.c.writes),1)
        self.c.objects[k]['metadata']['labels'][E.LABEL]='someone-else'
        with self.assertRaises(E.Refused):self.run_once()

    def test_stale_rv_and_replaced_uid_stop_even_completed_runs(self):
        self.finish(); k=E.key(obj())
        for field in ['resourceVersion','uid']:
            previous=self.c.objects[k]['metadata'][field]; self.c.objects[k]['metadata'][field]='new'
            with self.assertRaises(E.Refused):self.run_once()
            self.c.objects[k]['metadata'][field]=previous

    def test_initial_state_never_reinitializes_and_interrupted_noop_preserves_it(self):
        o=obj(); o['data']={'reservations':'PRESERVE-ME'}
        existing=self.c.write(o,None,'initial'); self.p['steps'][0]['initialOnly']=True
        # Interrupt immediately after durable no-op intent.
        original=self.j.save
        def interrupt(data,expected):
            original(data,expected)
            if any(i['status']=='pending' for i in data['intents'].values()):raise ConnectionError('crash')
        self.j.save=interrupt
        with self.assertRaises(ConnectionError):self.run_once(observations={E.key(o):E.identity(existing)})
        self.j=E.Journal(self.j.path); self.finish()
        self.assertEqual(self.c.read(E.key(o))['data'],o['data']); self.assertEqual(len(self.c.writes),1)

    def test_destructive_database_crd_and_volume_changes_stop(self):
        for kind in ['Cluster','CustomResourceDefinition','StatefulSet','Job','GatewayClass']:
            with self.subTest(kind=kind),tempfile.TemporaryDirectory() as t:
                self.j=E.Journal(Path(t)/'j'); self.c=E.SimulationClient('new-cloud','cluster-1')
                o=obj(kind=kind);o.pop('data');o['spec']={'instances':3,'storage':{'size':'20Gi'},'volumeClaimTemplates':[{'x':1}]}
                self.p=plan([o]);self.finish();self.p['steps'][0]['objects'][0]['spec']={'instances':1,'storage':{'size':'10Gi'}}
                with self.assertRaises(E.Refused):self.run_once(new_attempt=True)
                self.assertEqual(len(self.c.writes),1)

    def test_readiness_deadline_persists_and_pauses_without_cleanup(self):
        state=self.run_once(now=100);self.assertEqual(state['steps']['base']['deadline'],130)
        self.run_once(now=120);self.assertEqual(self.j.read()['steps']['base']['deadline'],130)
        self.c.ready['base']=True # unbound generic success is insufficient
        state=self.run_once(now=130);self.assertEqual(state['status'],'paused')
        self.prove();self.assertEqual(self.run_once(now=131)['status'],'paused')
        self.assertEqual(len(self.c.objects),1)

    def test_plan_context_cluster_and_attempt_evidence_are_bound(self):
        self.run_once();self.prove();self.c.ready['base']['attempt']='another-run'
        self.assertEqual(self.run_once()['status'],'running')
        for field in ['context','cluster_uid']:
            value=getattr(self.c,field);setattr(self.c,field,'other')
            with self.assertRaises(E.Refused):self.run_once()
            setattr(self.c,field,value)
        self.p['configSHA256']='d'*64
        with self.assertRaises(E.Refused):self.run_once()

    def test_secret_metadata_only_and_rotation_stops(self):
        ref={'namespace':'sample','name':'sensitive-ref','keys':['password']}
        self.p['steps'][0]['secretReferences']=[ref]
        with self.assertRaises(E.Refused):self.run_once()
        self.c.secret_receipts['sample/sensitive-ref']={'uid':'secret-uid','resourceVersion':'4','installation':'demo','keys':['password']}
        self.finish();saved=self.j.path.read_text()
        self.assertNotIn('data',json.loads(saved));self.assertNotIn('offline',saved)
        self.c.secret_receipts['sample/sensitive-ref']['resourceVersion']='5'
        with self.assertRaises(E.Refused):self.run_once()

    def test_journal_cas_and_local_lock(self):
        with self.j.locked():
            with self.assertRaises(E.Refused):
                with E.Journal(self.j.path).locked():pass
        self.j.save({'test':'metadata'},0)
        with self.assertRaises(E.Refused):self.j.save({'test':'different'},0)

    def test_null_upstream_annotations_are_normalized(self):
        self.p['steps'][0]['objects'][0]['metadata']['annotations']=None
        self.finish();self.assertEqual(len(self.c.writes),1)

    def test_live_and_unreviewed_paths_disabled_and_prohibited_kinds(self):
        with self.assertRaises(E.Refused):E.execute_live()
        with self.assertRaises(E.Refused):E.advance(self.p,self.j,object(),cluster_uid='cluster-1',reviewed_plan_sha=E.sha(self.p))
        with self.assertRaises(E.Refused):E.advance(self.p,self.j,self.c,cluster_uid='cluster-1',reviewed_plan_sha='unreviewed')
        for kind in ['Secret','PersistentVolume','PersistentVolumeClaim','VolumeAttachment']:
            with self.assertRaises(E.Refused):E.validate_plan(plan([obj(kind=kind)]))

    def test_actual_ordered_plan_runs_all_steps_with_explicit_fake_evidence(self):
        c=json.loads((ROOT/'examples/digitalocean.config.json').read_text())
        policy=json.loads((ROOT/'examples/installer.policy.json').read_text())
        self.p=P.plan(c,policy);self.c=E.SimulationClient(c['context'],'cluster-1')
        for step in self.p['steps']:
            for ref in step['secretReferences']:
                self.c.secret_receipts[ref['namespace']+'/'+ref['name']]={'uid':'fake-'+ref['name'],'resourceVersion':'1','installation':c['installation'],'keys':ref['keys']}
        state=self.finish();self.assertEqual(len(state['steps']),15)
        self.assertFalse(self.p['providerAcceptance']);self.assertFalse(self.p['applyEnabled'])
