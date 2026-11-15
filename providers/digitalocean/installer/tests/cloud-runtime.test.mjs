import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {collectSnapshot,listAll} from '../runtime/cloud-snapshot.mjs';
import {pendingReservation,createCloudCoordinator} from '../runtime/cloud-provisioner.mjs';
import {planStorageCleanup} from '../runtime/cloud-storage.mjs';
import {productionResources,stagingResources} from '../vendor/hmlab/chart/app/staging-capacity.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)),time=1800000000,Gi=1024**3;
const python=process.env.PLATFORM_TEST_PYTHON||'python';
const dir=mkdtempSync(join(tmpdir(),'cloud-runtime-'));
const pack=spawnSync(python,[join(root,'scripts/cloud_overlay.py'),'--output',join(dir,'chart')],{encoding:'utf8'});
assert.equal(pack.status,0,pack.stderr);
const packaged=await import(pathToFileURL(join(dir,'chart/app/project-workload.mjs')));
test.after(()=>rmSync(dir,{recursive:true,force:true}));
const clone=structuredClone,sha=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex');
const paths={maps:'/api/v1/namespaces/projects/configmaps',db:'/apis/postgresql.cnpg.io/v1/namespaces/projects/clusters',claims:'/api/v1/namespaces/projects/persistentvolumeclaims'};

class API {
  constructor(){this.objects=new Map();this.calls=[];this.serial=0;this.hook=null;this.pageSize=200;}
  seed(path,body){const o=clone(body);o.metadata={...o.metadata,uid:o.metadata.uid||'uid-'+(++this.serial),resourceVersion:String(++this.serial)};
    if(o.kind==='Secret'){o.data=Object.fromEntries(Object.entries(o.stringData||{}).map(([k,v])=>[k,Buffer.from(v).toString('base64')]));delete o.stringData;}
    this.objects.set(path+'/'+o.metadata.name,o);return o;
  }
  transport(){return {kind:'in-memory-test',request:this.request.bind(this)};}
  async request(raw,body,method='GET',options={}){
    const url=new URL(raw,'https://fake.invalid'),path=url.pathname;this.calls.push({path,method,body:clone(body)});
    if(this.hook){const r=await this.hook({path,url,body,method});if(r)return r;}
    if(method==='GET') {
      if(this.objects.has(path))return {status:200,data:clone(this.objects.get(path))};
      const types={'/api/v1/pods':'Pod','/api/v1/persistentvolumeclaims':'PersistentVolumeClaim','/api/v1/nodes':'Node','/api/v1/persistentvolumes':'PersistentVolume',
        '/apis/storage.k8s.io/v1/volumeattachments':'VolumeAttachment','/apis/storage.k8s.io/v1/csinodes':'CSINode'};
      const list=url.searchParams.has('limit');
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
      const merge=(target,patch)=>{if(!patch||typeof patch!=='object'||Array.isArray(patch))return clone(patch);const value={...target};for(const [key,item] of Object.entries(patch)){if(item===null)delete value[key];else value[key]=merge(value[key],item);}return value;};
      const updated=merge(old,body);updated.metadata.resourceVersion=String(++this.serial);
      this.objects.set(path,updated);return {status:200,data:clone(updated)};
    }
    throw Error('Unexpected mutation '+method);
  }
  journal(){return JSON.parse(this.objects.get(paths.maps+'/reservations').data.journal);}
}
function fixture(){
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

test('packaged cloud gate remains closed and no real transport can activate runtime',async()=>{
  assert.equal(packaged.cloudLifecycleEnabled,false);
  await assert.rejects(packaged.provisionProject(),/disabled/);
  assert.throws(()=>createCloudCoordinator({transport:{kind:'kubernetes',request:()=>assert.fail('unexpected I/O')}}),e=>e.code==='CLOUD_DISABLED');
});
test('real packaged builder creates three-instance CNPG and dynamic PVC, preserves UI/neutralization and no prebinding',async()=>{
  const f=fixture(),input=f.input(),result=await f.coordinator().provision(input);
  assert.equal(result.databaseInstances,3);assert.equal(result.receiptPersisted,false);
  const cluster=f.api.objects.get(paths.db+'/example-db'),claim=f.api.objects.get(paths.claims+'/example-build-backups');
  assert.equal(cluster.spec.instances,3);assert.equal(cluster.spec.affinity.podAntiAffinityType,'required');assert.equal(cluster.spec.affinity.nodeSelector,undefined);
  assert.equal(cluster.spec.inheritedMetadata.labels['odoo-platform.io/installation'],'platform');assert.equal(claim,undefined);
  const app=f.api.objects.get('/apis/apps/v1/namespaces/projects/deployments/example-odoo');
  assert.equal(app.spec.replicas,0);assert.equal(app.spec.template.spec.nodeSelector,undefined);
  assert.equal(readFileSync(join(dir,'chart/app/projects.html'),'utf8'),readFileSync(join(root,'vendor/hmlab/chart/app/projects.html'),'utf8'));
  const journal=JSON.stringify(f.api.journal());assert.ok(!journal.includes('synthetic-test-signing-input'));assert.ok(!journal.includes('stringData'));
  assert.equal(f.api.journal().active,null);assert.equal(f.api.journal().entries.example.demand.pods.length,8);
  assert.ok(f.api.calls.filter(c=>c.method!=='GET').every(c=>c.path.includes('/configmaps')||c.path.includes('/namespaces/projects/')));
});
test('Staging derives one-instance profile and retains native import neutralization with source UID checks',async()=>{
  const f=fixture();await f.coordinator().provision(f.input());
  f.api.objects.get(paths.db+'/example-db').status={conditions:[{type:'Ready',status:'True'}]};
  const input=f.input('example-stg-test','example'),r=await f.coordinator().provision(input);
  assert.equal(r.databaseInstances,1);const db=f.api.objects.get(paths.db+'/example-stg-test-db');
  assert.equal(db.spec.bootstrap.initdb.import.source.externalCluster,'production');
  assert.equal(db.spec.externalClusters[0].connectionParameters.host,'example-db-rw');
  const app=f.api.objects.get('/apis/apps/v1/namespaces/projects/deployments/example-stg-test-odoo');
  assert.match(app.spec.template.spec.initContainers[0].args[0],/neutralize_database/);
});
test('complete paginated inventory advances and rejects repeated tokens, changing revisions and expired lists',async()=>{
  const f=fixture();f.api.pageSize=1;const s=await collectSnapshot(f.api.request.bind(f.api),f.metrics,f.c,()=>time);assert.equal(s.nodes.length,3);
  for(const variant of ['expired','repeated','version']) {
    let page=0;const k=async()=>{page++;return variant==='expired'?{status:410}:{status:200,data:{metadata:{resourceVersion:variant==='version'?String(page):'same',continue:'stuck'},items:[{metadata:{uid:'uid'+page}}]}};};
    await assert.rejects(listAll(k,'/list'),e=>e.code==='INCOMPLETE_LIST');
  }
});
test('missing metrics, node replacement and stale operator readiness block before workload creation',async()=>{
  for(const variant of ['metrics','node','operator']) {
    const f=fixture(),input=f.input();let metrics=f.metrics;
    if(variant==='metrics')metrics=async()=>({workers:[]});
    if(variant==='node')metrics=async()=>{const r=await f.metrics();f.api.objects.get('/api/v1/nodes/worker0').metadata.uid='replaced';return r;};
    if(variant==='operator')f.api.objects.get('/apis/apps/v1/namespaces/operators/deployments/cnpg').status.observedGeneration=0;
    await assert.rejects(f.coordinator({metrics}).provision(input));assert.equal(f.api.objects.has(paths.db+'/example-db'),false);
  }
});
test('lost Cluster POST response resumes after old coordinator disappears, without duplicate workloads or credential overwrite',async()=>{
  const f=fixture(),input=f.input();let crashed=false;
  f.api.hook=({path,body,method})=>{if(!crashed&&method==='POST'&&path===paths.db){crashed=true;f.api.seed(path,body);throw Object.assign(Error('process stopped'),{simulateProcessLoss:true});}};
  await assert.rejects(f.coordinator().provision(input),/process stopped/);
  const uid=f.api.objects.get(paths.db+'/example-db').metadata.uid,secret=f.api.objects.get('/api/v1/namespaces/projects/secrets/example-connect');
  f.api.objects.delete('/api/v1/namespaces/platform/pods/portal');
  const pod=f.api.seed('/api/v1/namespaces/platform/pods',{kind:'Pod',metadata:{name:'portal-new',namespace:'platform'},spec:{nodeName:'worker0',containers:[]},status:{phase:'Running',containerStatuses:[{name:'portal',containerID:'container-2',state:{running:{}}}]}});
  const holder={namespace:'platform',name:'portal-new',uid:pod.metadata.uid,container:'portal',containerID:'container-2'};
  await f.coordinator({holder}).provision(input);
  assert.equal(f.api.objects.get(paths.db+'/example-db').metadata.uid,uid);
  assert.deepEqual(f.api.objects.get('/api/v1/namespaces/projects/secrets/example-connect').data,secret.data);
  assert.equal(f.api.journal().active,null);
});
test('live coordinator lock cannot be expired/stolen by a competing request',async()=>{
  const f=fixture(),input=f.input();let enter,release;
  const entered=new Promise(r=>enter=r),paused=new Promise(r=>release=r);
  const one=f.coordinator({metrics:async(...args)=>{enter();await paused;return f.metrics(...args);}});
  const running=one.provision(input);await entered;
  await assert.rejects(f.coordinator().provision(input),e=>e.code==='COORDINATOR_BUSY');
  await assert.rejects(one.provision(input),e=>e.code==='COORDINATOR_BUSY');release();await running;
});
test('foreign name collisions, state replacements and intent changes are rejected without adoption',async()=>{
  const f=fixture(),input=f.input();await f.coordinator().provision(input);
  const changed=clone(input);changed.config.provisioning.storageSize='20Gi';await assert.rejects(f.coordinator().provision(changed),e=>e.code==='RESUME_DRIFT');
  const scratchChanged=clone(input);scratchChanged.config.provisioning.buildSnapshots.scratchSize='20Gi';
  await assert.rejects(f.coordinator().provision(scratchChanged),e=>e.code==='RESUME_DRIFT');
  const endpointChanged=clone(input);endpointChanged.config.provisioning.buildSnapshots.endpoint='https://different.example.com';
  await assert.rejects(f.coordinator().provision(endpointChanged),e=>e.code==='RESUME_DRIFT');
  f.api.objects.get(paths.db+'/example-db').metadata.uid='replacement';await assert.rejects(f.coordinator().provision(input),e=>e.code==='RESERVATION_OWNERSHIP');
  const g=fixture(),other=g.input();g.api.seed('/api/v1/namespaces/projects/secrets',{kind:'Secret',metadata:{name:'example-connect',namespace:'projects',labels:{}},stringData:{password:'synthetic-foreign'}});
  await assert.rejects(g.coordinator().provision(other),e=>e.code==='WORKLOAD_OWNERSHIP');
  assert.equal(g.api.objects.has(paths.db+'/example-db'),false);
});
test('journal compare-and-swap conflicts stop before resource creation',async()=>{
  const f=fixture(),input=f.input();f.api.hook=({method})=>method==='PATCH'?{status:409}:undefined;
  await assert.rejects(f.coordinator().provision(input),e=>e.code==='JOURNAL_CONFLICT');assert.equal(f.api.objects.has(paths.db+'/example-db'),false);
  const g=fixture(),other=g.input();g.api.objects.get(paths.maps+'/reservations').metadata.uid='replacement';
  await assert.rejects(g.coordinator().provision(other),e=>e.code==='JOURNAL_OWNERSHIP');
});
function materialize(f){
  const e=f.api.journal().entries.example,db=f.api.objects.get(paths.db+'/example-db'),labels=db.spec.inheritedMetadata.labels;
  for(let i=1;i<=3;i++)f.api.seed(paths.claims,{kind:'PersistentVolumeClaim',metadata:{name:'example-db-'+i,namespace:'projects',labels:{...labels,'cnpg.io/cluster':'example-db'},annotations:clone(db.spec.inheritedMetadata.annotations)},spec:{storageClassName:'platform-csi',volumeName:'disk-'+i},status:{phase:'Bound'}});
  const claims=[...f.api.objects.values()].filter(o=>o.kind==='PersistentVolumeClaim');
  for(const claim of claims)f.api.seed('/api/v1/persistentvolumes',{kind:'PersistentVolume',metadata:{name:claim.spec.volumeName},spec:{storageClassName:'platform-csi',persistentVolumeReclaimPolicy:'Delete',
    csi:{driver:f.c.policy.driver,volumeHandle:claim.spec.volumeName},claimRef:{namespace:'projects',name:claim.metadata.name,uid:claim.metadata.uid}}});
  return {e,db,claims,labels};
}
test('partial observed Pods/PVCs consume actual usage, leaving only missing resources reserved',async()=>{
  const f=fixture();await f.coordinator().provision(f.input());const {e,db,labels}=materialize(f);
  f.api.seed('/api/v1/namespaces/projects/pods',{kind:'Pod',metadata:{name:'example-db-1',namespace:'projects',labels:{...labels,'cnpg.io/cluster':'example-db'},ownerReferences:[{kind:'Cluster',uid:db.metadata.uid}]},
    spec:{nodeName:'worker0',containers:clone(e.demand.pods[0].spec.containers),initContainers:clone(e.demand.pods[0].spec.initContainers)},status:{phase:'Running'}});
  const s=await collectSnapshot(f.api.request.bind(f.api),f.metrics,f.c,()=>time),pending=pendingReservation(e,s,f.c);
  assert.equal(pending.claims.length,0);assert.equal(pending.pods.filter(p=>p.role==='database').length,2);
  assert.ok(pending.pods.filter(p=>p.role==='database').every(p=>p.claimIds[0].startsWith('example-db-')));
});
test('owned build-record to Job to Pod chain releases only the active phase reservation without loading source payloads',async()=>{
  const f=fixture();await f.coordinator().provision(f.input());const {e,labels}=materialize(f);
  const demand=e.demand.pods.find(p=>p.phase==='check');
  const build=f.api.seed(paths.maps,{kind:'ConfigMap',metadata:{name:'build-one',namespace:'projects',labels:{...labels,'hmlab.io/build-record':'true'},ownerReferences:[{kind:'ConfigMap',uid:e.stateUID}]},data:{state:'private state must not be loaded by inventory'}});
  const job=f.api.seed('/apis/batch/v1/namespaces/projects/jobs',{kind:'Job',metadata:{name:'build-one-check',namespace:'projects',labels:{...labels,'odoo-platform.io/build-phase':'check'},ownerReferences:[{kind:'ConfigMap',uid:build.metadata.uid}]}});
  f.api.seed('/api/v1/namespaces/projects/pods',{kind:'Pod',metadata:{name:'build-one-check-pod',namespace:'projects',labels,ownerReferences:[{kind:'Job',uid:job.metadata.uid}]},spec:{...clone(demand.spec),nodeName:'worker0'},status:{phase:'Running'}});
  const s=await collectSnapshot(f.api.request.bind(f.api),f.metrics,f.c,()=>time);
  assert.equal(s.buildRecords.length,1);assert.equal(s.buildRecords[0].data,undefined);
  assert.equal(pendingReservation(e,s,f.c).pods.filter(p=>p.phase==='check').length,0);
  build.metadata.ownerReferences[0].uid='foreign-state';
  const changed=await collectSnapshot(f.api.request.bind(f.api),f.metrics,f.c,()=>time);
  assert.equal(pendingReservation(e,changed,f.c).pods.filter(p=>p.phase==='check').length,1);
});
test('bound owned storage creates an immutable UID-bound receipt and retries preserve it',async()=>{
  const f=fixture(),input=f.input();await f.coordinator().provision(input);materialize(f);
  const result=await f.coordinator().provision(input);assert.equal(result.receiptPersisted,true);
  const record=[...f.api.objects.values()].find(o=>o.immutable);assert.equal(record.immutable,true);
  const captured=JSON.parse(record.data.receipt);assert.equal(captured.claims.length,3);assert.equal(captured.identity.databaseUID,f.api.journal().entries.example.databaseUID);
  assert.equal(captured.claims.filter(c=>c.ownerKind==='CNPGInheritance').length,3);
  const cleanup={...(await collectSnapshot(f.api.request.bind(f.api),f.metrics,f.c,()=>time)),databasePresent:false,workloadsStopped:true};
  assert.equal(planStorageCleanup(cleanup,captured).actions.length,3);
  cleanup.claims.find(o=>o.metadata.labels?.['cnpg.io/cluster']).metadata.annotations['odoo-platform.io/database-uid']='reused-name';
  assert.throws(()=>planStorageCleanup(cleanup,captured),e=>e.code==='STORAGE_OWNERSHIP');
  await f.coordinator().provision(input);assert.equal([...f.api.objects.values()].filter(o=>o.immutable).length,1);
  record.data.receipt='{}';await assert.rejects(f.coordinator().provision(input),e=>e.code==='RECEIPT_OWNERSHIP');
});
test('namespace storage quota charges unique claims and not duplicate build-phase mounts or existing PVCs',async()=>{
  const f=fixture(),input=f.input();
  f.api.seed('/api/v1/namespaces/projects/resourcequotas',{kind:'ResourceQuota',metadata:{name:'storage',namespace:'projects'},
    spec:{hard:{'requests.storage':'30Gi'}},status:{hard:{'requests.storage':'30Gi'},used:{'requests.storage':'0'}}});
  await f.coordinator().provision(input);materialize(f);
  f.api.objects.get('/api/v1/namespaces/projects/resourcequotas/storage').status.used['requests.storage']='30Gi';
  await f.coordinator().provision(input);
  const g=fixture(),request=g.input();g.api.seed('/api/v1/namespaces/projects/resourcequotas',{kind:'ResourceQuota',metadata:{name:'storage',namespace:'projects'},
    spec:{hard:{'requests.storage':'20Gi'}},status:{hard:{'requests.storage':'20Gi'},used:{'requests.storage':'0'}}});
  await assert.rejects(g.coordinator().provision(request),e=>e.code==='QUOTA_EXCEEDED');assert.equal(g.api.objects.has(paths.db+'/example-db'),false);
});
test('Staging reservation limits and fresh source size are checked before another database is created',async()=>{
  const f=fixture();await f.coordinator().provision(f.input());f.api.objects.get(paths.db+'/example-db').status={conditions:[{type:'Ready',status:'True'}]};
  f.c.policy.maxPerProject=1;await f.coordinator().provision(f.input('stage-one','example'));
  await assert.rejects(f.coordinator().provision(f.input('stage-two','example')),e=>e.code==='STAGING_LIMIT');
  assert.equal(f.api.objects.has(paths.db+'/stage-two-db'),false);
  const g=fixture();await g.coordinator().provision(g.input());g.api.objects.get(paths.db+'/example-db').status={conditions:[{type:'Ready',status:'True'}]};
  const request=g.input('stage-huge','example');
  await assert.rejects(g.coordinator({metrics:async(...args)=>{const m=await g.metrics(...args);m.databases[0].bytes=9*Gi;return m;}}).provision(request),e=>e.code==='SOURCE_TOO_LARGE');
});
test('operator budget/version mismatch and changed connection credentials never get overwritten',async()=>{
  const f=fixture(),input=f.input();input.contract.operatorImage='operator:other';await assert.rejects(f.coordinator().provision(input),e=>e.code==='OPERATOR_CONTRACT');
  const g=fixture(),request=g.input();await g.coordinator().provision(request);
  g.api.objects.get('/api/v1/namespaces/projects/secrets/example-connect').data['signing-key']=Buffer.from('changed').toString('base64');
  await assert.rejects(g.coordinator().provision(request),e=>e.code==='SECRET_IDENTITY');
  const h=fixture(),constrained=h.input();constrained.contract.podSpec.nodeName='worker0';
  await assert.rejects(h.coordinator().provision(constrained),e=>e.code==='UNSUPPORTED_CONSTRAINT');
  assert.equal(h.api.objects.has(paths.db+'/example-db'),false);
});
