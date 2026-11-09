import copy
import importlib.util
import json
from pathlib import Path
import unittest
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('platform_cli',ROOT/'scripts/platform.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class PlatformTests(unittest.TestCase):
 def setUp(self):self.c=json.loads((ROOT/'examples/digitalocean.config.json').read_text(encoding='utf-8-sig'))
 def test_config_accepts_only_references_and_rejects_secret_or_unsafe_values(self):
  self.assertEqual(m.validate(self.c),self.c)
  for edit in [lambda c:c.update(token='not-allowed'),lambda c:c['backup'].update(endpoint='https'+':'+'//'+'user'+':'+'password'+'@store.example.com'),lambda c:c.update(baseDomain='https://wrong.example.com'),lambda c:c['registry'].update(destination='host;touch bad'),lambda c:c.update(productionDatabaseInstances=1)]:
   c=copy.deepcopy(self.c);edit(c)
   with self.assertRaises(ValueError):m.validate(c)
 def fixture(self):
  nodes=[{'metadata':{'name':'worker'+str(i)},'spec':{'providerID':'digitalocean://'+str(i)},'status':{'conditions':[{'type':'Ready','status':'True'}],'nodeInfo':{'architecture':'amd64','operatingSystem':'linux'}}} for i in range(3)]
  return nodes
 def doctor_runner(self,nodes,version='v1.36.1'):
  def run(argv):
   self.assertNotIn('--raw',argv[:-2])
   if argv[0]=='helm':return json.dumps([{'name':'cnpg','namespace':'cnpg-system','chart':'cloudnative-pg-0.1.0','status':'deployed'}])
   self.assertIn(self.c['context'],argv)
   if '/version' in argv:return json.dumps({'gitVersion':version})
   if 'nodes' in argv:return json.dumps({'items':nodes})
   if 'storageclasses' in argv:return json.dumps({'items':[{'metadata':{'name':'do-block-storage'},'provisioner':'dobs.csi.digitalocean.com','reclaimPolicy':'Delete'}]})
   if 'can-i' in argv:return 'yes\n'
   raise AssertionError(argv)
  return run
 def test_doctor_is_read_only_and_checks_workers_provider_compatibility(self):
  nodes=self.fixture();report=m.inspect(self.c,self.doctor_runner(nodes),lambda _:True)
  self.assertTrue(all(x['status']=='pass' for x in report['checks']))
  for variant,version in [(nodes[:2],'v1.36.1'),(nodes,'v1.37.1')]:
   report=m.inspect(self.c,self.doctor_runner(variant,version),lambda _:True)
   self.assertTrue(any(x['status']=='blocked' for x in report['checks']))
 def test_plan_never_claims_deployable_or_adopts_existing_release(self):
  offline=m.plan(self.c);self.assertFalse(offline['applyReady'])
  self.assertTrue(all(x['action']=='discover-before-planning-install' for x in offline['steps']))
  plan=m.plan(self.c,m.inspect(self.c,self.doctor_runner(self.fixture()),lambda _:True))
  self.assertEqual(plan['steps'][0]['action'],'inspect-existing-and-plan-update')
  self.assertIn('ownership',plan['steps'][0])
 def test_image_plans_do_not_transfer_and_keep_digest_checks(self):
  registry=m.image_plan('registry.digitalocean.com/example','registry');archive=m.image_plan(None,'archive')
  self.assertFalse(registry['executed']);self.assertFalse(archive['executed'])
  self.assertEqual(len(registry['commands']),4)
  self.assertTrue(all('--preserve-digests' in c and '--all' in c for c in registry['commands']))
  self.assertTrue(all(c[-1].startswith('oci-archive:image-exports/') for c in archive['commands']))
  with self.assertRaises(ValueError):m.image_plan('registry.example.com/;bad','registry')
 def test_health_does_not_accept_portal_without_database_or_certify_acceptance(self):
  def runner(argv):
   if 'deployments' in argv:return json.dumps({'items':[{'metadata':{'name':'portal','generation':1},'spec':{'replicas':1},'status':{'observedGeneration':1,'availableReplicas':1,'updatedReplicas':1}}]})
   return '{"items":[]}'
  report=m.health(self.c,runner);self.assertFalse(report['healthy']);self.assertFalse(report['acceptanceCertified'])
 def test_vendored_snapshot_checksums_match_frozen_source(self):
  import hashlib
  upstream=json.loads((ROOT/'vendor/hmlab/UPSTREAM.json').read_text())
  for name,digest in upstream['files'].items():self.assertEqual(hashlib.sha256((ROOT/'vendor/hmlab'/name).read_bytes()).hexdigest(),digest,name)
