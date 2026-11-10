#!/usr/bin/env python3
"""Render owned disposable acceptance intents; simulate evidence and cleanup only."""
import argparse
import copy
import importlib.util
import json
import re
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def load(name):
    s=importlib.util.spec_from_file_location('smoke_'+name,ROOT/'scripts'/f'{name}.py')
    m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
E=load('install_engine');P=load('install_plan')
TEST='odoo-platform.io/smoke-test'
CASES=['tls','registry','database','odoo','odoo-replacement','backup','restore','failover','partition-recovery']


def render(c,policy,*,test_id,cluster_uid,image_id='20-community'):
    P.validate(c,policy)
    if not re.fullmatch('[a-f0-9]{12}',test_id) or not re.fullmatch('[A-Za-z0-9-]{8,100}',cluster_uid):raise E.Refused('Unique test ID and explicit target cluster UID required')
    if 'hmlab' in c['context'].lower() or c['baseDomain']=='cloud.odootec.com' or c['baseDomain'].endswith('.cloud.odootec.com'):raise E.Refused('Existing HMLAB target is excluded from disposable plans')
    ns=c['installation']+'-smoke-'+test_id
    if len(ns)>63:raise E.Refused('Test namespace exceeds DNS label length')
    label={E.LABEL:c['installation'],TEST:test_id}
    def resource(api,kind,name,spec=None,namespace=True):
        o={'apiVersion':api,'kind':kind,'metadata':{'name':name,'labels':dict(label)}}
        if namespace:o['metadata']['namespace']=ns
        if spec is not None:o['spec']=spec
        return o
    base=load('bootstrap').objects(c)
    db=copy.deepcopy(next(o for o in base if o['kind']=='Cluster'))
    db['metadata']={'name':'probe-db','namespace':ns,'labels':dict(label)}
    db['spec']['storage']['size']='5Gi'
    db['spec']['bootstrap']={'initdb':{'database':'odoo','owner':'odoo'}}
    db['spec']['inheritedMetadata']={'labels':dict(label)}
    db['spec']['plugins'][0]['parameters']['barmanObjectName']='probe-store'
    store=copy.deepcopy(next(o for o in base if o['kind']=='ObjectStore'))
    store['metadata']={'name':'probe-store','namespace':ns,'labels':dict(label)}
    store['spec']['configuration']['destinationPath']='s3://'+c['backup']['bucket']+'/'+c['installation']+'/smoke/'+test_id
    # Never expire/delete old or test object versions automatically.
    store['spec'].pop('retentionPolicy',None)
    if policy['backupTrust']['mode']=='secretCA':
        store['spec']['configuration']['endpointCA']={'name':policy['backupTrust']['caSecret'],'key':policy['backupTrust']['caKey']}
    restore=copy.deepcopy(db);restore['metadata']['name']='probe-restore'
    restore['spec']['instances']=1;restore['spec'].pop('plugins')
    restore['spec']['bootstrap']={'recovery':{'source':'probe-source'}}
    restore['spec']['externalClusters']=[{'name':'probe-source','plugin':{'name':'barman-cloud.cloudnative-pg.io','parameters':{'barmanObjectName':'probe-store','serverName':'probe-db'}}}]
    images=json.loads((ROOT/'images/odoo-images.lock.json').read_text())['images']
    selected=next((x for x in images if x['id']==image_id),None)
    if not selected:raise E.Refused('Unknown locked image selection')
    image=c['registry']['destination']+'/odoo@'+selected['source'].split('@',1)[1]
    def deployment(name,cluster):
        env=[{'name':'HOST','value':cluster+'-rw'},{'name':'USER','valueFrom':{'secretKeyRef':{'name':cluster+'-app','key':'username'}}},{'name':'PASSWORD','valueFrom':{'secretKeyRef':{'name':cluster+'-app','key':'password'}}}]
        return resource('apps/v1','Deployment',name,{'replicas':1,'selector':{'matchLabels':{**label,'app':name}},'template':{'metadata':{'labels':{**label,'app':name}},'spec':{'automountServiceAccountToken':False,'imagePullSecrets':[{'name':c['registry']['pullSecret']}],'containers':[{'name':'odoo','image':image,'env':env,'ports':[{'containerPort':8069}],'resources':{'requests':{'cpu':'250m','memory':'512Mi','ephemeral-storage':'256Mi'},'limits':{'cpu':'1','memory':'1Gi','ephemeral-storage':'1Gi'}},'readinessProbe':{'httpGet':{'path':'/web/login','port':8069},'initialDelaySeconds':10,'periodSeconds':5,'timeoutSeconds':3}}]}}})
    gateway=resource('gateway.networking.k8s.io/v1','Gateway','probe-gateway',{'gatewayClassName':c['installation']+'-envoy','listeners':[{'name':'https','hostname':'*.'+c['baseDomain'],'protocol':'HTTPS','port':443,'tls':{'mode':'Terminate','certificateRefs':[{'name':policy['tls']['secretName']}]},'allowedRoutes':{'namespaces':{'from':'Same'}}}]})
    host='smoke-'+test_id+'.'+c['baseDomain']
    route=resource('gateway.networking.k8s.io/v1','HTTPRoute','probe-odoo',{'parentRefs':[{'name':'probe-gateway','sectionName':'https'}],'hostnames':[host],'rules':[{'backendRefs':[{'name':'probe-odoo','port':8069}]}]})
    service=resource('v1','Service','probe-odoo',{'selector':{**label,'app':'probe-odoo'},'ports':[{'port':8069,'targetPort':8069}]})
    backup=resource('postgresql.cnpg.io/v1','Backup','probe-backup',{'cluster':{'name':'probe-db'},'method':'plugin','pluginConfiguration':{'name':'barman-cloud.cloudnative-pg.io'}})
    objects=[resource('v1','Namespace',ns,namespace=False),store,db,gateway,deployment('probe-odoo','probe-db'),service,route,backup,restore,deployment('probe-restored-odoo','probe-restore')]
    canary={'recordSHA256':E.sha({'test':test_id,'record':'new synthetic record only'}),'attachmentSHA256':E.sha({'test':test_id,'attachment':'new synthetic bytes only'})}
    phases=[{'id':case,'timeoutSeconds':900 if case in ['restore','partition-recovery'] else 300,'dependsOn':CASES[:i]} for i,case in enumerate(CASES)]
    secret_refs=[{'namespace':ns,'name':c['registry']['pullSecret']},{'namespace':ns,'name':c['backup']['existingSecret']},{'namespace':ns,'name':policy['tls']['secretName']}]
    if policy['backupTrust']['mode']=='secretCA':secret_refs.append({'namespace':ns,'name':policy['backupTrust']['caSecret'],'expectedSHA256':policy['backupTrust']['caSHA256']})
    return {'schemaVersion':1,'context':c['context'],'clusterUID':cluster_uid,'installation':c['installation'],'testID':test_id,'namespace':ns,'storageClass':c['storageClass'],'csiDriver':'dobs.csi.digitalocean.com','configSHA256':E.sha(c),'policySHA256':E.sha(policy),'image':image,'host':host,'objects':objects,'phases':phases,'canary':canary,
        'actions':{'tls':'Validate SNI, DNS, trusted chain and expiry against the disposable Gateway only',
          'registry':'Pull locked image in disposable Odoo Pods; verify actual imageID and linux/amd64',
          'database':'Wait for three Ready database Pods on distinct workers with independent PVCs',
          'odoo':'Initialize only the disposable database; login and write synthetic record, attachment and session canaries',
          'odoo-replacement':'Replace only receipt-bound disposable Odoo Pod; recheck session and byte hashes',
          'backup':'Request probe-backup only after committed canaries; verify complete backup identity and object readback',
          'restore':'Create probe-restore only after backup success; start separate Odoo against restored database and compare canaries',
          'failover':'Controlled disposable primary replacement only; same rw endpoint must accept committed writes',
          'partition-recovery':'Fault only receipt-bound disposable database; prove old primary fenced and writes recover; remove fault before cleanup'},
        'creationOrder':[['Namespace'],['ObjectStore','Cluster:probe-db','Gateway'],['Deployment:probe-odoo','Service','HTTPRoute'],['Backup'],['Cluster:probe-restore'],['Deployment:probe-restored-odoo']],
        'secretReferences':secret_refs,
        'cleanupPolicy':{'uidPreconditions':True,'deletePVCsOnlyAfterPodsGone':True,'deleteNamespaceOnlyWhenEmpty':True,'deletePV':False,'forceDetach':False,'removeFinalizers':False,'deleteObjectVersions':False},
        'applyEnabled':False,'providerAcceptance':False,'blockers':['No live runner or fault injector exists; resource creation is not authorized','Secure namespace credential replication, inherited network policy and admission/capacity approval required before any live test','Image destination pull, addon initialization and real probe adapters still require Task 3/provider acceptance','Separate disposable Gateway may incur LoadBalancer cost; review before later authorization']}


def evaluate(plan,case,v,prior):
    """Semantic checks on sanitized synthetic observations; not a live probe."""
    canary=plan['canary']
    def bytes_match():return all(v.get(k)==value for k,value in canary.items())
    if case=='tls':return v.get('host')==plan['host'] and v.get('dnsMatchesGateway') is True and v.get('chainTrusted') is True and v.get('remainingSeconds',0)>=604800 and v.get('httpStatus')==200
    if case=='registry':return v.get('image')==plan['image'] and v.get('pulled') is True and v.get('platform')=='linux/amd64'
    if case=='database':return all(len(v.get(k,[]))==3 and len(set(v[k]))==3 and all(isinstance(x,str) and x for x in v[k]) for k in ['workerUIDs','pvcUIDs']) and bool(v.get('clusterUID')) and v.get('readyInstances')==3 and bool(v.get('primaryUID')) and v.get('endpoint')=='probe-db-rw'
    if case in ['odoo','odoo-replacement']:
        good=bytes_match() and v.get('loggedIn') is True and v.get('websocketStatus')==101 and v.get('attachmentStorage')=='postgresql' and v.get('sessionStorage')=='postgresql' and bool(v.get('podUID'))
        if case=='odoo-replacement':good=good and v.get('podUID')!=prior['odoo']['podUID'] and v.get('sameSession') is True
        return good
    if case=='backup':return bool(v.get('backupUID')) and v.get('phase')=='completed' and v.get('objectReadbackVerified') is True and bool(v.get('versionID')) and bool(re.fullmatch('[a-f0-9]{64}',v.get('archiveSHA256',''))) and v.get('canariesCommitted') is True
    if case=='restore':return bytes_match() and bool(v.get('clusterUID')) and v.get('clusterUID')!=prior['database']['clusterUID'] and v.get('sourceBackupUID')==prior['backup']['backupUID'] and v.get('databaseName')=='probe-restore' and v.get('odooStarted') is True and v.get('loggedIn') is True and v.get('sourceVersionID')==prior['backup']['versionID']
    if case=='failover':return bytes_match() and v.get('newPrimaryUID') not in [None,'',prior['database']['primaryUID']] and v.get('endpoint')=='probe-db-rw' and v.get('writeReadbackVerified') is True and 0<=v.get('rtoSeconds',-1)<=300 and v.get('lostCommittedCanaries')==0
    if case=='partition-recovery':return bytes_match() and v.get('oldPrimaryFenced') is True and v.get('singleWritablePrimary') is True and v.get('faultRemoved') is True and v.get('writeReadbackVerified') is True and v.get('recoveredInstances')==3
    raise E.Refused('Unknown smoke case')


def simulate(plan,journal,evidence,*,now=0):
    if plan.get('applyEnabled') is not False or plan.get('providerAcceptance') is not False:raise E.Refused('Only a disabled smoke plan can be simulated')
    if [x['id'] for x in plan['phases']]!=CASES or any(x['dependsOn']!=CASES[:i] or not 1<=x['timeoutSeconds']<=900 for i,x in enumerate(plan['phases'])):raise E.Refused('Invalid smoke sequence/deadline')
    with journal.locked():
        state=journal.read()
        if state and state['planSHA256']!=E.sha(plan):raise E.Refused('Smoke plan or target changed')
        if state is None:
            state={'revision':0,'planSHA256':E.sha(plan),'status':'running','results':{},'deadlines':{},'observations':{}}
        if state['status']!='running':return copy.deepcopy(state)
        for phase in plan['phases']:
            case=phase['id']
            if case in state['results']:continue
            state['deadlines'].setdefault(case,now+phase['timeoutSeconds'])
            item=evidence.get(case)
            if item is None:
                if now>=state['deadlines'][case]:state['status']='timeout'
                journal.save(state,state['revision']);return copy.deepcopy(state)
            if set(item)!={'planSHA256','clusterUID','testID','observedAt','values'} or item['planSHA256']!=E.sha(plan) or item['clusterUID']!=plan['clusterUID'] or item['testID']!=plan['testID'] or not now-60<=item['observedAt']<=now or now>=state['deadlines'][case]:
                raise E.Refused('Stale, unbound or late smoke evidence')
            good=evaluate(plan,case,item['values'],state['observations'])
            # Persist no cookies, record/attachment bytes, auth headers or arbitrary logs.
            allowed={'podUID','primaryUID','backupUID','versionID','clusterUID'}
            state['observations'][case]={k:v for k,v in item['values'].items() if k in allowed}
            state['results'][case]='pass' if good else 'fail'
            if not good:state['status']='failed'
            journal.save(state,state['revision'])
            if not good:return copy.deepcopy(state)
        state['status']='simulated-pass';state['providerAcceptance']=False
        journal.save(state,state['revision']);return copy.deepcopy(state)


def receipt(plan,obj):
    m=obj['metadata'];namespace=m.get('namespace')
    if m.get('labels',{}).get(TEST)!=plan['testID'] or m.get('labels',{}).get(E.LABEL)!=plan['installation'] or not all(E.identity(obj).values()):raise E.Refused('Disposable ownership/identity missing')
    if obj['kind']=='Namespace':
        if m['name']!=plan['namespace']:raise E.Refused('Wrong disposable namespace')
    elif namespace!=plan['namespace']:raise E.Refused('Cleanup crosses disposable namespace')
    if obj['kind'] in ['PersistentVolume','VolumeAttachment']:raise E.Refused('No PV/attachment mutation receipts')
    roots={E.key(o) for o in plan['objects']}
    if E.key(obj) not in roots:raise E.Refused('Generated child needs a verified parent ownership chain')
    return {'key':E.key(obj),'identity':E.identity(obj),'contentSHA256':E.sha(E.content(obj)),'planSHA256':E.sha(plan)}


def child_receipt(plan,obj,parent,*,storage_class=None,reclaim_policy=None,volume=None):
    # Operator-created child must carry an exact UID controller reference to a root receipt.
    m=obj['metadata'];refs=m.get('ownerReferences',[])
    if parent['planSHA256']!=E.sha(plan) or parent['key'] not in {E.key(o) for o in plan['objects']} or not any(r.get('uid')==parent['identity']['uid'] and r.get('controller') is True and r.get('name')==parent['key'].split('|')[-1] and r.get('kind')==parent['key'].split('|')[1] for r in refs):raise E.Refused('Generated child parent receipt differs')
    if obj['kind'] not in ['Pod','PersistentVolumeClaim','Secret','Service'] or m.get('namespace')!=plan['namespace'] or m.get('labels',{}).get(TEST)!=plan['testID'] or m.get('labels',{}).get(E.LABEL)!=plan['installation'] or not all(E.identity(obj).values()):raise E.Refused('Child scope or identity differs')
    if obj['kind']=='PersistentVolumeClaim' and (not storage_class or obj.get('spec',{}).get('storageClassName')!=storage_class or reclaim_policy!='Delete'):raise E.Refused('PVC needs reviewed Delete storage class')
    if obj['kind']=='PersistentVolumeClaim':
        if not volume or set(volume)!={'name','uid','claimUID','driver','storageClass','reclaimPolicy'} or not volume['uid'] or volume['name']!=obj['spec'].get('volumeName') or volume['claimUID']!=m['uid'] or volume['driver']!=plan['csiDriver'] or volume['storageClass']!=plan['storageClass'] or volume['reclaimPolicy']!='Delete':raise E.Refused('Bound CSI volume/claim identity evidence required')
    # Secret bytes are deliberately not hashed/stored; namespace deletion still waits on UID.
    return {'key':E.key(obj),'identity':E.identity(obj),'contentSHA256':None if obj['kind']=='Secret' else E.sha(E.content(obj)),'planSHA256':E.sha(plan),'parentUID':parent['identity']['uid'], 'volume':copy.deepcopy(volume) if obj['kind']=='PersistentVolumeClaim' else None}


def cleanup(plan,receipts,inventory,*,cluster_uid,complete_inventory=False,fault_removed=False,storage_inventory_complete=False,remaining_volume_uids=None,remaining_attachment_volume_uids=None):
    """Return simulated UID/RV-bound delete intents. Never performs deletion.
    The caller supplies a COMPLETE disposable-namespace inventory, not a filtered list.
    """
    if cluster_uid!=plan['clusterUID'] or not complete_inventory or not fault_removed:raise E.Refused('Cleanup requires target, complete inventory and fault removal evidence')
    known={r['key']:r for r in receipts}
    if len(known)!=len(receipts):raise E.Refused('Duplicate cleanup receipt')
    current={E.key(o):o for o in inventory}
    if len(current)!=len(inventory):raise E.Refused('Duplicate inventory object')
    tracked={r['volume']['uid'] for r in receipts if r.get('volume')}
    remaining=set(remaining_volume_uids or []) | set(remaining_attachment_volume_uids or [])
    waiting=sorted(tracked & remaining)
    intents=[]
    for k,o in current.items():
        r=known.get(k)
        if not r or r['planSHA256']!=E.sha(plan) or E.identity(o)!=r['identity']:raise E.Refused('Unreceipted or replaced resource blocks cleanup')
        m=o['metadata']
        if m.get('labels',{}).get(TEST)!=plan['testID'] or m.get('labels',{}).get(E.LABEL)!=plan['installation']:raise E.Refused('Cleanup ownership changed')
        if o['kind']=='Namespace':
            if m['name']!=plan['namespace']:raise E.Refused('Wrong namespace')
            if len(current)>1 or not storage_inventory_complete or waiting:continue
        elif m.get('namespace')!=plan['namespace']:raise E.Refused('Cleanup escaped namespace')
        if o['kind'] in ['PersistentVolume','VolumeAttachment']:raise E.Refused('Forbidden cleanup kind')
        if o['kind']=='PersistentVolumeClaim' and any(x['kind'] in ['Pod','Cluster','Deployment','Job','StatefulSet'] for x in inventory):continue
        if m.get('deletionTimestamp'):continue  # Wait; never strip finalizers.
        if r['contentSHA256'] is not None and E.sha(E.content(o))!=r['contentSHA256']:raise E.Refused('Cleanup resource content drifted')
        intents.append({'key':k,'preconditions':r['identity'],'action':'simulate-delete'})
    return {'applyEnabled':False,'providerAcceptance':False,'intents':intents,'remaining':len(current),'waitingForStorageUIDs':waiting,'storageInventoryComplete':storage_inventory_complete,'complete':not current and storage_inventory_complete and not waiting,'deleteObjectVersions':False}


if __name__=='__main__':
    q=argparse.ArgumentParser(description=__doc__)
    for a in ['config','policy','test-id','cluster-uid','output']:q.add_argument('--'+a,required=True)
    a=q.parse_args()
    try:
        p=render(json.loads(Path(a.config).read_text()),json.loads(Path(a.policy).read_text()),test_id=a.test_id,cluster_uid=a.cluster_uid)
        out=Path(a.output)
        if out.exists():raise E.Refused('Output exists; render separately for review')
        out.parent.mkdir(parents=True,exist_ok=True);out.write_text(json.dumps(p,indent=2)+'\n')
        print(json.dumps({'rendered':True,'applyEnabled':False,'providerAcceptance':False,'planSHA256':E.sha(p)}))
    except (E.Refused,ValueError,OSError):q.exit(2,'Disposable offline plan refused; no deployment occurred.\n')
