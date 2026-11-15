#!/usr/bin/env python3
"""Generate offline Pod resource contracts using pinned CNPG/Barman release code.
No operator process, API server, database or network service is started. Go may
fetch checksum-verified modules; the lifecycle hook receives only a fake reader.
"""
import argparse,copy,hashlib,importlib.util,json,os,shutil,subprocess,tarfile,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def sha(x):return hashlib.sha256(x).hexdigest()
def module(name):
 s=importlib.util.spec_from_file_location(name,ROOT/'scripts'/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m

def apply_patch(document,patch):
 result=copy.deepcopy(document)
 for op in patch:
  if op['op'] not in ['add','replace','remove'] or not op['path'].startswith('/'):raise ValueError('Unsupported generated patch')
  keys=[k.replace('~1','/').replace('~0','~') for k in op['path'][1:].split('/')];parent=result
  for k in keys[:-1]:parent=parent[int(k)] if isinstance(parent,list) else parent[k]
  k=keys[-1]
  if isinstance(parent,list):
   i=len(parent) if k=='-' else int(k)
   if not 0<=i<=(len(parent) if op['op']=='add' else len(parent)-1):raise ValueError('Patch list boundary')
   if op['op']=='add':parent.insert(i,copy.deepcopy(op['value']))
   elif op['op']=='remove':parent.pop(i)
   else:parent[i]=copy.deepcopy(op['value'])
  elif op['op']=='remove':del parent[k]
  else:
   if op['op']=='replace' and k not in parent:raise ValueError('Patch target missing')
   parent[k]=copy.deepcopy(op['value'])
 return result

def budget(pod,resources):
 """Remove only the documented CNPG cluster-specific placement projection.
Capacity admission independently enforces three distinct database workers. Keep
all resource-bearing containers and Pod overhead; reject unknown placement.
"""
 spec=copy.deepcopy(pod['spec'])
 if sum(1 for v in spec.get('volumes',[]) if 'persistentVolumeClaim' in v)!=1:raise ValueError('Operator persistent volume contract changed')
 if any(spec.get(k) for k in ['nodeName','nodeSelector','topologySpreadConstraints','resourceClaims','schedulingGates','tolerations']):raise ValueError('Unreviewed Pod scheduling extension')
 if spec.get('schedulerName') not in [None,'','default-scheduler']:raise ValueError('Custom scheduler not supported')
 affinity=spec.get('affinity') or {}
 if set(affinity)-{'podAntiAffinity'}:raise ValueError('Unexpected operator affinity')
 anti=affinity.get('podAntiAffinity',{})
 if anti and (set(anti)!={'requiredDuringSchedulingIgnoredDuringExecution'} or len(anti['requiredDuringSchedulingIgnoredDuringExecution'])!=1 or anti['requiredDuringSchedulingIgnoredDuringExecution'][0]['topologyKey']!='kubernetes.io/hostname'):raise ValueError('Unexpected anti-affinity profile')
 main=next(c for c in spec['containers'] if c['name']=='postgres')
 if main['resources']!=resources:raise ValueError('Operator changed PostgreSQL resource profile')
 main['resources']=copy.deepcopy(resources) # restore input map order for legacy JSON fingerprints
 projected={'containers':spec['containers'],'initContainers':spec.get('initContainers',[])}
 for k in ['overhead','resources']:
  if k in spec:projected[k]=spec[k]
 for c in projected['containers']+projected['initContainers']:
  if set(c.get('resources',{}).get('requests',{}))!={'cpu','memory','ephemeral-storage'}:raise ValueError('Unbounded or extended generated container resource')
 return projected

def generate(cache,output):
 deps=module('dependencies');lock=deps.verify(cache);cache=Path(cache).resolve();output=Path(output)
 if output.exists():raise ValueError('Use a new output directory')
 go=shutil.which('go')
 if not go or subprocess.check_output([go,'version'],text=True).split()[2]!='go1.27.1':raise ValueError('Reviewed Go 1.27.1 is required')
 images=module('dependency_images');image=lambda ref:images.pin(ref,lock)
 provenance={a['id']:a['sha256'] for a in lock['artifacts'] if a['kind']=='source'}
 harnesses={p.name:sha(p.read_bytes()) for p in (ROOT/'dependencies/generators').glob('*.go')}
 boot=module('bootstrap');config=json.loads((ROOT/'examples/digitalocean.config.json').read_text());objects=boot.objects(config)
 cluster=next(x for x in objects if x['kind']=='Cluster');store=next(x for x in objects if x['kind']=='ObjectStore')
 reports={}
 with tempfile.TemporaryDirectory(prefix='odoo-operator-contract-') as temp:
  temp=Path(temp)
  for filename in ['cnpg-source.tgz','barman-source.tgz']:
   with tarfile.open(cache/filename) as archive:
    total=0
    for member in archive.getmembers():
     path=Path(member.name);total+=member.size
     # Two locked upstream e2e directory links are irrelevant to these Go packages.
     if member.issym() and (member.name,member.linkname) in [('plugin-barman-cloud-0.15.1/test/e2e/kustomize/config','../../../config/'),('plugin-barman-cloud-0.15.1/test/e2e/kustomize/kubernetes','../../../kubernetes/')]:continue
     if path.is_absolute() or '..' in path.parts or not (member.isfile() or member.isdir()) or total>128*1024*1024:raise ValueError('Unsafe source archive')
     target=temp/path
     if member.isdir():target.mkdir(parents=True,exist_ok=True)
     else:
      target.parent.mkdir(parents=True,exist_ok=True)
      with target.open('xb') as output_file:shutil.copyfileobj(archive.extractfile(member),output_file)
  cnpg=temp/'cloudnative-pg-1.30.1';plugin=temp/'plugin-barman-cloud-0.15.1'
  shutil.copy(ROOT/'dependencies/generators/cnpg_contract_test.go',cnpg/'pkg/specs/installer_contract_test.go')
  shutil.copy(ROOT/'dependencies/generators/barman_contract_test.go',plugin/'internal/cnpgi/operator/installer_contract_test.go')
  env={k:v for k,v in os.environ.items() if k in ['PATH','HOME','USERPROFILE','SYSTEMROOT','WINDIR','GOCACHE','GOMODCACHE','TEMP','TMP','SSL_CERT_FILE']}
  env.update({'GOFLAGS':'-mod=readonly','GOTOOLCHAIN':'local','KUBECONFIG':str(temp/'no-cluster'),
   'CONTRACT_CLUSTER':str(temp/'cluster.json'),'CONTRACT_STORE':str(temp/'store.json'),'CONTRACT_BASE_POD':str(temp/'pod.json'),'CONTRACT_PLUGIN_PATCH':str(temp/'patch.json'),
   'CONTRACT_OPERATOR_IMAGE':image('ghcr.io/cloudnative-pg/cloudnative-pg:1.30.1'),'CONTRACT_PLUGIN_IMAGE':image('ghcr.io/cloudnative-pg/plugin-barman-cloud:v0.15.1')})
  for name,resources in [('production',{'requests':{'cpu':'500m','memory':'1Gi','ephemeral-storage':'256Mi'},'limits':{'cpu':'2','memory':'2Gi','ephemeral-storage':'1Gi'}}),('staging',{'requests':{'cpu':'100m','memory':'256Mi','ephemeral-storage':'256Mi'},'limits':{'cpu':'1','memory':'1Gi','ephemeral-storage':'1Gi'}})]:
   cluster['spec']['resources']=resources;cluster['spec']['imageName']=image('ghcr.io/cloudnative-pg/postgresql:18.6-system-trixie')
   (temp/'cluster.json').write_text(json.dumps(cluster));(temp/'store.json').write_text(json.dumps(store))
   for cwd,pattern,package in [(cnpg,'TestInstallerPodContract','./pkg/specs'),(plugin,'TestInstallerPluginContract','./internal/cnpgi/operator')]:
    subprocess.run([go,'test','-run','^'+pattern+'$','-count=1',package],cwd=cwd,env=env,check=True,timeout=600)
   pod=apply_patch(json.loads((temp/'pod.json').read_text()),json.loads((temp/'patch.json').read_text()))
   projection=budget(pod,resources)
   source={'archives':provenance,'harnesses':harnesses,'cluster':copy.deepcopy(cluster),'store':copy.deepcopy(store)}
   reports[name]={'operatorImage':env['CONTRACT_OPERATOR_IMAGE'],'pluginImage':env['CONTRACT_PLUGIN_IMAGE'],'persistentVolumeCount':1,
    'sourceSHA256':sha(json.dumps(source,sort_keys=True).encode()),'profileHash':sha(json.dumps(resources,separators=(',',':')).encode()),
    'podSpec':projection,'generatedPod':pod,'provenance':source,
    'scope':'offline release functions with fake ObjectStore; conservative Barman-enabled budget; not a real admission/defaulting/fencing test'}
 output.mkdir(parents=True)
 for name,data in reports.items():(output/(name+'.json')).write_text(json.dumps(data,indent=2)+'\n')
 return {'generatedProfiles':list(reports),'realClusterValidated':False}

def verify_saved():
 d=module('dependencies').lock();archives={a['id']:a['sha256'] for a in d['artifacts'] if a['kind']=='source'}
 harnesses={p.name:sha(p.read_bytes()) for p in (ROOT/'dependencies/generators').glob('*.go')}
 for name in ['production','staging']:
  c=json.loads((ROOT/'dependencies/operator-contracts'/(name+'.json')).read_text());source=c['provenance']
  if source['archives']!=archives or source['harnesses']!=harnesses or c['sourceSHA256']!=sha(json.dumps(source,sort_keys=True).encode()):raise ValueError('Operator contract provenance changed; regenerate from locked sources')
  if budget(c['generatedPod'],source['cluster']['spec']['resources'])!=c['podSpec']:raise ValueError('Operator budget differs from generated Pod')
 return True

def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--cache',required=True);p.add_argument('--output',required=True);a=p.parse_args();print(json.dumps(generate(a.cache,a.output)))
if __name__=='__main__':main()
