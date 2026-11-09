import copy,importlib.util,json,os,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
def load(name):
 s=importlib.util.spec_from_file_location('test_'+name,ROOT/'scripts'/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
deps=load('dependencies');tf=load('validate_terraform')
class DependencyTests(unittest.TestCase):
 def test_exact_artifact_and_image_locks(self):
  d=deps.lock();self.assertEqual(len(d['artifacts']),7);self.assertFalse(d['target']['accountCatalogVerified']);self.assertTrue(all(x['digest'].startswith('sha256:') for x in d['images']))
 def test_modified_release_bytes_fail_closed(self):
  with tempfile.TemporaryDirectory() as t:
   with self.assertRaises((ValueError,OSError)):deps.verify(t)
   a=deps.lock()['artifacts'][0];(Path(t)/a['filename']).write_bytes(b'changed')
   with self.assertRaises(ValueError):deps.verify(t)
 def test_credentials_and_cli_configs_are_not_in_terraform_environment(self):
  with patch.dict(os.environ,{'DIGITALOCEAN_TOKEN':'synthetic','AWS_PROFILE':'synthetic','TF_CLI_ARGS':'apply','TF_TOKEN_app_terraform_io':'synthetic','SPACES_SECRET_ACCESS_KEY':'synthetic'}):
   env=tf.clean_env(Path('/tmp/isolated'));self.assertFalse(any(k in env for k in ['DIGITALOCEAN_TOKEN','AWS_PROFILE','TF_CLI_ARGS','TF_TOKEN_app_terraform_io','SPACES_SECRET_ACCESS_KEY']))
 def test_schema_normalization_does_not_corrupt_properties(self):
  source={'properties':{'nullable':{'type':'boolean'},'x-kubernetes-int-or-string':{'type':'boolean'},'type':{'type':'string'}}};self.assertEqual(deps.normalize(source),source)
  self.assertEqual(deps.normalize({'type':'string','format':'int-or-string'})['anyOf'],[{'type':'integer'},{'type':'string'}])
 def test_unknown_kinds_and_invalid_required_types_fail(self):
  schema={'definitions':{'fake':{'type':'object','required':['spec'],'properties':{'spec':{'type':'object','required':['replicas'],'properties':{'replicas':{'type':'integer'}}}},'x-kubernetes-group-version-kind':[{'group':'example.test','version':'v1','kind':'Test'}]}}}
  good={'apiVersion':'example.test/v1','kind':'Test','spec':{'replicas':3}}
  self.assertEqual(deps.validate_documents([good],[],schema),1)
  good['spec']['replicas']='three'
  with self.assertRaises(ValueError):deps.validate_documents([good],[],schema)
  good['kind']='Unknown'
  with self.assertRaises(ValueError):deps.validate_documents([good],[],schema)
