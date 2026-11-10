import importlib.util,tempfile,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def load(name):
 s=importlib.util.spec_from_file_location('parity_test_'+name,ROOT/'scripts'/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
class PortalParityTests(unittest.TestCase):
 def test_selected_release_profiles_compile_against_real_saved_operator_contracts(self):
  r=load('portal_parity').audit();self.assertEqual(r['profiles'],8);self.assertFalse(r['productionTransportEnabled']);self.assertFalse(r['providerAcceptance']);self.assertIsNone(r['schemaValidatedObjects'])
 def test_unfenced_sql_and_missing_archive_guard_are_refused(self):
  m=load('portal_parity');package=load('portal_package')
  with tempfile.TemporaryDirectory() as t:
   chart=Path(t)/'portal/chart';package.package(chart.parent);file=chart/'app/backup-worker.py';original=file.read_text();file.write_text(original+'\nsubprocess.run(["pg_dump"])\n')
   with self.assertRaises(ValueError):m.audit_workers(chart)
   file.write_text(original.replace('upload_verified(', 'unverified_upload('))
   with self.assertRaises(ValueError):m.audit_workers(chart)

 def test_sorted_json_roundtrip_keeps_real_contract_resource_values_compatible(self):
  import json,subprocess,os
  package=load('portal_package');compiler=load('portal_config')
  inputs=[json.loads((ROOT/x).read_text()) for x in ['examples/digitalocean.config.json','examples/installer.policy.json','examples/portal.policy.json']]
  with tempfile.TemporaryDirectory() as t:
   root=Path(t);package.package(root/'portal');descriptor=compiler.compile_config(*inputs);file=root/'descriptor.json';file.write_text(json.dumps(descriptor,sort_keys=True))
   command=['node',str(ROOT/'scripts/portal_workload_preview.mjs'),str(root/'portal/chart'),str(file)]
   result=subprocess.run(command,capture_output=True,text=True,check=True);self.assertEqual(len(json.loads(result.stdout)['results']),8)
   descriptor['contracts']['production']['podSpec']['containers'][0]['resources']['requests']['memory']='99Gi';file.write_text(json.dumps(descriptor,sort_keys=True))
   changed=subprocess.run(command,capture_output=True,text=True);self.assertNotEqual(changed.returncode,0)
