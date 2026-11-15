"""Explicit-context Kubernetes API via an owned, loopback-only kubectl proxy.
No process, network connection or credential read occurs at import time.
"""
import copy,http.client,json,queue,re,subprocess,threading
from urllib.parse import quote,urlsplit
try:
 from deployment_common import Refused,safe_environment
except ModuleNotFoundError:
 import importlib.util
 from pathlib import Path
 _s=importlib.util.spec_from_file_location('deployment_common',Path(__file__).with_name('deployment_common.py'));_m=importlib.util.module_from_spec(_s);_s.loader.exec_module(_m);Refused,safe_environment=_m.Refused,_m.safe_environment
class KubectlProxy:
 def __init__(self,context,expected_endpoint):
  endpoint=urlsplit(expected_endpoint)
  if not context or not re.fullmatch('[A-Za-z0-9_.:/-]{1,150}',context) or endpoint.scheme!='https' or endpoint.username or endpoint.password or endpoint.path not in ['', '/'] or endpoint.query or endpoint.fragment or not endpoint.hostname or not endpoint.hostname.endswith('.k8s.ondigitalocean.com'):raise Refused('Explicit DOKS context and HTTPS API endpoint required')
  self.context=context;self.endpoint=expected_endpoint.rstrip('/');self.process=None;self.port=None
 def __enter__(self):
  try:from deployment_common import command
  except ModuleNotFoundError:command=_m.command
  raw=command(['kubectl','--context',self.context,'config','view','--minify','-o','json'])
  try:data=json.loads(raw);cluster=data['clusters'][0]['cluster'];endpoint=cluster['server']
  except (ValueError,KeyError,IndexError):raise Refused('Cannot verify selected kubeconfig context') from None
  if endpoint.rstrip('/')!=self.endpoint or cluster.get('insecure-skip-tls-verify') or cluster.get('proxy-url'):raise Refused('Kubeconfig endpoint/trust differs; no connection opened')
  self.process=subprocess.Popen(['kubectl','--context',self.context,'proxy','--port=0','--address=127.0.0.1','--accept-hosts=^127\\.0\\.0\\.1$'],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,env=safe_environment())
  lines=queue.Queue()
  def reader():
   for line in iter(self.process.stdout.readline,b''):lines.put(line)
   lines.put(b'')
  threading.Thread(target=reader,daemon=True).start()
  try:
   line=lines.get(timeout=15).decode('utf-8',errors='replace');match=re.search(r'Starting to serve on 127\.0\.0\.1:(\d+)',line)
   if not match:raise Refused('Could not start selected-context loopback proxy')
   self.port=int(match[1]);return self
  except BaseException:self.close();raise Refused('Selected-context proxy did not become ready') from None
 def close(self):
  if self.process:
   self.process.terminate()
   try:self.process.wait(timeout=5)
   except subprocess.TimeoutExpired:self.process.kill();self.process.wait(timeout=5)
   self.process.stdout.close();self.process=None
 def __exit__(self,*_):self.close()
 def request(self,path,body=None,method='GET',*,plain=False):
  if self.port is None or not path.startswith(('/api/','/apis/','/version','/readyz')) or '..' in path or '\\' in path or '\r' in path or '\n' in path or urlsplit(path).netloc:raise Refused('Kubernetes API path refused')
  if method not in ['GET','POST','PUT','PATCH']:raise Refused('Installer has no delete transport')
  connection=http.client.HTTPConnection('127.0.0.1',self.port,timeout=30)
  try:
   payload=json.dumps(body).encode() if body is not None else None
   connection.request(method,path,payload,{'Content-Type':'application/merge-patch+json' if method=='PATCH' else 'application/json'})
   response=connection.getresponse();raw=response.read(16*1024*1024+1)
   if len(raw)>16*1024*1024:raise Refused('Kubernetes response exceeded its limit')
   if response.status not in [200,201,202,404,409,422]:raise Refused('Kubernetes request refused; details suppressed')
   return response.status,raw.decode() if plain else json.loads(raw)
  except (OSError,ValueError):raise Refused('Kubernetes transport failed; details suppressed') from None
  finally:connection.close()

class Kubernetes:
 def __init__(self,transport,*,cluster_uid,installation):self.transport=transport;self.cluster_uid=cluster_uid;self.installation=installation;self.mapping={};self.write_guard=None
 def verify(self):
  status,o=self.transport.request('/api/v1/namespaces/kube-system')
  if status!=200 or o.get('metadata',{}).get('uid')!=self.cluster_uid:raise Refused('Target cluster identity differs')
 def path(self,obj,collection=False):
  version,kind,ns,name=obj if isinstance(obj,tuple) else (obj['apiVersion'],obj['kind'],obj['metadata'].get('namespace',''),obj['metadata']['name'])
  if not all(re.fullmatch('[A-Za-z0-9./-]{1,150}',x) for x in [version,kind,name]) or ns and not re.fullmatch('[a-z0-9-]{1,63}',ns):raise Refused('Invalid resource identity')
  base='/api/'+version if '/' not in version else '/apis/'+version
  if (version,kind) not in self.mapping:
   status,discovery=self.transport.request(base)
   if status==404:return None
   if status!=200:raise Refused('API discovery refused')
   matches=[x for x in discovery.get('resources',[]) if x['kind']==kind and '/' not in x['name']]
   if len(matches)!=1:raise Refused('Resource API discovery is missing or ambiguous')
   self.mapping[(version,kind)]=matches[0]
  r=self.mapping[(version,kind)]
  if bool(ns)!=r['namespaced']:raise Refused('Resource namespace differs from API scope')
  return base+('/namespaces/'+quote(ns,safe='') if ns else '')+'/'+r['name']+('' if collection else '/'+quote(name,safe=''))
 def read(self,obj):
  self.verify();path=self.path(obj)
  if path is None:return None
  status,value=self.transport.request(path)
  if status==404:return None
  if status!=200:raise Refused('Could not read selected resource')
  return value
 def list(self,version,kind,namespace='',selector=None):
  self.verify();path=self.path((version,kind,namespace,'list'),True)
  if path is None:return []
  result=[];token='';seen=set();revision=None
  for _ in range(1000):
   query='?limit=200'+('&labelSelector='+quote(selector,safe='') if selector else '')+('&continue='+quote(token,safe='') if token else '')
   status,response=self.transport.request(path+query)
   if status!=200 or not isinstance(response.get('items'),list) or not response.get('metadata',{}).get('resourceVersion'):raise Refused('Incomplete Kubernetes inventory')
   current=response['metadata']['resourceVersion'];revision=revision or current
   if current!=revision:raise Refused('Inventory changed during pagination')
   result.extend(response['items']);token=response['metadata'].get('continue','')
   if not token:return result
   if token in seen:raise Refused('Repeated inventory continuation token')
   seen.add(token)
  raise Refused('Inventory exceeded its page budget')
 def write(self,obj,expected=None,*,dry_run=False):
  if not callable(self.write_guard):raise Refused('Writes require a current exact phase authorization')
  self.write_guard();self.verify();path=self.path(obj,expected is None)
  if not path:raise Refused('Required API is not installed')
  wanted=copy.deepcopy(obj);meta=wanted['metadata']
  if meta.get('labels',{}).get('odoo-platform.io/installation')!=self.installation:raise Refused('Unowned installer write refused')
  if expected:meta.update(uid=expected['uid'],resourceVersion=expected['resourceVersion'])
  status,value=self.transport.request(path+('?dryRun=All' if dry_run else ''),wanted,'PUT' if expected else 'POST')
  if status not in [200,201]:raise Refused('Resource conflict or admission refusal; no replacement attempted')
  return value
