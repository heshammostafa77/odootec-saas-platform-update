"""Saved-plan-only Terraform runner. Functions are inert until explicitly called."""
import json,re,shutil,urllib.request
from pathlib import Path
from deployment_common import Refused,authorization,command,digest,file_digest,load,private_write

def backend(value):
 if set(value)!={'organization','workspace'} or any(not isinstance(v,str) or not re.fullmatch('[A-Za-z0-9_-]{1,90}',v) for v in value.values()):raise Refused('Explicit existing HCP Terraform organization/workspace required')
 return {'remote':{'hostname':'app.terraform.io','organization':value['organization'],'workspaces':{'name':value['workspace']}}}

def digitalocean(path):
 import os
 token=os.environ.get('DIGITALOCEAN_TOKEN')
 if not token or not re.fullmatch(r'/v2/(account|kubernetes/clusters/[a-f0-9-]{36})',path):raise Refused('Exact provider token and API path required')
 class NoRedirect(urllib.request.HTTPRedirectHandler):
  def redirect_request(self,*_):raise Refused('Provider API redirect refused')
 req=urllib.request.Request('https://api.digitalocean.com'+path,headers={'Authorization':'Bearer '+token})
 try:
  with urllib.request.build_opener(NoRedirect).open(req,timeout=20) as response:data=response.read(1024*1024+1)
  if len(data)>1024*1024:raise Refused('Provider response too large')
  return json.loads(data)
 except Exception:raise Refused('Provider identity lookup failed; details suppressed') from None

def verify_account(account_id):
 account=digitalocean('/v2/account').get('account',{})
 if account.get('uuid')!=account_id or account.get('status')!='active':raise Refused('DigitalOcean account differs or is inactive')
 return account_id

def verify_state_workspace(value):
 import os
 token=os.environ.get('TF_TOKEN_app_terraform_io')
 if not token:raise Refused('HCP Terraform token must be supplied through the operator environment')
 request=urllib.request.Request('https://app.terraform.io/api/v2/organizations/'+value['organization']+'/workspaces/'+value['workspace'],headers={'Authorization':'Bearer '+token,'Content-Type':'application/vnd.api+json'})
 class NoRedirect(urllib.request.HTTPRedirectHandler):
  def redirect_request(self,*_):raise Refused('State service redirect refused')
 try:
  with urllib.request.build_opener(NoRedirect).open(request,timeout=20) as response:data=json.loads(response.read(1024*1024))
 except Exception:raise Refused('State workspace verification failed; credentials/output suppressed') from None
 if data.get('data',{}).get('attributes',{}).get('execution-mode')!='local':raise Refused('Use an existing HCP Terraform workspace in local execution mode with remote state locking')
 return data['data']['id']

def tools():
 version=json.loads(command(['terraform','version','-json'],terraform=True))
 if version.get('terraform_version')!='1.13.5':raise Refused('Use the reviewed Terraform 1.13.5 executable')

def prepare_directory(config,state_backend,directory):
 path=Path(directory);data=load('infrastructure').terraform(config);data['terraform']['backend']=backend(state_backend)
 if path.exists():
  if not (path/'main.tf.json').is_file() or json.loads((path/'main.tf.json').read_text())!=data:raise Refused('Terraform working directory changed; do not overwrite installed state/configuration')
 else:path.mkdir(parents=True,mode=0o700)
 path.chmod(0o700)  # state, plans and provider credentials stay private to the operator (security audit run 8)
 private_write(path/'main.tf.json',data)
 lock=Path(__file__).resolve().parents[1]/'dependencies/terraform.lock.hcl'
 target=path/'.terraform.lock.hcl'
 if target.exists() and target.read_bytes()!=lock.read_bytes():raise Refused('Terraform provider lock differs')
 shutil.copyfile(lock,target)
 return path

def plan(config,state_backend,directory,grant,*,bundle_sha,account_id):
 authorization(grant,bundle_sha=bundle_sha,phase='terraform-plan',account_id=account_id);tools();verify_account(account_id);workspace=verify_state_workspace(state_backend)
 path=prepare_directory(config,state_backend,directory)
 command(['terraform','init','-input=false','-lockfile=readonly'],directory=path,terraform=True,timeout=300)
 command(['terraform','validate','-no-color'],directory=path,terraform=True)
 saved=path/'reviewed.tfplan'
 if saved.exists():raise Refused('Saved plan already exists; review/apply or archive it privately first')
 command(['terraform','plan','-input=false','-lock=true','-lock-timeout=60s','-out=reviewed.tfplan','-no-color'],directory=path,terraform=True,timeout=1800)
 import os
 os.chmod(saved,0o600)
 document=json.loads(command(['terraform','show','-json','reviewed.tfplan'],directory=path,terraform=True));review=load('infrastructure').review_plan(document)
 if not review['reviewPassed']:raise Refused('Saved Terraform plan includes forbidden/destructive actions')
 result={'schemaVersion':1,'accountID':account_id,'workspaceID':workspace,'bundleSHA256':bundle_sha,'configSHA256':digest(config),'stateBackendSHA256':digest(state_backend),'planSHA256':file_digest(saved),'review':review,'applied':False}
 private_write(path/'review.json',result);return result

def apply(config,state_backend,directory,grant,*,bundle_sha,account_id):
 authorization(grant,bundle_sha=bundle_sha,phase='terraform-apply',account_id=account_id,artifact_sha=file_digest(Path(directory)/'reviewed.tfplan'));tools();verify_account(account_id);workspace=verify_state_workspace(state_backend)
 path=prepare_directory(config,state_backend,directory);review=json.loads((path/'review.json').read_text())
 if any(review.get(k)!=v for k,v in {'accountID':account_id,'workspaceID':workspace,'bundleSHA256':bundle_sha,'configSHA256':digest(config),'stateBackendSHA256':digest(state_backend),'planSHA256':file_digest(path/'reviewed.tfplan')}.items()):raise Refused('Saved plan/account/state binding differs')
 document=json.loads(command(['terraform','show','-json','reviewed.tfplan'],directory=path,terraform=True))
 if not load('infrastructure').review_plan(document)['reviewPassed']:raise Refused('Saved plan no longer passes policy review')
 if review.get('applied') or review.get('phase')=='applying':raise Refused('Plan already applied or outcome uncertain; inspect remote state and create a new reviewed plan')
 review['phase']='applying';private_write(path/'review.json',review)
 command(['terraform','apply','-input=false','-lock=true','-lock-timeout=60s','-no-color','reviewed.tfplan'],directory=path,terraform=True,timeout=3600)
 outputs=json.loads(command(['terraform','output','-json'],directory=path,terraform=True));result={k:v['value'] for k,v in outputs.items() if k in ['cluster_id','cluster_endpoint','registry_endpoint','backup_endpoint']}
 if not result.get('cluster_id') or not result.get('cluster_endpoint'):raise Refused('Expected non-secret cluster identity outputs missing')
 review['applied']=True;private_write(path/'review.json',review);private_write(path/'infrastructure-result.json',result);return result
