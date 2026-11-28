"""Shared deployment boundaries. Importing this module performs no I/O."""
import hashlib,importlib.util,json,os,re,subprocess,tempfile,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
class Refused(ValueError):pass
def load(name):
 s=importlib.util.spec_from_file_location('deploy_'+name,ROOT/'scripts'/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
def digest(value):return hashlib.sha256(json.dumps(value,sort_keys=True,separators=(',',':')).encode()).hexdigest()
def file_digest(path):
 h=hashlib.sha256()
 with Path(path).open('rb') as stream:
  for part in iter(lambda:stream.read(1024*1024),b''):h.update(part)
 return h.hexdigest()
def private_write(path,value):
 p=Path(path)
 if p.is_symlink():raise Refused('Symlink state path refused')
 p.parent.mkdir(parents=True,exist_ok=True)
 fd,name=tempfile.mkstemp(prefix='.deploy-',dir=p.parent)
 try:
  with os.fdopen(fd,'w',encoding='utf-8') as stream:json.dump(value,stream,sort_keys=True);stream.write('\n');stream.flush();os.fsync(stream.fileno())
  os.replace(name,p)
 finally:
  if os.path.exists(name):os.unlink(name)

def authorization(value,*,bundle_sha,phase,account_id,cluster_uid=None,artifact_sha=None,now=None):
 now=time.time() if now is None else now
 fields={'schemaVersion','purpose','bundleSHA256','phase','accountID','clusterUID','artifactSHA256','issuedAt','expiresAt','confirmation'}
 if not isinstance(value,dict) or set(value)!=fields or value['schemaVersion']!=1 or value['purpose']!='future-explicit-deployment':raise Refused('Explicit deployment authorization is required')
 if phase not in ['terraform-plan','terraform-apply','bootstrap','credentials','portal']:raise Refused('Unknown deployment phase')
 if not re.fullmatch('[a-f0-9]{64}',bundle_sha) or value['bundleSHA256']!=bundle_sha or value['phase']!=phase or value['accountID']!=account_id or value['clusterUID']!=cluster_uid:raise Refused('Authorization target, phase or plan differs')
 if not isinstance(account_id,str) or not re.fullmatch('[A-Za-z0-9-]{8,100}',account_id):raise Refused('Explicit DigitalOcean account identity required')
 if any(type(value[k]) not in [int,float] for k in ['issuedAt','expiresAt']) or not value['issuedAt']<=now<value['expiresAt'] or not 0<value['expiresAt']-value['issuedAt']<=3600:raise Refused('Authorization expired or has an invalid lifetime')
 if value['artifactSHA256']!=(artifact_sha or bundle_sha) or value['confirmation']!='DEPLOY '+phase+' '+(artifact_sha or bundle_sha):raise Refused('Exact plan confirmation required')
 return True

def safe_environment(*,terraform=False):
 allowed={'PATH','HOME','USERPROFILE','SYSTEMROOT','WINDIR','TEMP','TMP','TMPDIR','SSL_CERT_FILE','SSL_CERT_DIR','KUBECONFIG'}
 if terraform:allowed|={'DIGITALOCEAN_TOKEN','SPACES_ACCESS_KEY_ID','SPACES_SECRET_ACCESS_KEY','TF_TOKEN_app_terraform_io'}
 env={k:v for k,v in os.environ.items() if k in allowed}
 if terraform:env.update(TF_IN_AUTOMATION='1',TF_INPUT='0',CHECKPOINT_DISABLE='1',TF_CLI_CONFIG_FILE=os.devnull)
 return env

def command(args,*,directory=None,input_data=None,terraform=False,timeout=120):
 # Capture and suppress tool output: even stderr can contain Secret/state values.
 # Files the tools write (Terraform plans, state copies) are private to the operator (security audit run 8).
 try:r=subprocess.run(args,cwd=directory,input=input_data,capture_output=True,timeout=timeout,env=safe_environment(terraform=terraform),umask=0o077)
 except (OSError,subprocess.TimeoutExpired):raise Refused('Deployment tool unavailable or deadline exceeded; inspect private state') from None
 if r.returncode:raise Refused('Deployment tool refused the operation; raw output suppressed')
 if len(r.stdout)>64*1024*1024:raise Refused('Tool response exceeded the private response limit')
 return r.stdout
