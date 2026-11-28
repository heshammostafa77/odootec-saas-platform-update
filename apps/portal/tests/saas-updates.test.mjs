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

test('a promoted update queues no build once the subscription is being retired or deleted',async()=>{
  for (const flag of [{saasRetirement:'{"phase":"quiescing"}'},{deleting:'true'}]) {
    const record={data:{name:'one',host,saasOrderId:'one',saasPhase:'ready',
      saasUpdate:JSON.stringify({phase:'promoting',release:revision,previous,commit,source:release.repository}),...flag}};
    let enqueued=0;
    const updates=saasUpdates({
      projects:async()=>[{record}],readRecord:async()=>record,readRelease:async()=>release,readLive:async()=>null,
      head:async()=>({sha:commit}),busy:async()=>false,pilotFor:r=>r,enqueue:async()=>{enqueued++;return 'b';},
      save:async(r,data)=>Object.assign(r.data,data),serialize:operation=>operation()
    });
    await updates.reconcile(record);
    assert.equal(enqueued,0);
    assert.equal(updates.history(record).phase,'blocked');
  }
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

test('Updates offers a recorded tenant only a verified newer Kit pin',async()=>{
  const record={data:{name:'one',host,saasOrderId:'one',saasPhase:'ready',odooRelease:release.odooRelease,saasKitRevision:seed}};
  const live={spec:{template:{metadata:{annotations:{'hmlab.io/git-revision':previous}},spec:{containers:[{name:'odoo',image:release.image}]}}}};
  let comparison='behind', pin=release, headReads=0, saves=0;
  const updates=saasUpdates({
    projects:async()=>[],readRecord:async()=>record,readRelease:async()=>pin,readLive:async()=>live,
    compare:async(candidate,applied)=>{
      assert.equal(candidate.revision,revision);
      assert.equal(applied,seed);
      return comparison;
    },
    head:async()=>{headReads++;return {sha:previous,tree:commit};},
    tree:async()=>false,busy:async()=>false,save:async()=>{saves++;},serialize:operation=>operation()
  });
  const input={confirmation:host,release:revision,serving:previous};
  const [status,older]=await updates.request('one');
  assert.equal(status,200);
  assert.equal(older.available,false);
  assert.equal(older.ready,false);
  assert.equal(older.installedRelease,seed);
  assert.match(older.reason,/older than the installed release/);
  assert.deepEqual(await updates.request('one',input),[409,{error:older.reason}]);
  assert.equal(headReads,0);
  assert.equal(saves,0);

  for (const relation of ['diverged',null]) {
    comparison=relation;
    const [,unverified]=await updates.request('one');
    assert.equal(unverified.available,false);
    assert.equal(unverified.ready,false);
    assert.match(unverified.reason,/ancestry could not be verified/);
  }
  comparison='ahead';
  const [,newer]=await updates.request('one');
  assert.equal(newer.available,true);
  assert.equal(newer.ready,true);
  assert.equal(headReads,1);

  pin={...release,revision:seed};
  const [,current]=await updates.request('one');
  assert.equal(current.available,false);
  assert.equal(current.ready,false);
  assert.equal(current.installedRelease,seed);
  assert.equal(headReads,1);
});

for (const solution of ['construction','property','fund']) {
test(solution+' scheduled rollout survives a restart, runs disposable tenants in order and pauses on failure',async()=>{
  const kit={...release,repository:'owner/'+solution+'-saas-kit'};
  const other=solution==='fund'?'property':'fund';
  const ids=['disposable-one','disposable-two','disposable-three'];
  const records=ids.map(id=>({data:{name:id,host:id+'.example.test',saasOrderId:id,saasPhase:'ready',...(solution!=='construction' && {saasPackage:solution}),odooRelease:release.odooRelease}}));
  const builds=new Map();
  const started=[];
  let saved=null,pin=kit,time=new Date('2026-11-13T22:59:00Z');
  const options={
    projects:async()=>records.map(record=>({record})),readRecord:async id=>records.find(r=>r.data.name===id),
    readRelease:async(record,category=record?.data.saasPackage || 'construction')=>category===solution?pin:null,readLive:async()=>({spec:{template:{metadata:{annotations:{'hmlab.io/git-revision':previous}},
      spec:{containers:[{name:'odoo',image:release.image}]}}}}),
    head:async()=>({sha:previous,tree:seed}),tree:async()=>false,busy:async()=>false,
    pilotFor:r=>r,prepare:async()=>commit,promote:async()=>{},buildList:async r=>builds.get(r.data.name) || [],
    enqueue:async r=>{started.push(r.data.name);return 'build-'+r.data.name;},
    save:async(r,data)=>Object.assign(r.data,data),serialize:op=>op(),now:()=>time,
    readRollout:async category=>category===solution && saved ? structuredClone(saved) : null,saveRollout:async(old,state,category)=>{
      assert.equal(category,solution);
      assert.equal(old?.version,saved?.version);
      saved={version:(old?.version || 0)+1,state:structuredClone(state)};
    }
  };
  const input={action:'start',release:revision,startAt:'2026-11-13T23:00:00.000Z',
    targets:records.map(r=>({id:r.data.name,host:r.data.host,serving:previous}))};
  let controller=saasUpdates(options);
  assert.equal((await controller.rollout(null,solution))[1].linked,true);
  assert.equal((await controller.rollout(null,other))[1].linked,false);
  assert.equal((await controller.rollout(input,other))[0],409);
  assert.equal((await controller.request(ids[0],null,other))[0],404);
  assert.equal((await controller.request(ids[0],null,solution))[1].ready,true);
  assert.equal((await controller.rollout(input,solution))[0],202);
  assert.equal((await controller.rollout(input,solution))[0],409);
  await controller.advanceRollout(solution);
  assert.equal(saved.state.phase,'scheduled');
  assert.ok(records.every(record=>!record.data.saasUpdate));
  time=new Date(input.startAt);
  await controller.advanceRollout(solution);
  assert.equal(saved.state.phase,'running');
  await controller.advanceRollout(solution);
  controller=saasUpdates(options);
  const individual={release:revision,serving:previous,confirmation:records[2].data.host};
  assert.equal((await controller.request(ids[2],individual))[0],409);
  await controller.advanceRollout(solution);
  await controller.reconcile(records[0]);
  await controller.reconcile(records[0]);
  await controller.advanceRollout(solution);
  assert.deepEqual(started,[ids[0]]);
  builds.set(ids[0],[{sha:commit,id:'build-'+ids[0],phase:'succeeded',backup:true}]);
  await controller.advanceRollout(solution);
  assert.equal(saved.state.targets[1].phase,'pending');
  await controller.reconcile(records[0]);
  await controller.advanceRollout(solution);
  await controller.advanceRollout(solution);
  await controller.reconcile(records[1]);
  await controller.reconcile(records[1]);
  builds.set(ids[1],[{sha:commit,id:'build-'+ids[1],phase:'rolled_back',backup:true}]);
  await controller.reconcile(records[1]);
  await controller.advanceRollout(solution);
  await controller.advanceRollout(solution);
  assert.deepEqual(started,ids.slice(0,2));
  assert.equal(saved.state.phase,'paused');
  assert.deepEqual(saved.state.targets.map(t=>t.phase),['succeeded','rolled_back','pending']);
  assert.equal(records[2].data.saasUpdate,undefined);
  assert.equal((await controller.rollout({action:'cancel',id:saved.state.id},solution))[0],200);
  assert.equal(saved.state.phase,'cancelled');

  assert.equal((await controller.rollout({...input,startAt:null,targets:[input.targets[2]]},solution))[0],202);
  pin={...kit,image:'different-image'};
  await controller.advanceRollout(solution);
  assert.equal(saved.state.phase,'paused');
  assert.equal(saved.state.targets[0].phase,'blocked');
  assert.equal(records[2].data.saasUpdate,undefined);
  assert.equal((await controller.rollout({action:'cancel',id:saved.state.id},solution))[0],200);
  pin=kit;
  assert.equal((await controller.request(ids[2],individual,other))[0],404);
  assert.equal((await controller.request(ids[2],individual,solution))[0],202);
  assert.equal(controller.history(records[2]).source,kit.repository);
});
}

test('an installed release merged into PRD from a Staging branch still counts as verified',async()=>{
 // Kit PRD: release -> merge(PRD side, prior from STG-1) -> ...; prior is not on the first-parent line.
 const prior='e'.repeat(40);
 const run=ancestor=>{
  const calls=[];
  const args={release,data:{saasRevision:seed,saasKitRevision:prior,fullName:'owner/tenant'},previous,requestedAt:new Date().toISOString()};
  const session=async(_access,work)=>work(async(...git)=>{
   calls.push(git);
   if(git[0]==='rev-parse') return seed;
   if(git[0]==='log') return revision+' '+commit+'\n'+'f'.repeat(40)+' '+seed;
   if(git[0]==='merge-base'){ assert.deepEqual(git,['merge-base','--is-ancestor',prior,revision]); if(ancestor!==true) throw Object.assign(Error('no'),{code:ancestor}); return ''; }
   if(git[0]==='merge-tree') return 'a'.repeat(40);
   if(git.includes('commit-tree')) return commit;
   return '';
  });
  return {calls,result:prepareKitPromotion(args,session)};
 };
 const merged=run(true);
 assert.equal(await merged.result,commit);
 assert.ok(merged.calls.some(git=>git[0]==='merge-tree'&&git.includes('--merge-base='+prior)),'the installed release is the merge base');
 for(const code of [1,128]){
  const refused=run(code);
  await assert.rejects(refused.result,/No verified common Kit release/);
  assert.ok(refused.calls.every(git=>!['merge-tree','push'].includes(git[0])));
 }
});
