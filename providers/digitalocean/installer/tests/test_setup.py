import copy,hashlib,importlib.util,io,json,tarfile,tempfile
from pathlib import Path
import unittest
ROOT=Path(__file__).resolve().parents[1]
def module(name):
 spec=importlib.util.spec_from_file_location(name,ROOT/'scripts'/ (name+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
infra=module('infrastructure');boot=module('bootstrap');solution=module('solution')

class InfrastructureTests(unittest.TestCase):
 def setUp(self):self.c=json.loads((ROOT/'examples/infrastructure.digitalocean.json').read_text(encoding='utf-8-sig'))
 def test_terraform_ha_separation_and_deletion_protection(self):
  doc=infra.terraform(self.c);r=doc['resource'];cluster=r['digitalocean_kubernetes_cluster']['platform']
  self.assertTrue(cluster['ha']);self.assertEqual(cluster['node_pool'][0]['node_count'],3)
  self.assertFalse(cluster['destroy_all_associated_resources']);self.assertFalse(cluster['auto_upgrade'])
  self.assertEqual(doc['provider']['digitalocean'],{})
  self.assertNotIn('kube_config',json.dumps(doc['output']))
  bucket=r['digitalocean_spaces_bucket']['backup'];self.assertEqual(bucket['acl'],'private');self.assertFalse(bucket['force_destroy']);self.assertTrue(bucket['versioning'][0]['enabled'])
  self.assertEqual(bucket['lifecycle_rule'],[{'id':'expire-noncurrent-versions','enabled':True,'abort_incomplete_multipart_upload_days':7,'noncurrent_version_expiration':[{'days':30}]}])
  for group in r.values():
   for obj in group.values():self.assertTrue(obj['lifecycle']['prevent_destroy'])
 def test_reuse_modes_do_not_declare_registry_or_spaces_creation(self):
  self.c['registry']['mode']='external';self.c['spaces']['mode']='external'
  r=infra.terraform(self.c)['resource'];self.assertNotIn('digitalocean_container_registry',r);self.assertNotIn('digitalocean_spaces_bucket',r)
 def test_invalid_or_secret_inputs_cannot_be_written(self):
  for edit in [lambda c:c.update(token='bad'),lambda c:c.update(nodeCount=2),lambda c:c.update(kubernetesVersion='latest'),lambda c:c.update(apiAllowedCidrs=['0.0.0.0/0']),lambda c:c.update(vpcCidr='127.0.0.0/16')]:
   c=copy.deepcopy(self.c);edit(c)
   with self.assertRaises(ValueError):infra.validate(c)
 def test_render_refuses_overwrite_and_performs_no_cloud_calls(self):
  with tempfile.TemporaryDirectory() as temp:
   target=Path(temp)/'render';report=infra.render(self.c,target)
   self.assertFalse(report['cloudMutationsEnabled']);self.assertTrue((target/'main.tf.json').exists())
   with self.assertRaises(ValueError):infra.render(self.c,target)
 def test_plan_review_blocks_replacements_downgrades_and_leaking_state(self):
  after={'version':'1.36.0-do.0','ha':True,'node_pool':[{'node_count':3,'auto_scale':False}]}
  doc={'format_version':'1.2','terraform_version':'1.17.1','planned_values':{},'resource_changes':[{'mode':'managed','type':'digitalocean_kubernetes_cluster','address':'digitalocean_kubernetes_cluster.platform','change':{'actions':['create'],'after':after}}]}
  self.assertTrue(infra.review_plan(doc)['reviewPassed'])
  change=doc['resource_changes'][0]['change'];change['actions']=['delete','create'];self.assertFalse(infra.review_plan(doc)['reviewPassed'])
  change['actions']=['update'];change['before']={'version':'1.37.0-do.0','ha':True};change['after']['kube_config']='sensitive-placeholder'
  result=infra.review_plan(doc);self.assertFalse(result['reviewPassed']);self.assertNotIn('sensitive-placeholder',json.dumps(result))
 def test_plan_review_requires_a_versioned_bucket_that_expires_old_versions(self):
  bucket=infra.terraform(self.c)['resource']['digitalocean_spaces_bucket']['backup']
  after={k:v for k,v in bucket.items() if k!='lifecycle'}
  doc={'format_version':'1.2','terraform_version':'1.17.1','planned_values':{},'resource_changes':[{'mode':'managed','type':'digitalocean_spaces_bucket','address':'digitalocean_spaces_bucket.backup','change':{'actions':['create'],'after':after}}]}
  self.assertTrue(infra.review_plan(doc)['reviewPassed'])
  for edit,reason in [(lambda a:a.update(lifecycle_rule=[]),'expire old object versions'),(lambda a:a.update(versioning=[{'enabled':False}]),'versioning enabled'),
                      (lambda a:a['lifecycle_rule'][0].update(noncurrent_version_expiration=[{'days':0}]),'expire old object versions')]:
   changed=copy.deepcopy(doc);edit(changed['resource_changes'][0]['change']['after'])
   result=infra.review_plan(changed);self.assertFalse(result['reviewPassed'])
   self.assertTrue(any(reason in r for r in result['resources'][0]['reasons']))

class BootstrapTests(unittest.TestCase):
 def setUp(self):self.c=json.loads((ROOT/'examples/digitalocean.config.json').read_text(encoding='utf-8-sig'))
 def test_ha_has_separate_dynamic_storage_and_external_backup_references(self):
  items=boot.objects(self.c);db=next(x for x in items if x['kind']=='Cluster');store=next(x for x in items if x['kind']=='ObjectStore')
  self.assertEqual(db['spec']['instances'],3);self.assertEqual(db['spec']['affinity']['podAntiAffinityType'],'required')
  self.assertNotIn('volumeName',db['spec']['storage']);self.assertEqual(db['spec']['plugins'][0]['name'],'barman-cloud.cloudnative-pg.io')
  self.assertEqual(store['spec']['configuration']['s3Credentials']['accessKeyId']['name'],self.c['backup']['existingSecret'])
  self.assertNotIn('Secret',{i['kind'] for i in items})
 def test_namespaces_enforce_pod_security_and_only_namespaces_carry_the_label(self):
  items=boot.objects(self.c);label='pod-security.kubernetes.io/enforce'
  namespaces={x['metadata']['name']:x['metadata']['labels'][label] for x in items if x['kind']=='Namespace'}
  expected={self.c['platformNamespace']:'restricted',self.c['projectsNamespace']:'restricted',self.c['storeNamespace']:'restricted',self.c['transferNamespace']:'restricted'}
  self.assertEqual(namespaces,expected)
  for x in items:
   if x['kind']!='Namespace':self.assertNotIn(label,x['metadata']['labels'],x['kind'])
  self.assertEqual(len({id(x['metadata']['labels']) for x in items}),len(items),'objects must not share one labels dict')
 def test_bootstrap_render_has_no_portal_copy(self):
  with tempfile.TemporaryDirectory() as temp:
   out=Path(temp)/'bootstrap';r=boot.render(self.c,out)
   self.assertFalse(r['installationReady']);self.assertFalse((out/'chart').exists());self.assertIn('portal-install',r['portal'])
   self.assertFalse(any(x['kind']=='Secret' for x in json.loads((out/'bootstrap.resources.json').read_text())['items']))
 def test_reconcile_unchanged_foreign_and_unsafe_database_drift(self):
  desired=boot.objects(self.c);existing=copy.deepcopy(desired)
  self.assertTrue(all(x['action']=='unchanged' for x in boot.reconcile(desired,existing)['steps']))
  db=next(x for x in existing if x['kind']=='Cluster');db['spec']['storage']['size']='100Gi'
  self.assertIn('blocked-database-storage-bootstrap-or-image-change',[x['action'] for x in boot.reconcile(desired,existing)['steps']])
  db['metadata']['labels']['odoo-platform.io/installation']='foreign'
  self.assertIn('blocked-foreign-owner',[x['action'] for x in boot.reconcile(desired,existing)['steps']]);self.assertEqual(boot.reconcile(desired,existing)['deletions'],[])

class SolutionTests(unittest.TestCase):
 def test_missing_images_are_not_claimed_preserved_and_old_data_is_out_of_scope(self):
  manifest=solution.template()
  with tempfile.TemporaryDirectory() as temp:r=solution.audit(manifest,Path(temp))
  self.assertFalse(r['assetsVerified']);self.assertFalse(r['existingOdooDataRequired']);self.assertFalse(r['deploymentVerified']);self.assertEqual(len(r['checks']),5)
  manifest['existingOdooDataIncluded']=True
  with self.assertRaises(ValueError):solution.audit(manifest,Path('.'))
 def test_path_escape_is_rejected(self):
  with tempfile.TemporaryDirectory() as temp:
   with self.assertRaises(ValueError):solution.inside(Path(temp),'../escape')
 def test_oci_manifest_tag_and_all_blobs_must_match(self):
  data=b'layer';config=b'{}';sha=lambda b:'sha256:'+hashlib.sha256(b).hexdigest()
  manifest=json.dumps({'schemaVersion':2,'config':{'digest':sha(config),'size':len(config)},'layers':[{'digest':sha(data),'size':len(data)}]}).encode();digest=sha(manifest)
  files={'oci-layout':b'{"imageLayoutVersion":"1.0.0"}','index.json':json.dumps({'manifests':[{'digest':digest,'annotations':{'org.opencontainers.image.ref.name':'example'}}]}).encode(),'blobs/sha256/'+digest.split(':')[1]:manifest,'blobs/sha256/'+sha(config).split(':')[1]:config,'blobs/sha256/'+sha(data).split(':')[1]:data}
  with tempfile.TemporaryDirectory() as temp:
   archive=Path(temp)/'image.tar'
   def write():
    with tarfile.open(archive,'w') as t:
     for name,content in files.items():
      i=tarfile.TarInfo(name);i.size=len(content);t.addfile(i,io.BytesIO(content))
   write();self.assertTrue(solution.verify_oci(archive,digest,'example'))
   with self.assertRaises(ValueError):solution.verify_oci(archive,digest,'wrong-tag')
   files['blobs/sha256/'+sha(data).split(':')[1]]=b'wrong';write()
   with self.assertRaises(ValueError):solution.verify_oci(archive,digest,'example')
