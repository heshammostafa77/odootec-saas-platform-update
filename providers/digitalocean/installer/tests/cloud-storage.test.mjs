import test from 'node:test';
import assert from 'node:assert/strict';
import {captureStorageReceipt,planStorageCleanup} from '../runtime/cloud-storage.mjs';
function fixture() {
  const id={clusterUID:'cluster',installation:'platform',namespace:'projects',environment:'example',stateUID:'project-state',databaseUID:'database',storageClass:'platform-csi',driver:'dobs.csi.digitalocean.com'};
  const claim={metadata:{name:'example-db-1',namespace:'projects',uid:'claim-one',resourceVersion:'4',labels:{'hmlab.io/project':'example','odoo-platform.io/installation':'platform','cnpg.io/cluster':'example-db'},ownerReferences:[{kind:'Cluster',uid:'database'}]},spec:{storageClassName:id.storageClass,volumeName:'volume-one'},status:{phase:'Bound'}};
  const volume={metadata:{name:'volume-one',uid:'volume-uid'},spec:{storageClassName:id.storageClass,persistentVolumeReclaimPolicy:'Delete',csi:{driver:id.driver,volumeHandle:'provider-disk'},claimRef:{namespace:'projects',name:claim.metadata.name,uid:claim.metadata.uid}}};
  const snapshot={clusterUID:id.clusterUID,namespace:id.namespace,complete:true,claims:[claim],volumes:[volume],pods:[],attachments:[],databasePresent:false,workloadsStopped:true};
  return {id,snapshot,receipt:captureStorageReceipt(snapshot,id)};
}
test('captures exact owner/claim/volume UIDs and plans PVC-only deletion with preconditions',()=>{
  const f=fixture(),r=planStorageCleanup(f.snapshot,f.receipt);
  assert.deepEqual(r.actions,[{action:'delete-owned-pvc',namespace:'projects',name:'example-db-1',preconditions:{uid:'claim-one',resourceVersion:'4'}}]);
  assert.deepEqual(r.persistentVolumeMutations,[]);assert.equal(r.executed,false);assert.equal(r.complete,false);
});
test('restart resumes waiting after claim deletion; finishes only when its PV disappears',()=>{
  const f=fixture();f.snapshot.claims=[];assert.equal(planStorageCleanup(f.snapshot,f.receipt).actions[0].action,'wait-for-csi-deletion');
  f.snapshot.volumes=[];assert.equal(planStorageCleanup(f.snapshot,f.receipt).complete,true);
});
test('receipt never permits foreign, replacement or rebound storage',()=>{
  for(const edit of [f=>f.snapshot.claims[0].metadata.uid='replacement',f=>f.snapshot.volumes[0].metadata.uid='replacement',
    f=>f.snapshot.volumes[0].spec.claimRef.uid='other',f=>f.snapshot.claims[0].metadata.labels['odoo-platform.io/installation']='other',
    f=>f.snapshot.clusterUID='different',f=>f.snapshot.claims[0].metadata.ownerReferences=[],
    f=>f.snapshot.claims.push({...structuredClone(f.snapshot.claims[0]),metadata:{...f.snapshot.claims[0].metadata,name:'unexpected',uid:'new'}})]) {
    const f=fixture();edit(f);assert.throws(()=>planStorageCleanup(f.snapshot,f.receipt),e=>e.code==='STORAGE_OWNERSHIP');
  }
});
test('Retain, local or unknown storage never enters automatic cleanup',()=>{
  const f=fixture();f.snapshot.volumes[0].spec.persistentVolumeReclaimPolicy='Retain';
  assert.throws(()=>captureStorageReceipt(f.snapshot,f.id),e=>e.code==='RETAINED_STORAGE_REVIEW');
  assert.throws(()=>planStorageCleanup(f.snapshot,f.receipt),e=>e.code==='RETAINED_STORAGE_REVIEW');
  f.snapshot.volumes[0].spec.persistentVolumeReclaimPolicy='Delete';f.snapshot.volumes[0].spec.local={path:'/data'};
  assert.throws(()=>planStorageCleanup(f.snapshot,f.receipt),e=>e.code==='STORAGE_OWNERSHIP');
});
test('active DB/workloads, completed Job pods and lingering CSI attachments block deletion',()=>{
  const f=fixture();f.snapshot.databasePresent=true;assert.equal(planStorageCleanup(f.snapshot,f.receipt).actions.length,0);
  f.snapshot.databasePresent=false;f.snapshot.pods=[{metadata:{namespace:'projects'},spec:{volumes:[{persistentVolumeClaim:{claimName:'example-db-1'}}]},status:{phase:'Succeeded'}}];
  assert.equal(planStorageCleanup(f.snapshot,f.receipt).actions.length,0);
  f.snapshot.pods=[];f.snapshot.attachments=[{spec:{attacher:f.id.driver,source:{persistentVolumeName:'volume-one'}}}];
  assert.match(planStorageCleanup(f.snapshot,f.receipt).blockedBy,/detach/);
});
test('capture refuses unbound claims and lacks no silent zero-volume receipt',()=>{
  const f=fixture();f.snapshot.claims[0].status.phase='Pending';assert.throws(()=>captureStorageReceipt(f.snapshot,f.id),e=>e.code==='STORAGE_OWNERSHIP');
  f.snapshot.claims=[];assert.throws(()=>captureStorageReceipt(f.snapshot,f.id),e=>e.code==='STORAGE_OWNERSHIP');
});
