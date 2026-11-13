import test from 'node:test';
import assert from 'node:assert/strict';
import {saasRetirement} from '../chart/app/saas-retirement.mjs';

test('retirement requires a quiesced tenant, a verified backup and separate deletion confirmation',async()=>{
  const host='disposable.example.test', project='saas-disposable', id='disposable-order';
  const record={metadata:{name:'project-'+project,resourceVersion:'1'},data:{host,saasOrderId:id,saasPhase:'ready',provisioned:'true'}};
  let replicas=1, serving=true, original=true, archive='a', deletions=0;
  const service=saasRetirement({
    projectMaps:'/records',managedRecord:async()=>record,provisionOne:async operation=>operation(),
    pilotFor:()=>({project,workloadNamespace:'test',workloadDeployment:project+'-odoo'}),
    hasWork:async()=>false,cleanup:async(pilot,uid)=>{assert.equal(pilot.project,project);assert.equal(uid,'original');deletions++;},
    catalogRequest:async(_path,body)=>{Object.assign(record.data,body.data);return {status:200};},
    kubernetes:async path=>{
      if(path.includes('/clusters/'))return {status:200,data:{metadata:{uid:original?'original':'replacement',labels:{'hmlab.io/project':project}},status:{readyInstances:1}}};
      if(path.includes('/pods?'))return {status:200,data:{items:[]}};
      if(path.includes('/deployments/'))return {status:200,data:{spec:{replicas}}};
      return {status:200,data:{metadata:{},spec:{rules:[{backendRefs:[{name:serving?project+'-odoo':'subscription-suspended'}]}]}}};
    },
    backups:{running:async()=>false,finalJob:async()=> 'completed',verifyFinal:async()=> {
      if(!archive)throw Error('Backup unavailable');
      return {sha256:archive,size:10};
    }}
  });
  const call=(command,confirmation=host)=>service.action(id,command,confirmation);
  const phase=async()=> (await call()).body.retirement.phase;
  assert.equal((await service.action('another-order','prepare',host)).status,404);
  assert.equal((await call('prepare','wrong-host')).status,409);
  assert.equal((await call('delete')).status,409);
  assert.equal((await call('prepare')).status,202);
  await service.reconcile(record);
  assert.equal(await phase(),'quiescing');
  serving=false; replicas=0;
  await service.reconcile(record);
  assert.equal(await phase(),'backing_up');
  archive=null;
  await service.reconcile(record);
  assert.equal(await phase(),'backup_failed');
  assert.equal((await call('delete')).status,409);
  assert.equal(deletions,0);
  await call('prepare');
  archive='a';
  await service.reconcile(record);
  await service.reconcile(record);
  assert.equal(await phase(),'verified');
  assert.equal(deletions,0);
  await call('delete');
  archive='b';
  await assert.rejects(service.reconcile(record),/backup changed/);
  archive='a'; original=false;
  await assert.rejects(service.reconcile(record),/Database identity changed/);
  assert.equal(deletions,0);
  original=true;
  await service.reconcile(record);
  assert.equal(await phase(),'retired');
  assert.equal(deletions,1);
  assert.equal((await call('delete')).status,202);
  await service.reconcile(record);
  assert.equal(deletions,1);
});
