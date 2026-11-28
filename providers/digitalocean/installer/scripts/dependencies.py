#!/usr/bin/env python3
"""Verify cached release bytes and render dependency charts locally. Never installs."""
import argparse,copy,hashlib,importlib.util,json,os,re,subprocess,sys,tempfile,urllib.request
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
# Avoid scripts/platform.py shadowing Python's stdlib platform for jsonschema.
if __name__=='__main__':sys.path=[x for x in sys.path if Path(x or '.').resolve()!=ROOT/'scripts']
def sha(data):return hashlib.sha256(data).hexdigest()
def lock():
 d=json.loads((ROOT/'dependencies/artifacts.lock.json').read_text())
 if d.get('schemaVersion')!=1 or d['target']['kubernetesMinor']!='1.36' or d['target']['accountCatalogVerified'] is not False:raise ValueError('Unreviewed dependency profile')
 ids=set()
 for a in d['artifacts']:
  if a['id'] in ids or Path(a['filename']).name!=a['filename'] or not re.fullmatch('[a-f0-9]{64}',a['sha256']):raise ValueError('Invalid artifact identity/hash')
  if not a['url'].startswith(('https://','oci://')):raise ValueError('Invalid artifact source')
  ids.add(a['id'])
 for image in d['images']:
  if not re.fullmatch('sha256:[a-f0-9]{64}',image['digest']):raise ValueError('Missing immutable image digest')
 return d

def verify(cache):
 d=lock();cache=Path(cache)
 for a in d['artifacts']:
  if sha((cache/a['filename']).read_bytes())!=a['sha256']:raise ValueError('Artifact checksum mismatch: '+a['id'])
 return d

def fetch(cache):
 cache=Path(cache);cache.mkdir(parents=True,exist_ok=True)
 for artifact in lock()['artifacts']:
  target=cache/artifact['filename']
  if not target.exists():
   with tempfile.TemporaryDirectory(prefix='dependency-download-') as t:
    temp=Path(t)
    if artifact['url'].startswith('oci://'):
     env={k:v for k,v in os.environ.items() if k in ['PATH','SYSTEMROOT','WINDIR','SSL_CERT_FILE']}
     env.update({'HOME':t,'USERPROFILE':t,'KUBECONFIG':str(temp/'no-cluster'),'HELM_REGISTRY_CONFIG':str(temp/'registry.json')})
     subprocess.run(['helm','pull',artifact['url'],'--version',artifact['version'],'--destination',t],env=env,check=True,capture_output=True)
     data=(temp/artifact['filename']).read_bytes()
    else:
     with urllib.request.urlopen(artifact['url'],timeout=120) as response:data=response.read(64*1024*1024+1)
    if len(data)>64*1024*1024 or sha(data)!=artifact['sha256']:raise ValueError('Download size/checksum mismatch: '+artifact['id'])
    with target.open('xb') as output:output.write(data)
 return {'verified':len(verify(cache)['artifacts']),'installed':False}

def normalize(schema):
 """OpenAPI extensions unsupported by jsonschema are not claimed validated."""
 if isinstance(schema,list):return [normalize(x) for x in schema]
 if not isinstance(schema,dict):return schema
 s={k:normalize(v) for k,v in schema.items()}
 if s.get('x-kubernetes-int-or-string') is True or s.get('format')=='int-or-string':s.pop('type',None);s['anyOf']=[{'type':'integer'},{'type':'string'}]
 if s.get('nullable') is True and isinstance(s.get('type'),str):s['type']=[s['type'],'null']
 return s

def omit_nulls(x):
 if isinstance(x,dict):return {k:omit_nulls(v) for k,v in x.items() if v is not None}
 if isinstance(x,list):return [omit_nulls(v) for v in x]
 return x

def validate_documents(documents,crds,openapi):
 from jsonschema import Draft4Validator
 schemas={}
 for c in crds:
  if c.get('kind')!='CustomResourceDefinition':continue
  for v in c['spec']['versions']:
   if v.get('served'):schemas[(c['spec']['group']+'/'+v['name'],c['spec']['names']['kind'])]=v['schema']['openAPIV3Schema']
 definitions=openapi['definitions'];builtin={}
 for name,s in definitions.items():
  for g in s.get('x-kubernetes-group-version-kind',[]):builtin[((g['group']+'/' if g['group'] else '')+g['version'],g['kind'])]=name
 checked=0
 for o in documents:
  if not o:continue
  key=(o.get('apiVersion'),o.get('kind'))
  if o.get('kind')=='List':checked+=validate_documents(o['items'],crds,openapi);continue
  if key in schemas:s=normalize(schemas[key])
  elif key in builtin:s={'$ref':'#/definitions/'+builtin[key],'definitions':normalize(definitions)}
  else:raise ValueError('No locked schema: '+str(key))
  errors=list(Draft4Validator(s).iter_errors(omit_nulls(o)))
  if errors:raise ValueError(str(key)+' schema error at '+'.'.join(map(str,errors[0].path))+': '+errors[0].message[:250])
  checked+=1
 return checked

def render_documents(cache,namespace="odoo-platform",installation="odoo-platform"):
 import yaml
 # Kubernetes YAML accepts '=' as a literal; PyYAML's YAML 1.1 value tag does not.
 class Loader(yaml.SafeLoader):pass
 Loader.yaml_implicit_resolvers={k:[x for x in v if x[0]!='tag:yaml.org,2002:value'] for k,v in Loader.yaml_implicit_resolvers.items()}
 d=verify(cache);cache=Path(cache);docs=[]
 # Helm gets no provider or registry tokens (security audit run 8).
 env={k:v for k,v in os.environ.items() if k in ['PATH','HOME','USERPROFILE','SYSTEMROOT','WINDIR','TEMP','TMP','TMPDIR','SSL_CERT_FILE']}
 env['KUBECONFIG']=str(cache/'no-kubeconfig')
 for a in d['artifacts']:
  path=cache/a['filename']
  if a['kind']=='helm':
   with tempfile.TemporaryDirectory() as t:
    values=Path(t)/'values.json';settings=copy.deepcopy(a.get('values',{}))
    if a['id']=='monitoring':
     settings.setdefault('grafana',{})['admin']={'existingSecret':installation+'-monitoring-admin','userKey':'admin-user','passwordKey':'admin-password'}
     settings.setdefault('prometheus',{}).setdefault('serviceAccount',{})['createTokenSecret']=False
     for part in ['kubeApiServer','kubelet','kubeControllerManager','coreDns','kubeDns','kubeEtcd','kubeScheduler','kubeProxy']:settings.setdefault(part,{}).setdefault('serviceMonitor',{})['authorization']=None
     for part in ['kubeApiServer','kubelet']:settings[part]['serviceMonitor']['bearerTokenFile']='/var/run/secrets/kubernetes.io/serviceaccount/token'
     for part in ['kubeControllerManager','kubeEtcd','kubeScheduler','kubeProxy']:settings[part]['enabled']=False
     spec=settings['prometheus'].setdefault('prometheusSpec',{})
     for selector in ['serviceMonitorSelector','podMonitorSelector','probeSelector','ruleSelector']:spec[selector]={'matchLabels':{'odoo-platform.io/installation':installation}}
     for selector in ['serviceMonitorNamespaceSelector','podMonitorNamespaceSelector','probeNamespaceSelector','ruleNamespaceSelector']:spec[selector]={'matchLabels':{'kubernetes.io/metadata.name':namespace}}
     spec['podMetadata']={'labels':{'odoo-platform.io/installation':installation,'odoo-platform.io/component':'monitoring'}}
     settings.setdefault('alertmanager',{}).setdefault('alertmanagerSpec',{}).update({'useExistingSecret':True,'configSecret':installation+'-alertmanager'})
    values.write_text(json.dumps(settings))
    subprocess.run(['helm','lint',str(path),'-f',str(values),'--kube-version',d['target']['schemaVersion']],check=True,env=env,capture_output=True)
    release=installation+'-'+a['id'];release=release if len(release)<=53 else release[:44]+'-'+sha(release.encode())[:8]
    r=subprocess.run(['helm','template',release,str(path),'-n',namespace,'-f',str(values),'--kube-version',d['target']['schemaVersion'],'--include-crds'],check=True,env=env,capture_output=True,text=True)
    rendered=[x for x in yaml.load_all(r.stdout,Loader=Loader) if x]
    for obj in rendered:
     obj.setdefault('metadata',{}).setdefault('labels',{})['odoo-platform.io/component']=a['id']
     if a['id']=='monitoring' and obj.get('kind')=='ServiceMonitor' and obj['metadata']['name'].endswith(('-apiserver','-kubelet')):
      for endpoint in obj['spec']['endpoints']:endpoint['bearerTokenFile']='/var/run/secrets/kubernetes.io/serviceaccount/token';endpoint.pop('authorization',None)
    docs.extend(rendered)
  elif a['kind']=='manifest':
   rendered=[x for x in yaml.load_all(path.read_text(),Loader=Loader) if x]
   for obj in rendered:obj.setdefault('metadata',{}).setdefault('labels',{})['odoo-platform.io/component']=a['id']
   docs.extend(rendered)
 spec=importlib.util.spec_from_file_location('dependency_images',ROOT/'scripts/dependency_images.py');images=importlib.util.module_from_spec(spec);spec.loader.exec_module(images)
 pinned,count=images.enforce(docs,d)
 return pinned,count

def validate(cache):
 d=verify(cache);cache=Path(cache);docs,pins=render_documents(cache)
 crds=[x for x in docs if x['kind']=='CustomResourceDefinition']
 spec=importlib.util.spec_from_file_location('bootstrap_dependency_check',ROOT/'scripts/bootstrap.py');boot=importlib.util.module_from_spec(spec);spec.loader.exec_module(boot)
 config=json.loads((ROOT/'examples/digitalocean.config.json').read_text());bootstrap=boot.objects(config)
 api=json.loads((cache/'kubernetes-openapi.json').read_text())
 count=validate_documents(docs+bootstrap,crds,api)
 return {'validated':count,'crds':len(crds),'digestEnforcedImages':pins,'artifactSetSHA256':sha((ROOT/'dependencies/artifacts.lock.json').read_bytes()),'serverSideValidated':False,'accountCatalogVerified':False,'installed':False}

def render(cache,output):
 out=Path(output)
 if out.exists():raise ValueError('Output exists; render into a new directory')
 docs,count=render_documents(cache);out.mkdir(parents=True)
 (out/'dependencies.resources.json').write_text(json.dumps({'apiVersion':'v1','kind':'List','items':docs},indent=2)+'\n')
 (out/'render-report.json').write_text(json.dumps({'installed':False,'digestEnforcedImages':count,'lockSHA256':sha((ROOT/'dependencies/artifacts.lock.json').read_bytes())},indent=2)+'\n')
 return {'rendered':True,'installed':False,'digestEnforcedImages':count}

def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('command',choices=['fetch','verify','validate','render']);p.add_argument('--cache',required=True);p.add_argument('--output');a=p.parse_args()
 try:print(json.dumps(fetch(a.cache) if a.command=='fetch' else render(a.cache,a.output) if a.command=='render' else validate(a.cache) if a.command=='validate' else {'verified':len(verify(a.cache)['artifacts']),'installed':False},indent=2));return 0
 except (ValueError,OSError,subprocess.CalledProcessError) as e:print('Dependency validation failed: '+str(e),file=sys.stderr);return 2
if __name__=='__main__':raise SystemExit(main())
