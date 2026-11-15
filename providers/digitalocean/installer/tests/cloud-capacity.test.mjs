import test from 'node:test';
import assert from 'node:assert/strict';
import {admitCloud,effectiveRequest} from '../runtime/cloud-capacity.mjs';

const Gi=1024**3,now=1800000000,clone=o=>structuredClone(o);
function fixture() {
  const driver='dobs.csi.digitalocean.com',storageClass='platform-csi';
  const policy={driver,storageClass,maxAgeSeconds:120,maxPerProject:2,maxTotal:12,reserve:{cpu:'500m',memory:'1Gi','ephemeral-storage':'4Gi'}};
  const container={name:'app',resources:{requests:{cpu:'500m',memory:'1Gi','ephemeral-storage':'256Mi'},limits:{cpu:'2',memory:'2Gi','ephemeral-storage':'1Gi'}}};
  const desired={environment:'production',project:'example',pods:[0,1,2].map(i=>({id:'db-'+i,role:'database',distinctGroup:'example-db',volumes:1,spec:{containers:[clone(container)]}})),
    claims:[0,1,2].map(i=>({id:'db-'+i,storageClass,size:'10Gi'}))};
  const nodes=[0,1,2].map(i=>({metadata:{name:'worker'+i,uid:'uid'+i,labels:{'kubernetes.io/hostname':'worker'+i}},spec:{providerID:'digitalocean://'+i},
    status:{conditions:[{type:'Ready',status:'True'}],nodeInfo:{architecture:'amd64',operatingSystem:'linux'},allocatable:{cpu:'4',memory:'8Gi','ephemeral-storage':'40Gi',pods:'110'}}}));
  const snapshot={schemaVersion:1,complete:true,clusterUID:'cluster-one',namespace:'projects',capturedAt:now,nodes,pods:[],claims:[],volumes:[],attachments:[],quotas:[],limitRanges:[],reservations:[],stages:[],
    storageClass:{metadata:{name:storageClass},provisioner:driver,reclaimPolicy:'Delete',volumeBindingMode:'WaitForFirstConsumer'},
    csiNodes:nodes.map(n=>({metadata:{name:n.metadata.name},spec:{drivers:[{name:driver,allocatable:{count:15}}]}})),
    metrics:nodes.map(n=>({nodeUID:n.metadata.uid,timestamp:now,memoryAvailableBytes:7*Gi,ephemeralAvailableBytes:30*Gi}))};
  return {snapshot,desired,policy};
}
const run=f=>admitCloud(f.snapshot,f.desired,f.policy,now);
const rejects=(edit,code)=>{const f=fixture();edit(f);assert.throws(()=>run(f),e=>e.code===code);};

test('three PostgreSQL candidates reserve distinct workers without local slots or writes',()=>{
  const result=run(fixture());assert.equal(result.admitted,true);assert.equal(new Set(result.placements.map(p=>p.nodeUID)).size,3);
  assert.equal(result.executed,false);assert.equal(result.readyForPortal,false);assert.equal(result.expiresAt,now+120);
});
test('two workers, pressured workers and insufficient resources cannot admit Production HA',()=>{
  rejects(f=>f.snapshot.nodes.pop(),'WORKER_CAPACITY');
  rejects(f=>f.snapshot.nodes[0].status.conditions.push({type:'MemoryPressure',status:'True'}),'WORKER_CAPACITY');
  rejects(f=>f.snapshot.nodes[0].status.allocatable.cpu='600m','WORKER_CAPACITY');
  rejects(f=>f.snapshot.nodes[0].status.allocatable.pods='0','WORKER_CAPACITY');
  rejects(f=>f.snapshot.pods.push({metadata:{name:'partial-db',namespace:'projects',labels:{'cnpg.io/cluster':'example-db'}},
    spec:{nodeName:'worker0',containers:[]},status:{phase:'Running'}}),'WORKER_CAPACITY');
});
test('stale/incomplete snapshots and node UID reuse fail closed',()=>{
  rejects(f=>f.snapshot.capturedAt-=121,'STALE_SNAPSHOT');
  rejects(f=>f.snapshot.capturedAt+=60,'STALE_SNAPSHOT');
  rejects(f=>f.snapshot.complete=false,'INCOMPLETE_SNAPSHOT');
  rejects(f=>f.snapshot.metrics[0].timestamp-=121,'WORKER_CAPACITY');
  rejects(f=>f.snapshot.nodes[0].metadata.uid='replacement','WORKER_CAPACITY');
});
test('Delete, WFFC and reviewed CSI policy required; retained volumes never recycled',()=>{
  for (const field of ['reclaimPolicy','volumeBindingMode','provisioner'])
    rejects(f=>f.snapshot.storageClass[field]='unsupported','STORAGE_POLICY');
  rejects(f=>f.snapshot.storageClass.allowedTopologies=[{}],'STORAGE_POLICY');
});
test('effective requests include init sidecars, limits defaulting, overhead and pod-level budget',()=>{
  const r=(cpu,other={})=>({resources:{requests:{cpu}},...other});
  const spec={containers:[r('200m')],initContainers:[r('100m',{restartPolicy:'Always'}),r('900m')],overhead:{cpu:'50m'}};
  assert.equal(effectiveRequest(spec,'cpu'),1.05);
  assert.equal(effectiveRequest({...spec,resources:{requests:{cpu:'2'}}},'cpu'),2.05);
  assert.equal(effectiveRequest({containers:[{resources:{limits:{cpu:'1'}}}]},'cpu'),1);
});
test('existing requests and real memory/ephemeral pressure subtract from capacity',()=>{
  rejects(f=>f.snapshot.pods.push({metadata:{name:'large',namespace:'other'},spec:{nodeName:'worker0',containers:[{resources:{requests:{memory:'7Gi'}}}]},status:{phase:'Running'}}),'WORKER_CAPACITY');
  rejects(f=>f.snapshot.metrics[0].memoryAvailableBytes=Gi,'WORKER_CAPACITY');
  rejects(f=>f.snapshot.metrics[0].ephemeralAvailableBytes=Gi,'WORKER_CAPACITY');
  const f=fixture();f.snapshot.pods.push({metadata:{name:'old',namespace:'other'},spec:{nodeName:'worker0',containers:[{resources:{requests:{memory:'999Gi'}}}]},status:{phase:'Succeeded'}});run(f);
});
test('quota usage and reservations prevent overbooking; missing usage does not mean zero',()=>{
  rejects(f=>f.snapshot.quotas=[{spec:{hard:{'requests.storage':'40Gi'}},status:{hard:{'requests.storage':'40Gi'},used:{'requests.storage':'20Gi'}}}],'QUOTA_EXCEEDED');
  rejects(f=>f.snapshot.quotas=[{spec:{hard:{pods:'100'}},status:{hard:{pods:'100'},used:{}}}],'QUOTA_EXCEEDED');
  rejects(f=>f.snapshot.quotas=[{spec:{hard:{pods:'100'}},status:{hard:{pods:'90'},used:{pods:'0'}}}],'QUOTA_USAGE_MISSING');
  rejects(f=>f.snapshot.reservations=[{id:'previous',namespace:'projects',pods:[{...clone(f.desired.pods[0]),id:'reserved',spec:{containers:[{name:'large',resources:{requests:{cpu:'20',memory:'20Gi','ephemeral-storage':'1Gi'}}}]}}],claims:[{id:'reserved',storageClass:f.policy.storageClass,size:'10Gi'}]}],'WORKER_CAPACITY');
});
test('CSI attach slots include lingering attachments and count shared handles once',()=>{
  rejects(f=>{f.snapshot.csiNodes[0].spec.drivers[0].allocatable.count=1;f.snapshot.volumes=[{metadata:{name:'lingering'},spec:{csi:{driver:f.policy.driver,volumeHandle:'old-disk'}}}];
    f.snapshot.attachments=[{spec:{nodeName:'worker0',attacher:f.policy.driver,source:{persistentVolumeName:'lingering'}},status:{attached:false}}];},'WORKER_CAPACITY');
  rejects(f=>f.snapshot.csiNodes[0].spec.drivers[0].allocatable={},'WORKER_CAPACITY');
});
test('unscheduled workloads, missing bound claims and foreign bindings block admission',()=>{
  rejects(f=>f.snapshot.pods=[{metadata:{name:'pending',namespace:'projects'},spec:{containers:[]},status:{phase:'Pending'}}],'PENDING_WORKLOAD');
  rejects(f=>f.snapshot.pods=[{metadata:{name:'app',namespace:'projects'},spec:{nodeName:'worker0',containers:[],volumes:[{persistentVolumeClaim:{claimName:'missing'}}]},status:{phase:'Running'}}],'INCOMPLETE_SNAPSHOT');
  rejects(f=>f.snapshot.pods=[{metadata:{name:'resizing',namespace:'projects'},spec:{nodeName:'worker0',containers:[{name:'app',resources:{requests:{memory:'1Gi'}}}]},status:{phase:'Running',containerStatuses:[{name:'app',allocatedResources:{memory:'8Gi'}}]}}],'RESIZING_WORKLOAD');
});
test('Staging counts include pending/deleting environments and cannot alter HA profile',()=>{
  const f=fixture();f.desired.environment='staging';f.desired.pods=f.desired.pods.slice(0,1);f.desired.claims=f.desired.claims.slice(0,1);assert.equal(run(f).databaseInstances,1);
  f.snapshot.stages=[{project:'example',deleting:true},{project:'example',pending:true}];assert.throws(()=>run(f),e=>e.code==='STAGING_LIMIT');
  rejects(f=>f.desired.pods.pop(),'INVALID_DEMAND');
});
test('unhandled scheduler, LimitRange and scoped quota policies require review',()=>{
  rejects(f=>f.desired.pods[0].spec.affinity={podAffinity:{}},'UNSUPPORTED_CONSTRAINT');
  rejects(f=>delete f.desired.pods[0].spec.containers[0].resources.requests['ephemeral-storage'],'UNBOUNDED_DEMAND');
  rejects(f=>f.snapshot.limitRanges=[{}],'LIMIT_RANGE_REVIEW');
  rejects(f=>f.snapshot.quotas=[{spec:{scopes:['BestEffort']}}],'QUOTA_SCOPE_REVIEW');
});
