import copy
import importlib.util
from pathlib import Path
import unittest
spec=importlib.util.spec_from_file_location('legacy_resources',Path(__file__).resolve().parents[1]/'scripts/apply-legacy-resource-limits.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class LegacyResourceTests(unittest.TestCase):
 def fixture(self,workers=0):
  return {'replicas':1,'template':{'spec':{'containers':[{'name':'odoo','args':['odoo','--proxy-mode']+(['--workers='+str(workers)] if workers else []),'image':'original','env':[{'name':'PASSWORD','valueFrom':{'secretKeyRef':{'name':'db','key':'password'}}}]},{'name':'gateway','image':'nginx'}],
   'initContainers':[{'name':'build-addon','command':['sh','-ec'],'args':['\n          '+m.VALIDATION+'\n          /entrypoint.sh odoo -d odoo -i web --stop-after-init\n          /entrypoint.sh odoo shell -d odoo']}]}}}
 def test_sizes_worker_profile_and_preserves_application_identity(self):
  original=self.fixture(4);before=copy.deepcopy(original);updated=m.bounded_spec(original,4)
  self.assertEqual(original,before)
  app=updated['template']['spec']['containers'][0]
  self.assertEqual(app['resources']['limits']['memory'],'4Gi')
  self.assertEqual(app['args'],original['template']['spec']['containers'][0]['args'])
  self.assertEqual(app['env'],original['template']['spec']['containers'][0]['env'])
  self.assertEqual(app['image'],'original')
 def test_initialized_environment_cannot_rerun_bootstrap(self):
  updated=m.bounded_spec(self.fixture(),0)
  init=updated['template']['spec']['initContainers'][0]
  self.assertEqual(init['args'],[m.VALIDATION])
  self.assertNotIn('/entrypoint.sh',init['args'][0])
 def test_refuses_unknown_initializer_worker_or_existing_policy(self):
  fixture=self.fixture();fixture['template']['spec']['initContainers'][0]['args']=['custom script']
  with self.assertRaises(ValueError):m.bounded_spec(fixture,0)
  with self.assertRaises(ValueError):m.bounded_spec(self.fixture(4),0)
  fixture=self.fixture();fixture['template']['spec']['containers'][0]['resources']={'limits':{'memory':'8Gi'}}
  with self.assertRaises(ValueError):m.bounded_spec(fixture,0)
 def test_scheduling_accounts_for_restartable_init_and_overhead(self):
  pod={'spec':{'containers':[{'resources':{'requests':{'memory':'512Mi'}}}], 'initContainers':[{'restartPolicy':'Always','resources':{'requests':{'memory':'128Mi'}}},{'resources':{'requests':{'memory':'1Gi'}}}], 'overhead':{'memory':'16Mi'}}}
  self.assertEqual(m.pod_request(pod,'memory'),(1024+128+16)*1024**2)

 def test_completed_imports_are_safe_but_recovery_and_unknown_phases_block(self):
  self.assertFalse(m.operation_blocks_maintenance('hmlab.io/import-record=true','completed'))
  self.assertFalse(m.operation_blocks_maintenance('hmlab.io/import-record=true','ready'))
  self.assertFalse(m.operation_blocks_maintenance('hmlab.io/build-record=true','succeeded'))
  for phase in ['recovery_required','queued','checking',None]:
   self.assertTrue(m.operation_blocks_maintenance('hmlab.io/build-record=true',phase))
  self.assertTrue(m.operation_blocks_maintenance('hmlab.io/import-record=true','applying'))
