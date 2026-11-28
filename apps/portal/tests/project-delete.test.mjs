import test from 'node:test';
import assert from 'node:assert/strict';
import { deleteEnvironment } from '../chart/app/project-delete.mjs';

for(const orphan of [false,'owner-reference','labels']) test('resumed deletion removes build pods, including orphaned Job pods: '+orphan, async () => {
  const order=[];let policyGone=false,claimGone=false,volumeGone=false,buildGone=orphan,podGone=false,scrubGone=false;
  const labels={'hmlab.io/project':'sample'};
  const meta=(name,uid)=>({name,uid,labels});
  const claim={metadata:meta('sample-build-backups','claim-uid')};
  const volume={metadata:meta('backup-pv','volume-uid'),spec:{persistentVolumeReclaimPolicy:'Retain',storageClassName:'local',local:{path:'/test'},claimRef:{namespace:'test',name:claim.metadata.name,uid:'claim-uid'}}};
  const build={metadata:meta('build-check','job-uid')};
  const scrub={metadata:meta('scrub-claim-uid','scrub-uid'),status:{succeeded:1}};
  const pod={metadata:{...meta('build-check-pod','pod-uid'),labels:{...labels,...(orphan==='labels'&&{'batch.kubernetes.io/job-name':'build-check','batch.kubernetes.io/controller-uid':'job-uid'})},ownerReferences:orphan==='labels'?[]:[{uid:'job-uid',kind:'Job',name:'build-check'}]},status:{phase:'Succeeded'}};
  const k=async(path,body,method=body?'POST':'GET')=>{
    if(method==='DELETE'){
      order.push(path);
      if(path.endsWith('/networkpolicies/sample-db'))policyGone=true;
      if(path.endsWith('/sample-build-backups'))claimGone=true;
      if(path.endsWith('/backup-pv'))volumeGone=true;
      if(path.endsWith('/build-check'))buildGone=true;
      if(path.endsWith('/build-check-pod'))podGone=true;
      if(path.endsWith('/scrub-claim-uid'))scrubGone=true;
      return {status:200,data:{}};
    }
    if(path.endsWith('/networkpolicies/sample-db'))return {status:policyGone?404:200,data:policyGone?null:{metadata:meta('sample-db','policy-uid')}};
    if(path==='/api/v1/persistentvolumes')return {status:200,data:{items:volumeGone?[]:[volume]}};
    if(path.endsWith('/persistentvolumes/backup-pv'))return {status:volumeGone?404:200,data:volumeGone?null:volume};
    if(path.includes('/persistentvolumeclaims?'))return {status:200,data:{items:claimGone?[]:[claim]}};
    if(path.includes('/jobs?'))return {status:200,data:{items:[...(!buildGone?[build]:[]),...(!scrubGone?[scrub]:[])]}};
    if(path.endsWith('/jobs/scrub-claim-uid'))return {status:scrubGone?404:200,data:scrubGone?null:scrub};
    if(path.includes('/pods?'))return {status:200,data:{items:path.includes('hmlab.io')&&!podGone?[pod]:[]}};
    if(path.includes('/configmaps?'))return {status:200,data:{items:[]}};
    return {status:404,data:null};
  };
  await deleteEnvironment(k,{storageClass:'local',checkLocalCapacity:true},'',{project:'sample',workloadNamespace:'test',workloadDeployment:'sample-odoo',host:'sample.example.com'});
  const jobDeletion=order.findIndex(p=>p.endsWith('/jobs/build-check'));
  const podDeletion=order.findIndex(p=>p.endsWith('/pods/build-check-pod'));
  const pvcDeletion=order.findIndex(p=>p.endsWith('/persistentvolumeclaims/sample-build-backups'));
  assert.ok((orphan ? jobDeletion===-1 : jobDeletion>=0)&&podDeletion>jobDeletion&&pvcDeletion>podDeletion);
  const policyDeletion=order.findIndex(p=>p.endsWith('/networkpolicies/sample-db'));
  assert.ok(policyDeletion>podDeletion&&policyDeletion<pvcDeletion);
  assert.ok(volumeGone&&claimGone);
});
test('deleting an environment removes its object-stored build snapshots and its import archives, never its backups',async()=>{
  const k=async(path,body,method=body?'POST':'GET')=>{
    if(method==='DELETE')return {status:200,data:{}};
    if(/\/(persistentvolumes|persistentvolumeclaims|jobs|pods|configmaps)(\?|$)/.test(path))return {status:200,data:{items:[]}};
    return {status:404,data:null};
  };
  const removed=[],listed=[];
  const store={keys:async prefix=>{listed.push(prefix);return [prefix+'build-1-production.dump',prefix+'build-2-source.dump'];},remove:async key=>{removed.push(key);}};
  const settings={storage:{mode:'csi'},storageClass:'do-block-storage',buildBackups:{target:'objectStore'},backups:{enabled:true,prefix:'/portal-project-backups/'}};
  await deleteEnvironment(k,settings,'',{project:'shop-stg',workloadNamespace:'test',workloadDeployment:'shop-stg-odoo',host:'shop-stg.example.com'},undefined,{store});
  assert.deepEqual(listed,['portal-project-backups/build-snapshots/shop-stg/','portal-project-backups-imports/shop-stg/']);
  assert.deepEqual(removed,['portal-project-backups/build-snapshots/shop-stg/build-1-production.dump','portal-project-backups/build-snapshots/shop-stg/build-2-source.dump',
    'portal-project-backups-imports/shop-stg/build-1-production.dump','portal-project-backups-imports/shop-stg/build-2-source.dump']);
  assert.ok(!listed.some(p=>p==='portal-project-backups/shop-stg/'),'backups are never swept here');
  // Volume-stored snapshots never touch object storage; import archives still go.
  await deleteEnvironment(k,{...settings,buildBackups:undefined},'',{project:'shop',workloadNamespace:'test',workloadDeployment:'shop-odoo',host:'shop.example.com'},undefined,{store});
  assert.deepEqual(listed.slice(2),['portal-project-backups-imports/shop/']);
});
test('deletion hands retained growable (hmlab-lvm) volumes to their CSI driver instead of recycling them',async()=>{
  const labels={'hmlab.io/project':'sample'};
  const meta=(name,uid)=>({name,uid,labels});
  const claim={metadata:meta('sample-db-2','claim-uid')};
  const volume={metadata:{...meta('pvc-lvm','volume-uid'),resourceVersion:'5'},spec:{persistentVolumeReclaimPolicy:'Retain',storageClassName:'hmlab-lvm',
    csi:{driver:'local.csi.openebs.io',volumeHandle:'pvc-lvm'},claimRef:{namespace:'test',name:claim.metadata.name,uid:'claim-uid'}}};
  const scrub={metadata:meta('scrub-claim-uid','scrub-uid'),status:{succeeded:1}};
  function fixture(){
    const calls=[];let claimGone=false,volumeGone=false;
    const k=async(path,body,method=body?'POST':'GET')=>{
      calls.push({path,method,body});
      if(method==='DELETE'){if(path.endsWith('/sample-db-2'))claimGone=true;if(path.endsWith('/pvc-lvm'))volumeGone=true;return {status:200,data:{}};}
      if(method==='PATCH'&&path.endsWith('/persistentvolumes/pvc-lvm')){volumeGone=body.spec.persistentVolumeReclaimPolicy==='Delete';return {status:200,data:volume};}
      if(path==='/api/v1/persistentvolumes')return {status:200,data:{items:volumeGone?[]:[volume]}};
      if(path.endsWith('/persistentvolumes/pvc-lvm'))return {status:volumeGone?404:200,data:volumeGone?null:volume};
      if(path.includes('/persistentvolumeclaims?'))return {status:200,data:{items:claimGone?[]:[claim]}};
      if(path.includes('/jobs?'))return {status:200,data:{items:[]}};
      if(path.endsWith('/jobs/scrub-claim-uid'))return {status:200,data:scrub};
      if(/\/(pods|configmaps)\?/.test(path))return {status:200,data:{items:[]}};
      return {status:404,data:null};
    };
    return {k,calls};
  }
  const pilot={project:'sample',workloadNamespace:'test',workloadDeployment:'sample-odoo',host:'sample.example.com'};
  const settings={storageClass:'local',checkLocalCapacity:true,growableStorageClass:'hmlab-lvm'};
  const ok=fixture();
  await deleteEnvironment(ok.k,settings,'',pilot);
  const pv=ok.calls.filter(c=>c.path==='/api/v1/persistentvolumes/pvc-lvm'&&c.method!=='GET');
  assert.deepEqual(pv.map(c=>c.method),['PATCH'],'the PV is switched to Delete, never deleted directly');
  assert.equal(pv[0].body.spec.persistentVolumeReclaimPolicy,'Delete');assert.equal(pv[0].body.metadata.resourceVersion,'5');
  assert.ok(ok.calls.findIndex(c=>c.method==='DELETE'&&c.path.endsWith('/persistentvolumeclaims/sample-db-2'))<ok.calls.indexOf(pv[0]),'the claim goes first');
  // Without the setting the same volume still needs an administrator.
  await assert.rejects(deleteEnvironment(fixture().k,{storageClass:'local',checkLocalCapacity:true},'',pilot),/retained storage that requires administrator cleanup/);
  // Only the configured class and driver count as growable.
  const other=fixture();volume.spec.csi.driver='other.csi';
  await assert.rejects(deleteEnvironment(other.k,settings,'',pilot),/administrator cleanup/);volume.spec.csi.driver='local.csi.openebs.io';
});
