import test from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {productionResources,stagingResources} from '../../vendor/hmlab/chart/app/staging-capacity.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url)),time=1800000000,Gi=1024**3;
const dir=mkdtempSync(join(tmpdir(),'cloud-1e-'));
const pack=spawnSync(process.env.PLATFORM_TEST_PYTHON||'python',[join(root,'scripts/cloud_overlay.py'),'--output',join(dir,'chart')],{encoding:'utf8'});
if(pack.status!==0)throw Error(pack.stderr);
export const packaged=await import(pathToFileURL(join(dir,'chart/app/project-workload.mjs')));
test.after(()=>rmSync(dir,{recursive:true,force:true}));
const clone=structuredClone,sha=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex');
export const paths={maps:'/api/v1/namespaces/projects/configmaps',db:'/apis/postgresql.cnpg.io/v1/namespaces/projects/clusters',claims:'/api/v1/namespaces/projects/persistentvolumeclaims'};
class API {
  constructor(){this.objects=new Map();this.calls=[];this.serial=0;this.hook=null;this.pageSize=200;this.csiDeletes=true;this.keepJobPods=false;}
  seed(path,body){const o=clone(body);o.metadata={...o.metadata,uid:o.metadata.uid||'uid-'+(++this.serial),resourceVersion:String(++this.serial)};
    if(o.kind==='Secret'){o.data=Object.fromEntries(Object.entries(o.stringData||{}).map(([k,v])=>[k,Buffer.from(v).toString('base64')]));delete o.stringData;}
    this.objects.set(path+'/'+o.metadata.name,o);return o;
  }
  transport(){return {kind:'in-memory-test',request:this.request.bind(this)};}
  async request(raw,body,method='GET',options={}){
    const url=new URL(raw,'https://fake.invalid'),path=url.pathname;this.calls.push({path,method,body:clone(body)});
    if(this.hook){const r=await this.hook({path,url,body,method});if(r)return r;}
    if(method==='GET') {
      if(path.endsWith('/log'))return {status:200,data:'BUILD_MODULES:["demo"]\n'};
      if(this.objects.has(path))return {status:200,data:clone(this.objects.get(path))};
      const types={'/api/v1/pods':'Pod','/api/v1/persistentvolumeclaims':'PersistentVolumeClaim','/api/v1/nodes':'Node','/api/v1/persistentvolumes':'PersistentVolume',
        '/apis/storage.k8s.io/v1/volumeattachments':'VolumeAttachment','/apis/storage.k8s.io/v1/csinodes':'CSINode'};
      const list=url.searchParams.has('limit')||url.searchParams.has('labelSelector');
      if(!list)return {status:404};
      let all=[...this.objects.entries()].filter(([key,o])=>types[path]?o.kind===types[path]:key.startsWith(path+'/')&&!key.slice(path.length+1).includes('/')).map(([,o])=>clone(o));
      const selector=url.searchParams.get('labelSelector');
      if(selector)all=all.filter(o=>selector.split(',').every(term=>{const [key,value]=term.split('=');return o.metadata.labels?.[key]===value;}));
      if(options.metadataOnly)all=all.map(o=>({metadata:o.metadata}));
      const start=Number(url.searchParams.get('continue')||0),size=this.pageSize;
      return {status:200,data:{metadata:{resourceVersion:'snapshot',continue:start+size<all.length?String(start+size):''},items:all.slice(start,start+size)}};
    }
    if(method==='POST') {
      if(this.objects.has(path+'/'+body.metadata.name))return {status:409};
      const o=this.seed(path,body);return {status:201,data:clone(o)};
    }
    if(method==='PATCH') {
      const old=this.objects.get(path);
      if(!old)return {status:404};
      if(body.metadata.resourceVersion!==old.metadata.resourceVersion||body.metadata.uid!==old.metadata.uid)return {status:409};
      const updated=merge(old,body);updated.metadata.resourceVersion=String(++this.serial);
      if(body.spec&&old.kind==='Deployment') {
        updated.metadata.generation=(old.metadata.generation||1)+1;
        updated.status={observedGeneration:updated.metadata.generation,availableReplicas:updated.spec.replicas,updatedReplicas:updated.spec.replicas};
      }
      this.objects.set(path,updated);return {status:200,data:clone(updated)};
    }
    if(method==='DELETE') {
      const old=this.objects.get(path);if(!old)return {status:404};
      if(body.preconditions?.uid!==old.metadata.uid||body.preconditions?.resourceVersion!==old.metadata.resourceVersion)return {status:409};
      this.objects.delete(path);
      for(const [key,o] of this.objects)if(o.kind==='Pod'&&o.metadata.ownerReferences?.some(r=>r.uid===old.metadata.uid)&&!(old.kind==='Job'&&this.keepJobPods))this.objects.delete(key);
      if(old.kind==='PersistentVolumeClaim'&&this.csiDeletes) {
        this.objects.delete('/api/v1/persistentvolumes/'+old.spec.volumeName);
        for(const [key,o] of this.objects)if(o.kind==='VolumeAttachment'&&o.spec.source?.persistentVolumeName===old.spec.volumeName)this.objects.delete(key);
      }
      return {status:200,data:old};
    }
    throw Error('Unexpected mutation '+method);
  }
  journal(){return JSON.parse(this.objects.get(paths.maps+'/reservations').data.journal);}
}
function merge(a,b) {
  if(b===null||typeof b!=='object'||Array.isArray(b))return clone(b);
  const out={...a};for(const [key,value] of Object.entries(b)){if(value===null)delete out[key];else out[key]=merge(out[key],value);}return out;
}
export function fixture(){
  const api=new API(),installation='platform',namespace='projects',labels={'odoo-platform.io/installation':installation};
  api.seed('/api/v1/namespaces',{kind:'Namespace',metadata:{name:'kube-system',uid:'cluster'}});
  const c={installation,namespace,clusterUID:'cluster',journalName:'reservations',operatorNamespace:'operators',operatorDeployment:'cnpg',operatorContainer:'manager',
    policy:{driver:'dobs.csi.digitalocean.com',storageClass:'platform-csi',maxAgeSeconds:120,maxPerProject:2,maxTotal:12,reserve:{cpu:'500m',memory:'1Gi','ephemeral-storage':'4Gi'}}};
  for(let i=0;i<3;i++){
    api.seed('/api/v1/nodes',{kind:'Node',metadata:{name:'worker'+i,uid:'worker-uid'+i,labels:{'kubernetes.io/hostname':'worker'+i}},spec:{providerID:'digitalocean://'+i},
      status:{conditions:[{type:'Ready',status:'True'}],nodeInfo:{architecture:'amd64',operatingSystem:'linux'},allocatable:{cpu:'16',memory:'32Gi','ephemeral-storage':'100Gi',pods:'110'}}});
    api.seed('/apis/storage.k8s.io/v1/csinodes',{kind:'CSINode',metadata:{name:'worker'+i},spec:{drivers:[{name:c.policy.driver,allocatable:{count:15}}]}});
  }
  api.seed('/apis/storage.k8s.io/v1/storageclasses',{kind:'StorageClass',metadata:{name:'platform-csi'},provisioner:c.policy.driver,reclaimPolicy:'Delete',volumeBindingMode:'WaitForFirstConsumer'});
  api.seed('/apis/apps/v1/namespaces/operators/deployments',{kind:'Deployment',metadata:{name:'cnpg',namespace:'operators',generation:1},spec:{template:{spec:{containers:[{name:'manager',image:'operator:test-contract'}]}}},status:{observedGeneration:1,availableReplicas:1}});
  c.journalUID=api.seed(paths.maps,{kind:'ConfigMap',metadata:{name:'reservations',namespace,labels},data:{journal:JSON.stringify({schemaVersion:1,active:null,entries:{}})}}).metadata.uid;
  const holderPod=api.seed('/api/v1/namespaces/platform/pods',{kind:'Pod',metadata:{name:'portal',namespace:'platform'},
    spec:{nodeName:'worker0',containers:[{name:'portal',resources:{requests:{cpu:'50m',memory:'128Mi','ephemeral-storage':'16Mi'}}}]},
    status:{phase:'Running',containerStatuses:[{name:'portal',containerID:'container-1',state:{running:{}}}]}});
  const holder={namespace:'platform',name:'portal',uid:holderPod.metadata.uid,container:'portal',containerID:'container-1'};
  const metrics=async()=>({workers:[0,1,2].map(i=>({nodeUID:'worker-uid'+i,timestamp:time,memoryAvailableBytes:30*Gi,ephemeralAvailableBytes:90*Gi})),
    databases:[...api.objects.values()].filter(o=>o.kind==='Cluster').map(o=>({databaseUID:o.metadata.uid,timestamp:time,bytes:1024}))});
  const config={installation,origin:'https://portal.apps.example.com',owner:'example',provisioning:{namespace,baseDomain:'apps.example.com',storageClass:'platform-csi',storageSize:'10Gi',buildBackupSize:'10Gi',buildTestDatabaseSize:'4Gi',
    gatewayNamespace:'platform',gatewayName:'gateway',httpsListener:'https',odooImage:'odoo:test',nginxImage:'nginx:test',postgresImage:'postgres:test',backups:{enabled:true},
    buildSnapshots:{endpoint:'https://s3.example.com',bucket:'build-snapshots',region:'region-one',prefix:'platform/builds',existingSecret:'snapshot-credentials',workerImage:'snapshot-worker:test',scratchSize:'10Gi',maxArchiveBytes:4*Gi}}};
  function input(name='example',sourceProject){
    const state=api.seed(paths.maps,{kind:'ConfigMap',metadata:{name:'project-'+name,namespace,labels:{...labels,'hmlab.io/project':name}},data:{name}});
    const resources=clone(sourceProject?stagingResources.database:productionResources.database);
    resources.requests['ephemeral-storage']='256Mi';resources.limits['ephemeral-storage']='1Gi';
    const contract={operatorImage:'operator:test-contract',persistentVolumeCount:1,sourceSHA256:'1'.repeat(64),profileHash:sha(resources),podSpec:{containers:[{name:'postgres',resources}],
      initContainers:[{name:'bootstrap-controller',resources:{requests:{cpu:'100m',memory:'128Mi','ephemeral-storage':'16Mi'},limits:{cpu:'500m',memory:'256Mi','ephemeral-storage':'256Mi'}}}]}};
    return {config,pilot:{project:name,stateName:state.metadata.name,workloadNamespace:namespace,workloadDeployment:name+'-odoo',host:name+'.apps.example.com',record:{metadata:state.metadata,data:{}}},
      key:'synthetic-test-signing-input',sourceProject,contract};
  }
  const coordinator=(options={})=>packaged.simulationCoordinator({transport:api.transport(),metrics,c,holder,now:()=>time,...options});
  return {api,c,holder,metrics,config,input,coordinator};
}
export const portalModule=await import(pathToFileURL(join(dir,'chart/app/cloud-portal.mjs')));
export const liveIOModule=await import(pathToFileURL(join(dir,'chart/app/cloud-live-io.mjs')));
