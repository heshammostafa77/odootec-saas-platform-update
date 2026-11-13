import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareKitPromotion,saasUpdates} from '../chart/app/saas-updates.mjs';

const previous='a'.repeat(40), revision='b'.repeat(40), seed='c'.repeat(40), commit='d'.repeat(40);
const release={revision,repository:'owner/construction-saas-kit',odooRelease:'20-enterprise',image:'test-image'};
const host='sample.example.test';

test('Construction updates are confirmed, serialized, restartable and track rollback',async()=>{
  const make=id=>({data:{name:id,host,saasOrderId:id,saasPhase:'ready',odooRelease:release.odooRelease}});
  const records=[make('one'),make('two')];
  const live={spec:{template:{metadata:{annotations:{'hmlab.io/git-revision':previous}},spec:{containers:[{name:'odoo',image:release.image}]}}}};
  let promoted=false,build=null,enqueueCount=0;
  const updates=saasUpdates({
    projects:async()=>records.map(record=>({record})),readRecord:async id=>records.find(r=>r.data.name===id),
    readRelease:async()=>release,readLive:async()=>live,head:async()=>({sha:promoted?commit:previous,tree:seed}),
    tree:async()=>false,busy:async()=>false,pilotFor:r=>r,
    prepare:async()=>commit,promote:async()=>{promoted=true;},
    buildList:async()=>build?[build]:[],enqueue:async()=>{enqueueCount++;return 'build-one';},
    save:async(record,data)=>Object.assign(record.data,data),serialize:operation=>operation()
  });
  const input={confirmation:host,release:revision,serving:previous};
  assert.equal((await updates.request('one',{...input,confirmation:'wrong.example.test'}))[0],409);
  assert.equal((await updates.request('one',input))[0],202);
  assert.equal((await updates.request('two',input))[0],409);
  await updates.reconcile(records[0]);
  assert.equal(updates.history(records[0]).phase,'promoting');
  await updates.reconcile(records[0]);
  assert.equal(enqueueCount,1);
  build={sha:commit,id:'build-one',phase:'rolled_back',backup:true};
  await updates.reconcile(records[0]);
  assert.equal(updates.history(records[0]).phase,'rolled_back');
  assert.equal(records[0].data.saasKitRevision,undefined);
  assert.equal((await updates.request('one',input))[0],409);
});

test('a divergent merge stops before any remote push',async()=>{
 const calls=[];
 const args={release,data:{saasRevision:seed,fullName:'owner/tenant'},previous,requestedAt:new Date().toISOString()};
 const session=async(_access,run)=>run(async(...args)=>{
   calls.push(args);
   if(args[0]==='rev-parse') return seed;
   if(args[0]==='log') return revision+' '+commit+'\n'+previous+' '+seed;
   if(args[0]==='merge-tree') throw Object.assign(Error('conflict'),{code:1});
 });
 await assert.rejects(prepareKitPromotion(args,session),/conflict/);
 assert.ok(calls.some(([operation])=>operation==='merge-tree'));
 assert.ok(calls.every(([operation])=>operation!=='push'));
});
