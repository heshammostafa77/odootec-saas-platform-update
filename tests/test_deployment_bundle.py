import contextlib,importlib.util,io,json,sys,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
try:import deployment_common as C,deployment_bundle as D
finally:sys.path.pop(0)
class DeploymentBundleTests(unittest.TestCase):
 def fixture(self):
  c=json.loads((ROOT/'examples/digitalocean.config.json').read_text());p=json.loads((ROOT/'examples/deployment.policy.json').read_text());i=json.loads((ROOT/'examples/installer.policy.json').read_text())
  return {'config':c,'deploymentPolicy':p,'installerPolicy':i,'descriptor':{'config':{'prometheusUrl':'http://example.platform.svc:9090'}},'portalPolicy':json.loads((ROOT/'examples/portal.policy.json').read_text()),'bootstrapPlan':{'steps':[]}}
 def test_default_examples_cannot_authorize_future_execution(self):
  with self.assertRaises(ValueError):D.assert_live(self.fixture())
  c=self.fixture()['config'];p=self.fixture()['deploymentPolicy'];p['mode']='production'
  with self.assertRaises(ValueError):D.validate_policy(p,c)
 def test_bundle_content_and_execution_source_changes_are_detected(self):
  with tempfile.TemporaryDirectory() as t:
   value={'schemaVersion':1,'executionSources':D.execution_sources(),'artifactsSHA256':C.file_digest(ROOT/'dependencies/artifacts.lock.json'),'resourcesCreated':False,'deployed':False};value['bundleSHA256']=C.digest(value);C.private_write(Path(t)/'deployment.json',value)
   self.assertFalse(D.read(t)['deployed']);value['deployed']=True;C.private_write(Path(t)/'deployment.json',value)
   with self.assertRaises(ValueError):D.read(t)
   value['deployed']=False;C.private_write(Path(t)/'deployment.json',value)
   with patch.object(D,'execution_sources',return_value={'changed':'a'*64}):
    with self.assertRaises(ValueError):D.read(t)
 def test_unknown_value_arguments_are_redacted_before_any_provider_call(self):
  sys.path.insert(0,str(ROOT/'scripts'))
  try:module=C.load('deploy')
  finally:sys.path.pop(0)
  stderr=io.StringIO()
  with patch.object(sys,'argv',['deploy.py','terraform-apply','--token','synthetic-should-not-appear']),contextlib.redirect_stderr(stderr):
   with self.assertRaises(SystemExit):module.main()
  self.assertNotIn('synthetic-should-not-appear',stderr.getvalue())
