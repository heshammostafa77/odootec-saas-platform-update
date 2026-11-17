"""Resumable, create/update-only bootstrap against an explicitly bound API.
API calls happen only when a caller supplies a separately confirmed authorization.
"""
import copy,json,time
from deployment_common import Refused,digest,authorization,load,private_write
LABEL='odoo-platform.io/installation';OP='odoo-platform.io/deployment-operation'
CLUSTER_SCOPED={'Namespace','CustomResourceDefinition','ClusterRole','ClusterRoleBinding','GatewayClass','StorageClass','MutatingWebhookConfiguration','ValidatingWebhookConfiguration','ValidatingAdmissionPolicy','ValidatingAdmissionPolicyBinding'}

def identity(o):return {k:o.get('metadata',{}).get(k) for k in ['uid','resourceVersion']}
def key(o):return '|'.join([o['apiVersion'],o['kind'],o['metadata'].get('namespace',''),o['metadata']['name']])
def clean(o):
 o=copy.deepcopy(o);o.pop('status',None)
 for name in ['uid','resourceVersion','generation','creationTimestamp','managedFields']:
  o.get('metadata',{}).pop(name,None)
 o.get('metadata',{}).get('annotations',{}).pop(OP,None)
 if not o.get('metadata',{}).get('annotations'):o.get('metadata',{}).pop('annotations',None)
 return o

def shape(value):
 # Only names/types/field paths are persisted, never ConfigMap/Secret values.
 if isinstance(value,dict):return {k:shape(v) for k,v in value.items()}
 if isinstance(value,list):return [shape(v) for v in value]
 return {'$leaf':True}
def projection(value,template):
 if template=={'$leaf':True}:return value
 if isinstance(template,dict):return {k:projection(value.get(k),t) for k,t in template.items()} if isinstance(value,dict) else None
 if isinstance(template,list):return [projection(value[i],t) for i,t in enumerate(template)] if isinstance(value,list) and len(value)==len(template) else None
 raise Refused('Invalid managed field shape')
def subset(want,have):return projection(have,shape(want))==want

def merged(old,wanted):
 if isinstance(old,dict) and isinstance(wanted,dict):return {**copy.deepcopy(old),**{k:merged(old.get(k),v) for k,v in wanted.items()}}
 return copy.deepcopy(wanted)

def owned(o,installation,uid=None):
 if not o or o.get('metadata',{}).get('labels',{}).get(LABEL)!=installation or o['metadata'].get('deletionTimestamp') or not all(identity(o).values()) or uid and identity(o)['uid']!=uid:raise Refused('Foreign, deleting or replaced resource; adoption is disabled')

def advance(plan,journal,api,grant,*,bundle_sha,account_id,now=None,ready=None,new_attempt=False,resume_timeout=False,phase="bootstrap"):
 now=time.time() if now is None else now
 authorization(grant,bundle_sha=bundle_sha,phase=phase,account_id=account_id,cluster_uid=api.cluster_uid,artifact_sha=digest(plan),now=now)
 if plan.get('context')!=api.transport.context or plan.get('installation')!=api.installation or plan.get('applyEnabled') is not False:raise Refused('Reviewed bootstrap target differs')
 api.verify();ph=digest(plan)
 with journal.locked():
  state=journal.read()
  binding={'clusterUID':api.cluster_uid,'context':plan['context'],'installation':api.installation,'bundleSHA256':bundle_sha,'planSHA256':ph}
  updating=bool(state and state['binding']!=binding)
  if updating and (not new_attempt or state['status']!='complete' or any(state['binding'][k]!=binding[k] for k in ['clusterUID','context','installation'])):raise Refused('A changed plan requires a separately authorized update of a completed run')
  if not state:state={'schemaVersion':1,'revision':0,'binding':binding,'status':'running','steps':{},'receipts':{},'intents':{}}
  if state['status']=='paused':
   if not resume_timeout:raise Refused('Paused bootstrap requires explicit resume-timeout; never reset its journal')
   state['status']='running'
   for progress in state['steps'].values():
    if progress['phase']=='timeout':progress.update(phase='pending',startedAt=now,deadline=now+600)
   journal.save(state,state['revision'])
  for resource,receipt in state['receipts'].items():
   o=api.read(tuple(resource.split('|')));owned(o,api.installation,receipt['uid'])
   if digest(projection(clean(o),receipt['shape']))!=receipt['contentSHA256']:raise Refused('Previously managed fields drifted; update/recovery review required')
  if updating:
   state.update(binding=binding,status='running',steps={},intents={});journal.save(state,state['revision'])
  for step in plan['steps']:
   progress=state['steps'].setdefault(step['id'],{'phase':'pending','startedAt':now,'deadline':now+step['timeoutSeconds']})
   if progress['phase']=='complete':continue
   if now>=progress['deadline']:
    progress['phase']='timeout';state['status']='paused';journal.save(state,state['revision']);return state
   for wanted in step['objects']:
    if wanted['kind']=='Secret' or any(k in wanted for k in ['stringData']):raise Refused('Credentials require the separate secure transport')
    resource=key(wanted);o=api.read(wanted);intent=state['intents'].get(resource);receipt=state['receipts'].get(resource)
    if receipt:
     if intent and intent.get('desiredSHA256')!=digest(wanted):raise Refused('Saved intent differs from the desired resource')
     if step.get('initialOnly') or subset(wanted,clean(o)):continue
     # Never turn a general bootstrap update into a database/storage migration.
     if wanted['kind'] in ['Cluster','ObjectStore','StorageClass','CustomResourceDefinition','GatewayClass'] or wanted['kind'] in ['RoleBinding','ClusterRoleBinding'] and o['roleRef']!=wanted['roleRef']:raise Refused('Protected resource change requires a separate migration')
     if wanted['kind']=='Service' and wanted.get('spec',{}).get('type','ClusterIP')!=o.get('spec',{}).get('type','ClusterIP'):raise Refused('Service type changes require a separate migration')
     intent={'operation':__import__('uuid').uuid4().hex,'priorUID':receipt['uid'],'expectedRV':o['metadata']['resourceVersion'],'desiredSHA256':digest(wanted)}
     state['intents'][resource]=intent;del state['receipts'][resource];journal.save(state,state['revision'])
    if intent:
     if o and o['metadata'].get('annotations',{}).get(OP)==intent['operation'] and subset(wanted,clean(o)):
      if intent['priorUID'] and o['metadata']['uid']!=intent['priorUID']:raise Refused('Interrupted update resource was replaced')
     elif o and not intent['priorUID']:raise Refused('Unreceipted create name is already occupied')
     else:
      if o:
       owned(o,api.installation,intent['priorUID'])
       if o['metadata']['resourceVersion']!=intent.get('expectedRV'):raise Refused('Interrupted update changed; inspect before retry')
      payload=merged(o or {},wanted);payload.setdefault('metadata',{}).setdefault('annotations',{})[OP]=intent['operation']
      api.write(payload,identity(o) if o else None,dry_run=True);o=api.write(payload,identity(o) if o else None)
    else:
     # Fresh runs never adopt an object solely because it carries our label.
     if o:raise Refused('Existing object has no receipt; explicit import review required')
     import uuid
     intent={'operation':str(uuid.uuid4()),'priorUID':None,'desiredSHA256':digest(wanted)};state['intents'][resource]=intent;journal.save(state,state['revision'])
     payload=copy.deepcopy(wanted);payload.setdefault('metadata',{}).setdefault('annotations',{})[OP]=intent['operation']
     api.write(payload,dry_run=True);o=api.write(payload)
    owned(o,api.installation)
    if not subset(wanted,clean(o)):raise Refused('Admission changed managed fields; retain the journal for review')
    # State initialization is create-once: runtime reservations must never be overwritten.
    receipt_shape=shape(wanted)
    if step.get('initialOnly'):receipt_shape=shape({k:v for k,v in wanted.items() if k!='data'})
    state['receipts'][resource]={'uid':o['metadata']['uid'],'shape':receipt_shape,'contentSHA256':digest(projection(clean(o),receipt_shape))}
    journal.save(state,state['revision'])
   predicate=ready or readiness
   if not predicate(step,api):journal.save(state,state['revision']);return state
   progress['phase']='complete';journal.save(state,state['revision'])
  state['status']='complete';journal.save(state,state['revision']);return state

def condition(o,name):return any(x.get('type')==name and x.get('status')=='True' for x in (o or {}).get('status',{}).get('conditions',[]))
def readiness(step,api):
 for wanted in step['objects']:
  o=api.read(wanted)
  if not o:return False
  kind=o['kind'];spec=o.get('spec',{});status=o.get('status',{})
  if kind=='CustomResourceDefinition' and not condition(o,'Established'):return False
  if kind in ['Deployment','StatefulSet','DaemonSet']:
   if status.get('observedGeneration')!=o['metadata'].get('generation'):return False
   if kind=='DaemonSet':
    if not status.get('desiredNumberScheduled') or status.get('numberReady')!=status['desiredNumberScheduled'] or status.get('updatedNumberScheduled')!=status['desiredNumberScheduled']:return False
   elif status.get('readyReplicas',status.get('availableReplicas',0))!=spec.get('replicas',1) or not spec.get('replicas',1):return False
  if kind=='Job' and not condition(o,'Complete'):return False
  if kind in ['Issuer','Certificate','Cluster'] and not condition(o,'Ready'):return False
  if kind=='Gateway' and not condition(o,'Programmed'):return False
  if kind=='GatewayClass' and not condition(o,'Accepted'):return False
  if kind in ['Prometheus','Alertmanager'] and (status.get('availableReplicas',0)<spec.get('replicas',1) or not status.get('availableReplicas')):return False
 kind=step['ready']['type']
 if kind=='owned-secret-references-ready':
  for ref in step.get('secretReferences',[]):
   o=api.read(('v1','Secret',ref['namespace'],ref['name']));owned(o,api.installation)
   if sorted(o.get('data',{}))!=sorted(ref['keys']):raise Refused('Credential keys differ from the reviewed references')
 if kind=='cnpg-ready-on-distinct-workers':
  for wanted in [o for o in step['objects'] if o['kind']=='Cluster']:
   pods=api.list('v1','Pod',wanted['metadata']['namespace'],'cnpg.io/cluster='+wanted['metadata']['name']);uid=api.read(wanted)['metadata']['uid']
   n=wanted['spec']['instances']
   if len(pods)!=n or len({p.get('spec',{}).get('nodeName') for p in pods})!=n or any(not condition(p,'Ready') or not any(r.get('uid')==uid for r in p['metadata'].get('ownerReferences',[])) for p in pods):return False
 if kind=='tls-secret-san-and-expiry':
  import base64
  from deployment_common import command
  o=api.read(('v1','Secret',step['ready']['namespace'],step['ready']['name']))
  if not o or not o.get('data',{}).get('tls.crt'):return False
  try:cert=base64.b64decode(o['data']['tls.crt'],validate=True)
  except ValueError:raise Refused('TLS certificate encoding differs') from None
  # Decode only the public certificate; no private key is written to disk.
  import ssl,tempfile,os
  fd,path=tempfile.mkstemp(prefix='deployment-public-cert-',suffix='.crt')
  try:
   with os.fdopen(fd,'wb') as stream:stream.write(cert)
   decoded=ssl._ssl._test_decode_cert(path)
  finally:os.unlink(path)
  now=time.time()
  if ssl.cert_time_to_seconds(decoded['notBefore'])>now or ssl.cert_time_to_seconds(decoded['notAfter'])<now+604800:raise Refused('TLS certificate is not valid for the next seven days')
  names=[name.lower() for kind,name in decoded.get('subjectAltName',[]) if kind=='DNS']
  for host in step['ready']['hosts']:
   if not any(name==host or name.startswith('*.') and host.count('.')==name.count('.') and host.endswith(name[1:]) for name in names):raise Refused('TLS certificate does not cover the selected hostname')
 if kind=='wildcard-and-portal-dns-match-gateway':
  import socket
  # Re-read the bound Gateway on every resume; process-local state is not evidence.
  gateway=api.read(step['ready']['gateway'])
  if not gateway or not condition(gateway,'Programmed'):return False
  addresses=[a.get('value') for a in gateway.get('status',{}).get('addresses',[]) if a.get('type','IPAddress')=='IPAddress']
  if len(addresses)!=1:return False
  target=addresses[0]
  for host in step['ready']['hosts']:
   host=host.replace('*.', 'deployment-probe.')
   try:addresses={x[4][0] for x in socket.getaddrinfo(host,443,type=socket.SOCK_STREAM)}
   except OSError:return False
   if target not in addresses:return False
 if kind=='gateway-programmed-loadbalancer':
  gateways=[api.read(o) for o in step['objects'] if o['kind']=='Gateway'];addresses=[a.get('value') for o in gateways for a in o.get('status',{}).get('addresses',[]) if a.get('type','IPAddress')=='IPAddress']
  if len(addresses)!=1:return False
  api.gateway_address=addresses[0]
 if kind=='portal-https-and-target-identity':
  import ssl,http.client
  host=step['ready']['host'];conn=http.client.HTTPSConnection(host,timeout=10,context=ssl.create_default_context())
  try:
   conn.request('GET','/healthz');r=conn.getresponse();data=r.read(4097)
   if r.status!=200 or len(data)>4096:return False
   status=json.loads(data)
   if status.get('clusterUID')!=api.cluster_uid or status.get('installation')!=api.installation:return False
  except (OSError,ValueError):return False
  finally:conn.close()
 return True
