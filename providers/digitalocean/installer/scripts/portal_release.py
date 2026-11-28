"""Install the shared platform with Helm, exactly as on HMLAB (docs/PORTAL-PROVIDERS.md, phase 7).

The portal, its Shell assets, the Store, the SFTP import gateway and the React UI come from this
repository's charts with DigitalOcean values. `plan` renders them offline into a private directory
and records a digest. `install` refuses unless an exact grant names that digest, re-renders to prove
nothing changed, then runs `helm upgrade --install` for each release in order.
"""
import json,os,subprocess,tempfile
from pathlib import Path
from deployment_common import ROOT,Refused,command,digest,file_digest,private_write

REPO=ROOT.parents[2]
PROFILE=REPO/'environments/digitalocean/values-digitalocean.yaml'
CHART_PATHS={'terminal':'apps/portal/terminal-chart','portal':'apps/portal/chart','store':'apps/store/chart',
             'sftp':'apps/sftp-gateway/chart','ui':'apps/ui/chart'}
CHARTS={key:REPO/path for key,path in CHART_PATHS.items()}
# Shell assets before the portal mounts them; the Store and the gateway after the portal they call; the UI last.
ORDER=['terminal','portal','store','sftp','ui']
SOURCES=['apps/portal','apps/ui','apps/store','apps/sftp-gateway','environments/digitalocean']
STORE_RELEASE='odootec-store'  # its database is bootstrap.STORE_DATABASE (odootec-store-db)


def names(c):
    install=c['installation']
    return {'terminal':install+'-terminal-assets','portal':install,'store':STORE_RELEASE,'sftp':install+'-sftp','ui':install+'-ui'}


def namespaces(c):
    return {'terminal':c['platformNamespace'],'portal':c['platformNamespace'],'store':c['storeNamespace'],
            'sftp':c['transferNamespace'],'ui':c['platformNamespace']}


def operator(bundle):
    """The CloudNativePG operator Deployment the bootstrap installed (the platform namespace, not cnpg-system)."""
    step=next(s for s in bundle['bootstrapPlan']['steps'] if s['id']=='cloudnative-pg')
    deployment=next(o for o in step['objects'] if o['kind']=='Deployment')
    return deployment['metadata']['namespace'],deployment['metadata']['name']


def overrides(bundle):
    """Installation values layered over the charts' defaults. Secret names only."""
    c=bundle['config'];install,ns,domain=c['installation'],c['platformNamespace'],c['baseDomain']
    policy=bundle['deploymentPolicy'];portal=bundle['descriptor']['config'];secret=lambda kind:install+'-'+kind
    cnpg_ns,cnpg=operator(bundle);release=names(c);space=namespaces(c);host='portal.'+domain
    github={k:portal[k] for k in ['owner','installationId','personal','allowedUsers','prometheusUrl']}
    provisioning={**portal['provisioning'],'existingSecret':c['secretRefs']['connect'],
      'stagingCapacity':{**portal['provisioning']['stagingCapacity'],'operatorNamespace':cnpg_ns,'operatorDeployment':cnpg}}
    provisioning['backups']={**provisioning['backups'],'sftp':{'enabled':True,'host':'sftp.'+domain,'port':2222,
      'apiUrl':'https://'+release['sftp']+'.'+space['sftp']+'.svc:9443','caSecret':secret('sftp-ca'),'tokenSecret':secret('sftp-token'),
      'projectAccess':True,'allowProduction':True,'maxUploadBytes':3221225472,'importMaxExpandedBytes':3221225472,
      'importScratchSize':'16Gi','importDatabaseSize':'10Gi'}}
    return {
      'terminal':{'name':release['terminal']},
      'portal':{'baseDomain':domain,'portalHost':host,'image':policy['portalImage'],
        'auth':{'existingSecret':c['secretRefs']['bootstrap']},
        'gateway':{'enabled':True,'name':install+'-gateway','namespace':ns,'httpsListener':'https','httpListener':'http','redirect':True},
        'postgres':{'clusterName':'platform-db','instances':c['platformDatabaseInstances'],'storageClass':c['storageClass']},
        'terminal':{'configMap':release['terminal']},
        # The Store reads the SaaS report and calls the managed SaaS API on the internal port.
        'saasStoreReportSecret':secret('saas-report'),'saasStoreReportUrl':'http://'+release['store']+'-internal.'+space['store']+'.svc:4174',
        'managedSaasSecret':secret('managed-saas'),
        'networkPolicy':{'gatewayNamespace':ns,'database':{'enabled':True,'operatorNamespace':cnpg_ns},
          'internalClients':[{'namespace':space['store'],'podLabels':{'app.kubernetes.io/name':'odootec-store'}}]},
        'github':{**github,'enabled':True,'existingSecret':c['github']['existingSecret'],'provisioning':provisioning}},
      'store':{'host':'store.'+domain,'image':policy['storeImage'],'imagePullSecret':c['registry']['pullSecret'],
        'cnpgCluster':STORE_RELEASE+'-db','preview':False,'acceptRequests':True,'initializeSchema':True,'trustProxy':1,'csp':'enforce',
        'smtpSecret':secret('store-smtp'),'hmlabSecret':secret('store-tenant'),'reportingSecret':secret('saas-report'),
        'mfaSecret':secret('store-mfa'),'managedHmlabSecret':secret('managed-saas'),
        'gateway':{'name':install+'-gateway','namespace':ns,'listener':'https','hsts':'max-age=31536000'},
        'hmlabApi':{'managedUrl':'http://'+release['portal']+'-internal.'+ns+'.svc:8081'},
        'internalApi':{'port':4174,'publicFallback':False},
        'networkPolicy':{'enabled':True,'gatewayNamespace':ns,'defaultDenyIngress':True,
          'internalClients':[{'namespace':ns,'podLabels':{'app.kubernetes.io/instance':release['portal']}}],
          'database':{'enabled':True,'operatorNamespace':cnpg_ns}}},
      'sftp':{'image':policy['sftpImage'],'imagePullSecrets':[{'name':c['registry']['pullSecret']}],'storageClass':c['storageClass'],
        'stagingStorage':'32Gi','stagingCapacityBytes':25769803776,'hostKeySecret':secret('sftp-host-key'),'tlsSecret':secret('sftp-tls'),
        'tokenSecret':secret('sftp-token'),'portalNamespace':ns,'portalRelease':release['portal'],
        'sourceCIDRs':policy['sftpSourceCIDRs'],'requireClientIPs':True,
        # Its own DigitalOcean load balancer (about $12 a month) for port 2222.
        'loadBalancer':{'enabled':True,'annotations':{'service.beta.kubernetes.io/do-loadbalancer-name':release['sftp']}}},
      'ui':{'image':policy['portalImage'],'host':host,'gateway':{'name':install+'-gateway','namespace':ns,'listener':'https'},
            'envoyNamespace':ns,'live':{'enabled':True,'serve':True}}}


def value_files(key,path,extra=None):
    """The portal also takes the DigitalOcean profile and the operator's private values (e.g. the SFTP host fingerprint)."""
    return [*(['-f',str(PROFILE)] if key=='portal' else []),'-f',str(path),*(['-f',str(extra)] if extra and key=='portal' else [])]


def source_revision():
    revision=subprocess.run(['git','-C',str(REPO),'rev-parse','HEAD'],capture_output=True,text=True,check=True).stdout.strip()
    dirty=subprocess.run(['git','-C',str(REPO),'status','--porcelain','--',*SOURCES],capture_output=True,text=True,check=True).stdout
    if dirty.strip():raise Refused('Portal sources have uncommitted changes; plan only from a committed revision')
    # Only reviewed code: the revision must already be on main (security audit run 8).
    if subprocess.run(['git','-C',str(REPO),'merge-base','--is-ancestor',revision,'origin/main'],capture_output=True).returncode:
        raise Refused('Portal revision is not on origin/main; fetch, and plan only from a merged revision')
    return revision


def render(bundle,directory,extra=None,runner=command):
    """Render every release into directory. extra: an optional private values file (e.g. github.ownerId)."""
    c=bundle['config'];out=Path(directory);values=overrides(bundle);releases=[];space=namespaces(c)
    if not (CHARTS['ui']/'runtime/server.mjs').exists():raise Refused('Package the React UI first (npm run package in apps/ui)')
    for key in ORDER:
        path=out/(key+'.values.json');path.write_text(json.dumps(values[key],indent=2,sort_keys=True)+'\n')
        manifest=runner(['helm','template',names(c)[key],str(CHARTS[key]),'-n',space[key],*value_files(key,path,extra)])
        (out/(key+'.yaml')).write_bytes(manifest)
        releases.append({'id':key,'release':names(c)[key],'chart':CHART_PATHS[key],'namespace':space[key],
                         'valuesSHA256':file_digest(path),'manifestSHA256':file_digest(out/(key+'.yaml'))})
    return releases


def plan(bundle,output,extra=None,runner=command,revision=None):
    out=Path(output)
    if out.exists():raise Refused('Portal plan output exists; render a new reviewed plan')
    out.mkdir(parents=True)
    c=bundle['config']
    releases=render(bundle,out,extra,runner)
    value={'schemaVersion':1,'bundleSHA256':bundle['bundleSHA256'],'context':c['context'],'sourceRevision':revision or source_revision(),
           'profileSHA256':file_digest(PROFILE),'extraValuesSHA256':file_digest(extra) if extra else None,'releases':releases,
           'host':'portal.'+c['baseDomain'],'installed':False}
    private_write(out/'portal-plan.json',value)
    return value


def read(directory):
    p=Path(directory)/'portal-plan.json'
    if p.is_symlink():raise Refused('Portal plan symlink refused')
    return json.loads(p.read_text())


def install(bundle,directory,extra=None,runner=command,revision=None):
    """Caller has verified the grant for digest(read(directory)) and the target cluster identity."""
    saved=read(directory);c=bundle['config']
    if saved['bundleSHA256']!=bundle['bundleSHA256'] or saved['context']!=c['context']:raise Refused('Portal plan belongs to another bundle or target')
    if saved['sourceRevision']!=(revision or source_revision()) or saved['profileSHA256']!=file_digest(PROFILE) or \
       saved['extraValuesSHA256']!=(file_digest(extra) if extra else None):raise Refused('Portal sources changed since the reviewed plan')
    with tempfile.TemporaryDirectory() as t:
        fresh=render(bundle,t,extra,runner)
        if fresh!=saved['releases']:raise Refused('The rendered portal differs from the reviewed plan')
        results=[]
        for release in fresh:
            key=release['id']
            files=value_files(key,Path(t)/(key+'.values.json'),extra)
            runner(['helm','--kube-context',c['context'],'upgrade','--install',release['release'],str(CHARTS[key]),'-n',release['namespace'],
                    *files,'--atomic','--wait','--timeout','10m','--history-max','20'],timeout=900)
            results.append({'release':release['release'],'installed':True})
    return {'releases':results,'host':saved['host'],'providerAcceptance':False}
