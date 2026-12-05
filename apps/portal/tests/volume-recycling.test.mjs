import test from 'node:test';
import assert from 'node:assert/strict';
import {localVolumeRecycler,scrubCommand} from '../chart/app/volume-recycling.mjs';

function fixture(){
 const project='sample',namespace='test',claim={name:'sample-db-1',namespace,uid:'claim-uid'};
 const volume={metadata:{name:'local-slot',uid:'old-pv',resourceVersion:'7'},spec:{capacity:{storage:'10Gi'},accessModes:['ReadWriteOnce'],storageClassName:'local',persistentVolumeReclaimPolicy:'Retain',volumeMode:'Filesystem',local:{path:'/data/slot-1'},nodeAffinity:{required:{nodeSelectorTerms:[{matchExpressions:[{key:'kubernetes.io/hostname',operator:'In',values:['worker']}]}]}},claimRef:claim}};
 const job={metadata:{name:'scrub-claim-uid',uid:'scrub-uid',labels:{'hmlab.io/project':project}},status:{succeeded:1},spec:{template:{spec:{containers:[{name:'scrub',command:['sh','-ec',scrubCommand]}],volumes:[{name:'database',persistentVolumeClaim:{claimName:claim.name}}]}}}};
 const settings={storageClass:'local',localVolumeRecycling:{enabled:true,rootPath:'/data',nodes:['worker']}};
 const state={current:structuredClone(volume),receipts:new Map(),writes:[],claim:null,pods:[],failCreate:false};
 const k=async(path,body,method=body?'POST':'GET')=>{
  if(body)state.writes.push({path,body,method});
  if(path.includes('/configmaps?'))return{status:200,data:{items:[...state.receipts.values()]}};
  if(path.endsWith('/configmaps')&&method==='POST'){
   const receipt={...structuredClone(body),metadata:{...body.metadata,uid:'receipt-uid'}};
   state.receipts.set(body.metadata.name,receipt);return{status:201,data:receipt};
  }
  if(path.includes('/configmaps/')){const value=state.receipts.get(path.split('/').at(-1));return{status:value?200:404,data:value};}
  if(path.endsWith('/persistentvolumes')&&method==='POST'){
   if(state.failCreate){state.failCreate=false;throw Error('simulated interruption after old PV removal');}
   state.current={...structuredClone(body),metadata:{...body.metadata,uid:'new-pv'}};return{status:201,data:state.current};
  }
  if(path.endsWith('/persistentvolumes/local-slot')){
   if(method==='DELETE'){assert.equal(body.preconditions.uid,'old-pv');assert.equal(body.preconditions.resourceVersion,'7');state.current=null;return{status:200,data:{}};}
   return{status:state.current?200:404,data:state.current};
  }
  if(path.includes('/persistentvolumeclaims/'))return{status:state.claim?200:404,data:state.claim};
  if(path.endsWith('/pods'))return{status:200,data:{items:state.pods}};
  throw Error('Unexpected '+method+' '+path);
 };
 const recycler=()=>localVolumeRecycler(k,settings,{project,workloadNamespace:namespace});
 return{volume,job,settings,state,recycler};
}
test('recycling creates only an unbound slot backed by successful exact scrub evidence',async()=>{
 const f=fixture();await f.recycler().prepare(f.volume,f.job);await f.recycler().restore();
 assert.equal(f.state.receipts.size,1);
 assert.equal(f.state.current.spec.claimRef,undefined);
 assert.equal(f.state.current.spec.local.path,'/data/slot-1');
 assert.equal(f.state.current.metadata.annotations['hmlab.io/recycle-receipt'],'receipt-uid');
 assert.equal(f.state.writes[0].body.immutable,true);
});
test('recycling resumes from its immutable receipt after interruption between delete and create',async()=>{
 const f=fixture();await f.recycler().prepare(f.volume,f.job);f.state.failCreate=true;
 await assert.rejects(f.recycler().restore(),/simulated interruption/);
 assert.equal(f.state.current,null);
 await f.recycler().restore();assert.equal(f.state.current.metadata.uid,'new-pv');
});
test('resumed recycling never resets a recreated slot that has already bound to another project',async()=>{
 const f=fixture();await f.recycler().prepare(f.volume,f.job);await f.recycler().restore();
 f.state.current.spec.claimRef={name:'another-project-db-1',namespace:'test',uid:'new-claim'};
 const writes=f.state.writes.length;await f.recycler().restore();
 assert.equal(f.state.writes.length,writes);assert.equal(f.state.current.spec.claimRef.uid,'new-claim');
});
test('failed or different scrub jobs cannot authorize volume reuse',async()=>{
 for(const change of [f=>f.job.status.succeeded=0,f=>f.job.spec.template.spec.containers[0].command=['true'],f=>f.job.spec.template.spec.volumes[0].persistentVolumeClaim.claimName='other']){
  const f=fixture();change(f);await assert.rejects(f.recycler().prepare(f.volume,f.job),/recycling stopped/);assert.equal(f.state.writes.length,0);
 }
});
test('recycling refuses paths outside the configured root, traversal, unsupported node or storage',async()=>{
 for(const change of [f=>f.volume.spec.local.path='/other/slot',f=>f.volume.spec.local.path='/data/../other',f=>f.settings.localVolumeRecycling.nodes=[],f=>f.volume.spec.storageClassName='other',f=>f.volume.spec.mountOptions=['bind']]){
  const f=fixture();change(f);await assert.rejects(f.recycler().prepare(f.volume,f.job),/recycling stopped/);assert.equal(f.state.writes.length,0);
 }
});
test('an existing claim or mounted pod prevents old-volume deletion',async()=>{
 for(const mounted of [false,true]){
  const f=fixture();await f.recycler().prepare(f.volume,f.job);
  if(mounted)f.state.pods=[{spec:{volumes:[{persistentVolumeClaim:{claimName:'sample-db-1'}}]}}];else f.state.claim={metadata:{uid:'claim-uid'}};
  await assert.rejects(f.recycler().restore(),/Waiting for/);
  assert.equal(f.state.current.metadata.uid,'old-pv');assert.ok(!f.state.writes.some(w=>w.method==='DELETE'));
 }
});
test('a conflicting volume or changed immutable receipt is never overwritten',async()=>{
 const f=fixture();await f.recycler().prepare(f.volume,f.job);f.state.current.metadata.uid='unrelated';
 await assert.rejects(f.recycler().restore(),/recycling stopped/);assert.ok(!f.state.writes.some(w=>w.method==='DELETE'));
 const g=fixture();await g.recycler().prepare(g.volume,g.job);g.state.receipts.values().next().value.immutable=false;
 await assert.rejects(g.recycler().restore(),/recycling stopped/);
});
test('disabled recycling adds no API calls',async()=>{
 const r=localVolumeRecycler(()=>{throw Error('unexpected');},{},{project:'sample',workloadNamespace:'test'});
 await r.prepare();await r.restore();
});

test('growable volumes are the configured class on the OpenEBS LVM driver only', async () => {
  const { growableVolume } = await import('../chart/app/volume-recycling.mjs');
  const volume = { spec: { storageClassName: 'hmlab-lvm', csi: { driver: 'local.csi.openebs.io' } } };
  const settings = { growableStorageClass: 'hmlab-lvm' };
  assert.equal(growableVolume(volume, settings), true);
  assert.equal(growableVolume(volume, {}), false, 'off without the setting');
  assert.equal(growableVolume({ spec: { ...volume.spec, storageClassName: 'other' } }, settings), false);
  assert.equal(growableVolume({ spec: { storageClassName: 'hmlab-lvm', local: { path: '/x' } } }, settings), false, 'a pool volume is never growable');
  assert.equal(growableVolume(null, settings), false);
});

test('scrub empties the volume but leaves an ext4 lost+found in place', async () => {
  const {mkdtempSync,mkdirSync,writeFileSync,readdirSync}=await import('node:fs');
  const {execFileSync}=await import('node:child_process');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const run=dir=>execFileSync('sh',['-ec',scrubCommand.replaceAll('/data',dir)]);
  const dir=mkdtempSync(join(tmpdir(),'scrub-'));
  mkdirSync(join(dir,'lost+found'));mkdirSync(join(dir,'pgdata/base'),{recursive:true});
  writeFileSync(join(dir,'.hidden'),'x');writeFileSync(join(dir,'backup.zip'),'x');
  run(dir);
  assert.deepEqual(readdirSync(dir),['lost+found']);
  run(dir); // an already empty volume passes again
  const plain=mkdtempSync(join(tmpdir(),'scrub-'));writeFileSync(join(plain,'a'),'x');
  run(plain);
  assert.deepEqual(readdirSync(plain),[]);
});
