#!/usr/bin/env python3
"""Reviewed one-time legacy resource migration. Default: read-only plan.
Requires a fresh workload review and explicit --apply. Run on the control plane.
"""
import argparse
import copy
import json
import os
from pathlib import Path
import re
import subprocess
import time

TARGETS = {
    'hmlab-ee18-verify': ('hmlab-ee18-verify', 0),
    'hmlab-ee18-verify-stg-2227b1951efc': ('hmlab-ee18-verify', 0),
    'hmlab-ee19-verify': ('hmlab-ee19-verify', 0),
    'hmlab-ee20-verify': ('hmlab-ee20-verify', 0),
    'hmlab-project-test': ('hmlab-project-test', 4),
    'hmlab-project-test-stg-62c6021d77cd': ('hmlab-project-test', 0),
}
LOCK = 'hmlab.io/build-lock'
VALIDATION = "python3 -c 'import ast,pathlib,xml.etree.ElementTree as xml; p=pathlib.Path(\"/mnt/extra-addons/hmlab_build_probe\"); ast.literal_eval((p/\"__manifest__.py\").read_text()); xml.parse(p/\"probe.xml\")'"


def budgets(workers):
    if workers not in (0, 4):
        raise ValueError('Unreviewed worker count')
    return {
        'odoo': {'requests': {'cpu': '500m' if workers else '250m', 'memory': '1Gi' if workers else '512Mi'},
                 'limits': {'cpu': '2', 'memory': '4Gi' if workers else '2Gi'}},
        'gateway': {'requests': {'cpu': '25m', 'memory': '16Mi'}, 'limits': {'cpu': '250m', 'memory': '128Mi'}},
        'postgres': {'requests': {'cpu': '100m', 'memory': '256Mi'}, 'limits': {'cpu': '1', 'memory': '1Gi'}},
    }


def bounded_spec(spec, workers):
    spec = copy.deepcopy(spec)
    containers = spec['template']['spec']['containers']
    if {c['name'] for c in containers} != {'odoo', 'gateway'}:
        raise ValueError('Unexpected application containers')
    app = next(c for c in containers if c['name'] == 'odoo')
    configured = [a for a in app.get('args', []) if a.startswith('--workers=')]
    if (int(configured[0].split('=')[1]) if configured else 0) != workers:
        raise ValueError('Worker settings changed since review')
    resources = budgets(workers)
    for cont in containers:
        if cont.get('resources'):
            raise ValueError('Refusing to overwrite an existing resource policy')
        cont['resources'] = resources[cont['name']]
    for init in spec['template']['spec'].get('initContainers', []):
        if init['name'] == 'build-addon':
            script = init.get('args', [''])[0].strip()
            if init.get('command') != ['sh', '-ec'] or script.splitlines()[0] != VALIDATION or '\n          /entrypoint.sh odoo -d odoo -i ' not in '\n'+init['args'][0]:
                raise ValueError('Unrecognized legacy initializer; review manually')
            # This initialized, serving database must never be bootstrapped again.
            init['args'] = [VALIDATION]
            init['resources'] = {'requests': {'cpu': '50m', 'memory': '64Mi'}, 'limits': {'cpu': '1', 'memory': '256Mi'}}
        elif init['name'] != 'source':
            raise ValueError('Unknown startup job')
        elif init.get('command') != ['python3', '/runner/runner.py', 'extract'] or not init.get('resources'):
            raise ValueError('Unexpected source extraction initializer')
    return spec


def quantity(v):
    m = re.fullmatch(r'([0-9.]+)(m|Ki|Mi|Gi|Ti|K|M|G|T)?', str(v or 0))
    if not m:
        raise ValueError('Unknown Kubernetes quantity')
    n, unit = float(m[1]), m[2]
    return n * ({None: 1, 'm': .001, 'Ki': 1024, 'Mi': 1024**2, 'Gi': 1024**3, 'Ti': 1024**4, 'K': 1000, 'M': 1000**2, 'G': 1000**3, 'T': 1000**4}[unit])


def pod_request(pod, key):
    spec = pod['spec']
    normal = sum(quantity(c.get('resources', {}).get('requests', {}).get(key)) for c in spec['containers'])
    sidecars, largest_init = 0, 0
    for c in spec.get('initContainers', []):
        req = quantity(c.get('resources', {}).get('requests', {}).get(key))
        if c.get('restartPolicy') == 'Always':
            sidecars += req
        largest_init = max(largest_init, sidecars + (0 if c.get('restartPolicy') == 'Always' else req))
    return max(normal + sidecars, largest_init) + quantity(spec.get('overhead', {}).get(key))


def operation_blocks_maintenance(label, phase):
    safe = ({'succeeded','failed','superseded','rolled_back'} if label == 'hmlab.io/build-record=true'
            else {'ready','completed','failed','rolled_back'})
    return phase not in safe


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--kubeconfig', required=True)
    parser.add_argument('--review', required=True, help='Fresh JSON from the documented Prometheus workload review')
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--state-dir', default='/var/lib/hmlab-operations/resources-20261109')
    args = parser.parse_args()
    ns = 'hmlab-projects'
    base = ['kubectl', '--kubeconfig', args.kubeconfig]
    def run(*cmd, data=None):
        return subprocess.check_output(base + list(cmd), input=data, text=True)
    if run('config', 'current-context').strip() != 'kubernetes-admin@kubernetes':
        raise RuntimeError('Unexpected cluster context')
    def get(kind, name=None, namespace=ns):
        return json.loads(run(*(['-n', namespace] if namespace else []), 'get', kind, *([name] if name else []), '-o', 'json'))
    def patch(kind, old, operations):
        run('-n', ns, 'patch', kind, old['metadata']['name'], '--type=json', '-p', json.dumps([
            {'op':'test','path':'/metadata/uid','value':old['metadata']['uid']},
            {'op':'test','path':'/metadata/resourceVersion','value':old['metadata']['resourceVersion']}, *operations]))
    def replace_spec(kind, old, spec):
        patch(kind, old, [{'op':'replace','path':'/spec','value':spec}])
    def wait(check, description, seconds=300):
        deadline = time.monotonic() + seconds
        while not check():
            if time.monotonic() > deadline:
                raise RuntimeError('Timed out: '+description)
            time.sleep(3)
    review_path = Path(args.review)
    if time.time() - review_path.stat().st_mtime > 3600:
        raise RuntimeError('Review is older than one hour; repeat workload assessment')
    review = json.loads(review_path.read_text())
    state_dir = Path(args.state_dir)
    plans = []
    all_pods = json.loads(run('get','pods','-A','-o','json'))['items']
    for label in ['hmlab.io/build-record=true','hmlab.io/import-record=true']:
        for record in json.loads(run('-n',ns,'get','configmaps','-l',label,'-o','json'))['items']:
            state=json.loads(record.get('data',{}).get('state','{}'))
            if operation_blocks_maintenance(label,state.get('phase')):
                raise RuntimeError('Active or unrecovered build/import; finish it before resource maintenance')
    nodes = {n['metadata']['name']: n for n in get('nodes', namespace=None)['items']}
    additions = {}
    for project, (parent, workers) in TARGETS.items():
        completed = state_dir / (project+'.completed.json')
        if completed.exists():
            print('Already completed: '+project, flush=True)
            continue
        if (state_dir/(project+'.state.json')).exists():
            raise RuntimeError(project+': interrupted operation exists; inspect its state before proceeding')
        dep, db, route = get('deployment',project+'-odoo'), get('cluster',project+'-db'), get('httproute',project+'-odoo')
        if db['metadata'].get('labels',{}).get('hmlab.io/project') != project or dep['metadata'].get('labels',{}).get('hmlab.io/project') != project or route['metadata'].get('labels',{}).get('hmlab.io/project') != project:
            raise RuntimeError(project+': ownership mismatch')
        if dep['metadata'].get('annotations',{}).get(LOCK) or dep['spec']['replicas'] != 1 or dep['status'].get('availableReplicas') != 1:
            raise RuntimeError(project+': not ready or already locked')
        if db['spec']['instances'] != 1 or db['spec'].get('resources') or not any(c['type']=='Ready' and c['status']=='True' for c in db['status']['conditions']):
            raise RuntimeError(project+': unexpected database policy/health')
        if any(ref['name'] != project+'-odoo' for r in route['spec']['rules'] for ref in r.get('backendRefs',[])):
            raise RuntimeError(project+': maintenance or subscription backend present')
        # Check before any scale-down: legacy file bytes can be ephemeral.
        # Never discover this only after deleting the original application Pod.
        file_backed = int(run('-n',ns,'exec',db['status']['currentPrimary'],'-c','postgres','--',
            'psql','-v','ON_ERROR_STOP=1','-U','postgres','-d','odoo','-At','-c',
            'SELECT count(*) FROM ir_attachment WHERE store_fname IS NOT NULL').strip())
        if file_backed:
            raise RuntimeError(project+': file-backed attachments require exact-byte preservation before ANY Pod restart')
        desired = bounded_spec(dep['spec'], workers)
        resources = budgets(workers)
        measured = [r for r in review['rows'] if r['environment']==project]
        if {r['container'] for r in measured} != {'odoo','gateway','postgres'}:
            raise RuntimeError(project+': incomplete workload metrics')
        for row in measured:
            limit = resources[row['container']]['limits']
            if row['samples24h'] is None or row['samples24h'] < 1000 or row['memory_peak24h'] is None or row['cpu_peak24h'] is None:
                raise RuntimeError(project+': insufficient metric coverage')
            if row['memory_peak24h']*2 > quantity(limit['memory']) or row['cpu_peak24h']*2 > quantity(limit['cpu']):
                raise RuntimeError(project+': measured usage needs a larger reviewed budget')
        owned = [p for p in all_pods if p['metadata']['namespace']==ns and p['status'].get('phase')=='Running'
                 and (p['metadata'].get('labels',{}).get('hmlab.io/project')==project or p['metadata'].get('labels',{}).get('cnpg.io/cluster')==project+'-db')]
        for pod in owned:
            node = pod['spec']['nodeName'];additional = additions.setdefault(node, {'cpu':0,'memory':0})
            for cont in pod['spec']['containers']:
                if cont['name'] not in resources: continue
                for key in additional:
                    additional[key] += quantity(resources[cont['name']]['requests'][key])-quantity(cont.get('resources',{}).get('requests',{}).get(key))
        plans.append((project,parent,workers,dep,db,route,desired))
        print('PLAN '+project+': Odoo '+resources['odoo']['limits']['memory']+', DB 1Gi, Nginx 128Mi; workers preserved: '+str(workers),flush=True)
    for node, extra in additions.items():
        n=nodes[node]
        if not any(c['type']=='Ready' and c['status']=='True' for c in n['status']['conditions']):
            raise RuntimeError(node+': node not Ready')
        if any(c['status']=='True' for c in n['status']['conditions'] if c['type'] in ['MemoryPressure','DiskPressure','PIDPressure']):
            raise RuntimeError(node+': node pressure')
        for key,reserve in [('cpu',.5),('memory',2*1024**3)]:
            used=sum(pod_request(p,key) for p in all_pods if p['spec'].get('nodeName')==node and p['status'].get('phase') not in ['Succeeded','Failed'])
            if used+extra[key]+reserve > quantity(n['status']['allocatable'][key]):
                raise RuntimeError(node+': insufficient '+key+' scheduling headroom')
        memory = [float(x['value'][1]) for x in review['metrics']['node_memory_available'] if x['metric'].get('nodename')==node]
        if not memory or max(memory) < extra['memory']+2*1024**3:
            raise RuntimeError(node+': insufficient observed available memory')
        print('Node '+node+': planned requests fit with 0.5 CPU / 2Gi memory reserve',flush=True)
    if not args.apply: return
    if os.geteuid()!=0: raise RuntimeError('Apply requires root for private recovery records')
    state_dir.mkdir(parents=True,exist_ok=True,mode=0o700)
    os.chmod(state_dir,0o700)
    def healthy_db(project, resources):
        db=get('cluster',project+'-db')
        if not any(c['type']=='Ready' and c['status']=='True' for c in db.get('status',{}).get('conditions',[])):return False
        pod=get('pod',db['status']['currentPrimary'])
        return all(c.get('resources')==resources for c in pod['spec']['containers'] if c['name']=='postgres') and any(c['type']=='Ready' and c['status']=='True' for c in pod.get('status',{}).get('conditions',[]))
    def fingerprint(project):
        db=get('cluster',project+'-db');pod=db['status']['currentPrimary']
        sql="""SELECT 'contacts',count(*)::text,md5(coalesce(string_agg(md5(row_to_json(p)::text),',' ORDER BY id),'')) FROM res_partner p;
SELECT 'attachments',count(*)::text,coalesce(sum(octet_length(db_datas)),0)::text,md5(coalesce(string_agg(id::text||':'||md5(db_datas),',' ORDER BY id),'')) FROM ir_attachment WHERE db_datas IS NOT NULL;
SELECT 'sessions',count(*)::text,md5(coalesce(string_agg(md5(row_to_json(s)::text),',' ORDER BY sid),'')) FROM hmlab_http_session s;"""
        return run('-n',ns,'exec',pod,'-c','postgres','--','psql','-v','ON_ERROR_STOP=1','-U','postgres','-d','odoo','-At','-c',sql).strip()
    def internal_health(project):
        # Legacy environments may not have a portal-to-service health peer.
        # Exercise Nginx -> Odoo inside the exact ready Pod without widening
        # permanent ingress policy. Public Gateway routing is checked separately.
        pods=[p for p in get('pods')['items'] if p['metadata'].get('labels',{}).get('hmlab.io/project')==project
              and p.get('status',{}).get('phase')=='Running' and not p['metadata'].get('deletionTimestamp')
              and any(c['name']=='gateway' for c in p['spec']['containers'])]
        if len(pods)!=1:return False
        try:
            run('-n',ns,'exec',pods[0]['metadata']['name'],'-c','gateway','--','wget','-q','-T','8','-O','/dev/null','http://127.0.0.1:8080/healthz')
            return True
        except subprocess.CalledProcessError:return False
    for project,parent,workers,dep,db,route,desired in plans:
        marker='resource-review-20261109-'+project
        state={'project':project,'phase':'prepared','deployment':dep,'databaseResources':db['spec'].get('resources'), 'databaseUID':db['metadata']['uid'],'route':route}
        state_file=state_dir/(project+'.state.json')
        def save(phase):
            state['phase']=phase;state_file.write_text(json.dumps(state));os.chmod(state_file,0o600)
        save('prepared')
        print('START '+project,flush=True)
        try:
            # Recheck no work started after the initial plan.
            current=get('deployment',project+'-odoo')
            if current['metadata']['resourceVersion']!=dep['metadata']['resourceVersion']:
                raise RuntimeError('Deployment changed after review')
            annotations={**dep['metadata'].get('annotations',{}),LOCK:marker}
            patch('deployment',dep,[{'op':'add','path':'/metadata/annotations','value':annotations}])
            maintenance=copy.deepcopy(route['spec'])
            for rule in maintenance['rules']:
                for ref in rule.get('backendRefs',[]):ref['name']='build-maintenance'
            replace_spec('httproute',route,maintenance)
            current=get('deployment',project+'-odoo');stopped=copy.deepcopy(current['spec']);stopped['replicas']=0;replace_spec('deployment',current,stopped)
            wait(lambda:not any(p['metadata'].get('labels',{}).get('hmlab.io/project')==project and any(c['name']=='odoo' for c in p['spec']['containers']) and p.get('status',{}).get('phase') not in ['Succeeded','Failed'] for p in get('pods')['items']), 'Odoo shutdown')
            state['fingerprint']=fingerprint(project);save('stopped')
            # Clone the existing trusted backup worker; credentials remain Secret refs.
            cron=get('cronjob',parent+'-daily');job=copy.deepcopy(cron['spec']['jobTemplate'])
            backup_name='resources-'+project[:34]+'-'+str(int(time.time()))
            job.update(apiVersion='batch/v1',kind='Job')
            job['metadata']={'name':backup_name,'namespace':ns,'labels':{'hmlab.io/project':project,'hmlab.io/backup-job':'true'}}
            job['spec']['template']['metadata']={'labels':job['metadata']['labels']}
            job['spec']['ttlSecondsAfterFinished']=86400
            container=job['spec']['template']['spec']['containers'][0]
            replacements={'PGHOST':project+'-db-rw','BACKUP_PROJECT':project,'BACKUP_TYPE':'manual','BACKUP_COMMENT':'Safety backup before resource budget migration','BACKUP_BRANCH':'resource-budget-review','BACKUP_REVISION':dep['spec']['template'].get('metadata',{}).get('annotations',{}).get('hmlab.io/git-revision','')}
            for env in container['env']:
                if env['name'] in replacements:env['value']=replacements[env['name']]
                if env['name']=='PGPASSWORD':env['valueFrom']['secretKeyRef']['name']=project+'-db-app'
            run('create','-f','-',data=json.dumps(job));state['backupJob']=backup_name;save('backing_up')
            def backed_up():
                j=get('job',backup_name)
                if any(c['type']=='Failed' and c['status']=='True' for c in j.get('status',{}).get('conditions',[])):raise RuntimeError('Safety backup failed')
                return bool(j.get('status',{}).get('succeeded'))
            wait(backed_up,'safety backup',600);save('backup_complete')
            current_db=get('cluster',project+'-db')
            if current_db['metadata']['uid']!=db['metadata']['uid'] or current_db['spec'].get('resources'):
                raise RuntimeError('Database ownership/policy changed')
            resources=budgets(workers)
            patch('cluster',current_db,[{'op':'add','path':'/spec/resources','value':resources['postgres']}]);save('database_resizing')
            wait(lambda:healthy_db(project,resources['postgres']),'database resource reconciliation',360)
            if fingerprint(project)!=state['fingerprint']:raise RuntimeError('Database fingerprints changed while Odoo was stopped')
            save('database_verified')
            current=get('deployment',project+'-odoo')
            if current['metadata'].get('annotations',{}).get(LOCK)!=marker:raise RuntimeError('Operation lock changed')
            replace_spec('deployment',current,desired);save('starting')
            run('-n',ns,'rollout','status','deployment/'+project+'-odoo','--timeout=240s')
            wait(lambda:internal_health(project),'Odoo HTTP readiness',120)
            current_route=get('httproute',project+'-odoo')
            if current_route['spec']!=maintenance:
                raise RuntimeError('Maintenance route changed unexpectedly')
            replace_spec('httproute',current_route,route['spec'])
            current=get('deployment',project+'-odoo')
            if current['metadata'].get('annotations',{}).get(LOCK)!=marker:raise RuntimeError('Operation lock changed')
            patch('deployment',current,[{'op':'remove','path':'/metadata/annotations/hmlab.io~1build-lock'}])
            save('completed');state_file.rename(state_dir/(project+'.completed.json'))
            print('COMPLETE '+project+': backup '+backup_name+'; DB/contact/attachment/session fingerprints preserved; HTTP ready',flush=True)
        except Exception:
            # Fail closed. Never restore database contents or rerun bootstrap just
            # to undo resource settings. Keep receipt, maintenance and lock for
            # reviewed recovery instead of discarding evidence.
            save('needs_review')
            print('STOPPED '+project+': inspect private state '+str(state_file)+'; maintenance/lock retained if already applied',flush=True)
            raise


if __name__=='__main__':main()
