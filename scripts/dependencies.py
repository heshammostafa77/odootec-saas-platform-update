#!/usr/bin/env python3
"""Verify cached release bytes and render dependency charts locally. Never installs."""
import argparse,copy,hashlib,importlib.util,json,os,re,subprocess,sys,tempfile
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

def validate(cache):
 import yaml
 # Kubernetes YAML accepts '=' as a literal; PyYAML's YAML 1.1 value tag does not.
 class Loader(yaml.SafeLoader):pass
 Loader.yaml_implicit_resolvers={k:[x for x in v if x[0]!='tag:yaml.org,2002:value'] for k,v in Loader.yaml_implicit_resolvers.items()}
 d=verify(cache);cache=Path(cache);docs=[];env={**os.environ,'KUBECONFIG':str(cache/'no-kubeconfig')}
 for a in d['artifacts']:
  path=cache/a['filename']
  if a['kind']=='helm':
   with tempfile.TemporaryDirectory() as t:
    values=Path(t)/'values.json';values.write_text(json.dumps(a.get('values',{})))
    subprocess.run(['helm','lint',str(path),'-f',str(values),'--kube-version',d['target']['schemaVersion']],check=True,env=env,stdout=subprocess.DEVNULL)
    r=subprocess.run(['helm','template',a['id'],str(path),'-f',str(values),'--kube-version',d['target']['schemaVersion'],'--include-crds'],check=True,env=env,capture_output=True,text=True)
    docs.extend(x for x in yaml.load_all(r.stdout,Loader=Loader) if x)
  elif a['kind']=='manifest':docs.extend(x for x in yaml.load_all(path.read_text(),Loader=Loader) if x)
 crds=[x for x in docs if x['kind']=='CustomResourceDefinition']
 spec=importlib.util.spec_from_file_location('bootstrap_dependency_check',ROOT/'scripts/bootstrap.py');boot=importlib.util.module_from_spec(spec);spec.loader.exec_module(boot)
 config=json.loads((ROOT/'examples/digitalocean.config.json').read_text());bootstrap=boot.objects(config)
 api=json.loads((cache/'kubernetes-openapi.json').read_text())
 count=validate_documents(docs+bootstrap,crds,api)
 return {'validated':count,'crds':len(crds),'artifactSetSHA256':sha((ROOT/'dependencies/artifacts.lock.json').read_bytes()),'serverSideValidated':False,'accountCatalogVerified':False,'installed':False}

def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('command',choices=['verify','validate']);p.add_argument('--cache',required=True);a=p.parse_args()
 try:print(json.dumps(validate(a.cache) if a.command=='validate' else {'verified':len(verify(a.cache)['artifacts']),'installed':False},indent=2));return 0
 except (ValueError,OSError,subprocess.CalledProcessError) as e:print('Dependency validation failed: '+str(e),file=sys.stderr);return 2
if __name__=='__main__':raise SystemExit(main())
