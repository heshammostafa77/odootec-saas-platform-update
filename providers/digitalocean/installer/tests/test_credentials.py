import base64,copy,io,json,subprocess,unittest
from contextlib import redirect_stdout,redirect_stderr
from unittest.mock import patch
from test_dependencies import load,ROOT
m=load('credentials')
def config():return json.loads((ROOT/'examples/digitalocean.config.json').read_text())
def encode(kind,values,ns,c,uid='saved-secret'):
 return {'kind':'Secret','type':'kubernetes.io/dockerconfigjson' if kind=='registry' else 'Opaque','metadata':{'name':m.reference(c,kind),'namespace':ns,'uid':uid,'resourceVersion':'1','labels':{m.LABEL:c['installation']}},'data':{k:base64.b64encode(v.encode()).decode() for k,v in values.items()}}
class CredentialTests(unittest.TestCase):
 def test_no_echo_or_non_tty_fallback(self):
  with self.assertRaises(ValueError):m.collect('backup',prompt=lambda _:self.fail('must not prompt'),tty=False)
  def insecure(_):raise m.getpass.GetPassWarning('synthetic')
  with self.assertRaises(m.getpass.GetPassWarning):m.collect('backup',prompt=insecure,tty=True)
 def test_generated_keys_and_redacted_dry_run(self):
  c=config();values=m.collect('connect',tty=True);out=io.StringIO()
  with redirect_stdout(out),redirect_stderr(out):plan=m.prepare(c,'connect',values=values);print(plan);print(json.dumps(plan.redacted()))
  self.assertNotIn(values['signing-key'],out.getvalue());self.assertEqual(len(plan.payloads_for_secure_transport()),2);self.assertFalse(plan.redacted()['liveApplyEnabled'])
 def test_owned_identity_preserved_and_missing_replica_uses_same_bytes(self):
  c=config();v={'signing-key':'synthetic-'+'a'*40};ns=c['platformNamespace'];original=encode('connect',v,ns,c)
  plan=m.prepare(c,'connect',existing={ns:original});self.assertEqual(plan.actions[0]['action'],'preserve');body=plan.payloads_for_secure_transport()[0];self.assertEqual(body['metadata']['namespace'],c['projectsNamespace']);self.assertEqual(body['data'],original['data'])
  self.assertEqual(original,encode('connect',v,ns,c));self.assertNotIn('data',json.dumps(plan.redacted()))
 def test_foreign_replaced_deleting_or_extra_key_secret_is_never_adopted(self):
  c=config();ns=c['platformNamespace'];obj=encode('connect',{'signing-key':'a'*48},ns,c)
  for mutate in [lambda o:o['metadata']['labels'].update({m.LABEL:'other'}),lambda o:o['metadata'].update(uid=''),lambda o:o['metadata'].update(deletionTimestamp='synthetic'),lambda o:o['data'].update(extra='c3ludGhldGlj')]:
   o=copy.deepcopy(obj);mutate(o)
   with self.assertRaises(ValueError):m.prepare(c,'connect',existing={ns:o})
 def test_mismatched_replicas_and_implicit_rotation_block(self):
  c=config();a,b=c['platformNamespace'],c['projectsNamespace'];existing={a:encode('connect',{'signing-key':'a'*48},a,c),b:encode('connect',{'signing-key':'b'*48},b,c)}
  with self.assertRaises(ValueError):m.prepare(c,'connect',existing=existing)
  with self.assertRaises(ValueError):m.prepare(c,'connect',existing={a:existing[a]},values={'signing-key':'new'*20})
 def test_registry_is_host_bound_and_no_extra_source_keys_replicate(self):
  c=config();host=c['registry']['destination'].split('/')[0];value=json.dumps({'auths':{host:{'auth':base64.b64encode(b'synthetic-user:synthetic-pass').decode()}}})
  plan=m.prepare(c,'registry',values={'.dockerconfigjson':value});self.assertEqual(len(plan.payloads_for_secure_transport()),4)
  c['registry']['destination']='other.invalid/project'
  with self.assertRaises(ValueError):m.prepare(c,'registry',values={'.dockerconfigjson':value})
 def test_github_key_validation_uses_stdin_not_argument_or_output(self):
  c=config();key=subprocess.check_output(['openssl','genpkey','-algorithm','RSA','-pkeyopt','rsa_keygen_bits:2048'],stderr=subprocess.DEVNULL).decode()
  values={'app-id':'12345','client-id':'synthetic-id','client-secret':'synthetic-secret','private-key':key,'webhook-secret':'synthetic-webhook'}
  run=subprocess.run
  def guarded(args,**kwargs):self.assertNotIn(key,' '.join(args));self.assertEqual(kwargs['input'],key.encode());return run(args,**kwargs)
  with patch.object(m.subprocess,'run',side_effect=guarded):plan=m.prepare(c,'github',values=values)
  self.assertEqual(len(plan.payloads_for_secure_transport()),1);self.assertNotIn(key,json.dumps(plan.redacted()))
 def test_namespace_escape_and_unknown_credentials_are_refused(self):
  c=config()
  with self.assertRaises(ValueError):m.prepare(c,'backup',existing={'foreign':{}})
  with self.assertRaises(ValueError):m.prepare(c,'bootstrap',values={'password':'short'})
  with self.assertRaises(ValueError):m.prepare(c,'backup',values={'ACCESS_KEY_ID':'synthetic','ACCESS_SECRET_KEY':'synthetic','unknown':'value'})

 def test_unknown_value_flags_are_not_echoed_in_parser_errors(self):
  import sys
  sentinel='SYNTHETIC-NOT-A-REAL-CREDENTIAL'
  r=subprocess.run([sys.executable,str(ROOT/'scripts/credentials.py'),'--password',sentinel],capture_output=True,text=True)
  self.assertNotEqual(r.returncode,0);self.assertNotIn(sentinel,r.stdout+r.stderr)

 def test_monitoring_keys_and_alertmanager_config_are_reference_only(self):
  c=config()
  for kind in ['monitoring','alertmanager']:
   values=m.collect(kind,tty=True);p=m.prepare(c,kind,values=values);self.assertEqual(len(p.payloads_for_secure_transport()),1)
   for key,value in values.items():
    if key!='admin-user':self.assertNotIn(value,json.dumps(p.redacted()))
