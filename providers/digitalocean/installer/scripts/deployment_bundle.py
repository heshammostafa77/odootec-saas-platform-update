"""Local immutable deployment bundle generation. No live services are contacted."""
import copy,json,re,subprocess,tempfile
from pathlib import Path
from deployment_common import ROOT,Refused,digest,file_digest,load,private_write

def validate_policy(p,c):
 if set(p)!={'schemaVersion','accountID','portalImage','stateBackend','mode','reviewedCosts','independentImagesVerified','reviewedPortalPermissions'} or p['schemaVersion']!=1 or p['mode']!='pilot' or not isinstance(p['accountID'],str) or not re.fullmatch('[A-Za-z0-9-]{8,100}',p['accountID']) or type(p['reviewedCosts']) is not bool or type(p['independentImagesVerified']) is not bool or type(p['reviewedPortalPermissions']) is not bool:raise Refused('Explicit non-secret pilot deployment policy required')
 if not re.fullmatch(re.escape(c['registry']['destination'])+r'/[a-z0-9/-]+@sha256:[a-f0-9]{64}',p['portalImage']):raise Refused('Portal image must be pinned in the selected private registry')
 load('live_terraform').backend(p['stateBackend'])

def execution_sources():
 paths=[*ROOT.glob('scripts/live_*.py'),*ROOT.glob('scripts/deployment*.py'),ROOT/'scripts/deploy.py',ROOT/'scripts/pilot_activation.py',ROOT/'scripts/credentials.py',ROOT/'scripts/install_engine.py',ROOT/'scripts/install_plan.py',ROOT/'scripts/cloud_overlay.py',*ROOT.glob('runtime/*.mjs'),*[p for p in (ROOT/'overlays').rglob('*') if p.is_file() and p.suffix in ['.py','.mjs','.json']]]
 paths.extend([ROOT/'scripts/react_ui.py',*[p for p in (ROOT/'overlays/react-ui').rglob('*') if p.is_file()]])
 return {str(p.relative_to(ROOT)):file_digest(p) for p in sorted(set(paths))}

def prepare(infra,c,installer,portal,policy,cache,output):
 load('infrastructure').validate(infra);validate_policy(policy,c)
 if not infra['kubernetesVersion'].startswith('1.36.') or infra['registry']['name']!=c['registry']['destination'].split('/')[-1] or infra['spaces']['name']!=c['backup']['bucket'] or infra['spaces']['region']!=c['backup']['region']:raise Refused('Infrastructure and platform release/registry/backup selections differ')
 out=Path(output)
 if out.exists():raise Refused('Bundle output exists; create a separate reviewed version')
 descriptor=load('portal_config').compile_config(c,installer,portal)
 with tempfile.TemporaryDirectory() as t:
  path=Path(t);load('install_plan').render(c,installer,cache,path/'render');plan=json.loads((path/'render/install-plan.json').read_text())
 # Explicitly scope Helm objects whose metadata relies on the release namespace.
 scoped=load('live_bootstrap').CLUSTER_SCOPED
 for step in plan['steps']:
  for obj in step['objects']:
   if obj['kind'] not in scoped:obj['metadata'].setdefault('namespace',c['platformNamespace'])
 # Never alter/adopt the provider's default StorageClass.
 storage={'apiVersion':'storage.k8s.io/v1','kind':'StorageClass','metadata':{'name':c['storageClass'],'labels':{'odoo-platform.io/installation':c['installation']}},'provisioner':'dobs.csi.digitalocean.com','allowVolumeExpansion':True,'reclaimPolicy':'Delete','volumeBindingMode':'WaitForFirstConsumer'}
 if c['storageClass'] in ['do-block-storage','do-block-storage-retain']:raise Refused('Choose a dedicated installation-owned WFFC CSI class instead of a provider default')
 plan['steps'].insert(1,{'id':'storage-class','dependsOn':['namespaces'],'objects':[storage],'secretReferences':[],'ready':{'type':'observed-generation'},'timeoutSeconds':120})
 for step in plan['steps']:
  if step['id']=='database':step['dependsOn'].append('storage-class')
 # DNS readiness must be resumable in a fresh process, without cached Gateway state.
 for step in plan['steps']:
  if step['id']=='dns':step['ready']['gateway']={'apiVersion':'gateway.networking.k8s.io/v1','kind':'Gateway','metadata':{'namespace':c['platformNamespace'],'name':c['installation']+'-gateway'}}
 # Explicit public trust and existing TLS inputs are replicated only as references.
 secrets=next(s for s in plan['steps'] if s['id']=='secrets')['secretReferences']
 if installer['backupTrust']['mode']=='secretCA':secrets.append({'kind':'backup-ca','name':installer['backupTrust']['caSecret'],'namespace':c['projectsNamespace'],'keys':[installer['backupTrust']['caKey']],'expectedSHA256':installer['backupTrust']['caSHA256']})
 if installer['tls']['mode']=='existingSecret':secrets.append({'kind':'tls','name':installer['tls']['secretName'],'namespace':c['platformNamespace'],'keys':['tls.crt','tls.key']})
 for step in plan['steps']:
  for o in step['objects']:
   if o['kind']=='Certificate':o['spec']['secretTemplate']={'labels':{'odoo-platform.io/installation':c['installation']}}
   if o['kind']=='Namespace' and o['metadata']['name']==c['projectsNamespace']:o['metadata']['labels']['pod-security.kubernetes.io/enforce']='baseline'
 # Bootstrap stays read-only until the separate runtime activation stage.
 for step in plan['steps']:
  if step['id']!='portal':continue
  for obj in step['objects']:
   if obj['kind']=='Deployment':
    pod=obj['spec']['template']['spec'];pod['imagePullSecrets']=[{'name':c['registry']['pullSecret']}];pod['containers'][0]['image']=policy['portalImage']
   if obj['kind']=='ConfigMap' and 'server.mjs' in obj.get('data',{}):
    old="if (req.url === '/healthz' && req.method === 'GET') return send(200, { ok: true });"
    new="""if (req.url === '/healthz' && req.method === 'GET') {
    try { const target=await kubernetes('/api/v1/namespaces/kube-system');
      return send(target.status===200?200:503,{ok:target.status===200,clusterUID:target.data?.metadata?.uid,installation:process.env.PORTAL_DEPLOYMENT,mode:'bootstrap'});
    } catch { return send(503,{ok:false}); }
  }"""
    if obj['data']['server.mjs'].count(old)!=1:raise Refused('Bootstrap health source anchor changed')
    obj['data']['server.mjs']=obj['data']['server.mjs'].replace(old,new)
 metadata={'schemaVersion':1,'infrastructure':infra,'config':c,'installerPolicy':installer,'portalPolicy':portal,'deploymentPolicy':policy,'descriptor':descriptor,'bootstrapPlan':plan,'executionSources':execution_sources(),'sourceRevision':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),'artifactsSHA256':file_digest(ROOT/'dependencies/artifacts.lock.json'),'resourcesCreated':False,'deployed':False}
 metadata['bundleSHA256']=digest(metadata);out.mkdir(parents=True)
 private_write(out/'deployment.json',metadata)
 return metadata

def read(directory):
 p=Path(directory)/'deployment.json'
 if p.is_symlink():raise Refused('Bundle symlink refused')
 value=json.loads(p.read_text());expected=value.pop('bundleSHA256',None)
 if value.get('executionSources')!=execution_sources() or digest(value)!=expected or value.get('resourcesCreated') is not False or value.get('deployed') is not False or value.get('artifactsSHA256')!=file_digest(ROOT/'dependencies/artifacts.lock.json'):raise Refused('Deployment bundle content/provenance changed')
 value['bundleSHA256']=expected;return value

def assert_live(value):
 p=value['deploymentPolicy'];network=value['installerPolicy']['network'];c=value['config']
 if not p['reviewedCosts'] or not p['independentImagesVerified'] or not network['reviewedForLive']:raise Refused('Costs, independent images and network must be reviewed before future execution')
 if c['baseDomain']=='cloud.odootec.com' or c['baseDomain'].endswith('.example.com') or c['github']['owner']=='your-account' or any(x in p['accountID'] for x in ['replace','your-']):raise Refused('Example or existing HMLAB operational identity refused')
 if any('@sha256:'+'0'*64 in x for x in [p['portalImage'],value['portalPolicy']['images']['nginx']]):raise Refused('Placeholder image digests cannot be deployed')
 from urllib.parse import urlsplit
 monitoring=urlsplit(value['descriptor']['config']['prometheusUrl'])
 services=[o for step in value['bootstrapPlan']['steps'] if step['id']=='monitoring' for o in step['objects'] if o['kind']=='Service']
 if not any(monitoring.hostname==o['metadata']['name']+'.'+c['platformNamespace']+'.svc' and any(x['port']==(monitoring.port or (443 if monitoring.scheme=='https' else 80)) for x in o['spec']['ports']) for o in services):raise Refused('Monitoring origin must name an actually rendered Prometheus service/port')
 if value['installerPolicy']['tls']['mode']=='acmeCloudflare' and 'staging' in value['installerPolicy']['tls']['acmeDirectory']:raise Refused('A publicly trusted certificate issuer is required for live pilot HTTPS')
 import ipaddress
 docs=[ipaddress.ip_network(x) for x in ['192.0.2.0/24','198.51.100.0/24','203.0.113.0/24','2001:db8::/32']]
 for group in ['httpsCIDRs','apiServerCIDRs','webhookSourceCIDRs']:
  if any(any(ipaddress.ip_network(x).version==d.version and ipaddress.ip_network(x).overlaps(d) for d in docs) for x in network[group]):raise Refused('Documentation/example network ranges cannot authorize deployment')
 return value
