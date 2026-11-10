#!/usr/bin/env python3
"""Offline target/prerequisite review from a sanitized capture. No live client."""
import argparse,importlib.util,json,math,re,sys
from datetime import datetime,timezone
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
APIS={'postgresql.cnpg.io/v1/Cluster','postgresql.cnpg.io/v1/ScheduledBackup','barmancloud.cnpg.io/v1/ObjectStore','gateway.networking.k8s.io/v1/Gateway','gateway.networking.k8s.io/v1/HTTPRoute','cert-manager.io/v1/Certificate','cert-manager.io/v1/Issuer','monitoring.coreos.com/v1/ServiceMonitor'}
# Real Kubernetes API verbs, not fictitious metadata-only Secret authorization.
# Installer reader requirements only; no Role/Binding or mutation grants generated.
PERMISSIONS={'core/namespaces/get','apps/deployments/get','apiextensions.k8s.io/customresourcedefinitions/get','storage.k8s.io/storageclasses/get','core/resourcequotas/get','core/pods/list'}
CONTROLLERS={'cloudnative-pg':'ghcr.io/cloudnative-pg/cloudnative-pg:1.30.1','barman-cloud':'ghcr.io/cloudnative-pg/plugin-barman-cloud:v0.15.1','envoy-gateway':'docker.io/envoyproxy/gateway:v1.9.3','cert-manager':'quay.io/jetstack/cert-manager-controller:v1.21.3','monitoring':'quay.io/prometheus-operator/prometheus-operator:v0.95.1'}
def module(name):
 s=importlib.util.spec_from_file_location('installer_'+name,ROOT/'scripts'/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m

def quota_floors(c):
 p=c['plannedProductionProjects'];s=c['plannedStagingEnvironments']
 return {c['platformNamespace']:{'podsFree':4,'pvcFree':3,'storageGiFree':30,'cpuMilliFree':1850,'memoryMiFree':3584},
  c['projectsNamespace']:{'podsFree':4*p+2*s+4,'pvcFree':3*p+s,'storageGiFree':10*(3*p+s),'cpuMilliFree':math.ceil(2075*p+475*s),'memoryMiFree':math.ceil(3984*p+912*s)}}

def check(config,observed,now=None,expected_cluster_uid=None):
 module('platform').validate(config);fail=[];actions=[]
 def require(ok,reason):
  if not ok:fail.append(reason)
 require(observed.get('schemaVersion')==2,'CAPTURE_SCHEMA: require sanitized v2 evidence')
 require(observed.get('inventoryComplete') is True,'INCOMPLETE_CAPTURE: do not infer absence from incomplete/paginated inventory')
 require(observed.get('context')==config['context'],'TARGET_CONTEXT: captured context differs from saved target')
 uid=observed.get('clusterUID');require(expected_cluster_uid is None or expected_cluster_uid==uid,'TARGET_REPLACED: cluster UID differs from the saved installation journal')
 require(isinstance(uid,str) and bool(re.fullmatch('[A-Za-z0-9-]{1,100}',uid)),'TARGET_IDENTITY: require saved kube-system UID')
 try:
  stamp=datetime.fromisoformat(observed['capturedAt'].replace('Z','+00:00'));age=(now or datetime.now(timezone.utc)).timestamp()-stamp.timestamp()
  require(stamp.tzinfo is not None and 0<=age<=300,'STALE_CAPTURE: recapture complete evidence within five minutes')
 except (KeyError,ValueError,TypeError):fail.append('STALE_CAPTURE: missing/invalid timestamp')
 require(re.fullmatch(r'v?1\.36\.\d+',observed.get('kubernetesVersion','')) is not None,'KUBERNETES_VERSION: require reviewed 1.36; never downgrade/adopt an existing target')
 tools=observed.get('tools',{})
 def version(name):
  value=tools.get(name,'');m=re.fullmatch(r'v?(\d+)\.(\d+)\.(\d+)(?:[+][-a-zA-Z0-9.]+)?',value) if isinstance(value,str) else None
  return tuple(map(int,m.groups())) if m else (0,0,0)
 require(version('helm')==(4,3,1),'HELM_VERSION: use reviewed Helm 4.3.1 for Kubernetes 1.36')
 require(version('kubectl')[0]==1 and 35<=version('kubectl')[1]<=37,'KUBECTL_SKEW: require client within one minor of target')
 for name,floor in [('python',(3,10,0)),('node',(24,0,0))]:require(version(name)>=floor,'TOOL_VERSION: update '+name)
 require(APIS<=set(observed.get('apis',[])),'MISSING_APIS: validate locked CRDs/controllers before readiness')
 require(PERMISSIONS<=set(observed.get('permissions',[])),'PERMISSIONS: explicit installer read permissions missing; no automatic grants')
 nodes=observed.get('workers',[])
 require(len(nodes)>=3 and len({n.get('uid') for n in nodes})==len(nodes) and len({n.get('hostname') for n in nodes})==len(nodes) and all(n.get('uid') and n.get('hostname') and n.get('ready') is True and n.get('pressured') is False and n.get('os')=='linux' and n.get('arch')=='amd64' for n in nodes),'WORKERS: require at least three distinct healthy Linux amd64 workers')
 sc=observed.get('storageClass',{})
 require(sc.get('name')==config['storageClass'] and sc.get('uid') and sc.get('driver')=='dobs.csi.digitalocean.com' and sc.get('reclaimPolicy')=='Delete' and sc.get('volumeBindingMode')=='WaitForFirstConsumer' and sc.get('allowVolumeExpansion') is True and not sc.get('allowedTopologies') and not sc.get('mountOptions'),'CSI_POLICY: inspect selected expandable dynamic Delete/WFFC class; never mutate an existing class')
 for ns,floors in quota_floors(config).items():
  q=observed.get('quotas',{}).get(ns,{})
  require(q.get('reviewed') is True and q.get('buildScratchReviewed') is True and all(type(q.get(k)) is int and q[k]>=v for k,v in floors.items()),'QUOTA: review CPU/memory/Pod/PVC/storage and build scratch headroom in '+ns)
 lock=module('dependencies').lock();images=module('dependency_images');versions={a['id']:a for a in lock['artifacts'] if a['kind']=='helm'}
 for name,artifact in versions.items():
  component=observed.get('components',{}).get(name)
  if component is None:actions.append({'component':name,'action':'missing-install-review'});continue
  require(component.get('installation')==config['installation'],'FOREIGN_COMPONENT: refuse adoption of '+name)
  require(component.get('version')==artifact['version'] and component.get('artifactSHA256')==artifact['sha256'] and component.get('image')==images.pin(CONTROLLERS[name],lock),'COMPONENT_DRIFT: review chart/image/config upgrade for '+name)
  require(component.get('ready') is True and bool(component.get('uid')) and bool(component.get('resourceVersion')),'COMPONENT_NOT_READY: inspect identity/readiness of '+name)
 for ns in [config['platformNamespace'],config['projectsNamespace']]:
  existing=observed.get('namespaces',{}).get(ns)
  if existing is None:actions.append({'namespace':ns,'action':'missing-create-review'})
  else:require(existing.get('installation')==config['installation'] and bool(existing.get('uid')),'FOREIGN_NAMESPACE: refuse adoption of '+ns)
 return {'passed':not fail,'prerequisitesReady':not fail and not actions,'failures':fail,'actions':actions,'context':config['context'],'clusterUID':uid,
  'quotaFloors':quota_floors(config),'applyReady':False,'liveReadExecuted':False,'providerAcceptance':False,
  'scope':'Sanitized offline capture review; no Secret read/grant, Helm adoption or live discovery. Quota floors are not workload admission.'}

def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--config',required=True);p.add_argument('--observed',required=True);a=p.parse_args()
 try:r=check(json.loads(Path(a.config).read_text()),json.loads(Path(a.observed).read_text()));print(json.dumps(r,indent=2));return 0 if r['passed'] else 2
 except (ValueError,OSError,TypeError):print('Invalid non-secret preflight input; no API calls executed.',file=sys.stderr);return 2
if __name__=='__main__':raise SystemExit(main())
