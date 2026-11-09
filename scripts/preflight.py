#!/usr/bin/env python3
"""Offline prerequisite/ownership review. No discovery, kubectl or cloud client."""
import argparse,importlib.util,json,re,sys
from datetime import datetime,timezone
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
APIS={'postgresql.cnpg.io/v1/Cluster','postgresql.cnpg.io/v1/ScheduledBackup','barmancloud.cnpg.io/v1/ObjectStore','gateway.networking.k8s.io/v1/Gateway','gateway.networking.k8s.io/v1/HTTPRoute','cert-manager.io/v1/Certificate','cert-manager.io/v1/Issuer','monitoring.coreos.com/v1/ServiceMonitor'}
# Installer permissions, not portal/tenant grants; this list never creates RBAC.
PERMISSIONS={'namespaces:get','deployments:get','customresourcedefinitions:get','storageclasses:get','resourcequotas:get','secrets:get-metadata','helmreleases:inspect'}
def module(name):
 s=importlib.util.spec_from_file_location('installer_'+name,ROOT/'scripts'/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m

def check(config,observed,now=None):
 module('platform').validate(config);fail=[];actions=[]
 def require(ok,reason):
  if not ok:fail.append(reason)
 require(observed.get('context')==config['context'],'TARGET_CONTEXT: captured context differs from saved target')
 uid=observed.get('clusterUID');require(isinstance(uid,str) and bool(re.fullmatch('[A-Za-z0-9-]{1,100}',uid)),'TARGET_IDENTITY: missing kube-system UID')
 try:
  age=(now or datetime.now(timezone.utc)).timestamp()-datetime.fromisoformat(observed['capturedAt'].replace('Z','+00:00')).timestamp()
  require(0<=age<=300,'STALE_CAPTURE: recapture prerequisite evidence within five minutes')
 except (KeyError,ValueError,TypeError):fail.append('STALE_CAPTURE: missing capture timestamp')
 require(re.fullmatch(r'v?1\.36\.\d+',observed.get('kubernetesVersion','')) is not None,'KUBERNETES_VERSION: require reviewed 1.36 profile; never downgrade an existing target')
 for tool,floor in [('helm',(3,16)),('kubectl',(1,35)),('python',(3,10)),('node',(24,0))]:
  m=re.match(r'v?(\d+)\.(\d+)',observed.get('tools',{}).get(tool,''));require(bool(m) and tuple(map(int,m.groups()))>=floor,'TOOL_VERSION: update '+tool)
 require(APIS<=set(observed.get('apis',[])),'MISSING_APIS: install/validate locked CRDs and controllers first')
 require(PERMISSIONS<=set(observed.get('permissions',[])),'PERMISSIONS: prerequisite reader lacks required explicit permissions')
 sc=observed.get('storageClass',{})
 require(sc.get('name')==config['storageClass'] and sc.get('driver')=='dobs.csi.digitalocean.com' and sc.get('reclaimPolicy')=='Delete' and sc.get('volumeBindingMode')=='WaitForFirstConsumer' and sc.get('allowVolumeExpansion') is True,'CSI_POLICY: select reviewed expandable dynamic Delete/WFFC CSI class; do not mutate an existing class')
 quota=observed.get('quota',{})
 require(quota.get('reviewed') is True and all(isinstance(quota.get(k),int) and not isinstance(quota.get(k),bool) and quota[k]>=v for k,v in {'podsFree':10,'pvcFree':3,'storageGiFree':30}.items()),'QUOTA: inspect Pod/PVC/storage headroom; example floors exclude project/operator growth')
 lock=module('dependencies').lock();versions={a['id']:a['version'] for a in lock['artifacts'] if a['kind']=='helm'}
 components=observed.get('components',{})
 for name,version in versions.items():
  c=components.get(name)
  if c is None:actions.append({'component':name,'action':'missing-install-review'});continue
  require(c.get('installation')==config['installation'],'FOREIGN_COMPONENT: refuse automatic adoption of '+name)
  require(c.get('version')==version,'COMPONENT_VERSION: review locked upgrade/migration for '+name)
  require(c.get('ready') is True,'COMPONENT_NOT_READY: inspect '+name)
  require(isinstance(c.get('uid'),str) and bool(c['uid']),'COMPONENT_IDENTITY: missing UID for '+name)
 namespaces=observed.get('namespaces',{})
 for ns in [config['platformNamespace'],config['projectsNamespace']]:
  if ns not in namespaces:actions.append({'namespace':ns,'action':'missing-create-review'})
  else:require(namespaces[ns].get('installation')==config['installation'] and bool(namespaces[ns].get('uid')),'FOREIGN_NAMESPACE: refuse adoption of '+ns)
 return {'passed':not fail,'failures':fail,'actions':actions,'context':config['context'],'clusterUID':uid,'applyReady':False,'liveReadExecuted':False,'providerAcceptance':False}

def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--config',required=True);p.add_argument('--observed',required=True);a=p.parse_args()
 try:r=check(json.loads(Path(a.config).read_text()),json.loads(Path(a.observed).read_text()));print(json.dumps(r,indent=2));return 0 if r['passed'] else 2
 except (ValueError,OSError,TypeError):print('Invalid non-secret preflight input; no API calls executed.',file=sys.stderr);return 2
if __name__=='__main__':raise SystemExit(main())
