#!/usr/bin/env python3
"""Compile fresh-install portal settings and Secret references locally. No deploy."""
import argparse,copy,importlib.util,json,re
from pathlib import Path
from urllib.parse import urlsplit
ROOT=Path(__file__).resolve().parents[1]
def module(name):
 s=importlib.util.spec_from_file_location('portal_'+name,ROOT/'scripts'/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m

def compile_config(c,installer,p):
 module('install_plan').validate(c,installer)
 if set(p)!={'schemaVersion','github','images','capacity','database','snapshots','monitoring'} or p['schemaVersion']!=1:raise ValueError('Unknown portal policy fields')
 g=p['github'];cap=p['capacity'];snap=p['snapshots']
 if set(g)!={'installationId','personal','allowedUsers'} or not re.fullmatch('[0-9]{1,20}',g['installationId']) or type(g['personal']) is not bool or not isinstance(g['allowedUsers'],list) or not g['allowedUsers'] or any(not re.fullmatch('[A-Za-z0-9-]{1,39}',x) for x in g['allowedUsers']) or c['github']['owner'].lower() not in [x.lower() for x in g['allowedUsers']]:raise ValueError('Explicit fresh App installation and authorized owner logins required')
 if set(p['images'])!={'nginx'} or not re.fullmatch(re.escape(c['registry']['destination'])+r'/[a-z0-9/-]+@sha256:[a-f0-9]{64}',p['images']['nginx']):raise ValueError('Selected destination proxy image digest required')
 if set(cap)!={'maxStagingPerProject','maxStagingTotal','maxAgeSeconds','reserve'} or any(type(cap[k]) is not int or not 1<=cap[k]<=1000 for k in ['maxStagingPerProject','maxStagingTotal','maxAgeSeconds']) or cap['maxStagingTotal']<cap['maxStagingPerProject'] or set(cap['reserve'])!={'cpu','memory','ephemeral-storage'}:raise ValueError('Bounded staging and telemetry/reserve policy required')
 for k,v in cap['reserve'].items():
  if not re.fullmatch(r'[1-9][0-9]*(m|Mi|Gi)?',v):raise ValueError('Explicit positive resource reserve required')
 if set(p['database'])!={'size','checkSize'} or any(not re.fullmatch('[1-9][0-9]{0,3}Gi',x) for x in p['database'].values()):raise ValueError('Bounded database/check size required')
 if set(snap)!={'scratchSize','maxArchiveBytes'} or not re.fullmatch('[1-9][0-9]{0,3}Gi',snap['scratchSize']) or type(snap['maxArchiveBytes']) is not int or not 1048576<=snap['maxArchiveBytes']<=107374182400:raise ValueError('Bounded snapshot policy required')
 if set(p['monitoring'])!={'prometheusUrl'}:raise ValueError('Explicit monitoring origin required')
 u=urlsplit(p['monitoring']['prometheusUrl'])
 if u.scheme not in ['http','https'] or u.username or u.password or u.query or u.fragment or u.path not in ['', '/'] or not u.hostname or not u.hostname.endswith('.'+c['platformNamespace']+'.svc'):raise ValueError('Monitoring endpoint must be in the selected platform namespace')
 boot=module('bootstrap');refs=boot.image_references(c);worker=json.loads((ROOT/'workers/image.lock.json').read_text())
 images={x['id']:x['target'] for x in refs}
 releases=[{'id':str(v)+'-enterprise','version':str(v)+'.0','edition':'Enterprise','image':images[str(v)+'-enterprise'],'imagePullSecret':c['registry']['pullSecret'],'addonsPath':'/opt/odoo/enterprise,/opt/odoo/themes,/mnt/extra-addons','sharedStateConfigMap':'project-shared-state'+('-'+str(v) if v in [18,19] else '')} for v in [18,19,20]]
 backup={**c['backup'],'enabled':True,'prefix':c['installation']+'/projects','image':c['registry']['destination']+'/snapshot-worker@'+worker['manifestDigest'],'schedule':'0 1 * * *','scratchSize':snap['scratchSize'],'importScratchSize':snap['scratchSize'],'importDatabaseSize':p['database']['checkSize']}
 trust=installer['backupTrust']
 if trust['mode']=='secretCA':backup.update(caSecret=trust['caSecret'],caKey=trust['caKey'],caSHA256=trust['caSHA256'])
 settings={'namespace':c['projectsNamespace'],'baseDomain':c['baseDomain'],'storageClass':c['storageClass'],'storageSize':p['database']['size'],'buildTestDatabaseSize':p['database']['checkSize'],'buildsEnabled':True,'databaseInstances':3,'proxy':{'mode':'envoy-only','maxUploadMiB':128},
   'gatewayNamespace':c['platformNamespace'],'gatewayName':c['installation']+'-gateway','httpsListener':'https','odooImage':images['20-community'],'nginxImage':p['images']['nginx'],'postgresImage':boot.postgres_image(),'odooReleases':releases,'imagePullSecret':c['registry']['pullSecret'],'shellEnabled':True,'backups':backup,
   'cloudNetwork':copy.deepcopy(installer['network']),'buildSnapshots':{'endpoint':c['backup']['endpoint'],'bucket':c['backup']['bucket'],'region':c['backup']['region'],'prefix':c['installation']+'/builds','existingSecret':c['backup']['existingSecret'],'workerImage':backup['image'],**snap}}
 if trust['mode']=='secretCA':settings['buildSnapshots'].update(caSecret=trust['caSecret'],caKey=trust['caKey'],caSHA256=trust['caSHA256'])
 config={'installation':c['installation'],'platformNamespace':c['platformNamespace'],'origin':'https://portal.'+c['baseDomain'],'owner':c['github']['owner'],**g,'prometheusUrl':p['monitoring']['prometheusUrl'],'provisioning':settings}
 module('operator_contracts').verify_saved()
 contracts={name:json.loads((ROOT/'dependencies/operator-contracts'/f'{name}.json').read_text()) for name in ['production','staging']}
 return {'schemaVersion':1,'context':c['context'],'config':config,'contracts':contracts,'capacity':copy.deepcopy(cap),
   'secretReferences':{'github':c['github']['existingSecret'],'connect':c['secretRefs']['connect'],'registry':c['registry']['pullSecret'],'backup':c['backup']['existingSecret'],'bootstrap':c['secretRefs']['bootstrap']},
   'dns':{'mode':c['dns']['mode'],'gatewayNamespace':c['platformNamespace'],'gatewayName':c['installation']+'-gateway','zone':installer['tls']['dnsZone']},
   'productionTransportEnabled':False,'providerAcceptance':False,'destinationImagesVerified':False}

if __name__=='__main__':
 q=argparse.ArgumentParser(description=__doc__)
 for name in ['config','installer-policy','portal-policy','output']:q.add_argument('--'+name,required=True)
 a=q.parse_args()
 try:
  result=compile_config(*[json.loads(Path(x).read_text()) for x in [a.config,a.installer_policy,a.portal_policy]])
  out=Path(a.output)
  if out.exists():raise ValueError('Output exists')
  out.parent.mkdir(parents=True,exist_ok=True);out.write_text(json.dumps(result,indent=2)+'\n')
  print(json.dumps({'compiled':True,'productionTransportEnabled':False,'providerAcceptance':False}))
 except (ValueError,KeyError,TypeError,OSError):q.exit(2,'Portal configuration refused; inputs must contain explicit settings and Secret references only.\n')
