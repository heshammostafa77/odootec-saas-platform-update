#!/usr/bin/env python3
"""Portable platform foundation: configure, inspect, plan and audit; no cluster writes."""
import argparse
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
from urllib.parse import urlparse

ROOT=Path(__file__).resolve().parents[1]
PENDING=[
 'CSI-aware capacity admission and owned-volume cleanup',
 'HA-safe rollout/rollback storage and failover coordination',
 'Validated dependency version lock for the selected DOKS Kubernetes version',
 'Operator/gateway/TLS/backup/monitoring apply and update adapters',
 'Isolated deployment, failover and backup/restore acceptance tests',
]
COMPONENTS=[('cloudnative-pg','cloudnative-pg'),('barman-cloud','barman'),('cert-manager','cert-manager'),('envoy-gateway','gateway-helm'),('monitoring','kube-prometheus-stack'),('portal','hmlab-setup')]


def dns_name(value):
    if len(value)>253 or '.' not in value or any(not re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?',part) for part in value.split('.')):
        raise ValueError('Use a lowercase DNS hostname, without scheme, wildcard, path or port')
    return value


def validate(config):
    expected={'schemaVersion','provider','context','installation','platformNamespace','projectsNamespace','storeNamespace','transferNamespace','baseDomain','email','storageClass','productionDatabaseInstances','platformDatabaseInstances','stagingDatabaseInstances','plannedProductionProjects','plannedStagingEnvironments','backup','registry','github','dns','secretRefs'}
    if set(config)!=expected:raise ValueError('Unknown or missing configuration fields; credentials do not belong in this file')
    if config['schemaVersion']!=1 or config['provider'] not in ['digitalocean','generic']:raise ValueError('Unknown schema/provider')
    if not isinstance(config['context'],str) or not re.fullmatch(r'[A-Za-z0-9_.:@/-]{1,253}',config['context']):raise ValueError('An explicit kubeconfig context is required')
    for key in ['installation','platformNamespace','projectsNamespace','storeNamespace','transferNamespace','storageClass']:
        if not re.fullmatch(r'[a-z0-9](?:[a-z0-9.-]{0,61}[a-z0-9])?',config[key]):raise ValueError('Invalid Kubernetes name: '+key)
    if len({config[k] for k in ['platformNamespace','projectsNamespace','storeNamespace','transferNamespace']})!=4:raise ValueError('Use separate platform, project, Store and transfer namespaces')
    dns_name(config['baseDomain'])
    if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',config['email']):raise ValueError('A certificate notification email is required')
    # HA: a primary plus one or two standbys on distinct workers (docs/PORTAL-PROVIDERS.md, phase 4).
    if config['productionDatabaseInstances'] not in [2,3] or config['platformDatabaseInstances'] not in [2,3] or config['stagingDatabaseInstances']!=1:raise ValueError('Foundation profile is 2- or 3-instance Production/platform and 1-instance Staging')
    if not isinstance(config['plannedProductionProjects'],int) or isinstance(config['plannedProductionProjects'],bool) or not 1<=config['plannedProductionProjects']<=100:raise ValueError('Plan 1-100 Production projects')
    if not isinstance(config['plannedStagingEnvironments'],int) or isinstance(config['plannedStagingEnvironments'],bool) or not 0<=config['plannedStagingEnvironments']<=200:raise ValueError('Plan 0-200 Staging environments')
    schemas={'backup':{'endpoint','bucket','region','existingSecret'},'registry':{'destination','pullSecret'},'github':{'owner','existingSecret'},'dns':{'mode','existingSecret'},'secretRefs':{'bootstrap','connect'}}
    for key,fields in schemas.items():
        if not isinstance(config[key],dict) or set(config[key])!=fields:raise ValueError('Only documented non-secret fields are allowed in '+key)
        if any(not isinstance(v,str) or not v.strip() or any(ord(c)<32 for c in v) for v in config[key].values()):raise ValueError('Empty/control-character input in '+key)
    u=urlparse(config['backup']['endpoint'])
    if u.scheme!='https' or not u.hostname or u.username or u.password or u.query or u.fragment:raise ValueError('Backup endpoint must be HTTPS without credentials/query/fragment')
    if not re.fullmatch(r'[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]',config['backup']['bucket']):raise ValueError('Invalid backup bucket name')
    if not re.fullmatch(r'[a-z0-9.-]+(?::[0-9]{1,5})?(?:/[a-z0-9]+(?:[._-][a-z0-9]+)*)*',config['registry']['destination']):raise ValueError('Use a registry hostname/path without credentials or scheme')
    for value in [config['backup']['existingSecret'],config['registry']['pullSecret'],config['github']['existingSecret'],config['dns']['existingSecret'],*config['secretRefs'].values()]:
        if not re.fullmatch(r'[a-z0-9](?:[a-z0-9.-]{0,61}[a-z0-9])?',value):raise ValueError('Use Secret names, never tokens/passwords')
    if config['dns']['mode'] not in ['manual','cloudflare']:raise ValueError('DNS mode must be manual or cloudflare')
    if not re.fullmatch(r'[A-Za-z0-9-]{1,39}',config['github']['owner']):raise ValueError('Invalid GitHub owner')
    return config


def load(path):return validate(json.loads(Path(path).read_text(encoding='utf-8-sig')))


def ask(label,default=None):
    value=input(label+(f' [{default}]' if default is not None else '')+': ').strip()
    return value or default or ''


def configure(path):
    target=Path(path)
    if target.exists():raise ValueError('Configuration exists; inspect/edit it rather than overwrite it')
    print('Enter non-secret values only. No password, token, kubeconfig or private key will be requested.')
    c={'schemaVersion':1,'provider':ask('Provider','digitalocean'),'context':ask('Target/future kubeconfig context (cluster may not exist yet)'),
       'installation':ask('Installation/release name','odoo-platform'),'platformNamespace':ask('Platform namespace','odoo-platform'),
       'projectsNamespace':ask('Projects namespace','odoo-projects'),'storeNamespace':ask('Store namespace','odoo-store'),
       'transferNamespace':ask('SFTP transfer namespace','odoo-transfer'),'baseDomain':ask('Base domain (example: apps.example.com)'),
       'email':ask('Certificate email'),'storageClass':ask('Existing CSI StorageClass name'),
       'productionDatabaseInstances':3,'platformDatabaseInstances':3,'stagingDatabaseInstances':1,
       'plannedProductionProjects':int(ask('Expected Production project count','1')),
       'plannedStagingEnvironments':int(ask('Expected total Staging environments','1')),
       'backup':{'endpoint':ask('HTTPS S3-compatible backup endpoint'),'bucket':ask('Backup bucket'),'region':ask('Backup region'), 'existingSecret':ask('Existing backup credential Secret name','platform-backup')},
       'registry':{'destination':ask('Destination private registry hostname/path'),'pullSecret':ask('Image pull Secret name','platform-registry-pull')},
       'github':{'owner':ask('GitHub owner'),'existingSecret':ask('Dedicated GitHub App Secret name','platform-github-app')},
       'dns':{'mode':ask('DNS mode','manual'),'existingSecret':ask('DNS Secret name (unused for manual DNS)','platform-dns')},
       'secretRefs':{'bootstrap':ask('Portal bootstrap Secret name','platform-setup-auth'),'connect':ask('Odoo Connect Secret name','project-connect')}}
    validate(c);target.parent.mkdir(parents=True,exist_ok=True)
    with target.open('x',encoding='utf-8') as f:json.dump(c,f,indent=2);f.write('\n')
    print('Saved '+str(target)+'. Run doctor and plan next; no infrastructure was changed.')


def execute(argv):
    p=subprocess.run(argv,capture_output=True,text=True,timeout=45)
    if p.returncode:raise RuntimeError('Command failed: '+argv[0]+' '+(p.stderr.strip() or p.stdout.strip())[:400])
    return p.stdout


def inspect(c,runner=execute,which=shutil.which):
    result={'context':c['context'],'provider':c['provider'],'checks':[],'releases':[]}
    def check(name,ok,detail):result['checks'].append({'name':name,'status':'pass' if ok else 'blocked','detail':detail})
    for tool in ['kubectl','helm']:check(tool, bool(which(tool)),'Available' if which(tool) else 'Install '+tool+' on the management laptop')
    if not all(x['status']=='pass' for x in result['checks']):return result
    base=['kubectl','--context',c['context'],'--request-timeout=15s']
    try:
        version=json.loads(runner(base+['get','--raw','/version']))['gitVersion'];result['kubernetesVersion']=version
        nodes=json.loads(runner(base+['get','nodes','-o','json']))['items']
        workers=[n for n in nodes if not any(t.get('effect') in ['NoSchedule','NoExecute'] for t in n.get('spec',{}).get('taints',[])) and not n.get('spec',{}).get('unschedulable') and any(x['type']=='Ready' and x['status']=='True' for x in n.get('status',{}).get('conditions',[])) and not any(x['type'] in ['MemoryPressure','DiskPressure','PIDPressure'] and x['status']=='True' for x in n.get('status',{}).get('conditions',[]))]
        check('HA worker nodes',len(workers)>=3,f'{len(workers)} Ready, schedulable, non-pressured worker nodes; need at least 3')
        check('Image architecture',bool(workers) and all(n['status']['nodeInfo']['architecture']=='amd64' and n['status']['nodeInfo'].get('operatingSystem')=='linux' for n in workers),'Current Enterprise images were validated on Linux amd64 only')
        if c['provider']=='digitalocean':check('DigitalOcean provider',bool(workers) and all(n['spec'].get('providerID','').startswith('digitalocean://') for n in workers),'Provider IDs must identify DOKS; unknown/mixed IDs need review')
        classes=json.loads(runner(base+['get','storageclasses','-o','json']))['items'];storage=next((s for s in classes if s['metadata']['name']==c['storageClass']),None)
        check('CSI StorageClass',bool(storage and storage.get('provisioner') and not storage['provisioner'].startswith('kubernetes.io/') and (c['provider']!='digitalocean' or storage['provisioner']=='dobs.csi.digitalocean.com')), 'Dynamic CSI storage required; static lab PV slots are not portable')
        if storage:result['storage']={'name':storage['metadata']['name'],'provisioner':storage.get('provisioner'),'reclaimPolicy':storage.get('reclaimPolicy'),'bindingMode':storage.get('volumeBindingMode')}
        minor=re.search(r'v?(\d+\.\d+)',version).group(1)
        check('CNPG baseline compatibility',minor in ['1.34','1.35','1.36'],'Current 1.30 baseline supports Kubernetes 1.34-1.36; revalidate a supported release before apply')
        for resource,verb in [('namespaces','create'),('customresourcedefinitions.apiextensions.k8s.io','create'),('clusterroles.rbac.authorization.k8s.io','patch')]:
            answer=runner(base+['auth','can-i',verb,resource]).strip();check('Permission '+verb+' '+resource,answer=='yes','Required for the reviewed initial operator/platform installation')
        result['releases']=json.loads(runner(['helm','--kube-context',c['context'],'list','--all-namespaces','-o','json']))
    except (RuntimeError,subprocess.TimeoutExpired,ValueError,KeyError) as e:check('Cluster access',False,str(e))
    return result


def plan(c,observed=None):
    releases=(observed or {}).get('releases',[])
    steps=[]
    for name,chart in COMPONENTS:
        existing=[{'name':r['name'],'namespace':r['namespace'],'chart':r['chart'],'status':r['status']} for r in releases if chart in r.get('chart','')]
        steps.append({'component':name,'action':'inspect-existing-and-plan-update' if existing else 'discover-before-planning-install','existing':existing,'ownership':'Must be verified before adoption or upgrade; never blindly reinstall'})
    floor={'databasePVCs':3+3*c['plannedProductionProjects']+c['plannedStagingEnvironments'],
           'cpuCores':round(1.85+2.075*c['plannedProductionProjects']+.475*c['plannedStagingEnvironments'],3),
           'memoryGiB':round(3.5+3.890625*c['plannedProductionProjects']+.890625*c['plannedStagingEnvironments'],3),
           'scope':'Conservative requests including the pinned Barman-enabled Pod contracts for every database replica; excludes operators, monitoring, builds, existing workloads, node reserves and backup storage. Not a capacity approval.'}
    return {'context':c['context'],'provider':c['provider'],'requestFloorEstimate':floor,'portalHost':'portal.'+c['baseDomain'],'databaseProfile':{'platformInstances':3,'productionInstancesPerProject':3,'stagingInstances':1,'distinctNodesRequired':True,'separatePVCPerDatabaseInstance':True},
            'steps':steps,'applyReady':False,'blockingImplementationWork':PENDING,'operatorVersions':'dependencies/artifacts.lock.json; offline release/schema locks only, target acceptance pending',
            'transfer':'No images transferred. Use registry-to-registry copy from a trusted server or offline archives on home LAN.'}


def health(c,runner=execute):
    report={'context':c['context'],'healthy':False,'acceptanceCertified':False,'scope':'Read-only portal/database structural readiness; failover, DNS/TLS and restore acceptance tests remain pending','checks':[]}
    base=['kubectl','--context',c['context'],'--request-timeout=15s']
    try:
        for ns in [c['platformNamespace'],c['projectsNamespace']]:
            deps=json.loads(runner(base+['get','deployments','-n',ns,'-o','json']))['items']
            clusters=json.loads(runner(base+['get','clusters.postgresql.cnpg.io','-n',ns,'-o','json']))['items']
            pods=json.loads(runner(base+['get','pods','-n',ns,'-o','json']))['items']
            if ns==c['platformNamespace']:
                report['checks'].append({'name':'platform deployments present','ready':bool(deps)})
                report['checks'].append({'name':'platform PostgreSQL present','ready':bool(clusters)})
            for d in deps:
                wanted=d['spec'].get('replicas',1);status=d.get('status',{});ok=wanted>0 and status.get('observedGeneration',0)>=d['metadata']['generation'] and status.get('availableReplicas',0)>=wanted and status.get('updatedReplicas',0)>=wanted
                report['checks'].append({'name':ns+'/'+d['metadata']['name'],'ready':ok})
            for db in clusters:
                name=db['metadata']['name'];wanted=db['spec']['instances']
                # The frozen portal uses this exact staging environment suffix.
                staged=bool(re.search(r'-stg-[0-9a-f]{12}-db$',name)) and ns==c['projectsNamespace']
                expected=c['stagingDatabaseInstances'] if staged else c['productionDatabaseInstances']
                ready=[p for p in pods if p['metadata'].get('labels',{}).get('cnpg.io/cluster')==name and not p['metadata'].get('deletionTimestamp') and any(x['type']=='Ready' and x['status']=='True' for x in p.get('status',{}).get('conditions',[]))]
                nodes={p['spec'].get('nodeName') for p in ready};primary=db.get('status',{}).get('currentPrimary')
                ok=wanted==expected and len(ready)==wanted and primary in {p['metadata']['name'] for p in ready} and len(nodes)==wanted and any(x['type']=='Ready' and x['status']=='True' for x in db.get('status',{}).get('conditions',[]))
                report['checks'].append({'name':ns+'/'+name,'ready':ok,'expectedInstances':expected,'readyInstances':len(ready),'distinctNodes':len(nodes)})
        report['healthy']=bool(report['checks']) and all(x['ready'] for x in report['checks'])
    except (RuntimeError,subprocess.TimeoutExpired,ValueError,KeyError) as e:report['error']=str(e)
    return report


def image_plan(destination,mode):
    if mode=='registry' and (not destination or not re.fullmatch(r'[a-z0-9.-]+(?::[0-9]{1,5})?(?:/[a-z0-9]+(?:[._-][a-z0-9]+)*)*',destination)):raise ValueError('Invalid private destination registry hostname/path')
    images=json.loads((ROOT/'images/odoo-images.lock.json').read_text())['images'];commands=[]
    for img in images:
        target=('docker://'+destination+'/odoo:'+img['id']) if mode=='registry' else ('oci-archive:image-exports/'+img['id']+'.oci.tar:'+img['id'])
        commands.append(['skopeo','copy','--all','--preserve-digests','docker://'+img['source'],target])
    return {'executed':False,'mode':mode,'commands':commands,'notes':['Run on a trusted server or home LAN, not over laptop VPN.','Use skopeo login interactively; never put passwords in command arguments or Git.','Verify destination digest / archive checksum and test pull before declaring images preserved.']}


def main():
    p=argparse.ArgumentParser(description=__doc__);sub=p.add_subparsers(dest='command',required=True)
    q=sub.add_parser('configure');q.add_argument('--output',default='deployments/local.config.json')
    for command in ['doctor','plan','health']:
        q=sub.add_parser(command);q.add_argument('--config',required=True)
        if command=='plan':q.add_argument('--offline',action='store_true')
    q=sub.add_parser('image-plan');q.add_argument('--destination');q.add_argument('--mode',choices=['registry','archive'],default='registry')
    args=p.parse_args()
    try:
        if args.command=='configure':configure(args.output);return 0
        if args.command=='image-plan':print(json.dumps(image_plan(args.destination,args.mode),indent=2));return 0
        c=load(args.config)
        if args.command=='doctor':r=inspect(c);r['applyReady']=False;r['blockingImplementationWork']=PENDING
        elif args.command=='plan':r=plan(c,None if args.offline else inspect(c))
        else:r=health(c)
        print(json.dumps(r,indent=2))
        if args.command=='doctor':return 0 if all(x['status']=='pass' for x in r['checks']) else 2
        if args.command=='health':return 0 if r['healthy'] else 2
        return 0
    except (ValueError,OSError,RuntimeError) as e:print('ERROR: '+str(e),file=sys.stderr);return 2


if __name__=='__main__':raise SystemExit(main())
