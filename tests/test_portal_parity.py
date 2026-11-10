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
