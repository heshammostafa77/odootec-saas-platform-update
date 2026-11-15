#!/usr/bin/env python3
"""Audit the maintained source and selected-target workloads locally. Never deploys."""
import argparse,ast,importlib.util,json,os,subprocess,tempfile,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
if __name__=='__main__':sys.path=[x for x in sys.path if Path(x or '.').resolve()!=ROOT/'scripts']
def load(name):
 s=importlib.util.spec_from_file_location('parity_'+name,ROOT/'scripts'/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m

def audit_workers(chart):
 app=Path(chart)/'app';result={}
 for file in ['backup-worker.py','import-worker.py']:
  tree=ast.parse((app/file).read_text());calls=[n for n in ast.walk(tree) if isinstance(n,ast.Call)]
  names=[n.func.id for n in calls if isinstance(n.func,ast.Name)]
  if 'upload_verified' not in names or 'run_fenced' not in names:raise ValueError('Worker lost verified upload or primary guard')
  if file=='import-worker.py' and 'download_verified' not in names:raise ValueError('Import lost version-pinned download')
  for call in calls:
   if isinstance(call.func,ast.Attribute) and call.func.attr=='run' and isinstance(call.func.value,ast.Name) and call.func.value.id=='subprocess' and call.args and isinstance(call.args[0],ast.List):
    argv=call.args[0].elts
    if argv and isinstance(argv[0],ast.Constant) and argv[0].value in ['psql','pg_dump']:
     # The preserved validate-only dump runs against its isolated loopback sidecar.
     local_dump=file=='import-worker.py' and all(isinstance(x,ast.Constant) for x in argv) and [x.value for x in argv]==['pg_dump','--no-owner','--no-acl','--file=/work/normalized.sql']
     if not local_dump:raise ValueError('Unfenced live SQL subprocess')
  result[file]={'syntaxValid':True,'verifiedArchiveCalls':True,'primaryGuardPresent':True}
 return result

def audit(cache=None):
 p=load('portal_package');compiler=load('portal_config')
 inputs=[json.loads((ROOT/x).read_text()) for x in ['examples/digitalocean.config.json','examples/installer.policy.json','examples/portal.policy.json']]
 with tempfile.TemporaryDirectory(prefix='portal-parity-') as t:
  temp=Path(t);manifest=p.package(temp/'portal');chart=temp/'portal/chart';descriptor=compiler.compile_config(*inputs);(temp/'portal.json').write_text(json.dumps(descriptor))
  env={**os.environ,'KUBECONFIG':str(temp/'no-cluster')}
  result=subprocess.run(['node',str(ROOT/'scripts/portal_workload_preview.mjs'),str(chart),str(temp/'portal.json')],check=True,capture_output=True,text=True,env=env)
  workloads=json.loads(result.stdout);workers=audit_workers(chart)
  if len(workloads['results'])!=8:raise ValueError('All selected releases and both environment profiles must render')
  for r in workloads['results']:
   objects=r['objects'];db=next(o for o in objects if o['kind']=='Cluster');app=next(o for o in objects if o['kind']=='Deployment')
   if [x['name'] for x in app['spec']['template']['spec']['containers']]!=['odoo']:raise ValueError('Odoo sidecar escaped Envoy-only profile')
   routes=[o for o in objects if o['kind']=='HTTPRoute'];policies=[o for o in objects if o['kind']=='BackendTrafficPolicy'];extensions=[o for o in objects if o['kind']=='EnvoyExtensionPolicy']
   if len(routes)!=2 or len(policies)!=2 or len(extensions)!=1:raise ValueError('Incomplete direct routing policy set')
   if any(o['spec'].get('requestBuffer') for o in policies if o['metadata']['name'].endswith('-ws')):raise ValueError('WebSocket buffering is forbidden')
   if db['spec']['instances']!=(3 if r['kind']=='production' else 1):raise ValueError('Wrong HA profile')
   if any(o['kind'] in ['PersistentVolume','PersistentVolumeClaim','VolumeAttachment'] for o in objects):raise ValueError('Static/project scratch storage escaped the cloud path')
   if not any(x['name']=='odoo' and '@sha256:' in x['image'] for x in app['spec']['template']['spec']['containers']):raise ValueError('Destination release image was not selected')
  schema=None
  if cache:
   d=load('dependencies');documents,_=d.render_documents(cache);api=json.loads((Path(cache)/'kubernetes-openapi.json').read_text());crds=[o for o in documents if o['kind']=='CustomResourceDefinition']
   objects=[o for r in workloads['results'] for o in r['objects']]
   schema=d.validate_documents(objects,crds,api)
  p.verify(temp/'portal')
  return {'packageVersion':manifest['packageVersion'],'upstream':manifest['upstream'],'profiles':len(workloads['results']),'schemaValidatedObjects':schema,'workers':workers,'uiAssetsUnchanged':True,'productionTransportEnabled':False,'providerAcceptance':False,'liveActions':0}
if __name__=='__main__':
 q=argparse.ArgumentParser(description=__doc__);q.add_argument('--cache');a=q.parse_args();print(json.dumps(audit(a.cache),indent=2))
