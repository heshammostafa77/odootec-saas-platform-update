#!/usr/bin/env python3
"""Render a bootstrap preview offline. Never invokes kubectl, Helm install or APIs."""
import argparse,copy,hashlib,importlib.util,json,re,shutil,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
STORE_DATABASE='odootec-store-db'  # apps/store/chart default for the release odootec-store
spec=importlib.util.spec_from_file_location('platform_config',Path(__file__).with_name('platform.py'))
configmod=importlib.util.module_from_spec(spec);spec.loader.exec_module(configmod)


# stopDelay is also the Pod grace period: it caps the CNPG 1.30 old-primary shutdown hang after a
# failover with the Barman plugin (docs/security/CNPG-OLD-PRIMARY-SHUTDOWN-HANG.md).
SHUTDOWN_BOUNDS={'stopDelay':300,'smartShutdownTimeout':30}
def postgres_image():
    spec=importlib.util.spec_from_file_location('bootstrap_images',ROOT/'scripts/dependency_images.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    return m.pin('ghcr.io/cloudnative-pg/postgresql:18.6-system-trixie',json.loads((ROOT/'dependencies/artifacts.lock.json').read_text()))


def objects(c):
    configmod.validate(c);ns=c['platformNamespace'];install=c['installation']
    label={'odoo-platform.io/installation':install,'app.kubernetes.io/managed-by':'odoo-platform-installer'}
    def obj(api,kind,name,namespace=None,specification=None):
        result={'apiVersion':api,'kind':kind,'metadata':{'name':name,'labels':dict(label)}}
        if namespace:result['metadata']['namespace']=namespace
        if specification is not None:result['spec']=specification
        return result
    items=[obj('v1','Namespace',ns),obj('v1','Namespace',c['projectsNamespace']),obj('v1','Namespace',c['storeNamespace']),obj('v1','Namespace',c['transferNamespace'])]
    # Every namespace enforces Pod Security restricted (security review N8). Each object has its own
    # label dict: a shared one used to put the label on every object.
    for namespace in items:namespace['metadata']['labels']['pod-security.kubernetes.io/enforce']='restricted'
    journal=obj('v1','ConfigMap',install+'-cloud-reservations',c['projectsNamespace'])
    journal['data']={'journal':json.dumps({'schemaVersion':1,'active':None,'entries':{}})}
    items.append(journal)  # initial state only; future updates must preserve installed data/UID
    items.append(obj('gateway.networking.k8s.io/v1','GatewayClass',install+'-envoy',specification={'controllerName':'gateway.envoyproxy.io/gatewayclass-controller'}))
    items.append(obj('gateway.networking.k8s.io/v1','Gateway',install+'-gateway',ns,{'gatewayClassName':install+'-envoy','listeners':[
        {'name':'http','protocol':'HTTP','port':80,'allowedRoutes':{'namespaces':{'from':'Same'}}},
        {'name':'https','hostname':'*.'+c['baseDomain'],'protocol':'HTTPS','port':443,'tls':{'mode':'Terminate','certificateRefs':[{'name':install+'-wildcard-tls'}]},'allowedRoutes':{'namespaces':{'from':'Selector','selector':{'matchExpressions':[{'key':'kubernetes.io/metadata.name','operator':'In','values':[ns,c['projectsNamespace'],c['storeNamespace']]}]}}}}]}))
    store={'configuration':{'destinationPath':'s3://'+c['backup']['bucket']+'/'+install+'/postgres','endpointURL':c['backup']['endpoint'],
        's3Credentials':{'accessKeyId':{'name':c['backup']['existingSecret'],'key':'ACCESS_KEY_ID'},'secretAccessKey':{'name':c['backup']['existingSecret'],'key':'ACCESS_SECRET_KEY'}},'wal':{'compression':'gzip'},'data':{'compression':'gzip'}},'retentionPolicy':'30d','instanceSidecarConfiguration':{'resources':{'requests':{'cpu':'100m','memory':'128Mi','ephemeral-storage':'256Mi'},'limits':{'cpu':'500m','memory':'256Mi','ephemeral-storage':'1Gi'}}}}
    items.append(obj('barmancloud.cnpg.io/v1','ObjectStore',install+'-backup',ns,store))
    items.append(obj('postgresql.cnpg.io/v1','Cluster','platform-db',ns,{
        'instances':c['platformDatabaseInstances'],'imageName':postgres_image(),'enableSuperuserAccess':False,
        **SHUTDOWN_BOUNDS,
        'resources':{'requests':{'cpu':'500m','memory':'1Gi','ephemeral-storage':'256Mi'},'limits':{'cpu':'2','memory':'2Gi','ephemeral-storage':'1Gi'}},
        'affinity':{'topologyKey':'kubernetes.io/hostname','podAntiAffinityType':'required'},
        'postgresql':{'parameters':{'shared_buffers':'512MB','effective_cache_size':'1GB','work_mem':'4MB','maintenance_work_mem':'64MB','max_connections':'100'}},
        'bootstrap':{'initdb':{'database':'platform','owner':'platform'}},'storage':{'storageClass':c['storageClass'],'size':'10Gi'},
        'plugins':[{'name':'barman-cloud.cloudnative-pg.io','isWALArchiver':True,'parameters':{'barmanObjectName':install+'-backup'}}]}))
    items.append(obj('postgresql.cnpg.io/v1','ScheduledBackup',install+'-daily',ns,{'schedule':'0 0 1 * * *','backupOwnerReference':'self','cluster':{'name':'platform-db'},'method':'plugin','pluginConfiguration':{'name':'barman-cloud.cloudnative-pg.io'}}))
    # Store database: the same HA and backup design as on HMLAB (apps/store/infra), with WAL and daily
    # base backups in the installation's Spaces bucket.
    store_ns=c['storeNamespace'];store_backup=copy.deepcopy(store)
    store_backup['configuration']['destinationPath']='s3://'+c['backup']['bucket']+'/'+install+'/store-postgres'
    items.append(obj('barmancloud.cnpg.io/v1','ObjectStore',install+'-store-backup',store_ns,store_backup))
    items.append(obj('postgresql.cnpg.io/v1','Cluster',STORE_DATABASE,store_ns,{
        'instances':2,'imageName':postgres_image(),'enableSuperuserAccess':False,
        **SHUTDOWN_BOUNDS,
        'resources':{'requests':{'cpu':'100m','memory':'256Mi','ephemeral-storage':'256Mi'},'limits':{'memory':'1Gi','ephemeral-storage':'1Gi'}},
        'affinity':{'topologyKey':'kubernetes.io/hostname','podAntiAffinityType':'required'},
        'bootstrap':{'initdb':{'database':'odootec_store','owner':'odootec_store'}},'storage':{'storageClass':c['storageClass'],'size':'5Gi'},
        'plugins':[{'name':'barman-cloud.cloudnative-pg.io','isWALArchiver':True,'parameters':{'barmanObjectName':install+'-store-backup'}}]}))
    items.append(obj('postgresql.cnpg.io/v1','ScheduledBackup',install+'-store-daily',store_ns,{'schedule':'0 30 1 * * *','backupOwnerReference':'self','cluster':{'name':STORE_DATABASE},'method':'plugin','pluginConfiguration':{'name':'barman-cloud.cloudnative-pg.io'}}))
    return items


def image_references(c):
    inventory=json.loads((ROOT/'images/odoo-images.lock.json').read_text())['images']
    return [{'id':x['id'],'target':c['registry']['destination']+'/odoo@'+x['source'].split('@',1)[1],'copyVerified':False} for x in inventory]


def render(c,directory):
    configmod.validate(c);out=Path(directory)
    if out.exists():raise ValueError('Output exists; render into a new directory and compare rather than overwrite')
    out.mkdir(parents=True)
    manifests={'apiVersion':'v1','kind':'List','items':objects(c)}
    files={'bootstrap.resources.json':manifests,'target-images.json':image_references(c)}
    for name,value in files.items():(out/name).write_text(json.dumps(value,indent=2)+'\n')
    filesums={str(p.relative_to(out)).replace('\\','/'):hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(out.rglob('*')) if p.is_file()}
    result={'context':c['context'],'rendered':True,'executed':False,'installationReady':False,'mode':'bootstrap-preview-only',
      'portalHost':'portal.'+c['baseDomain'],'existingPortal':'portal.cloud.odootec.com is not changed or repointed',
      'sha256':filesums,
      'portal':'Installed separately from apps/portal with Helm (deploy.py portal-plan / portal-install)',
      'requirements':['Compatible CNPG/Barman, Gateway API/Envoy controllers must be installed first','TLS wildcard Secret and bootstrap/backup credential Secrets must exist through a secure flow','Selected CSI class/reclaim policy and independent backup endpoint need target validation'],
      'blockedFeatures':configmod.PENDING,
      'recovery':'Fresh solution bootstrap only. No existing Odoo database/attachment/session restore.'}
    (out/'render-report.json').write_text(json.dumps(result,indent=2)+'\n')
    return result


def reconcile(desired,existing):
    """Offline, resourceVersion-aware intent diff; never adopts or performs writes."""
    found={}
    def key(o):return (o['apiVersion'],o['kind'],o['metadata'].get('namespace',''),o['metadata']['name'])
    for o in existing:
        k=key(o)
        if k in found:raise ValueError('Duplicate observed identity')
        found[k]=o
    steps=[]
    for want in desired:
        k=key(want);have=found.get(k);action='create'
        if have:
            owner=want['metadata']['labels']['odoo-platform.io/installation']
            if have['metadata'].get('labels',{}).get('odoo-platform.io/installation')!=owner or have['metadata'].get('labels',{}).get('app.kubernetes.io/managed-by')!='odoo-platform-installer' or have['metadata'].get('annotations',{}).get('meta.helm.sh/release-name'):action='blocked-foreign-owner'
            elif have.get('spec')==want.get('spec'):action='unchanged'
            elif want['kind']=='Cluster' and (have.get('spec',{}).get('storage')!=want['spec'].get('storage') or have.get('spec',{}).get('bootstrap')!=want['spec'].get('bootstrap') or have.get('spec',{}).get('imageName')!=want['spec'].get('imageName')):action='blocked-database-storage-bootstrap-or-image-change'
            elif want['kind']=='Cluster' and want['spec']['instances']<have.get('spec',{}).get('instances',0):action='blocked-replica-reduction'
            elif want['kind']=='ObjectStore' and have.get('spec',{}).get('configuration',{}).get('destinationPath')!=want['spec']['configuration']['destinationPath']:action='blocked-backup-destination-change'
            else:action='review-update'
        steps.append({'apiVersion':k[0],'kind':k[1],'namespace':k[2],'name':k[3],'action':action,'resourceVersion':have.get('metadata',{}).get('resourceVersion') if have else None})
    # Unmentioned existing objects are never a deletion instruction.
    return {'executed':False,'applyEnabled':False,'steps':steps,'deletions':[]}


def main():
    p=argparse.ArgumentParser(description=__doc__);q=p.add_subparsers(dest='command',required=True)
    s=q.add_parser('render');s.add_argument('--config',required=True);s.add_argument('--output',required=True)
    s=q.add_parser('diff');s.add_argument('--config',required=True);s.add_argument('--observed',required=True)
    a=p.parse_args()
    try:
        c=configmod.load(a.config)
        if a.command=='render':r=render(c,a.output)
        else:
            existing=json.loads(Path(a.observed).read_text(encoding='utf-8-sig'));r=reconcile(objects(c),existing['items'])
        print(json.dumps(r,indent=2));return 0
    except (ValueError,OSError,KeyError,TypeError) as e:print('ERROR: '+str(e),file=sys.stderr);return 2
if __name__=='__main__':raise SystemExit(main())
