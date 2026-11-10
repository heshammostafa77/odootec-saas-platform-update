import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,packaged,paths} from './helpers/lifecycle-fixture.mjs';

const target='a'.repeat(40),clone=structuredClone;
async function setup(t) {
  process.env.NAMESPACE='platform';
  const f=fixture(),input=f.input();await f.coordinator().provision(input);
  const entry=f.api.journal().entries.example,db=f.api.objects.get(paths.db+'/example-db'),labels=db.spec.inheritedMetadata.labels;
  for(let i=1;i<=3;i++) {
    const claim=f.api.seed(paths.claims,{kind:'PersistentVolumeClaim',metadata:{name:'example-db-'+i,namespace:'projects',labels:{...labels,'cnpg.io/cluster':'example-db'},annotations:clone(db.spec.inheritedMetadata.annotations)},
      spec:{storageClassName:'platform-csi',volumeName:'disk-'+i},status:{phase:'Bound'}});
    f.api.seed('/api/v1/persistentvolumes',{kind:'PersistentVolume',metadata:{name:'disk-'+i},spec:{storageClassName:'platform-csi',persistentVolumeReclaimPolicy:'Delete',csi:{driver:f.c.policy.driver,volumeHandle:'disk-'+i},claimRef:{namespace:'projects',name:claim.metadata.name,uid:claim.metadata.uid}}});
    f.api.seed('/api/v1/namespaces/projects/pods',{kind:'Pod',metadata:{name:'example-db-'+i,namespace:'projects',labels:{...labels,'cnpg.io/cluster':'example-db'},ownerReferences:[{kind:'Cluster',uid:db.metadata.uid}]},
      spec:{nodeName:'worker'+(i-1),containers:clone(input.contract.podSpec.containers),volumes:[{name:'database',persistentVolumeClaim:{claimName:claim.metadata.name}}]},
      status:{phase:'Running',podIP:'10.60.0.'+(9+i),conditions:[{type:'Ready',status:'True'}]}});
  }
  db.status={currentPrimary:'example-db-1',targetPrimary:'example-db-1',conditions:[{type:'Ready',status:'True'}]};
  await f.coordinator().provision(input);
  const app=f.api.objects.get(entry.deploymentPath);app.metadata.generation=1;app.spec.replicas=1;
  app.spec.template.metadata.annotations={'hmlab.io/git-revision':'c'.repeat(40)};
  app.status={observedGeneration:1,availableReplicas:1,updatedReplicas:1};
  input.pilot.record.data={name:'example',branch:'PRD',fullName:'example/repo',repositoryId:'1',provisioned:'true'};
  f.head=target;f.http=200;f.env={...input.pilot,record:{...input.pilot.record,data:{...input.pilot.record.data}}};
  t.mock.method(globalThis,'fetch',async url=>String(url).startsWith('https://api.github.com/')?
    {ok:true,body:(async function*(){yield Buffer.from('synthetic-source-bundle');})()}:{status:f.http});
  const options=()=>({transport:f.api.transport(),metrics:f.metrics,c:f.c,holder:f.holder,now:()=>1800000000,config:f.config,
    probe:async({address})=>({address,started:'2026-11-09T00:00:00.000Z',inRecovery:false}),installationToken:async()=>'synthetic-token',
    apiRequest:async()=>({commit:{sha:f.head}}),resolveEnvironment:async()=>f.env});
  f.lifecycle=()=>packaged.simulationLifecycle(options());
  f.enqueue=async sha=>f.lifecycle().builds.enqueue(input.pilot,{after:sha,ref:'refs/heads/PRD',repository:{id:'1',full_name:'example/repo'}},true);
  f.start=()=>f.enqueue(target);
  f.record=id=>f.api.objects.get(paths.maps+'/'+id);
  f.state=id=>JSON.parse(f.record(id).data.state);
  f.step=id=>f.lifecycle().builds.step('example',id);
  f.finish=(id,type,failed=false)=>{
    const path='/apis/batch/v1/namespaces/projects/jobs/'+id+'-'+type,job=f.api.objects.get(path);assert.ok(job,'Job exists: '+type);
    job.status=failed?{conditions:[{type:'Failed',status:'True'}]}:{succeeded:1};
    const state=f.state(id),context={...state.cloudSnapshotContext,buildId:id,revision:state.sha,environment:state.environment,kind:type==='check'?'check':'rollback'};
    const s=f.config.provisioning.buildSnapshots,store={endpoint:s.endpoint,bucket:s.bucket,region:s.region,prefix:s.prefix,trustRef:'system'};
    const prefix=[store.prefix,context.clusterUID,context.stateUID,context.databaseUID,context.buildRecordUID,id,context.kind].join('/');
    const receipt={schemaVersion:1,verified:true,context,store,completion:{key:prefix+'/'+'f'.repeat(32)+'/complete.json',version:'version-one',size:1000,sha256:'e'.repeat(64)}};
    const snapshot={name:type==='check'?'snapshot':'database',state:{terminated:{exitCode:failed?1:0,message:JSON.stringify(receipt)}}};
    f.api.seed('/api/v1/namespaces/projects/pods',{kind:'Pod',metadata:{name:id+'-'+type+'-pod',namespace:'projects',labels:{...job.spec.template.metadata.labels,'job-name':job.metadata.name},ownerReferences:[{kind:'Job',uid:job.metadata.uid}]},
      spec:{...clone(job.spec.template.spec),nodeName:'worker0'},status:{phase:failed?'Failed':'Succeeded',initContainerStatuses:type==='check'?[snapshot]:[],containerStatuses:type==='check'?[{name:'odoo',state:{terminated:{exitCode:failed?1:0}}}]:[snapshot]}});
  };
  f.toBackup=async id=>{await f.step(id);f.finish(id,'check');await f.step(id);await f.step(id);await f.step(id);assert.equal(f.state(id).phase,'backing_up');};
  f.entry=()=>f.api.journal().entries.example;
  return f;
}

test('packaged bridge binds verified identities and runs check -> maintenance -> backup -> upgrade -> readiness',async t=>{
  const f=await setup(t),{build:id}=await f.start();
  assert.equal(f.state(id).cloudSnapshotContext.databaseUID,f.entry().databaseUID);
  await f.step(id);assert.equal(f.state(id).phase,'checking');
  const app=f.api.objects.get(f.entry().deploymentPath);assert.equal(app.spec.replicas,1);
  f.finish(id,'check');await f.step(id);assert.equal(f.state(id).phase,'checked');assert.equal(app.spec.replicas,1);
  await f.step(id);assert.equal(f.state(id).phase,'quiescing');await f.step(id);
  assert.equal(f.state(id).phase,'backing_up');assert.equal(f.api.objects.get(f.entry().deploymentPath).spec.replicas,0);
  f.finish(id,'backup');await f.step(id);assert.equal(f.state(id).phase,'upgrading');assert.ok(f.state(id).rollbackSnapshot.uid);
  const upgrade=f.api.objects.get('/apis/batch/v1/namespaces/projects/jobs/'+id+'-upgrade');
  assert.equal(upgrade.spec.template.spec.containers[0].env.find(e=>e.name==='HOST').value,'10.60.0.10');
  f.finish(id,'upgrade');await f.step(id);assert.equal(f.state(id).phase,'deploying');await f.step(id);
  assert.equal(f.state(id).phase,'succeeded');assert.equal(f.entry().activeBuild,undefined);
  assert.equal(f.api.objects.get(f.entry().deploymentPath).spec.template.metadata.annotations['hmlab.io/git-revision'],target);
});
test('failed checks and changed/expired branch gates leave the serving revision untouched',async t=>{
  for(const mode of ['checks','head','expiry','deleted']) {
    const f=await setup(t),{build:id}=await f.start();await f.step(id);
    if(mode==='checks'){f.finish(id,'check',true);await f.step(id);assert.equal(f.state(id).phase,'failed');}
    else {f.finish(id,'check');await f.step(id);if(mode==='head')f.head='d'.repeat(40);if(mode==='expiry')f.env.record.data.expiresAt='2000-01-01';if(mode==='deleted')f.env.branchDeleted=true;
      await f.step(id);assert.ok(['failed','superseded'].includes(f.state(id).phase));}
    assert.equal(f.api.objects.get(f.entry().deploymentPath).spec.replicas,1);
    assert.equal(f.api.objects.get(f.entry().deploymentPath).spec.template.metadata.annotations['hmlab.io/git-revision'],'c'.repeat(40));
  }
});
test('upgrade failure restores verified snapshot before previous code and route recover',async t=>{
  const f=await setup(t),{build:id}=await f.start();await f.toBackup(id);f.finish(id,'backup');await f.step(id);f.finish(id,'upgrade',true);await f.step(id);
  assert.equal(f.state(id).phase,'restoring');assert.equal(f.api.objects.get(f.entry().deploymentPath).spec.replicas,0);
  f.finish(id,'restore');await f.step(id);assert.equal(f.state(id).phase,'recovering');await f.step(id);
  assert.equal(f.state(id).phase,'rolled_back');assert.equal(f.api.objects.get(f.entry().deploymentPath).spec.template.metadata.annotations['hmlab.io/git-revision'],'c'.repeat(40));
});
test('HTTP readiness timeout stops candidate before restore; failed restore keeps maintenance and recovery lock',async t=>{
  const f=await setup(t),{build:id}=await f.start();await f.toBackup(id);f.finish(id,'backup');await f.step(id);f.finish(id,'upgrade');await f.step(id);
  const record=f.record(id),state=f.state(id);state.enteredAt='2000-01-01T00:00:00Z';record.data.state=JSON.stringify(state);f.http=503;
  await f.step(id);assert.equal(f.state(id).phase,'rollback_stopping');await f.step(id);assert.equal(f.state(id).phase,'restoring');
  f.finish(id,'restore',true);await f.step(id);assert.equal(f.state(id).phase,'recovery_required');
  assert.ok(f.entry().activeBuild);assert.equal(f.api.objects.get(f.entry().deploymentPath).spec.replicas,0);
  await assert.rejects(f.lifecycle().deletion.step('example',f.entry().stateUID));
});
test('lost upgrade create response resumes same UID without repeating source packaging or overwriting receipt',async t=>{
  const f=await setup(t),{build:id}=await f.start();await f.toBackup(id);f.finish(id,'backup');let once=false;
  f.api.hook=({path,method,body})=>{if(!once&&method==='POST'&&body?.kind==='Job'&&body.metadata.name===id+'-upgrade'){once=true;f.api.seed(path,body);throw Object.assign(Error('process lost'),{simulateProcessLoss:true});}};
  await assert.rejects(f.step(id),/process lost/);
  const uid=f.api.objects.get('/apis/batch/v1/namespaces/projects/jobs/'+id+'-upgrade').metadata.uid,receipt=f.state(id).rollbackSnapshot.uid;
  // Prove old coordinator container stopped; never steal a live holder by time.
  const pod=f.api.objects.get('/api/v1/namespaces/platform/pods/portal');pod.status.containerStatuses[0].containerID='container-restarted';f.holder.containerID='container-restarted';
  await f.step(id);assert.equal(f.state(id).phase,'upgrading');assert.equal(f.state(id).rollbackSnapshot.uid,receipt);
  assert.equal(f.api.objects.get('/apis/batch/v1/namespaces/projects/jobs/'+id+'-upgrade').metadata.uid,uid);
});
test('primary change during a live phase never replays SQL on the promoted primary',async t=>{
  for(const phase of ['backing_up','upgrading','deploying','restoring']) {
    const f=await setup(t),{build:id}=await f.start();await f.toBackup(id);
    if(phase!=='backing_up'){f.finish(id,'backup');await f.step(id);}
    if(phase==='deploying'){f.finish(id,'upgrade');await f.step(id);}
    if(phase==='restoring'){f.finish(id,'upgrade',true);await f.step(id);}
    const before=f.api.calls.length;const db=f.api.objects.get(paths.db+'/example-db');db.status.currentPrimary='example-db-2';db.status.targetPrimary='example-db-2';
    const result=await f.step(id);assert.equal(result.phase,'recovery_required');assert.equal(result.automaticReplay,false);
    assert.equal(f.api.objects.get(f.entry().deploymentPath).spec.replicas,0);assert.ok(f.entry().recovery);
    assert.ok(!f.api.calls.slice(before).some(c=>c.method==='POST'&&c.body?.kind==='Job'));
    await assert.rejects(f.start(),e=>e.code==='OPERATION_ACTIVE');
  }
});
test('replaced database, route or persisted receipt is never adopted during rollout',async t=>{
  for(const mode of ['database','route','receipt']) {
    const f=await setup(t),{build:id}=await f.start();await f.toBackup(id);f.finish(id,'backup');
    if(mode==='database')f.api.objects.get(paths.db+'/example-db').metadata.uid='foreign';
    if(mode==='route')f.api.objects.get('/apis/gateway.networking.k8s.io/v1/namespaces/projects/httproutes/example-odoo').metadata.uid='foreign';
    if(mode==='receipt') {
      await f.step(id);const cm=f.api.objects.get(paths.maps+'/'+f.state(id).rollbackSnapshot.name);cm.metadata.uid='foreign';f.finish(id,'upgrade',true);
    }
    try{await f.step(id);}catch(e){assert.ok(e.code);}
    assert.notEqual(f.state(id).phase,'succeeded');assert.equal(f.api.objects.get(f.entry().deploymentPath).spec.replicas,0);
  }
});
test('CSI deletion waits for final volumes and attachments, preserves receipt and resumes from journal',async t=>{
  const f=await setup(t),uid=f.entry().stateUID;f.api.csiDeletes=false;
  const first=await f.lifecycle().deletion.step('example',uid);assert.equal(first.complete,false);assert.ok(f.api.objects.get(paths.maps+'/cloud-storage-'+f.entry().token));
  assert.equal(f.api.objects.has(paths.db+'/example-db'),false);
  assert.ok(!f.api.calls.some(c=>c.method!=='GET'&&(c.path.startsWith('/api/v1/persistentvolumes')||c.path.startsWith('/apis/storage.k8s.io/v1/volumeattachments'))));
  const pv=f.api.objects.get('/api/v1/persistentvolumes/disk-1');f.api.seed('/apis/storage.k8s.io/v1/volumeattachments',{kind:'VolumeAttachment',metadata:{name:'detach'},spec:{attacher:f.c.policy.driver,source:{persistentVolumeName:pv.metadata.name},nodeName:'worker0'}});
  for(let i=1;i<=3;i++)f.api.objects.delete('/api/v1/persistentvolumes/disk-'+i);
  assert.equal((await f.lifecycle().deletion.step('example',uid)).complete,false);
  f.api.objects.delete('/apis/storage.k8s.io/v1/volumeattachments/detach');
  assert.equal((await f.lifecycle().deletion.step('example',uid)).complete,true);assert.equal(f.entry().phase,'deleted');
  assert.equal(f.api.objects.has(paths.maps+'/cloud-storage-'+f.entry().token),false);assert.equal(f.api.objects.has(paths.maps+'/reservations'),true);
  assert.equal((await f.lifecycle().deletion.step('example',uid)).complete,true);
});
test('Retain/foreign bindings, missing receipts and active builds block deletion before database removal',async t=>{
  for(const mode of ['retain','claim','receipt','build']) {
    const f=await setup(t),uid=f.entry().stateUID;
    if(mode==='retain')f.api.objects.get('/api/v1/persistentvolumes/disk-1').spec.persistentVolumeReclaimPolicy='Retain';
    if(mode==='claim')f.api.objects.get(paths.claims+'/example-db-1').metadata.uid='replacement';
    if(mode==='receipt')f.api.objects.delete(paths.maps+'/cloud-storage-'+f.entry().token);
    if(mode==='build'){const {build:id}=await f.start();await f.step(id);}
    await assert.rejects(f.lifecycle().deletion.step('example',uid));assert.ok(f.api.objects.has(paths.db+'/example-db'));
  }
});
test('interrupted PVC deletion retains original receipt and completes without repeating another environment',async t=>{
  const f=await setup(t),uid=f.entry().stateUID;let once=false;
  f.api.hook=({path,method})=>{if(!once&&method==='DELETE'&&path===paths.claims+'/example-db-1'){once=true;throw Error('temporary API failure');}};
  await assert.rejects(f.lifecycle().deletion.step('example',uid));assert.ok(f.api.objects.has(paths.maps+'/cloud-storage-'+f.entry().token));
  await f.lifecycle().deletion.step('example',uid);const result=await f.lifecycle().deletion.step('example',uid);assert.equal(result.complete,true);
  assert.ok(f.api.objects.has('/api/v1/namespaces/platform/pods/portal'));
});
test('lost state-save responses resume every rollout/rollback boundary with the original Job identities',async t=>{
  const boundaries=[['queued','checking'],['checking','checked'],['checked','quiescing'],['quiescing','backing_up'],['backing_up','upgrading'],
    ['upgrading','deploying'],['deploying','rollback_stopping'],['rollback_stopping','restoring'],['restoring','recovering']];
  for(const [from,to] of boundaries)await t.test(from+' -> '+to,async t=>{
    const f=await setup(t),{build:id}=await f.start();
    async function progress() {
      const phase=f.state(id).phase;
      if(phase==='checking')f.finish(id,'check');
      if(phase==='backing_up')f.finish(id,'backup');
      if(phase==='upgrading')f.finish(id,'upgrade');
      if(phase==='restoring')f.finish(id,'restore');
      if(phase==='deploying'&&['deploying','rollback_stopping','restoring'].includes(from)) {
        const state=f.state(id);state.enteredAt='2000-01-01T00:00:00Z';f.record(id).data.state=JSON.stringify(state);f.http=503;
      }
      await f.step(id);
    }
    for(let i=0;f.state(id).phase!==from&&i<12;i++)await progress();
    assert.equal(f.state(id).phase,from);
    if(from==='checking')f.finish(id,'check');if(from==='backing_up')f.finish(id,'backup');if(from==='upgrading')f.finish(id,'upgrade');if(from==='restoring')f.finish(id,'restore');
    if(from==='deploying'){const state=f.state(id);state.enteredAt='2000-01-01T00:00:00Z';f.record(id).data.state=JSON.stringify(state);f.http=503;}
    let lost=false;
    f.api.hook=async({path,body,method})=>{
      if(!lost&&method==='PATCH'&&path===paths.maps+'/'+id&&body.data?.state&&JSON.parse(body.data.state).phase===to) {
        lost=true;const hook=f.api.hook;f.api.hook=null;await f.api.request(path,body,method);f.api.hook=hook;
        throw Object.assign(Error('state response lost'),{simulateProcessLoss:true});
      }
    };
    await assert.rejects(f.step(id),/state response lost/);assert.equal(f.state(id).phase,to);
    const jobs=new Map([...f.api.objects].filter(([,o])=>o.kind==='Job').map(([path,o])=>[path,o.metadata.uid]));
    f.api.hook=null;f.api.objects.get('/api/v1/namespaces/platform/pods/portal').status.containerStatuses[0].containerID='resumed-container';f.holder.containerID='resumed-container';
    await f.step(id);
    for(const [path,uid] of jobs)if(f.api.objects.has(path))assert.equal(f.api.objects.get(path).metadata.uid,uid);
    assert.notEqual(f.state(id).phase,'recovery_required');
  });
});
test('lost deletion responses resume deployment, database, claim, state and final-receipt cleanup boundaries',async t=>{
  for(const kind of ['deployment','database','claim','state','receipt'])await t.test(kind,async t=>{
    const f=await setup(t),uid=f.entry().stateUID;
    const target=kind==='deployment'?f.entry().deploymentPath:kind==='database'?paths.db+'/example-db':kind==='claim'?paths.claims+'/example-db-1':kind==='state'?paths.maps+'/project-example':paths.maps+'/cloud-storage-'+f.entry().token;
    let once=false;
    f.api.hook=async({path,body,method})=>{
      if(!once&&method==='DELETE'&&path===target) {
        once=true;const hook=f.api.hook;f.api.hook=null;await f.api.request(path,body,method);f.api.hook=hook;
        throw Object.assign(Error('delete response lost'),{simulateProcessLoss:true});
      }
    };
    let interrupted=false;
    for(let i=0;i<6;i++){try{await f.lifecycle().deletion.step('example',uid);}catch(e){assert.match(e.message,/delete response lost/);interrupted=true;break;}}
    assert.ok(interrupted);
    f.api.hook=null;f.api.objects.get('/api/v1/namespaces/platform/pods/portal').status.containerStatuses[0].containerID='resumed-delete';f.holder.containerID='resumed-delete';
    let complete=false;
    for(let i=0;i<6&&!complete;i++)complete=(await f.lifecycle().deletion.step('example',uid)).complete;
    assert.ok(complete);assert.equal(f.entry().phase,'deleted');assert.ok(f.api.objects.has(paths.maps+'/reservations'));
  });
});
test('a subsequent commit reuses only the owned health policy and preserves the prior source/rollback evidence',async t=>{
  const f=await setup(t),first=await f.start();await f.toBackup(first.build);f.finish(first.build,'backup');await f.step(first.build);f.finish(first.build,'upgrade');await f.step(first.build);await f.step(first.build);
  assert.equal(f.state(first.build).phase,'succeeded');const receipt=f.state(first.build).rollbackSnapshot.uid;
  f.head='d'.repeat(40);const second=await f.enqueue(f.head);await f.toBackup(second.build);f.finish(second.build,'backup');await f.step(second.build);f.finish(second.build,'upgrade');await f.step(second.build);await f.step(second.build);
  assert.equal(f.state(second.build).phase,'succeeded');assert.equal(f.state(first.build).rollbackSnapshot.uid,receipt);
  assert.equal(f.api.objects.get(f.entry().deploymentPath).spec.template.metadata.annotations['hmlab.io/git-revision'],f.head);
});
test('replacement Job status and a new Staging fork during parent deletion are rejected',async t=>{
  const f=await setup(t),{build:id}=await f.start();await f.toBackup(id);f.finish(id,'backup');await f.step(id);f.finish(id,'upgrade');
  f.api.objects.get('/apis/batch/v1/namespaces/projects/jobs/'+id+'-upgrade').metadata.uid='replacement';
  assert.equal((await f.step(id)).phase,'recovery_required');assert.notEqual(f.state(id).phase,'succeeded');
  const g=await setup(t);g.api.hook=({method,path})=>{if(method==='DELETE'&&path===g.entry().deploymentPath)throw Error('pause deletion');};
  await assert.rejects(g.lifecycle().deletion.step('example',g.entry().stateUID));g.api.hook=null;
  assert.ok(g.api.objects.has(paths.db+'/example-db'));
  await assert.rejects(g.coordinator().provision(g.input('late-staging','example')),e=>e.code==='SOURCE_OWNERSHIP');
});

test('a replaced WebSocket route blocks a build before live data changes',async t=>{
 const f=await setup(t),{build:id}=await f.start();await f.step(id);f.finish(id,'check');await f.step(id);
 const ws='/apis/gateway.networking.k8s.io/v1/namespaces/projects/httproutes/example-odoo-ws';f.api.objects.get(ws).metadata.uid='foreign';
 await assert.rejects(f.step(id),e=>e.code==='ENVIRONMENT_OWNERSHIP');assert.equal(f.api.objects.has('/apis/batch/v1/namespaces/projects/jobs/'+id+'-backup'),false);
});
test('successful CSI environment cleanup removes both Envoy policies and WebSocket route',async t=>{
 const f=await setup(t),entry=f.entry();
 let result;for(let i=0;i<12;i++){result=await f.lifecycle().deletion.step('example',entry.stateUID);if(result.complete)break;}
 assert.equal(result.complete,true);
 for(const [path,object] of f.api.objects)assert.ok(!(object.metadata?.labels?.['hmlab.io/project']==='example'&&['HTTPRoute','BackendTrafficPolicy','EnvoyExtensionPolicy'].includes(object.kind)),path);
 assert.equal(f.api.calls.some(x=>x.path.startsWith('/api/v1/persistentvolumes')&&x.method!=='GET'),false);
});

test('WebSocket replacement during a live phase stops owned Odoo and retains recovery gates',async t=>{
 const f=await setup(t),{build:id}=await f.start();await f.step(id);f.finish(id,'check');await f.step(id);await f.step(id);assert.equal(f.state(id).phase,'quiescing');
 const ws='/apis/gateway.networking.k8s.io/v1/namespaces/projects/httproutes/example-odoo-ws';f.api.objects.get(ws).metadata.uid='foreign';
 const r=await f.step(id);assert.equal(r.phase,'recovery_required');assert.equal(f.api.objects.get(f.entry().deploymentPath).spec.replicas,0);assert.equal(f.api.objects.get(ws).metadata.uid,'foreign');assert.equal(f.api.objects.has('/apis/batch/v1/namespaces/projects/jobs/'+id+'-backup'),false);
});
test('replaced Envoy policy blocks cleanup before database removal',async t=>{
 const f=await setup(t),entry=f.entry(),policy='/apis/gateway.envoyproxy.io/v1alpha1/namespaces/projects/backendtrafficpolicies/example-odoo';f.api.objects.get(policy).metadata.uid='replacement-policy';
 await assert.rejects(f.lifecycle().deletion.step('example',entry.stateUID),e=>e.code==='POLICY_OWNERSHIP');assert.ok(f.api.objects.has(paths.db+'/example-db'));assert.equal(f.api.objects.get(policy).metadata.uid,'replacement-policy');
});
