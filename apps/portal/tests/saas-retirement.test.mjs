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
  // An active (or recovery-needing) SaaS Kit update blocks retirement; a finished one does not.
  for (const phase of ['preparing','promoting','queued','recovery_required']) {
    record.data.saasUpdate=JSON.stringify({phase});
    const refused=await call('prepare');
    assert.equal(refused.status,409);
    assert.match(refused.body.error,/SaaS Kit update/);
    assert.equal(record.data.saasRetirement,undefined);
  }
  record.data.saasUpdate=JSON.stringify({phase:'succeeded'});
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

function failedFixture({database='none', phase='failed'}={}) {
  const host='failed.example.test', project='saas-failed', id='failed-order';
  const record={metadata:{name:'project-'+project,resourceVersion:'1'},data:{name:project,host,saasOrderId:id,saasPhase:phase}};
  const calls={cleanup:[]};
  const state={database};
  const service=saasRetirement({
    projectMaps:'/records',managedRecord:async order=>order===id?record:null,provisionOne:async operation=>operation(),
    pilotFor:()=>({project,workloadNamespace:'test',workloadDeployment:project+'-odoo'}),
    hasWork:async()=>false,cleanup:async(pilot,uid)=>{assert.equal(pilot.project,project);calls.cleanup.push(uid);},
    catalogRequest:async(_path,body)=>{
      for(const [key,value] of Object.entries(body.data)) value===null ? delete record.data[key] : record.data[key]=value;
      return {status:200};
    },
    kubernetes:async path=>{
      assert.match(path,/\/clusters\/saas-failed-db$/);
      if(state.database==='none')return {status:404,data:null};
      return {status:200,data:{metadata:{uid:state.database,labels:{'hmlab.io/project':state.database==='foreign'?'other':project}}}};
    },
    backups:{running:async()=>false,finalJob:async()=>{throw Error('no final backup for failed subscriptions');},verifyFinal:async()=>{throw Error('unused');}}
  });
  return {service,record,calls,state,host,id};
}

test('failed subscriptions are discarded without a final backup after hostname confirmation',async()=>{
  const f=failedFixture();
  const view=(await f.service.action(f.id)).body;
  assert.deepEqual(view,{retirement:null,discard:true,hostname:f.host});
  assert.equal((await f.service.action(f.id,'prepare',f.host)).status,409);
  assert.equal((await f.service.action(f.id,'discard','wrong.example.test')).status,409);
  assert.equal(f.calls.cleanup.length,0);
  const started=await f.service.action(f.id,'discard',f.host);
  assert.equal(started.status,202);
  assert.equal(started.body.retirement.phase,'discarding');
  assert.equal(started.body.retirement.databaseUid,null);
  assert.equal(f.record.data.deleting,'true');
  await f.service.reconcile(f.record);
  assert.deepEqual(f.calls.cleanup,[undefined]);
  const done=(await f.service.action(f.id)).body;
  assert.equal(done.retirement.phase,'retired');
  assert.equal(f.record.data.retiredHost,f.host);
  assert.equal(f.record.data.host,undefined);
  // Idempotent: repeating the command or the reconcile does not clean up twice.
  assert.equal((await f.service.action(f.id,'discard',f.host)).status,202);
  await f.service.reconcile(f.record);
  assert.equal(f.calls.cleanup.length,1);
});

test('discarding keeps the partial database identity and refuses foreign or replaced databases',async()=>{
  const foreign=failedFixture({database:'foreign'});
  assert.equal((await foreign.service.action(foreign.id,'discard',foreign.host)).status,409);
  const f=failedFixture({database:'partial-db'});
  assert.equal((await f.service.action(f.id,'discard',f.host)).body.retirement.databaseUid,'partial-db');
  f.state.database='replacement';
  await assert.rejects(f.service.reconcile(f.record),/Database identity changed/);
  assert.equal(f.calls.cleanup.length,0);
  f.state.database='partial-db';
  await f.service.reconcile(f.record);
  assert.deepEqual(f.calls.cleanup,['partial-db']);
});

test('discard is limited to failed subscriptions and tolerates a missing portal record',async()=>{
  const ready=failedFixture({phase:'ready'});
  assert.equal((await ready.service.action(ready.id,'discard',ready.host)).status,409);
  assert.equal(ready.record.data.deleting,undefined);
  const missing=await ready.service.action('never-created','discard','anything');
  assert.equal(missing.status,200);
  assert.deepEqual(missing.body.retirement,{phase:'retired',discarded:true,missing:true});
});
