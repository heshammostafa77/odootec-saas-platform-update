#!/usr/bin/env python3
"""Read-only HMLAB audit of the eight authorized Envoy-only migrations. No secrets printed."""
import argparse,json,subprocess
from pathlib import Path
TARGETS={'hmlab-ee18-verify','hmlab-ee19-verify','hmlab-ee20-verify','hmlab-project-test','shada-custom-addons','hmlab-ee18-verify-stg-2227b1951efc','hmlab-ee20-verify-stg-ae045e64479e','hmlab-project-test-stg-62c6021d77cd'}
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--kubeconfig',required=True);p.add_argument('--state-dir',default='/var/lib/hmlab-operations/envoy-lifecycle');a=p.parse_args();base=['kubectl','--kubeconfig',a.kubeconfig];ns='hmlab-projects'
 def get(kind,name=None,namespace=ns):return json.loads(subprocess.check_output(base+(['-n',namespace] if namespace else [])+['get',kind]+([name] if name else [])+['-o','json'],text=True))
 def accepted(obj):
  statuses=obj.get('status',{});groups=statuses.get('ancestors',statuses.get('parents',[]));return bool(groups) and all(any(c['type']=='Accepted' and c['status']=='True' for c in g.get('conditions',[])) for g in groups)
 receipts={n:json.loads((Path(a.state_dir)/(n+'.completed.json')).read_text()) for n in TARGETS};backup_times=[]
 for n,s in receipts.items():
  assert s['phase']=='completed',n+' incomplete receipt'
  if s['stage'] is None:
   j=get('job',s['backupJob']);assert j['status'].get('succeeded')==1,n+' backup not complete';backup_times.append(j['metadata']['creationTimestamp'])
 assert len(backup_times)==5
 start=min(backup_times)
 records=get('configmap')['items'];modes={r.get('data',{}).get('name'):r.get('data',{}).get('proxyMode','nginx') for r in records if r['metadata'].get('labels',{}).get('hmlab.io/project-record')=='true'}
 for r in records:
  if r['metadata'].get('labels',{}).get('hmlab.io/project-record')=='true':
   for stage in json.loads(r.get('data',{}).get('stagingEnvironments','[]')):modes[stage['name']]=stage.get('proxyMode','nginx')
 for n in sorted(TARGETS):
  d=get('deployment',n+'-odoo');assert modes[n]=='envoy-only' and d['metadata']['labels']['hmlab.io/proxy-mode']=='envoy-only',n+' mode'
  assert d['status'].get('observedGeneration')==d['metadata']['generation'] and d['status'].get('availableReplicas')==d['status'].get('updatedReplicas')==d['spec']['replicas']==1,n+' readiness'
  assert not d['metadata'].get('annotations',{}).get('hmlab.io/build-lock'),n+' locked'
  containers=d['spec']['template']['spec']['containers'];assert [c['name'] for c in containers]==['odoo'],n+' sidecar remains'
  old=receipts[n]['deployment']['spec']['template']['spec'];prior=next(c for c in old['containers'] if c['name']=='odoo');now=containers[0]
  for key in ['image','env','resources','volumeMounts']:assert now.get(key)==prior.get(key),n+' changed '+key
  assert d['spec']['template']['spec'].get('initContainers')==old.get('initContainers'),n+' changed source initializer'
  workers=any(v.startswith('--workers=') and v!='--workers=0' for v in now['args']);ports=get('service',n+'-odoo')['spec']['ports'];assert {p['port']:p['targetPort'] for p in ports}=={80:'web',8072:'websocket'}
  for suffix,port in [('',80),('-ws',8072 if workers else 80)]:
   r=get('httproute',n+'-odoo'+suffix);assert accepted(r),n+' route not accepted'
   assert all(b['name']==n+'-odoo' and b['port']==port for rule in r['spec']['rules'] for b in rule.get('backendRefs',[])),n+' wrong backend'
   b=get('backendtrafficpolicy',n+'-odoo'+suffix);assert accepted(b),n+' policy not accepted'
   if suffix:assert not b['spec'].get('requestBuffer'),n+' buffered WebSocket'
  assert accepted(get('envoyextensionpolicy',n+'-odoo')),n+' extension not accepted'
  db=get('cluster',n+'-db');assert any(c['type']=='Ready' and c['status']=='True' for c in db['status']['conditions']),n+' database not Ready'
  pod=get('pod',db['status']['currentPrimary']);assert pod['metadata']['creationTimestamp']<start,n+' PostgreSQL pod was replaced'
  for claim in get('pvc')['items']:
   if claim['metadata'].get('labels',{}).get('cnpg.io/cluster')==n+'-db':assert claim['metadata']['creationTimestamp']<start,n+' database PVC was replaced'
  print('VERIFIED '+n+': ready, one Odoo container, preserved settings/source, accepted routes/policies, existing PostgreSQL Pod/PVCs')
 for node in get('nodes',namespace=None)['items']:
  conditions=node['status']['conditions'];assert any(c['type']=='Ready' and c['status']=='True' for c in conditions)
  assert not any(c['type'] in ['MemoryPressure','DiskPressure','PIDPressure'] and c['status']=='True' for c in conditions)
 print('AUDIT PASSED: 8 environments; 5 fresh full Production backups; all nodes Ready without pressure')
if __name__=='__main__':main()
