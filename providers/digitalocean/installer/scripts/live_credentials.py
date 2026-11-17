"""Fresh Secret creation/replication with metadata-only durable recovery receipts."""
import base64,copy,json,hashlib
from deployment_common import Refused,authorization,digest,load
LABEL='odoo-platform.io/installation';OP='odoo-platform.io/credential-operation'
def references(bundle):return next(x for x in bundle['bootstrapPlan']['steps'] if x['id']=='secrets')['secretReferences']
def apply(bundle,api,journal,grant,*,kind,bootstrap_state,values=None,collect=None):
 c=bundle['config'];refs=references(bundle);artifact=digest(refs)
 authorization(grant,bundle_sha=bundle['bundleSHA256'],phase='credentials',account_id=bundle['deploymentPolicy']['accountID'],cluster_uid=api.cluster_uid,artifact_sha=artifact)
 credentials=load('credentials')
 custom=kind in ['tls','backup-ca','sftp-host-key','sftp-tls','sftp-ca']
 if not custom and kind not in credentials.FIELDS:raise Refused('Unsupported credential kind')
 selected=[r for r in refs if r['kind']==kind]
 if not selected:raise Refused('Credential kind is not referenced by this bundle')
 name=selected[0]['name'];namespaces=sorted({r['namespace'] for r in selected})
 with journal.locked():
  state=journal.read() or {'schemaVersion':1,'revision':0,'clusterUID':api.cluster_uid,'bundleSHA256':bundle['bundleSHA256'],'receipts':{},'intents':{}}
  if state['clusterUID']!=api.cluster_uid or state['bundleSHA256']!=bundle['bundleSHA256']:raise Refused('Credential journal target differs')
  existing={}
  for ns in namespaces:
   namespace=api.read(('v1','Namespace','',ns))
   receipt=bootstrap_state.get('receipts',{}).get('v1|Namespace||'+ns)
   if not namespace or not receipt or namespace['metadata']['uid']!=receipt['uid'] or namespace['metadata'].get('labels',{}).get(LABEL)!=c['installation']:raise Refused('Credential destination namespace is not owned')
   obj=api.read(('v1','Secret',ns,name));key=ns+'/'+name
   if obj:
    receipt=state['receipts'].get(key);intent=state['intents'].get(key)
    if receipt and (obj['metadata']['uid']!=receipt['uid'] or obj['metadata']['resourceVersion']!=receipt['resourceVersion']) or not receipt and (not intent or obj['metadata'].get('annotations',{}).get(OP)!=intent):raise Refused('Secret has no matching identity receipt; adoption/rotation is separate')
    existing[ns]=obj
  if existing:values=None
  elif values is None and not custom:values=(collect or credentials.collect)(kind)
  if custom:
   source=next(iter(existing.values())).get('data') if existing else None
   keys=set(selected[0]['keys'])
   if any(set(o.get('data',{}))!=keys or o['data']!=source or o['metadata'].get('labels',{}).get(LABEL)!=c['installation'] for o in existing.values()):raise Refused('Existing trust/TLS replicas differ')
   if source is None:
    if not values or set(values)!=keys:raise Refused('Exact TLS/CA input fields required')
    from deployment_common import command
    if kind=='backup-ca':
     certificate=next(iter(values.values())).encode()
     if hashlib.sha256(certificate).hexdigest()!=selected[0]['expectedSHA256']:raise Refused('CA bytes differ from selected trust hash')
     command(['openssl','x509','-noout'],input_data=certificate)
    elif kind=='sftp-ca':command(['openssl','x509','-noout'],input_data=values['ca.crt'].encode())
    elif kind=='sftp-host-key':
     key=values['ssh_host_ed25519_key']
     if len(key)>4096:raise Refused('An OpenSSH Ed25519 host private key is required')
     # ssh-keygen parses the key (any other format fails) and derives its public half.
     public=command(['ssh-keygen','-y','-f','/dev/stdin'],input_data=key.encode())
     if not public.startswith(b'ssh-ed25519 '):raise Refused('The SFTP host key must be Ed25519')
    else:
     cert=command(['openssl','x509','-noout','-pubkey'],input_data=values['tls.crt'].encode())
     public=command(['openssl','pkey','-pubout'],input_data=values['tls.key'].encode())
     if cert.strip()!=public.strip():raise Refused('TLS certificate/key differ')
    source={k:base64.b64encode(v.encode()).decode() for k,v in values.items()}
   payloads=[{'apiVersion':'v1','kind':'Secret','metadata':{'name':name,'namespace':ns,'labels':{LABEL:c['installation']}},'type':'kubernetes.io/tls' if kind in ['tls','sftp-tls'] else 'Opaque','data':source} for ns in namespaces if ns not in existing]
   prepared=credentials.SecretPlan([],payloads)
  else:prepared=credentials.prepare(c,kind,existing=existing,values=values)
  for payload in prepared.payloads_for_secure_transport():
   key=payload['metadata']['namespace']+'/'+name;operation=state['intents'].setdefault(key,__import__('uuid').uuid4().hex);journal.save(state,state['revision'])
   payload['metadata']['annotations']={OP:operation};api.write(payload,dry_run=True);obj=api.write(payload);existing[payload['metadata']['namespace']]=obj
  for ns,obj in existing.items():state['receipts'][ns+'/'+name]={'uid':obj['metadata']['uid'],'resourceVersion':obj['metadata']['resourceVersion'],'installation':c['installation'],'keys':sorted(obj.get('data',{}))}
  journal.save(state,state['revision']);return {'createdOrPreserved':len(existing),'values':'REDACTED','kind':kind}
