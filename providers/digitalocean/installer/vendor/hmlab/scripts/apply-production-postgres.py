#!/usr/bin/env python3
"""One-time, backup-gated upgrade of the five HMLAB Production databases.
Default is a read-only plan. Staging is never a target.
"""
import argparse
import copy
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import time

spec=importlib.util.spec_from_file_location('resource_helpers',Path(__file__).with_name('apply-legacy-resource-limits.py'))
helpers=importlib.util.module_from_spec(spec);spec.loader.exec_module(helpers)
TARGETS=['hmlab-ee18-verify','hmlab-ee19-verify','hmlab-ee20-verify','hmlab-project-test','shada-custom-addons']
RESOURCES={'requests':{'cpu':'500m','memory':'1Gi'},'limits':{'cpu':'2','memory':'2Gi'}}
PARAMETERS={'shared_buffers':'512MB','effective_cache_size':'1GB','work_mem':'4MB','maintenance_work_mem':'64MB','max_connections':'100'}
LOCK='hmlab.io/build-lock'


def desired_database_spec(original):
    if original['instances']!=1 or original.get('resources')!=helpers.budgets(0)['postgres']:
        raise ValueError('Unexpected database instance count or existing resource profile')
    updated=copy.deepcopy(original)
    updated['resources']=copy.deepcopy(RESOURCES)
    updated.setdefault('postgresql',{}).setdefault('parameters',{}).update(PARAMETERS)
    return updated


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--kubeconfig',required=True)
    p.add_argument('--apply',action='store_true')
    p.add_argument('--state-dir',default='/var/lib/hmlab-operations/production-postgres-20261109')
    args=p.parse_args();ns='hmlab-projects';base=['kubectl','--kubeconfig',args.kubeconfig]
    def run(*cmd,data=None):return subprocess.check_output(base+list(cmd),input=data,text=True)
    def get(kind,name=None,namespace=ns):return json.loads(run(*(['-n',namespace] if namespace else []),'get',kind,*([name] if name else []),'-o','json'))
    def patch(kind,old,ops):
        run('-n',ns,'patch',kind,old['metadata']['name'],'--type=json','-p',json.dumps([
            {'op':'test','path':'/metadata/uid','value':old['metadata']['uid']},
            {'op':'test','path':'/metadata/resourceVersion','value':old['metadata']['resourceVersion']},*ops]))
    def replace(kind,old,updated):patch(kind,old,[{'op':'replace','path':'/spec','value':updated}])
    def wait(check,label,seconds=360):
        end=time.monotonic()+seconds
        while not check():
            if time.monotonic()>end:raise RuntimeError('Timed out: '+label)
            time.sleep(3)
    def sql(project,query):
        pod=get('cluster',project+'-db')['status']['currentPrimary']
        return run('-n',ns,'exec',pod,'-c','postgres','--','psql','-v','ON_ERROR_STOP=1','-U','postgres','-d','odoo','-At','-c',query).strip()
    def fingerprint(project):
        return sql(project,"""SELECT 'contacts',count(*)::text,md5(coalesce(string_agg(md5(row_to_json(p)::text),',' ORDER BY id),'')) FROM res_partner p;
SELECT 'attachments',count(*)::text,coalesce(sum(octet_length(db_datas)),0)::text,md5(coalesce(string_agg(id::text||':'||md5(db_datas),',' ORDER BY id),'')) FROM ir_attachment WHERE db_datas IS NOT NULL;
SELECT 'sessions',count(*)::text,md5(coalesce(string_agg(md5(row_to_json(s)::text),',' ORDER BY sid),'')) FROM hmlab_http_session s;""")
    if run('config','current-context').strip()!='kubernetes-admin@kubernetes':raise RuntimeError('Wrong cluster')
    for label in ['hmlab.io/build-record=true','hmlab.io/import-record=true']:
        for record in json.loads(run('-n',ns,'get','configmap','-l',label,'-o','json'))['items']:
            if helpers.operation_blocks_maintenance(label,json.loads(record.get('data',{}).get('state','{}')).get('phase')):
                raise RuntimeError('Finish active/unrecovered builds/imports before maintenance')
    root=Path(args.state_dir);plans=[];additional={}
    pods=json.loads(run('get','pods','-A','-o','json'))['items']
    nodes={n['metadata']['name']:n for n in get('nodes',namespace=None)['items']}
    # Fresh real memory headroom, not only declared requests.
    import urllib.parse
    query='(node_memory_MemAvailable_bytes and (time()-timestamp(node_memory_MemAvailable_bytes)<120)) * on(instance) group_left(nodename) node_uname_info'
    raw='/api/v1/namespaces/hmlab-monitoring/services/hmlab-monitor-kube-prometh-prometheus:9090/proxy/api/v1/query?query='+urllib.parse.quote(query,safe='')
    metrics=json.loads(run('get','--raw',raw));assert metrics['status']=='success'
    available={r['metric']['nodename']:float(r['value'][1]) for r in metrics['data']['result']}
    for project in TARGETS:
        if (root/(project+'.completed.json')).exists():print('Already complete: '+project,flush=True);continue
        if (root/(project+'.state.json')).exists():raise RuntimeError(project+': interrupted receipt needs operator review')
        d,b,r=get('deployment',project+'-odoo'),get('cluster',project+'-db'),get('httproute',project+'-odoo')
        if any(o['metadata'].get('labels',{}).get('hmlab.io/project')!=project for o in [d,b,r]):raise RuntimeError(project+': ownership mismatch')
        if d['spec']['replicas']!=1 or d['status'].get('availableReplicas')!=1 or d['metadata'].get('annotations',{}).get(LOCK):raise RuntimeError(project+': not available/unlocked')
        if not any(c['type']=='Ready' and c['status']=='True' for c in b['status']['conditions']):raise RuntimeError(project+': database not Ready')
        if any(ref['name']!=project+'-odoo' for rule in r['spec']['rules'] for ref in rule.get('backendRefs',[])):raise RuntimeError(project+': route not serving normally')
        if any(i['name']=='build-addon' and '/entrypoint.sh' in '\n'.join(i.get('args',[])) for i in d['spec']['template']['spec'].get('initContainers',[])):raise RuntimeError(project+': unsafe legacy bootstrap initializer')
        if int(sql(project,'SELECT count(*) FROM ir_attachment WHERE store_fname IS NOT NULL')):raise RuntimeError(project+': preserve local attachment bytes before ANY Pod restart')
        desired=desired_database_spec(b['spec']);pod=get('pod',b['status']['currentPrimary']);node=pod['spec']['nodeName'];extra=additional.setdefault(node,{'cpu':0,'memory':0})
        for key in extra:extra[key]+=helpers.quantity(RESOURCES['requests'][key])-helpers.quantity(b['spec']['resources']['requests'][key])
        plans.append((project,d,b,r,desired))
        print('PLAN '+project+': PostgreSQL 500m/2 CPU, 1Gi/2Gi; shared_buffers 512MB, effective_cache_size 1GB',flush=True)
    for node,extra in additional.items():
        n=nodes[node]
        if n['spec'].get('unschedulable') or not any(c['type']=='Ready' and c['status']=='True' for c in n['status']['conditions']) or any(c['status']=='True' and c['type'] in ['MemoryPressure','DiskPressure','PIDPressure'] for c in n['status']['conditions']):raise RuntimeError(node+': unhealthy/unschedulable')
        for key,reserve in [('cpu',.5),('memory',2*1024**3)]:
            used=sum(helpers.pod_request(p,key) for p in pods if p['spec'].get('nodeName')==node and p['status'].get('phase') not in ['Succeeded','Failed'])
            if used+extra[key]+reserve>helpers.quantity(n['status']['allocatable'][key]):raise RuntimeError(node+': insufficient '+key+' scheduling headroom')
        if available.get(node,0)<extra['memory']+2*1024**3:raise RuntimeError(node+': insufficient live memory headroom')
        print(node+': capacity check passed with 0.5 CPU and 2Gi reserve',flush=True)
    if not args.apply:return
    if os.geteuid()!=0:raise RuntimeError('Root required for private recovery records')
    root.mkdir(parents=True,exist_ok=True,mode=0o700);os.chmod(root,0o700)
    for project,dep,db,route,desired in plans:
        marker='production-postgres-20261109-'+project;path=root/(project+'.state.json')
        state={'project':project,'phase':'prepared','deployment':dep,'database':db,'route':route}
        def save(phase):state['phase']=phase;path.write_text(json.dumps(state));os.chmod(path,0o600)
        save('prepared');print('START '+project,flush=True)
        try:
            current=get('deployment',project+'-odoo')
            if current['metadata']['resourceVersion']!=dep['metadata']['resourceVersion']:raise RuntimeError('Deployment changed after plan')
            patch('deployment',current,[{'op':'add','path':'/metadata/annotations','value':{**current['metadata'].get('annotations',{}),LOCK:marker}}])
            maintenance=copy.deepcopy(route['spec'])
            for rule in maintenance['rules']:
                for ref in rule.get('backendRefs',[]):ref['name']='build-maintenance'
            replace('httproute',route,maintenance)
            current=get('deployment',project+'-odoo');stopped=copy.deepcopy(current['spec']);stopped['replicas']=0;replace('deployment',current,stopped)
            wait(lambda:not any(p['metadata'].get('labels',{}).get('hmlab.io/project')==project and any(c['name']=='odoo' for c in p['spec']['containers']) and p.get('status',{}).get('phase') not in ['Succeeded','Failed'] for p in get('pods')['items']),'Odoo stop')
            state['fingerprint']=fingerprint(project);save('stopped')
            job=copy.deepcopy(get('cronjob',project+'-daily')['spec']['jobTemplate']);backup='pg-prod-'+project[:28]+'-'+str(int(time.time()))
            job.update(apiVersion='batch/v1',kind='Job');job['metadata']={'name':backup,'namespace':ns,'labels':{'hmlab.io/project':project,'hmlab.io/backup-job':'true'}}
            job['spec']['template']['metadata']={'labels':job['metadata']['labels']};job['spec']['ttlSecondsAfterFinished']=86400
            for e in job['spec']['template']['spec']['containers'][0]['env']:
                if e['name']=='BACKUP_TYPE':e['value']='manual'
                if e['name']=='BACKUP_COMMENT':e['value']='Safety backup before Production PostgreSQL memory tuning'
            run('create','-f','-',data=json.dumps(job));state['backupJob']=backup;save('backing_up')
            def backup_ready():
                j=get('job',backup)
                if any(c['type']=='Failed' and c['status']=='True' for c in j.get('status',{}).get('conditions',[])):raise RuntimeError('Safety backup failed')
                return bool(j.get('status',{}).get('succeeded'))
            wait(backup_ready,'safety backup',600);save('backup_complete')
            current=get('cluster',project+'-db')
            if current['metadata']['uid']!=db['metadata']['uid'] or current['spec']!=db['spec']:raise RuntimeError('Database settings changed after review')
            replace('cluster',current,desired);save('resizing')
            def database_ready():
                b=get('cluster',project+'-db');p=get('pod',b['status']['currentPrimary'])
                if not any(c['type']=='Ready' and c['status']=='True' for c in b.get('status',{}).get('conditions',[])):return False
                if not any(c['type']=='Ready' and c['status']=='True' for c in p.get('status',{}).get('conditions',[])):return False
                if next(c for c in p['spec']['containers'] if c['name']=='postgres').get('resources')!=RESOURCES:return False
                try:return sql(project,"SELECT "+','.join("current_setting('"+key+"')" for key in PARAMETERS))=='|'.join(PARAMETERS.values())
                except subprocess.CalledProcessError:return False
            wait(database_ready,'running PostgreSQL settings',420)
            if fingerprint(project)!=state['fingerprint']:raise RuntimeError('Database data fingerprint changed during maintenance')
            save('database_verified');current=get('deployment',project+'-odoo')
            if current['metadata'].get('annotations',{}).get(LOCK)!=marker:raise RuntimeError('Operation lock changed')
            replace('deployment',current,dep['spec']);save('starting')
            run('-n',ns,'rollout','status','deployment/'+project+'-odoo','--timeout=240s')
            def app_ready():
                pods=[p for p in get('pods')['items'] if p['metadata'].get('labels',{}).get('hmlab.io/project')==project and p.get('status',{}).get('phase')=='Running' and any(c['name']=='gateway' for c in p['spec']['containers']) and not p['metadata'].get('deletionTimestamp')]
                if len(pods)!=1:return False
                try:run('-n',ns,'exec',pods[0]['metadata']['name'],'-c','gateway','--','wget','-q','-T','8','-O','/dev/null','http://127.0.0.1:8080/healthz');return True
                except subprocess.CalledProcessError:return False
            wait(app_ready,'HTTP readiness',120)
            current=get('httproute',project+'-odoo')
            if current['spec']!=maintenance:raise RuntimeError('Maintenance route changed')
            replace('httproute',current,route['spec']);current=get('deployment',project+'-odoo')
            patch('deployment',current,[{'op':'test','path':'/metadata/annotations/hmlab.io~1build-lock','value':marker},{'op':'remove','path':'/metadata/annotations/hmlab.io~1build-lock'}])
            save('completed');path.rename(root/(project+'.completed.json'))
            print('COMPLETE '+project+': full safety backup, exact data fingerprints, running PostgreSQL settings and HTTP readiness verified',flush=True)
        except Exception:
            save('needs_review');print('STOP '+project+': inspect private receipt; keep maintenance/lock until reviewed recovery',flush=True);raise


if __name__=='__main__':main()
