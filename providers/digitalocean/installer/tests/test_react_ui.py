import importlib.util,json,shutil,tempfile,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('installer_react_ui',ROOT/'scripts/react_ui.py');R=importlib.util.module_from_spec(spec);spec.loader.exec_module(R)
class ReactUiTests(unittest.TestCase):
 def config(self):return json.loads((ROOT/'examples/digitalocean.config.json').read_text())
 def test_pinned_source_excludes_operational_values_and_generated_assets(self):
  m=R.verify_source();self.assertEqual(m['revision'],R.REVISION);self.assertIn('src/Workspace.tsx',m['files']);self.assertIn('package-lock.json',m['files']);self.assertNotIn('environments/hmlab-live.yaml',m['files']);self.assertFalse(m['liveDeploymentEnabled'])
 def test_extra_tampered_and_symlink_sources_refused(self):
  with tempfile.TemporaryDirectory() as t:
   base=Path(t)/'pin';shutil.copytree(R.PIN,base)
   file=base/'source/src/main.tsx';original=file.read_bytes();file.write_text('changed')
   with self.assertRaises(ValueError):R.verify_source(base)
   file.write_bytes(original);extra=base/'source/private.txt';extra.write_text('not approved')
   with self.assertRaises(ValueError):R.verify_source(base)
   extra.unlink()
   if hasattr(__import__('os'),'symlink'):
    try:extra.symlink_to(file)
    except OSError:return
    with self.assertRaises(ValueError):R.verify_source(base)
 def test_parameterized_target_values_keep_cloud_live_routes_disabled(self):
  c=self.config();c['baseDomain']='customer.example.org';c['installation']='customer-platform';c['platformNamespace']='customer-system'
  v=R.values(c,c['registry']['destination']+'/portal-static@sha256:'+'a'*64,'customer-envoy')
  self.assertEqual(v['host'],'portal.customer.example.org');self.assertEqual(v['gateway']['name'],'customer-platform-gateway');self.assertEqual(v['gateway']['namespace'],'customer-system');self.assertEqual(v['envoyNamespace'],'customer-envoy');self.assertEqual(v['live'],{'enabled':False,'serve':False});self.assertEqual(v['imagePullSecrets'],[{'name':c['registry']['pullSecret']}])
  for image in ['node:24-alpine','other.invalid/static@sha256:'+'a'*64,c['registry']['destination']+'/static@sha256:'+'0'*64]:
   with self.assertRaises(ValueError):R.values(c,image,'envoy-system')
 def test_portable_chart_adds_pull_secret_and_ownership_without_changing_upstream(self):
  with tempfile.TemporaryDirectory() as t:
   chart=Path(t)/'chart';shutil.copytree(R.PIN/'source/chart',chart);R.adapt_chart(chart);text=(chart/'templates/preview.yaml').read_text();self.assertIn('imagePullSecrets',text);self.assertIn('odoo-platform.io/installation',text);self.assertIn('method: GET',text);self.assertNotIn('value: /}',text);R.verify_source()
 def test_source_package_has_exact_files_and_refuses_overwrite(self):
  with tempfile.TemporaryDirectory() as t:
   out=Path(t)/'ui';m=R.source_package(out);self.assertEqual(json.loads((out/'upstream-source.json').read_text())['revision'],R.REVISION);self.assertEqual({p.relative_to(out).as_posix() for p in out.rglob('*') if p.is_file()},set(m['files'])|{'upstream-source.json'})
   with self.assertRaises(ValueError):R.source_package(out)
 def test_deployment_provenance_binds_react_typescript_css_and_chart(self):
  import sys
  sys.path.insert(0,str(ROOT/'scripts'))
  try:
   import deployment_bundle
   paths=deployment_bundle.execution_sources()
   for p in ['overlays/react-ui/source/src/Workspace.tsx','overlays/react-ui/source/src/styles.css','overlays/react-ui/source/chart/templates/preview.yaml','scripts/react_ui.py']:self.assertIn(p,paths)
  finally:sys.path.pop(0)
