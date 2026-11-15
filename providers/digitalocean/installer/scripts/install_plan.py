#!/usr/bin/env python3
"""Dependency-ordered offline bootstrap resources and readiness intents. No apply."""
import argparse,copy,hashlib,importlib.util,ipaddress,json,re,sys
from pathlib import Path
from urllib.parse import urlsplit
ROOT=Path(__file__).resolve().parents[1]
LABEL='odoo-platform.io/installation'
def module(name):
 s=importlib.util.spec_from_file_location('install_'+name,ROOT/'scripts'/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
def digest(x):return hashlib.sha256(json.dumps(x,sort_keys=True,separators=(',',':')).encode()).hexdigest()
def validate(c,p):
 module('platform').validate(c)
 if len(c['installation'])>32:raise ValueError('Installation name must leave suffix space (max 32)')
 if set(p)!={'schemaVersion','tls','network','backupTrust'} or p['schemaVersion']!=1:raise ValueError('Unknown installer policy fields')
 tls=p['tls'];net=p['network'];trust=p['backupTrust']
 if set(tls)!={'mode','secretName','issuerName','acmeDirectory','dnsZone'} or set(net)!={'dnsNamespace','dnsSelector','httpsCIDRs','apiServerCIDRs','webhookSourceCIDRs','reviewedForLive'} or set(trust)!={'mode','caSecret','caKey','caSHA256'}:raise ValueError('Policy accepts explicit references, not inline credentials')
 for name in [tls['secretName'],tls['issuerName'],net['dnsNamespace']]:
  if not isinstance(name,str) or not re.fullmatch('[a-z0-9][a-z0-9.-]{0,61}[a-z0-9]',name):raise ValueError('Invalid policy object reference')
 module('platform').dns_name(tls['dnsZone'])
 if c['baseDomain']!=tls['dnsZone'] and not c['baseDomain'].endswith('.'+tls['dnsZone']):raise ValueError('Domain is outside selected DNS zone')
 if tls['mode'] not in ['existingSecret','acmeCloudflare'] or tls['mode']=='acmeCloudflare' and c['dns']['mode']!='cloudflare':raise ValueError('Wildcard automation requires an explicit DNS-01 provider; manual mode uses an existing TLS Secret')
 for endpoint in [tls['acmeDirectory'],c['backup']['endpoint']]:
  u=urlsplit(endpoint)
  if u.scheme!='https' or not u.hostname or u.username or u.password or u.query or u.fragment or u.port:raise ValueError('HTTPS endpoint must not contain credentials, query or custom port')
 if urlsplit(c['backup']['endpoint']).path not in ['', '/']:raise ValueError('Backup endpoint must be an HTTPS origin')
 if not isinstance(net['dnsSelector'],dict) or not net['dnsSelector'] or any(not isinstance(k,str) or not isinstance(v,str) or not v for k,v in net['dnsSelector'].items()):raise ValueError('Explicit DNS Pod selector required')
 for name in ['httpsCIDRs','apiServerCIDRs','webhookSourceCIDRs']:
  if not isinstance(net[name],list) or not net[name]:raise ValueError('Explicit reviewed egress/control-plane CIDRs required')
  for item in net[name]:
   n=ipaddress.ip_network(item,strict=True)
   if n.prefixlen<(24 if n.version==4 else 64) or n.network_address.is_loopback or n.network_address.is_link_local or n.is_multicast:raise ValueError('Broad, metadata or local endpoint CIDRs refused')
 if type(net['reviewedForLive']) is not bool:raise ValueError('Explicit network review status required')
 if trust['mode']=='system':
  if any(trust[k] is not None for k in ['caSecret','caKey','caSHA256']):raise ValueError('System trust must not contain custom CA fields')
 elif trust['mode']=='secretCA':
  if not re.fullmatch('[a-z0-9][a-z0-9.-]{0,61}[a-z0-9]',trust['caSecret'] or '') or not re.fullmatch('[A-Za-z0-9._-]{1,63}',trust['caKey'] or '') or not re.fullmatch('[a-f0-9]{64}',trust['caSHA256'] or ''):raise ValueError('Custom CA needs exact Secret/key and expected SHA256')
 else:raise ValueError('Unknown endpoint trust mode')
 return c,p

def stamp(o,c,component):
 o=copy.deepcopy(o);o.setdefault('metadata',{}).setdefault('labels',{}).update({LABEL:c['installation'],'odoo-platform.io/component':component})
 spec=o.get('spec',{});template=spec.get('jobTemplate',{}).get('spec',{}).get('template') if o['kind']=='CronJob' else spec.get('template')
 if isinstance(template,dict):template.setdefault('metadata',{}).setdefault('labels',{}).update({LABEL:c['installation'],'odoo-platform.io/component':component})
 return o

def network(c,p):
 items=[];net=p['network'];platform=c['platformNamespace'];projects=c['projectsNamespace']
 def add(ns,name,pod,**rules):
  items.append({'apiVersion':'networking.k8s.io/v1','kind':'NetworkPolicy','metadata':{'name':c['installation']+'-'+name,'namespace':ns},'spec':{'podSelector':{'matchLabels':pod},**rules}})
 dns={'namespaceSelector':{'matchLabels':{'kubernetes.io/metadata.name':net['dnsNamespace']}},'podSelector':{'matchLabels':net['dnsSelector']}}
 for ns in [platform,projects]:
  add(ns,'default-deny',{LABEL:c['installation']},policyTypes=['Ingress','Egress'])
  add(ns,'dns',{LABEL:c['installation']},policyTypes=['Egress'],egress=[{'to':[dns],'ports':[{'protocol':proto,'port':53} for proto in ['UDP','TCP']]}])
  add(ns,'https-egress',{LABEL:c['installation']},policyTypes=['Egress'],egress=[{'to':[{'ipBlock':{'cidr':x}} for x in net['httpsCIDRs']],'ports':[{'protocol':'TCP','port':443}]}])
 gateway_peer={'namespaceSelector':{'matchLabels':{'kubernetes.io/metadata.name':platform}},'podSelector':{'matchLabels':{'gateway.envoyproxy.io/owning-gateway-name':c['installation']+'-gateway'}}}
 for target in [platform,projects]:add(target,'gateway-backends',{LABEL:c['installation']},policyTypes=['Ingress'],ingress=[{'from':[gateway_peer],'ports':[{'port':8080,'protocol':'TCP'}]}])
 # Controllers/portal may talk to the selected API, not arbitrary Internet or metadata.
 add(platform,'api-egress',{LABEL:c['installation']},policyTypes=['Egress'],egress=[{'to':[{'ipBlock':{'cidr':x}} for x in net['apiServerCIDRs']],'ports':[{'protocol':'TCP','port':443}]}])
 peers={'namespaceSelector':{'matchLabels':{'kubernetes.io/metadata.name':platform}},'podSelector':{'matchLabels':{LABEL:c['installation']}}}
 # Platform-local webhooks/controller TLS/monitoring and portal backend only.
 add(platform,'internal-platform',{LABEL:c['installation']},policyTypes=['Ingress','Egress'],ingress=[{'from':[peers],'ports':[{'port':port,'protocol':'TCP'} for port in [443,8080,9090,9091,9187,9443,10250]]}],egress=[{'to':[peers],'ports':[{'port':port,'protocol':'TCP'} for port in [443,8080,9090,9091,9187,9443,10250]]}])
 add(platform,'webhook-ingress',{LABEL:c['installation']},policyTypes=['Ingress'],ingress=[{'from':[{'ipBlock':{'cidr':x}} for x in net['webhookSourceCIDRs']],'ports':[{'port':port,'protocol':'TCP'} for port in [443,9443,10250]]}])
 db={'podSelector':{'matchLabels':{'cnpg.io/cluster':'platform-db'}}}
 portal={'podSelector':{'matchLabels':{LABEL:c['installation'],'odoo-platform.io/component':'portal'}}}
 add(platform,'platform-db',{'cnpg.io/cluster':'platform-db'},policyTypes=['Ingress','Egress'],ingress=[{'from':[db,portal],'ports':[{'port':5432,'protocol':'TCP'}]}],egress=[{'to':[db],'ports':[{'port':5432,'protocol':'TCP'}]}])
 add(platform,'portal-db',{LABEL:c['installation'],'odoo-platform.io/component':'portal'},policyTypes=['Egress'],egress=[{'to':[db],'ports':[{'port':5432,'protocol':'TCP'}]}])
 return [stamp(x,c,'network') for x in items]

def plan(c,p,dependencies=None,portal=None):
 validate(c,p);boot=module('bootstrap');base=boot.objects(c);install=c['installation'];ns=c['platformNamespace'];steps=[]
 def add(id,needs,objects=None,references=None,ready=None):steps.append({'id':id,'dependsOn':needs,'objects':objects or [],'secretReferences':references or [],'ready':ready or {'type':'observed-generation'},'timeoutSeconds':600})
 add('namespaces',[],[stamp(x,c,'namespace') for x in base if x['kind']=='Namespace'])
 crds={};groups={k:[] for k in ['cert-manager','monitoring','cloudnative-pg','barman-cloud','envoy-gateway','gateway-api']}
 for o in dependencies or []:
  if o['kind']=='Secret':raise ValueError('Dependency render contains a Secret; secure credential transport review required')
  if o['kind']=='CustomResourceDefinition':
   name=o['metadata']['name']
   if name in crds and digest(crds[name]['spec'])!=digest(o['spec']):raise ValueError('Conflicting dependency CRDs')
   crds[name]=stamp(o,c,'crd');continue
  component=o.get('metadata',{}).get('labels',{}).get('odoo-platform.io/component')
  if component not in groups:raise ValueError('Dependency resource has no reviewed component grouping')
  groups[component].append(stamp(o,c,component))
 add('state',['namespaces'],[stamp(x,c,'state') for x in base if x['kind']=='ConfigMap']);steps[-1]['initialOnly']=True
 add('crds',['namespaces'],list(crds.values())+groups['gateway-api'],ready={'type':'crds-established'})
 add('network',['namespaces'],network(c,p))
 add('cert-manager',['crds','network'],groups['cert-manager'],ready={'type':'controllers-and-webhooks-ready'})
 for name in ['monitoring','cloudnative-pg','envoy-gateway']:
  add(name,['cert-manager'],groups[name],ready={'type':'controllers-ready'})
 add('barman-cloud',['cloudnative-pg','cert-manager'],groups['barman-cloud'],ready={'type':'plugin-registration-ready'})
 credentials=module('credentials');refs=[]
 for kind in credentials.FIELDS:
  if kind=='dns' and c['dns']['mode']!='cloudflare':continue
  for n in credentials.REPLICAS[kind]:refs.append({'kind':kind,'name':credentials.reference(c,kind),'namespace':c[n],'keys':sorted(credentials.FIELDS[kind])})
 if p['backupTrust']['mode']=='secretCA':refs.append({'kind':'backup-ca','name':p['backupTrust']['caSecret'],'namespace':ns,'keys':[p['backupTrust']['caKey']],'expectedSHA256':p['backupTrust']['caSHA256']})
 add('secrets',['namespaces'],references=refs,ready={'type':'owned-secret-references-ready'})
 tls=[]
 if p['tls']['mode']=='acmeCloudflare':
  issuer={'apiVersion':'cert-manager.io/v1','kind':'Issuer','metadata':{'name':p['tls']['issuerName'],'namespace':ns},'spec':{'acme':{'server':p['tls']['acmeDirectory'],'email':c['email'],'privateKeySecretRef':{'name':install+'-acme-account'},'solvers':[{'selector':{'dnsZones':[p['tls']['dnsZone']]},'dns01':{'cloudflare':{'apiTokenSecretRef':{'name':c['dns']['existingSecret'],'key':'api-token'}}}}]}}}
  certificate={'apiVersion':'cert-manager.io/v1','kind':'Certificate','metadata':{'name':install+'-wildcard','namespace':ns},'spec':{'secretName':p['tls']['secretName'],'dnsNames':[c['baseDomain'],'*.'+c['baseDomain']],'issuerRef':{'name':p['tls']['issuerName'],'kind':'Issuer'}}}
  tls=[stamp(issuer,c,'tls'),stamp(certificate,c,'tls')]
 add('tls',['cert-manager','secrets','network'],tls,ready={'type':'tls-secret-san-and-expiry','namespace':ns,'name':p['tls']['secretName'],'hosts':['portal.'+c['baseDomain'],'probe.'+c['baseDomain']]})
 gateway=[stamp(x,c,'gateway') for x in base if x['kind'] in ['GatewayClass','Gateway']]
 for obj in gateway:
  if obj['kind']=='Gateway':obj['spec']['listeners'][1]['tls']['certificateRefs'][0]['name']=p['tls']['secretName']
 add('gateway',['envoy-gateway','tls'],gateway,ready={'type':'gateway-programmed-loadbalancer'})
 add('dns',['gateway'],ready={'type':'wildcard-and-portal-dns-match-gateway','mode':c['dns']['mode'],'zone':p['tls']['dnsZone'],'hosts':['portal.'+c['baseDomain'],'*.'+c['baseDomain']],'targetFromStep':'gateway'})
 database=[stamp(x,c,'database') for x in base if x['kind'] in ['Cluster','ObjectStore']]
 for obj in database:
  if obj['kind']=='Cluster':obj['spec'].setdefault('inheritedMetadata',{})['labels']={LABEL:install,'odoo-platform.io/component':'database'}
  if obj['kind']=='ObjectStore' and p['backupTrust']['mode']=='secretCA':obj['spec']['configuration']['endpointCA']={'name':p['backupTrust']['caSecret'],'key':p['backupTrust']['caKey']}
 add('database',['barman-cloud','secrets','network'],database,ready={'type':'cnpg-ready-and-three-distinct-workers'})
 add('backup-schedule',['database'],[stamp(x,c,'backup') for x in base if x['kind']=='ScheduledBackup'])
 add('portal',['database','dns','secrets','state'],[stamp(x,c,'portal') for x in portal or []],ready={'type':'portal-https-and-target-identity','host':'portal.'+c['baseDomain']})
 blockers=['Cloud creation/live deployment disabled','Real CSI, network, DNS/TLS, S3/restore and failover acceptance required','Independent Odoo images and published snapshot worker still need destination pull verification']
 if dependencies is None or portal is None:blockers.append('Full artifact/portal resource render not attached')
 if p['network']['reviewedForLive'] is not True:blockers.append('Example egress/control-plane CIDRs are not reviewed for a live target')
 return {'schemaVersion':1,'context':c['context'],'installation':install,'configSHA256':digest(c),'policySHA256':digest(p),'artifactSHA256':digest(module('dependencies').lock()),'steps':steps,'applyEnabled':False,'providerAcceptance':False,'blockers':blockers}

def render(c,p,cache,output):
 import yaml
 import subprocess,tempfile,os
 out=Path(output)
 if out.exists():raise ValueError('Output exists; compare a fresh render')
 deps=module('dependencies');docs,_=deps.render_documents(cache,c['platformNamespace'],c['installation'])
 # Associate each resource with the Helm release's app labels / known release name.
 for doc in docs:
  labels=doc.setdefault('metadata',{}).setdefault('labels',{})
  release=labels.get('app.kubernetes.io/instance','')
  candidates=[a['id'] for a in deps.lock()['artifacts'] if a['kind']=='helm' and (release==c['installation']+'-'+a['id'] or a['id'] in release)]
  if doc['kind']!='CustomResourceDefinition' and 'odoo-platform.io/component' not in labels:
   if not candidates:raise ValueError('Cannot prove dependency component provenance')
   labels['odoo-platform.io/component']=max(candidates,key=len)
 with tempfile.TemporaryDirectory() as t:
  boot=module('bootstrap');boot.render(c,Path(t)/'portal')
  r=subprocess.run(['helm','template',c['installation'],str(Path(t)/'portal/chart'),'-n',c['platformNamespace'],'-f',str(Path(t)/'portal/portal.bootstrap.values.json')],capture_output=True,text=True,check=True,env={**os.environ,'KUBECONFIG':str(Path(t)/'no-cluster')})
  portal=[x for x in yaml.safe_load_all(r.stdout) if x]
 result=plan(c,p,docs,portal);out.mkdir(parents=True);(out/'install-plan.json').write_text(json.dumps(result,indent=2)+'\n')
 return {'rendered':True,'applyEnabled':False,'steps':len(result['steps']),'planSHA256':digest(result)}
if __name__=='__main__':
 q=argparse.ArgumentParser(description=__doc__);q.add_argument('--config',required=True);q.add_argument('--policy',required=True);q.add_argument('--cache',required=True);q.add_argument('--output',required=True);a=q.parse_args()
 try:print(json.dumps(render(json.loads(Path(a.config).read_text()),json.loads(Path(a.policy).read_text()),a.cache,a.output),indent=2))
 except (ValueError,OSError):q.exit(2,'Offline render refused; inspect configuration/artifact compatibility. No deployment occurred.\n')
