import copy,importlib.util,json,sys,tempfile,threading,time,unittest
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
# Resolve implementation siblings without putting scripts/platform.py ahead of stdlib.
sys.path.insert(0,str(ROOT/'scripts'))
try:
 import deployment_common as C,live_kubernetes as K,live_bootstrap as B,live_terraform as T,live_credentials as S
finally:sys.path.pop(0)

def grant(phase='bootstrap',artifact=None,cluster='cluster-uid'):
 now=time.time();return {'schemaVersion':1,'purpose':'future-explicit-deployment','bundleSHA256':'a'*64,'phase':phase,'accountID':'account-123456','clusterUID':cluster,'artifactSHA256':artifact or 'a'*64,'issuedAt':now-1,'expiresAt':now+300,'confirmation':'DEPLOY '+phase+' '+(artifact or 'a'*64)}
def obj(name='sample'):
 return {'apiVersion':'v1','kind':'ConfigMap','metadata':{'name':name,'namespace':'projects','labels':{B.LABEL:'pilot'}},'data':{'value':'synthetic'}}
def plan(objects=None):return {'context':'do-pilot','installation':'pilot','applyEnabled':False,'steps':[{'id':'base','objects':objects or [obj()],'timeoutSeconds':600,'ready':{'type':'observed-generation'}}]}
class LoopbackAPI:
 def __init__(self):
  self.objects={'/api/v1/namespaces/kube-system':{'apiVersion':'v1','kind':'Namespace','metadata':{'name':'kube-system','uid':'cluster-uid','resourceVersion':'1'}}};self.calls=[];self.serial=1;self.drop=False;outer=self
  class Handler(BaseHTTPRequestHandler):
   def log_message(self,*_):pass
   def send(self,status,data):
    raw=json.dumps(data).encode();self.send_response(status);self.send_header('Content-Length',str(len(raw)));self.end_headers();self.wfile.write(raw)
   def do_GET(self):
    outer.calls.append(('GET',self.path))
    if self.path=='/api/v1':return self.send(200,{'resources':[{'kind':kind,'name':plural,'namespaced':kind!='Namespace'} for kind,plural in [('Namespace','namespaces'),('ConfigMap','configmaps'),('Secret','secrets'),('Pod','pods')]]})
    return self.send(200,outer.objects[self.path]) if self.path in outer.objects else self.send(404,{'kind':'Status'})
   def do_POST(self):self.write('POST')
   def do_PUT(self):self.write('PUT')
   def write(self,method):
    body=json.loads(self.rfile.read(int(self.headers['Content-Length'])));outer.calls.append((method,self.path));dry='dryRun=All' in self.path;path=self.path.split('?')[0]
    if method=='POST':path+='/'+body['metadata']['name']
    old=outer.objects.get(path)
    if (method=='POST' and old) or method=='PUT' and (not old or old['metadata']['resourceVersion']!=body['metadata'].get('resourceVersion')):return self.send(409,{'kind':'Status'})
    outer.serial+=1;body['metadata'].update(uid=old['metadata']['uid'] if old else 'uid-'+str(outer.serial),resourceVersion=str(outer.serial),creationTimestamp='2026-11-10T00:00:00Z')
    if not dry:outer.objects[path]=body
    if outer.drop and not dry:outer.drop=False;self.connection.shutdown(2);self.connection.close();return
    self.send(200 if old else 201,body)
  self.server=ThreadingHTTPServer(('127.0.0.1',0),Handler);self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start()
  self.proxy=K.KubectlProxy('do-pilot','https://synthetic.k8s.ondigitalocean.com');self.proxy.port=self.server.server_address[1]
  self.api=K.Kubernetes(self.proxy,cluster_uid='cluster-uid',installation='pilot');self.api.write_guard=lambda:True
 def close(self):self.server.shutdown();self.server.server_close();self.thread.join()
class LiveDeploymentTests(unittest.TestCase):
 def setUp(self):
  self.fixture=LoopbackAPI();self.addCleanup(self.fixture.close);self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup);self.j=C.load('install_engine').Journal(Path(self.temp.name)/'journal.json')
 def advance(self,p=None,**kw):
  p=p or plan();return B.advance(p,self.j,self.fixture.api,grant(artifact=C.digest(p)),bundle_sha='a'*64,account_id='account-123456',**kw)
 def test_dns_resume_reads_gateway_without_process_cached_address(self):
  from types import SimpleNamespace
  reference={'apiVersion':'gateway.networking.k8s.io/v1','kind':'Gateway','metadata':{'namespace':'platform','name':'pilot-gateway'}}
  gateway={'status':{'conditions':[{'type':'Programmed','status':'True'}],'addresses':[{'type':'IPAddress','value':'192.0.2.9'}]}}
  api=SimpleNamespace(read=lambda ref:gateway)
  step={'objects':[],'ready':{'type':'wildcard-and-portal-dns-match-gateway','gateway':reference,'hosts':['portal.pilot.example','*.pilot.example']}}
  with patch('socket.getaddrinfo',return_value=[(2,1,6,'',('192.0.2.9',443))]):self.assertTrue(B.readiness(step,api))
  with patch('socket.getaddrinfo',return_value=[(2,1,6,'',('192.0.2.10',443))]):self.assertFalse(B.readiness(step,api))
 def test_native_http_dry_run_create_noop_and_server_metadata(self):
  self.assertEqual(self.advance()['status'],'complete');writes=[c for c in self.fixture.calls if c[0]!='GET'];self.assertEqual(len(writes),2)
  self.assertEqual(self.advance()['status'],'complete');self.assertEqual([c for c in self.fixture.calls if c[0]!='GET'],writes)
  raw=Path(self.j.path).read_text();self.assertNotIn('synthetic"',raw);self.assertNotIn('value": "synthetic',raw)
 def test_native_http_lost_create_response_resumes_without_duplicate(self):
  self.fixture.drop=True
  with self.assertRaises(ValueError):self.advance()
  self.assertEqual(self.advance()['status'],'complete');self.assertEqual(len([c for c in self.fixture.calls if c[0]=='POST' and '?' not in c[1]]),1)
 def test_foreign_object_and_replaced_uid_refuse_without_writes(self):
  self.fixture.objects['/api/v1/namespaces/projects/configmaps/sample']={**obj(),'metadata':{**obj()['metadata'],'uid':'foreign','resourceVersion':'1'}}
  with self.assertRaises(ValueError):self.advance()
  self.assertFalse(any(m!='GET' for m,_ in self.fixture.calls))
 def test_controller_defaults_do_not_false_drift_but_managed_data_drift_does(self):
  self.advance();saved=self.fixture.objects['/api/v1/namespaces/projects/configmaps/sample'];saved['metadata']['annotations']['controller.example/default']='added';saved['metadata']['resourceVersion']='50'
  self.assertEqual(self.advance()['status'],'complete');saved['data']['value']='changed'
  with self.assertRaises(ValueError):self.advance()
 def test_reviewed_update_changes_only_owned_fields_and_preserves_state(self):
  self.advance();p=plan();p['steps'][0]['objects'][0]['data']['value']='updated'
  with self.assertRaises(ValueError):self.advance(p)
  self.assertEqual(self.advance(p,new_attempt=True)['status'],'complete');self.assertEqual(self.fixture.objects['/api/v1/namespaces/projects/configmaps/sample']['data']['value'],'updated')
 def test_initial_journal_runtime_data_is_never_overwritten(self):
  p=plan();p['steps'][0]['initialOnly']=True;self.advance(p);self.fixture.objects['/api/v1/namespaces/projects/configmaps/sample']['data']['value']='runtime-reservations'
  self.assertEqual(self.advance(p)['status'],'complete');self.assertEqual(self.fixture.objects['/api/v1/namespaces/projects/configmaps/sample']['data']['value'],'runtime-reservations')
 def test_authorization_failure_precedes_api_and_tool_calls(self):
  p=plan();bad=grant(artifact=C.digest(p));bad['phase']='terraform-apply'
  with self.assertRaises(ValueError):B.advance(p,self.j,self.fixture.api,bad,bundle_sha='a'*64,account_id='account-123456')
  self.assertEqual(self.fixture.calls,[])
 def test_cluster_replacement_blocks_before_mutation(self):
  self.fixture.objects['/api/v1/namespaces/kube-system']['metadata']['uid']='replaced'
  with self.assertRaises(ValueError):self.advance()
  self.assertFalse(any(m!='GET' for m,_ in self.fixture.calls))
 def test_timed_out_workflow_needs_explicit_resume(self):
  p=plan();r=self.advance(p,ready=lambda *_:False);deadline=r['steps']['base']['deadline'];g=grant(artifact=C.digest(p));g.update(issuedAt=deadline-1,expiresAt=deadline+300)
  result=B.advance(p,self.j,self.fixture.api,g,bundle_sha='a'*64,account_id='account-123456',now=deadline+1,ready=lambda *_:False);self.assertEqual(result['status'],'paused')
  with self.assertRaises(ValueError):self.advance(p)
  self.assertEqual(self.advance(p,resume_timeout=True)['status'],'complete')
class DeploymentBoundaryTests(unittest.TestCase):
 def test_expiry_wrong_phase_and_artifact_are_refused(self):
  for update in [{'expiresAt':0},{'phase':'activate'},{'artifactSHA256':'b'*64},{'accountID':'different'}]:
   g={**grant(cluster=None),**update}
   with self.assertRaises(ValueError):C.authorization(g,bundle_sha='a'*64,phase='bootstrap',account_id='account-123456')
 def test_kubeconfig_does_not_allow_target_substitution_or_disabled_tls(self):
  for cfg in [{'server':'https://other.k8s.ondigitalocean.com'},{'server':'https://selected.k8s.ondigitalocean.com','insecure-skip-tls-verify':True}]:
   with patch.object(C,'command',return_value=json.dumps({'clusters':[{'cluster':cfg}]}).encode()),patch.object(K.subprocess,'Popen') as process:
    with self.assertRaises(ValueError):K.KubectlProxy('do-pilot','https://selected.k8s.ondigitalocean.com').__enter__()
    process.assert_not_called()
 def test_no_delete_method_and_no_arbitrary_url(self):
  proxy=K.KubectlProxy('do-pilot','https://selected.k8s.ondigitalocean.com');proxy.port=1
  for path,method in [('https://foreign.invalid/','POST'),('/api/v1/namespaces/projects','DELETE'),('/api/v1/../secrets','GET')]:
   with self.assertRaises(ValueError):proxy.request(path,method=method)
 def test_environment_removes_debug_and_command_injection_flags(self):
  with patch.dict(C.os.environ,{'TF_LOG':'TRACE','TF_CLI_ARGS':'-destroy','DIGITALOCEAN_TOKEN':'synthetic','AWS_SECRET_ACCESS_KEY':'synthetic'}):
   env=C.safe_environment(terraform=True);self.assertNotIn('TF_LOG',env);self.assertNotIn('TF_CLI_ARGS',env);self.assertNotIn('AWS_SECRET_ACCESS_KEY',env);self.assertIn('DIGITALOCEAN_TOKEN',env)
 def test_terraform_apply_requires_exact_saved_plan_hash_before_tools(self):
  with tempfile.TemporaryDirectory() as t:
   (Path(t)/'reviewed.tfplan').write_bytes(b'synthetic-plan')
   with patch.object(T,'tools') as tools:
    with self.assertRaises(ValueError):T.apply({}, {}, t,grant('terraform-apply',cluster=None),bundle_sha='a'*64,account_id='account-123456')
    tools.assert_not_called()
class CredentialTransportTests(unittest.TestCase):
 setUp=LiveDeploymentTests.setUp
 def inputs(self):
  c=json.loads((ROOT/'examples/digitalocean.config.json').read_text());self.fixture.api.installation=c['installation'];refs=[];receipts={}
  for field in ['platformNamespace','projectsNamespace','storeNamespace']:
   ns=c[field];o={'apiVersion':'v1','kind':'Namespace','metadata':{'name':ns,'uid':'namespace-'+ns,'resourceVersion':'1','labels':{B.LABEL:c['installation']}}};self.fixture.objects['/api/v1/namespaces/'+ns]=o;receipts['v1|Namespace||'+ns]={'uid':o['metadata']['uid']}
   refs.append({'kind':'backup','namespace':ns,'name':c['backup']['existingSecret'],'keys':['ACCESS_KEY_ID','ACCESS_SECRET_KEY']})
  bundle={'config':c,'bundleSHA256':'a'*64,'deploymentPolicy':{'accountID':'account-123456'},'bootstrapPlan':{'steps':[{'id':'secrets','secretReferences':refs}]}}
  return bundle,{'receipts':receipts},grant('credentials',C.digest(refs))
 def test_secret_replicas_recover_a_lost_response_without_reprompt_or_rotation(self):
  b,state,g=self.inputs();self.fixture.drop=True
  values={'ACCESS_KEY_ID':'synthetic-credential-id','ACCESS_SECRET_KEY':'synthetic-credential-value'}
  with self.assertRaises(ValueError):S.apply(b,self.fixture.api,self.j,g,kind='backup',bootstrap_state=state,values=values)
  result=S.apply(b,self.fixture.api,self.j,g,kind='backup',bootstrap_state=state,collect=lambda *_:self.fail('Must preserve existing credential bytes'))
  self.assertEqual(result['createdOrPreserved'],3);self.assertNotIn('synthetic-credential',self.j.path.read_text());self.assertEqual(len([c for c in self.fixture.calls if c[0]=='POST' and '?' not in c[1]]),3)
  self.assertEqual(S.apply(b,self.fixture.api,self.j,g,kind='backup',bootstrap_state=state)['values'],'REDACTED')
 def test_secret_content_rotation_or_namespace_replacement_is_not_adopted(self):
  b,state,g=self.inputs();values={'ACCESS_KEY_ID':'synthetic-id','ACCESS_SECRET_KEY':'synthetic-value'};S.apply(b,self.fixture.api,self.j,g,kind='backup',bootstrap_state=state,values=values)
  key='/api/v1/namespaces/'+b['config']['platformNamespace']+'/secrets/'+b['config']['backup']['existingSecret'];self.fixture.objects[key]['metadata']['resourceVersion']='replaced-version'
  with self.assertRaises(ValueError):S.apply(b,self.fixture.api,self.j,g,kind='backup',bootstrap_state=state)
class TerraformExecutionTests(unittest.TestCase):
 def inputs(self):return json.loads((ROOT/'examples/infrastructure.digitalocean.json').read_text()),{'organization':'synthetic-org','workspace':'synthetic-workspace'}
 def runner(self,path,*,uncertain=False):
  document={'format_version':'1.2','terraform_version':'1.13.5','planned_values':{},'resource_changes':[{'mode':'managed','type':'digitalocean_vpc','address':'digitalocean_vpc.platform','change':{'actions':['create'],'before':None,'after':{}}}]}
  def run(args,**kw):
   if args[1]=='plan':(path/'reviewed.tfplan').write_bytes(b'fake-saved-plan')
   if args[1]=='show':return json.dumps(document).encode()
   if args[1]=='apply' and uncertain:raise C.Refused('Synthetic lost response')
   if args[1]=='output':return json.dumps({'cluster_id':{'value':'synthetic-cluster-id'},'cluster_endpoint':{'value':'https://selected.k8s.ondigitalocean.com'},'private_key':{'value':'must-never-escape'}}).encode()
   return b''
  return run
 def test_saved_plan_execution_binds_account_workspace_and_exact_plan_and_filters_outputs(self):
  c,backend=self.inputs()
  with tempfile.TemporaryDirectory() as t:
   path=Path(t)/'tf'
   with patch.object(T,'tools'),patch.object(T,'verify_account'),patch.object(T,'verify_state_workspace',return_value='workspace-id'),patch.object(T,'command',side_effect=self.runner(path)) as calls:
    result=T.plan(c,backend,path,grant('terraform-plan',cluster=None),bundle_sha='a'*64,account_id='account-123456');self.assertFalse(result['applied'])
    g=grant('terraform-apply',C.file_digest(path/'reviewed.tfplan'),cluster=None);out=T.apply(c,backend,path,g,bundle_sha='a'*64,account_id='account-123456');self.assertNotIn('private_key',out)
    with self.assertRaises(ValueError):T.apply(c,backend,path,g,bundle_sha='a'*64,account_id='account-123456')
    self.assertEqual(len([c for c in calls.call_args_list if c.args[0][1]=='apply']),1)
 def test_uncertain_apply_is_never_automatically_replayed(self):
  c,backend=self.inputs()
  with tempfile.TemporaryDirectory() as t:
   path=Path(t)/'tf'
   with patch.object(T,'tools'),patch.object(T,'verify_account'),patch.object(T,'verify_state_workspace',return_value='workspace-id'),patch.object(T,'command',side_effect=self.runner(path,uncertain=True)) as calls:
    T.plan(c,backend,path,grant('terraform-plan',cluster=None),bundle_sha='a'*64,account_id='account-123456');g=grant('terraform-apply',C.file_digest(path/'reviewed.tfplan'),cluster=None)
    with self.assertRaises(ValueError):T.apply(c,backend,path,g,bundle_sha='a'*64,account_id='account-123456')
    with self.assertRaises(ValueError):T.apply(c,backend,path,g,bundle_sha='a'*64,account_id='account-123456')
    self.assertEqual(len([c for c in calls.call_args_list if c.args[0][1]=='apply']),1)

class ExecutionSourceTests(unittest.TestCase):
 def test_saved_bundle_binds_the_portal_release_code_not_a_portal_copy(self):
  sources=C.load('deployment_bundle').execution_sources()
  self.assertEqual(sources['scripts/portal_release.py'],C.file_digest(ROOT/'scripts/portal_release.py'))
  self.assertFalse(any(name.startswith(('overlays/','runtime/','vendor/')) for name in sources))
