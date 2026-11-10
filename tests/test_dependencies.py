import copy,importlib.util,json,os,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
def load(name):
 s=importlib.util.spec_from_file_location('test_'+name,ROOT/'scripts'/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
deps=load('dependencies');tf=load('validate_terraform')
class DependencyTests(unittest.TestCase):
 def test_exact_artifact_and_image_locks(self):
  d=deps.lock();self.assertEqual(len(d['artifacts']),10);self.assertFalse(d['target']['accountCatalogVerified']);self.assertTrue(all(x['digest'].startswith('sha256:') for x in d['images']))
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

class ImageEnforcementTests(unittest.TestCase):
 def setUp(self):self.images=load('dependency_images');self.lock=deps.lock();self.ref=self.lock['images'][0]['reference']
 def test_real_spec_and_cli_images_are_digest_pinned(self):
  docs=[{'kind':'Deployment','spec':{'template':{'spec':{'containers':[{'name':'one','image':self.ref,'args':['--helper-image='+self.ref]}]}}}}]
  result,count=self.images.enforce(docs,self.lock);self.assertEqual(count,2);self.assertIn('@sha256:',json.dumps(result));self.assertEqual(docs[0]['spec']['template']['spec']['containers'][0]['image'],self.ref)
 def test_unlocked_image_cannot_be_rendered(self):
  with self.assertRaises(ValueError):self.images.enforce([{'kind':'Pod','spec':{'containers':[{'image':'example.invalid/unreviewed:latest'}]}}],self.lock)
 def test_embedded_envoy_data_plane_is_pinned(self):
  ref='docker.io/envoyproxy/envoy:distroless-v1.39.3'
  d=[{'kind':'ConfigMap','data':{'envoy-gateway.yaml':'provider:\n  kubernetes:\n    envoyDeployment:\n      container:\n        image: '+ref+'\n'}}]
  result,count=self.images.enforce(d,self.lock);self.assertEqual(count,1);self.assertIn('@sha256:',result[0]['data']['envoy-gateway.yaml'])
 def test_generated_source_contract_rejects_unreviewed_placement(self):
  m=load('operator_contracts');c=json.loads((ROOT/'dependencies/operator-contracts/production.json').read_text());pod=copy.deepcopy(c['generatedPod']);pod['spec']['nodeName']='foreign-worker'
  with self.assertRaises(ValueError):m.budget(pod,c['provenance']['cluster']['spec']['resources'])
 def test_new_capacity_floor_includes_plugin_resources(self):
  m=load('platform');config=json.loads((ROOT/'examples/digitalocean.config.json').read_text());r=m.plan(config,{})['requestFloorEstimate']
  expected=1.85+2.075*config['plannedProductionProjects']+.475*config['plannedStagingEnvironments'];self.assertEqual(r['cpuCores'],round(expected,3))

 def test_saved_operator_contracts_are_bound_to_release_and_harness_hashes(self):
  self.assertTrue(load('operator_contracts').verify_saved())
