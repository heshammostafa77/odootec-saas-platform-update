#!/usr/bin/env python3
"""Explicit HMLAB-only, sequential Nginx removal. Plan by default; private recovery receipts.
No database settings, data or PVC changes. Production requires a fresh full backup.
"""
import argparse,copy,json,os,subprocess,time
from pathlib import Path
NS='hmlab-projects';LOCK='hmlab.io/build-lock';MODE='hmlab.io/proxy-mode'
def direct_spec(original):
 s=copy.deepcopy(original);p=s['template']['spec'];o=next(c for c in p['containers'] if c['name']=='odoo')
 if len(p['containers'])!=2 or not any(c['name']=='gateway' for c in p['containers']):raise ValueError('Unexpected legacy container layout')
 p['containers']=[o];p['volumes']=[v for v in p['volumes'] if v['name']!='gateway'];o['args']=[a for a in o['args'] if not a.startswith('--http-interface=')]+['--http-interface=0.0.0.0']
 o['ports']=[{'name':'web','containerPort':8069},{'name':'websocket','containerPort':8072}]
 o['startupProbe']={'httpGet':{'path':'/web/login?db=odoo','port':8069},'periodSeconds':5,'failureThreshold':90}
 o['readinessProbe']={'httpGet':{'path':'/web/login?db=odoo','port':8069},'periodSeconds':5}
 s['template']['metadata'].setdefault('labels',{})[MODE]='envoy-only'
 return s

def main():
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--kubeconfig',required=True);ap.add_argument('--apply',action='store_true');ap.add_argument('--environment',action='append',required=True);ap.add_argument('--state-dir',default='/var/lib/hmlab-operations/envoy-lifecycle');a=ap.parse_args()
 base=['kubectl','--kubeconfig',a.kubeconfig];root=Path(a.state_dir)
 def run(*cmd,data=None):return subprocess.check_output(base+list(cmd),input=data,text=True,stderr=subprocess.PIPE)
 def get(kind,name=None):return json.loads(run('-n',NS,'get',kind,*([name] if name else []),'-o','json'))
 def patch(kind,old,ops):return json.loads(run('-n',NS,'patch',kind,old['metadata']['name'],'--type=json','-o','json','-p',json.dumps([{'op':'test','path':'/metadata/uid','value':old['metadata']['uid']},{'op':'test','path':'/metadata/resourceVersion','value':old['metadata']['resourceVersion']},*ops])))
 def spec(kind,old,new):return patch(kind,old,[{'op':'replace','path':'/spec','value':new}])
 def wait(f,label,seconds=300):
  end=time.monotonic()+seconds
  while not f():
   if time.monotonic()>end:raise RuntimeError('Timeout: '+label)
   time.sleep(3)
 def sql(n,q):
  p=get('cluster',n+'-db')['status']['currentPrimary'];return run('-n',NS,'exec',p,'-c','postgres','--','psql','-v','ON_ERROR_STOP=1','-U','postgres','-d','odoo','-At','-c',q).strip()
 def fingerprint(n):return sql(n,"SELECT 'contacts',count(*),md5(coalesce(string_agg(md5(row_to_json(p)::text),',' ORDER BY id),'')) FROM res_partner p; SELECT 'attachments',count(*),coalesce(sum(octet_length(db_datas)),0),md5(coalesce(string_agg(id::text||':'||md5(db_datas),',' ORDER BY id),'')) FROM ir_attachment WHERE db_datas IS NOT NULL; SELECT 'sessions',count(*),md5(coalesce(string_agg(md5(row_to_json(s)::text),',' ORDER BY sid),'')) FROM hmlab_http_session s;")
 if run('config','current-context').strip()!='kubernetes-admin@kubernetes':raise RuntimeError('Wrong cluster')
 records=get('configmap')['items'];projects={r['data']['name']:r for r in records if r['metadata'].get('labels',{}).get('hmlab.io/project-record')=='true'}
 parents={n:(r,None) for n,r in projects.items()}
 for r in projects.values():
  for st in json.loads(r['data'].get('stagingEnvironments','[]')):parents[st['name']]=(r,st)
 for r in records:
  labels=r['metadata'].get('labels',{});raw=r.get('data',{}).get('state')
  if raw and (labels.get('hmlab.io/build-record')=='true' or labels.get('hmlab.io/import-record')=='true'):
   st=json.loads(raw)
   if st.get('phase') not in ['succeeded','ready','failed','rolled_back','superseded','cancelled','completed','validated','validation_failed','restored','rejected','deleted']:raise RuntimeError('Review active build/import '+r['metadata']['name']+' phase '+str(st.get('phase')))
 plans=[]
 for n in a.environment:
  if n not in parents:raise RuntimeError('Unregistered environment '+n)
  if (root/(n+'.completed.json')).exists():print('Already completed '+n,flush=True);continue
  if (root/(n+'.state.json')).exists():raise RuntimeError('Review interrupted receipt '+n)
  d=get('deployment',n+'-odoo');route=get('httproute',n+'-odoo');svc=get('service',n+'-odoo');network=get('networkpolicy',n+'-odoo');db=get('cluster',n+'-db');record,stage=parents[n]
  if any(o['metadata'].get('labels',{}).get('hmlab.io/project')!=n for o in [d,route,svc,network,db]):raise RuntimeError('Ownership mismatch '+n)
  if d['metadata'].get('labels',{}).get(MODE)=='envoy-only':raise RuntimeError('Already direct without receipt '+n)
  if d['metadata'].get('annotations',{}).get(LOCK) or d['spec']['replicas']!=1 or d['status'].get('availableReplicas')!=1:raise RuntimeError('Unavailable/locked '+n)
  if any(b['name']!=n+'-odoo' for r in route['spec']['rules'] for b in r.get('backendRefs',[])):raise RuntimeError('Not serving normally '+n)
  if int(sql(n,'SELECT count(*) FROM ir_attachment WHERE store_fname IS NOT NULL')):raise RuntimeError('Recover local attachment bytes before restarting '+n)
  if not any(e['name']=='HMLAB_SESSION_DSN' for c in d['spec']['template']['spec']['containers'] if c['name']=='odoo' for e in c.get('env',[])):raise RuntimeError('PostgreSQL sessions required '+n)
  
  if any(i['name']=='build-addon' and '/entrypoint.sh' in '\n'.join(i.get('args',[])) for i in d['spec']['template']['spec'].get('initContainers',[])):raise RuntimeError('Unsafe legacy database initializer '+n)
  desired=direct_spec(d['spec']);health=next((x for x in get('networkpolicy')['items'] if x['metadata']['name']==n+'-build-health'),None)
  plans.append((n,d,route,svc,network,health,desired,record,stage));print('PLAN '+n+': preserve database/PVC, backup Production, one Pod restart',flush=True)
 if not a.apply:return
 if os.geteuid()!=0:raise RuntimeError('Root required for private receipts')
 root.mkdir(mode=0o700,parents=True,exist_ok=True);os.chmod(root,0o700)
 for n,d,r,svc,np,health,desired,record,stage in plans:
  receipt=root/(n+'.state.json');state={'environment':n,'deployment':d,'route':r,'service':svc,'network':np,'health':health,'record':record,'stage':stage};marker='envoy-migration-'+n
  def save(phase):state['phase']=phase;receipt.write_text(json.dumps(state));os.chmod(receipt,0o600)
  save('prepared');print('START '+n,flush=True)
  try:
   current=get('deployment',n+'-odoo')
   if current['spec']!=d['spec'] or current['metadata'].get('annotations',{}).get(LOCK):raise RuntimeError('Deployment changed since plan')
   patch('deployment',current,[{'op':'add','path':'/metadata/annotations','value':{**current['metadata'].get('annotations',{}),LOCK:marker}}])
   maintenance=copy.deepcopy(r['spec'])
   for rule in maintenance['rules']:
    for b in rule.get('backendRefs',[]):b['name']='build-maintenance';b['port']=80
   spec('httproute',get('httproute',n+'-odoo'),maintenance)
   cur=get('deployment',n+'-odoo');stopped=copy.deepcopy(cur['spec']);stopped['replicas']=0;spec('deployment',cur,stopped)
   wait(lambda:not any(p['metadata'].get('labels',{}).get('hmlab.io/project')==n and any(c['name']=='odoo' for c in p['spec']['containers']) and p.get('status',{}).get('phase') not in ['Succeeded','Failed'] for p in get('pod')['items']),'stop')
   state['fingerprint']=fingerprint(n);save('stopped')
   if stage is None:
    job=copy.deepcopy(get('cronjob',n+'-daily')['spec']['jobTemplate']);backup='envoy-'+n[:32]+'-'+str(int(time.time()));job.update(apiVersion='batch/v1',kind='Job');job['metadata']={'name':backup,'namespace':NS,'labels':{'hmlab.io/project':n,'hmlab.io/backup-job':'true'}};job['spec']['template']['metadata']={'labels':job['metadata']['labels']};job['spec']['ttlSecondsAfterFinished']=86400
    for e in job['spec']['template']['spec']['containers'][0]['env']:
     if e['name']=='BACKUP_TYPE':e['value']='manual'
     if e['name']=='BACKUP_COMMENT':e['value']='Safety backup before Envoy-only migration'
    run('-n',NS,'create','-f','-',data=json.dumps(job));state['backupJob']=backup;save('backup')
    def backed():
     j=get('job',backup)
     if any(c['type']=='Failed' and c['status']=='True' for c in j.get('status',{}).get('conditions',[])):raise RuntimeError('Backup failed')
     return bool(j.get('status',{}).get('succeeded'))
    wait(backed,'full backup',600)
   workers=any(x.startswith('--workers=') and x!='--workers=0' for x in desired['template']['spec']['containers'][0]['args'])
   code="import {readFileSync} from 'node:fs';import {envoyResources} from '/app/project-envoy.mjs';const c=JSON.parse(readFileSync('/app/github.json'));process.stdout.write(JSON.stringify(envoyResources(c.provisioning,{project:"+json.dumps(n)+",workloadNamespace:'hmlab-projects',host:"+json.dumps(r['spec']['hostnames'][0])+"},"+str(workers).lower()+")));"
   resources=json.loads(run('-n','hmlab-platform','exec','deployment/platform-setup','--','node','--input-type=module','-e',code));state['resources']=resources;save('policies')
   for obj in resources:
    if obj['kind']=='HTTPRoute':
     for rule in obj['spec']['rules']:
      for b in rule.get('backendRefs',[]):b['name']='build-maintenance';b['port']=80
    if obj['kind']=='HTTPRoute' and obj['metadata']['name']==n+'-odoo':
     cur=get('httproute',n+'-odoo');patch('httproute',cur,[{'op':'add','path':'/metadata/labels/'+MODE.replace('/','~1'),'value':'envoy-only'},{'op':'replace','path':'/spec','value':obj['spec']}])
    else:run('-n',NS,'create','-f','-',data=json.dumps(obj))
   ss=copy.deepcopy(svc['spec']);ss['ports']=[{'name':'http','port':80,'targetPort':'web'},{'name':'websocket','port':8072,'targetPort':'websocket'}];spec('service',get('service',n+'-odoo'),ss)
   for obj in [np,health]:
    if not obj:continue
    specnew=copy.deepcopy(obj['spec'])
    for rule in specnew.get('ingress',[]):
     for p in rule.get('ports',[]):
      if p.get('port')==8080:p['port']=8069
     if obj is np and not any(p.get('port')==8072 for p in rule.get('ports',[])):rule.setdefault('ports',[]).append({'port':8072})
    spec('networkpolicy',get('networkpolicy',obj['metadata']['name']),specnew)
   if fingerprint(n)!=state['fingerprint']:raise RuntimeError('Stopped data fingerprint changed')
   cur=get('deployment',n+'-odoo');patch('deployment',cur,[{'op':'add','path':'/metadata/labels/'+MODE.replace('/','~1'),'value':'envoy-only'},{'op':'replace','path':'/spec','value':desired}]);save('starting')
   run('-n',NS,'rollout','status','deployment/'+n+'-odoo','--timeout=240s')
   if sql(n,'SELECT count(*) FROM ir_attachment WHERE store_fname IS NOT NULL')!='0':raise RuntimeError('Unexpected local attachments')
   for obj in resources:
    if obj['kind']!='HTTPRoute':continue
    cur=get('httproute',obj['metadata']['name']);normal=copy.deepcopy(cur['spec'])
    for rule in normal['rules']:
     for b in rule.get('backendRefs',[]):b['name']=n+'-odoo';b['port']=8072 if workers and obj['metadata']['name'].endswith('-ws') else 80
    spec('httproute',cur,normal)
   import urllib.request
   def public_ready():
    try:
     with urllib.request.urlopen('https://'+r['spec']['hostnames'][0]+'/web/login?db=odoo',timeout=12) as response:return response.status==200
    except Exception:return False
   wait(public_ready,'public HTTPS readiness',90)
   # Persist the mode with a fresh parent version so sibling stage records are preserved.
   rec=get('configmap',record['metadata']['name']);data={}
   if stage is None:data['proxyMode']='envoy-only'
   else:
    stages=json.loads(rec['data'].get('stagingEnvironments','[]'));found=[s for s in stages if s['name']==n]
    if len(found)!=1:raise RuntimeError('Stage registry changed')
    found[0]['proxyMode']='envoy-only';data['stagingEnvironments']=json.dumps(stages)
   patch('configmap',rec,[{'op':'add','path':'/data/'+key,'value':value} for key,value in data.items()])
   cur=get('deployment',n+'-odoo');patch('deployment',cur,[{'op':'test','path':'/metadata/annotations/hmlab.io~1build-lock','value':marker},{'op':'remove','path':'/metadata/annotations/hmlab.io~1build-lock'}]);save('completed');receipt.rename(root/(n+'.completed.json'));print('COMPLETE '+n,flush=True)
  except Exception:
   save('needs_review');print('STOP '+n+': private receipt retained; do not advance before reviewed recovery',flush=True);raise
if __name__=='__main__':main()
