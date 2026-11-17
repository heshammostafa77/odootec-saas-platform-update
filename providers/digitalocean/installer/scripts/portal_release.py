"""Install the shared portal with Helm, exactly as on HMLAB (docs/PORTAL-PROVIDERS.md, phase 7).

The portal, its Shell assets and the React UI come from this repository's charts
(apps/portal/chart, apps/portal/terminal-chart, apps/ui/chart) with the DigitalOcean
profile environments/digitalocean/values-digitalocean.yaml. `plan` renders them offline
into a private directory and records a digest. `install` refuses unless an exact grant
names that digest, re-renders to prove nothing changed, then runs `helm upgrade --install`.
"""
import json,os,subprocess,tempfile
from pathlib import Path
from deployment_common import ROOT,Refused,command,digest,file_digest,private_write

REPO=ROOT.parents[2]
PROFILE=REPO/'environments/digitalocean/values-digitalocean.yaml'
CHART_PATHS={'terminal':'apps/portal/terminal-chart','portal':'apps/portal/chart','ui':'apps/ui/chart'}
CHARTS={key:REPO/path for key,path in CHART_PATHS.items()}
ORDER=['terminal','portal','ui']  # Shell assets before the portal mounts them; the UI last.
SOURCES=['apps/portal','apps/ui','environments/digitalocean']


def names(c):
    install=c['installation']
    return {'terminal':install+'-terminal-assets','portal':install,'ui':install+'-ui'}


def overrides(bundle):
    """Installation values layered over the DigitalOcean profile. Secret names only."""
    c=bundle['config'];install,ns,host=c['installation'],c['platformNamespace'],'portal.'+c['baseDomain']
    image=bundle['deploymentPolicy']['portalImage'];portal=bundle['descriptor']['config']
    github={k:portal[k] for k in ['owner','installationId','personal','allowedUsers','prometheusUrl']}
    return {
      'terminal':{'name':names(c)['terminal']},
      'portal':{'baseDomain':c['baseDomain'],'portalHost':host,'image':image,
        'auth':{'existingSecret':c['secretRefs']['bootstrap']},
        'gateway':{'enabled':True,'name':install+'-gateway','namespace':ns,'httpsListener':'https','httpListener':'http','redirect':True},
        'postgres':{'clusterName':'platform-db','instances':c['platformDatabaseInstances'],'storageClass':c['storageClass']},
        'terminal':{'configMap':names(c)['terminal']},
        'networkPolicy':{'gatewayNamespace':ns},
        'github':{**github,'enabled':True,'existingSecret':c['github']['existingSecret'],
          'provisioning':{**portal['provisioning'],'existingSecret':c['secretRefs']['connect']}}},
      'ui':{'image':image,'host':host,'gateway':{'name':install+'-gateway','namespace':ns,'listener':'https'},
            'envoyNamespace':ns,'live':{'enabled':True,'serve':True}}}


def source_revision():
    revision=subprocess.run(['git','-C',str(REPO),'rev-parse','HEAD'],capture_output=True,text=True,check=True).stdout.strip()
    dirty=subprocess.run(['git','-C',str(REPO),'status','--porcelain','--',*SOURCES],capture_output=True,text=True,check=True).stdout
    if dirty.strip():raise Refused('Portal sources have uncommitted changes; plan only from a committed revision')
    return revision


def render(bundle,directory,extra=None,runner=command):
    """Render every release into directory. extra: an optional private values file (e.g. github.ownerId)."""
    c=bundle['config'];out=Path(directory);values=overrides(bundle);releases=[]
    if not (CHARTS['ui']/'runtime/server.mjs').exists():raise Refused('Package the React UI first (npm run package in apps/ui)')
    for key in ORDER:
        path=out/(key+'.values.json');path.write_text(json.dumps(values[key],indent=2,sort_keys=True)+'\n')
        files=[*(['-f',str(PROFILE)] if key=='portal' else []),'-f',str(path),*(['-f',str(extra)] if extra and key=='portal' else [])]
        manifest=runner(['helm','template',names(c)[key],str(CHARTS[key]),'-n',c['platformNamespace'],*files])
        (out/(key+'.yaml')).write_bytes(manifest)
        releases.append({'id':key,'release':names(c)[key],'chart':CHART_PATHS[key],'namespace':c['platformNamespace'],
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
            files=[*(['-f',str(PROFILE)] if key=='portal' else []),'-f',str(Path(t)/(key+'.values.json')),*(['-f',str(extra)] if extra and key=='portal' else [])]
            runner(['helm','--kube-context',c['context'],'upgrade','--install',release['release'],str(CHARTS[key]),'-n',release['namespace'],
                    *files,'--atomic','--wait','--timeout','10m','--history-max','20'],timeout=900)
            results.append({'release':release['release'],'installed':True})
    return {'releases':results,'host':saved['host'],'providerAcceptance':False}
