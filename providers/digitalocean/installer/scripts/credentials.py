#!/usr/bin/env python3
"""Secure in-memory credential preparation. CLI validates/redacts; never applies.
No value flags, environment import, file bundle or live Kubernetes client exists.
"""
import argparse,base64,getpass,importlib.util,json,re,secrets,subprocess,sys,warnings
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
FIELDS={'alertmanager':{'alertmanager.yaml'},'monitoring':{'admin-user','admin-password'},'bootstrap':{'password'},'connect':{'signing-key'},'github':{'app-id','client-id','client-secret','private-key','webhook-secret'},'backup':{'ACCESS_KEY_ID','ACCESS_SECRET_KEY'},'dns':{'api-token'},'registry':{'.dockerconfigjson'},
 'store-smtp':{'SMTP_URL','STORE_MAIL_FROM'},'store-mfa':{'key'},'store-tenant':{'STORE_TENANT_ACCESS_KEY'},'saas-report':{'token'},
 'managed-saas':{'token','HMLAB_MANAGED_API_TOKEN'},'sftp-token':{'token'}}
REPLICAS={'alertmanager':['platformNamespace'],'monitoring':['platformNamespace'],'bootstrap':['platformNamespace'],'connect':['platformNamespace','projectsNamespace'],'github':['platformNamespace'],'backup':['platformNamespace','projectsNamespace','storeNamespace'],'dns':['platformNamespace'],'registry':['platformNamespace','projectsNamespace','storeNamespace','transferNamespace'],
 'store-smtp':['storeNamespace'],'store-mfa':['storeNamespace'],'store-tenant':['storeNamespace'],'saas-report':['platformNamespace','storeNamespace'],
 'managed-saas':['platformNamespace','storeNamespace'],'sftp-token':['platformNamespace','transferNamespace']}
LABEL='odoo-platform.io/installation'
def platform():
 s=importlib.util.spec_from_file_location('credential_platform',ROOT/'scripts/platform.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m

def reference(c,kind):
 platform().validate(c)
 return {'alertmanager':c['installation']+'-alertmanager','monitoring':c['installation']+'-monitoring-admin','bootstrap':c['secretRefs']['bootstrap'],'connect':c['secretRefs']['connect'],'github':c['github']['existingSecret'],'backup':c['backup']['existingSecret'],'dns':c['dns']['existingSecret'],'registry':c['registry']['pullSecret'],
   **{k:c['installation']+'-'+k for k in ['store-smtp','store-mfa','store-tenant','saas-report','managed-saas','sftp-token']}}[kind]

def validate_values(kind,values):
 if set(values)!=FIELDS[kind] or any(not isinstance(v,str) or not 1<=len(v.encode())<=65536 or '\x00' in v for v in values.values()):raise ValueError('Invalid credential keys/size; values are redacted')
 if kind in ['bootstrap','connect'] and len(next(iter(values.values())))<32:raise ValueError('Use a generated credential of at least 32 characters')
 if kind=='monitoring' and len(values['admin-password'])<32:raise ValueError('Use a generated monitoring credential')
 if kind in ['store-tenant','saas-report','managed-saas'] and any(len(v)<32 for v in values.values()):raise ValueError('Use a generated credential of at least 32 characters')
 if kind=='managed-saas' and values['token']!=values['HMLAB_MANAGED_API_TOKEN']:raise ValueError('The portal and Store copies of the managed SaaS token must match')
 if kind=='sftp-token' and not re.fullmatch('[A-Za-z0-9_-]{43,128}',values['token']):raise ValueError('The SFTP gateway token must be 43-128 URL-safe characters')
 if kind=='store-mfa':
  try:key=base64.b64decode(values['key'],validate=True)
  except ValueError:key=b''
  if len(key)!=32:raise ValueError('The Store MFA key must be 32 random bytes, base64')
 if kind=='store-smtp' and (not re.fullmatch(r'smtps?://\S+',values['SMTP_URL']) or not re.fullmatch(r'[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+|[^<>]*<[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>',values['STORE_MAIL_FROM'])):
  raise ValueError('Store mail needs an smtp:// or smtps:// URL and a sender address')
 if kind=='github':
  if not values['app-id'].isdigit():raise ValueError('Invalid fresh GitHub App ID')
  # Private key stays on stdin, never argv, logs or an on-disk temp file.
  result=subprocess.run(['openssl','pkey','-check','-noout'],input=values['private-key'].encode(),capture_output=True,timeout=15)
  if result.returncode:raise ValueError('Invalid GitHub private key; parser output suppressed')
 if kind=='registry':
  try:
   d=json.loads(values['.dockerconfigjson']);auths=d['auths']
   if set(d)!={'auths'} or not isinstance(auths,dict) or not auths:raise ValueError()
   for host,item in auths.items():
    if '/' in host or not isinstance(item,dict) or set(item)!={'auth'} or b':' not in base64.b64decode(item['auth'],validate=True):raise ValueError()
  except (ValueError,KeyError,TypeError):raise ValueError('Invalid registry credential document; values are redacted') from None
 return values

class SecretPlan:
 def __init__(self,actions,payloads):self.actions=actions;self.__payloads=payloads
 def __repr__(self):return '<SecretPlan credential values redacted; live apply disabled>'
 def redacted(self):return {'actions':self.actions,'values':'REDACTED','liveApplyEnabled':False}
 def payloads_for_secure_transport(self):
  """Explicit in-memory boundary for a future approved Secret transport only."""
  import copy
  return copy.deepcopy(self.__payloads)

def prepare(c,kind,existing=None,values=None):
 if kind not in FIELDS:raise ValueError('Unknown credential kind')
 name=reference(c,kind);namespaces=[c[k] for k in REPLICAS[kind]];existing=existing or {};source=None;actions=[];payloads=[]
 if set(existing)-set(namespaces):raise ValueError('Unexpected Secret namespace; replication refused')
 for ns,obj in existing.items():
  meta=obj.get('metadata',{})
  if obj.get('kind')!='Secret' or meta.get('namespace')!=ns or meta.get('name')!=name or meta.get('labels',{}).get(LABEL)!=c['installation'] or not meta.get('uid') or not meta.get('resourceVersion') or meta.get('deletionTimestamp'):raise ValueError('Existing Secret identity/owner differs; no adoption or replacement')
  if obj.get('type','Opaque')!=('kubernetes.io/dockerconfigjson' if kind=='registry' else 'Opaque') or set(obj.get('data',{}))!=FIELDS[kind]:raise ValueError('Existing Secret type/keys require explicit review')
  if any(not isinstance(v,str) or not 1<=len(v)<=87384 for v in obj['data'].values()):raise ValueError('Existing credential size invalid; values redacted')
  try:data={k:base64.b64decode(v,validate=True).decode() for k,v in obj['data'].items()}
  except (ValueError,UnicodeError):raise ValueError('Existing credential encoding invalid; values redacted') from None
  if source is not None and source!=data:raise ValueError('Existing replica credentials differ; explicit identity recovery required')
  source=data
 if source is not None and values is not None:raise ValueError('Existing owned credentials are preserved; rotation is a separate operation')
 if source is None:
  if values is None:raise ValueError('Fresh secure credential input required')
  source=validate_values(kind,dict(values))
 if kind=='registry' and set(json.loads(source['.dockerconfigjson'])['auths'])!={c['registry']['destination'].split('/')[0]}:raise ValueError('Credential host differs from selected registry')
 for ns in namespaces:
  if ns in existing:
   actions.append({'namespace':ns,'name':name,'action':'preserve','uid':existing[ns]['metadata']['uid'],'keys':sorted(FIELDS[kind])});continue
  body={'apiVersion':'v1','kind':'Secret','metadata':{'name':name,'namespace':ns,'labels':{LABEL:c['installation']}},'type':'kubernetes.io/dockerconfigjson' if kind=='registry' else 'Opaque','data':{k:base64.b64encode(source[k].encode()).decode() for k in FIELDS[kind]}}
  if kind=='registry':
   registry=c['registry']['destination'].split('/')[0]
   if set(json.loads(source['.dockerconfigjson'])['auths'])!={registry}:raise ValueError('Credential host differs from the selected registry')
  actions.append({'namespace':ns,'name':name,'action':'create-reference','keys':sorted(FIELDS[kind])});payloads.append(body)
 return SecretPlan(actions,payloads)

def collect(kind,prompt=getpass.getpass,tty=None):
 if tty is None:tty=sys.stdin.isatty()
 if not tty:raise ValueError('A real no-echo terminal is required; no stdin/env/argv credential fallback')
 if kind=='alertmanager':return {'alertmanager.yaml':'route:\n  receiver: discard\nreceivers:\n  - name: discard\n'}
 if kind=='monitoring':return {'admin-user':'admin','admin-password':secrets.token_urlsafe(48)}
 if kind in ['bootstrap','connect','store-tenant','saas-report','sftp-token']:return {next(iter(FIELDS[kind])):secrets.token_urlsafe(48)}
 if kind=='store-mfa':return {'key':base64.b64encode(secrets.token_bytes(32)).decode()}
 if kind=='managed-saas':
  token=secrets.token_urlsafe(48);return {'token':token,'HMLAB_MANAGED_API_TOKEN':token}
 result={}
 with warnings.catch_warnings():
  warnings.simplefilter('error',getpass.GetPassWarning)
  for key in sorted(FIELDS[kind]):
   if key=='private-key':
    lines=[]
    while True:
     value=prompt('private-key line (hidden; . to finish): ')
     if value=='.':break
     lines.append(value)
     if len(lines)>128:raise ValueError('Private key input too large')
    result[key]='\n'.join(lines)+'\n'
   else:result[key]=prompt(key+' (hidden): ')
 return result

class RedactedParser(argparse.ArgumentParser):
 def error(self,message):self.exit(2,'Unsupported credential command arguments; values are never accepted on argv.\n')

def main():
 p=RedactedParser(description=__doc__);p.add_argument('--config',required=True);p.add_argument('--kind',required=True,choices=sorted(FIELDS));a=p.parse_args()
 try:
  c=json.loads(Path(a.config).read_text());r=prepare(c,a.kind,values=collect(a.kind));print(json.dumps(r.redacted(),indent=2));return 0
 except (ValueError,OSError,subprocess.SubprocessError,getpass.GetPassWarning,EOFError,KeyboardInterrupt):print('Credential preparation stopped; values redacted; nothing applied or saved.',file=sys.stderr);return 2
if __name__=='__main__':raise SystemExit(main())
