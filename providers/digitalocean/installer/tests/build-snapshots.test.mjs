import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {effectiveRequest} from '../runtime/cloud-capacity.mjs';
import {snapshotSettings,snapshotContext,validateSnapshotReceipt,cloudJobMetadata,snapshotEvidence,verifyRollbackInput} from '../runtime/cloud-build-snapshots.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),dir=mkdtempSync(join(tmpdir(),'snapshot-jobs-'));
const pack=spawnSync(process.env.PLATFORM_TEST_PYTHON||'python',[join(root,'scripts/cloud_overlay.py'),'--output',join(dir,'chart')],{encoding:'utf8'});
assert.equal(pack.status,0,pack.stderr);
const {buildPipeline}=await import(pathToFileURL(join(dir,'chart/app/builds.mjs')));
test.after(()=>rmSync(dir,{recursive:true,force:true}));
const Gi=1024**3;
function fixture(){
  const labels={'odoo-platform.io/installation':'platform','odoo-platform.io/reservation':'e'.repeat(32),'hmlab.io/project':'example'};
  const settings={namespace:'projects',postgresImage:'postgres:test',backups:{enabled:true},buildTestDatabaseSize:'4Gi',
    buildSnapshots:{endpoint:'https://s3.example.com',bucket:'build-snapshots',region:'region-one',prefix:'platform/builds',existingSecret:'snapshot-credentials',workerImage:'snapshot-worker:test',scratchSize:'10Gi',maxArchiveBytes:4*Gi}};
  const state={id:'build-'+'b'.repeat(32),sha:'a'.repeat(40),environment:'example',project:'example',fullName:'example/repo',branch:'PRD',
    cloudSnapshotContext:{clusterUID:'cluster',stateUID:'project-state',databaseUID:'database',buildRecordUID:'build-record'},cloudWorkloadLabels:labels,
    phase:'backing_up',image:'odoo:test',postgresImage:'postgres:test',parts:[{name:'bundle',part:'part-000'}],previousModules:[],addonsPath:'/mnt/extra-addons',fresh:false,
    previous:{replicas:1,template:{metadata:{annotations:{}},spec:{containers:[{name:'odoo',image:'odoo:test',env:[],args:['odoo','--addons-path=/mnt/extra-addons'],volumeMounts:[]}],volumes:[]}}}};
  const record={metadata:{name:state.id,uid:'build-record',resourceVersion:'1',namespace:'projects',labels:{...labels,'hmlab.io/build-record':'true'},ownerReferences:[{kind:'ConfigMap',uid:'project-state'}]},data:{state:JSON.stringify(state)}};
  const {store}=snapshotSettings(settings),context=snapshotContext(state,'backup');
  const prefix=[store.prefix,context.clusterUID,context.stateUID,context.databaseUID,context.buildRecordUID,context.buildId,context.kind].join('/');
  const receipt={schemaVersion:1,verified:true,context,store,completion:{key:prefix+'/'+'f'.repeat(32)+'/complete.json',version:'version-one',size:1024,sha256:'c'.repeat(64)}};
  const meta=cloudJobMetadata(state,'backup',settings);
  const job={metadata:{name:state.id+'-backup',namespace:'projects',uid:'job-one',labels:meta.labels,ownerReferences:meta.ownerReferences},status:{succeeded:1}};
  const pod={metadata:{name:'snapshot-pod',namespace:'projects',uid:'pod-one',ownerReferences:[{kind:'Job',uid:'job-one'}]},status:{containerStatuses:[{name:'database',state:{terminated:{exitCode:0,message:JSON.stringify(receipt)}}}]}};
  const objects=new Map(),writes=[];let pods=[pod],currentRecord=structuredClone(record);
  const k=async(path,body,method='GET')=>{
    if(method!=='GET') {
      writes.push({path,body:structuredClone(body),method});
      if(method==='POST'&&path.endsWith('/configmaps')) {
        const cm={...structuredClone(body),metadata:{...body.metadata,uid:'receipt-one'}};objects.set(path+'/'+body.metadata.name,cm);return {status:201,data:cm};
      }
      if(method==='PATCH'&&path.endsWith('/'+state.id)){currentRecord={...currentRecord,data:{...currentRecord.data,...body.data},metadata:{...currentRecord.metadata,resourceVersion:String(Number(currentRecord.metadata.resourceVersion)+1)}};return {status:200,data:structuredClone(currentRecord)};}
      return {status:method==='POST'?201:200,data:body};
    }
    if(path.endsWith('/configmaps/'+state.id))return {status:200,data:structuredClone(currentRecord)};
    if(objects.has(path))return {status:200,data:structuredClone(objects.get(path))};
    if(path.endsWith('/jobs/'+state.id+'-backup'))return {status:200,data:structuredClone(job)};
    if(path.includes('/pods?'))return {status:200,data:{metadata:{resourceVersion:'1'},items:structuredClone(pods)}};
    return {status:404};
  };
  const pipeline=buildPipeline({kubernetes:k,config:{provisioning:settings},resolveEnvironment:async()=>({record:{data:{name:'example'}}})});
  return {settings,state,record,receipt,job,pod,k,pipeline,objects,writes,setPods:value=>{pods=value;}};
}
test('actual packaged phase templates have per-Job scratch and no CSI volume or raw S3 credentials',()=>{
  const f=fixture();f.state.admissionPreview=true;
  for(const phase of ['check','backup','upgrade','restore']) {
    const job=f.pipeline.previewJob(f.state,phase),spec=job.spec.template.spec;
    assert.ok(spec.volumes.every(v=>!v.persistentVolumeClaim));assert.equal(spec.volumes.find(v=>v.name==='backups').emptyDir.sizeLimit,'10Gi');
    assert.equal(job.metadata.ownerReferences[0].uid,'build-record');assert.equal(job.metadata.labels['hmlab.io/build'],'true');
    assert.equal(job.metadata.labels['odoo-platform.io/build-phase'],phase);
    const workers=[...(spec.initContainers||[]),...spec.containers].filter(c=>c.image==='snapshot-worker:test');
    for(const c of workers){assert.ok(c.env.find(e=>e.name==='ACCESS_SECRET_KEY').valueFrom.secretKeyRef);assert.ok(!c.env.find(e=>e.name==='ACCESS_SECRET_KEY').value);}
    if(phase==='check') {
      assert.equal(spec.initContainers.find(c=>c.name==='snapshot').command.at(-1),'capture-check');
      assert.equal(spec.initContainers.find(c=>c.name==='restore').env.find(e=>e.name==='PGDATABASE').value,'postgres');
      assert.ok(effectiveRequest(spec,'ephemeral-storage')>=14*Gi);
    }
  }
});
test('missing storage, invalid endpoint, extra credential fields and unbounded scratch are rejected',()=>{
  const f=fixture();
  for(const edit of [s=>delete s.buildSnapshots,s=>s.buildSnapshots.endpoint='http://bad.example.com',s=>s.buildSnapshots.password='forbidden',s=>s.buildSnapshots.maxArchiveBytes=20*Gi]) {
    const settings=structuredClone(f.settings);edit(settings);assert.throws(()=>snapshotSettings(settings),e=>e.code==='SNAPSHOT_CONFIG');
  }
});
test('receipts bind every UID, revision, kind and exact storage/trust reference',()=>{
  const f=fixture();validateSnapshotReceipt(f.receipt,f.state,'backup',f.settings);
  for(const edit of [r=>r.context.databaseUID='other',r=>r.context.buildRecordUID='other',r=>r.context.kind='check',r=>r.store.trustRef='other-ca/ca.crt',r=>r.completion.version='null',r=>r.completion.key=r.completion.key.replace('/database/','/other/'),r=>r.verified=false]) {
    const r=structuredClone(f.receipt);edit(r);assert.throws(()=>validateSnapshotReceipt(r,f.state,'backup',f.settings));
  }
});
test('Job success alone cannot produce a completed backup or start upgrade',async()=>{
  const f=fixture();delete f.pod.status.containerStatuses[0].state.terminated.message;
  await assert.rejects(f.pipeline.step(f.record),e=>e.code==='SNAPSHOT_EVIDENCE');
  assert.ok(!f.writes.some(w=>w.path.endsWith('/jobs')||w.body?.data?.state));
});
test('verified backup persists immutable receipt before upgrade and saves its UID in state',async()=>{
  const f=fixture();await f.pipeline.step(f.record);
  const cm=f.writes.findIndex(w=>w.path.endsWith('/configmaps')&&w.body.immutable===true),upgrade=f.writes.findIndex(w=>w.path.endsWith('/jobs'));
  assert.ok(cm>=0&&upgrade>cm);const saved=JSON.parse(f.writes.at(-1).body.data.state);
  assert.equal(saved.phase,'upgrading');assert.equal(saved.rollbackSnapshot.uid,'receipt-one');
  assert.ok(f.writes[upgrade].body.spec.template.spec.volumes.every(v=>!v.persistentVolumeClaim));
});
test('receipt persistence retries retain original evidence, while foreign or changed records block',async()=>{
  const f=fixture();await snapshotEvidence(f.k,f.state,'backup',f.settings,'projects');
  await snapshotEvidence(f.k,f.state,'backup',f.settings,'projects');assert.equal(f.writes.length,1);
  const cm=[...f.objects.values()][0];cm.immutable=false;
  await assert.rejects(snapshotEvidence(f.k,f.state,'backup',f.settings,'projects'),e=>e.code==='SNAPSHOT_EVIDENCE');
});
test('unowned, duplicate, truncated and corrupt completion messages cannot advance backup',async()=>{
  for(const edit of [f=>f.pod.metadata.ownerReferences[0].uid='other-job',f=>f.setPods([f.pod,structuredClone({...f.pod,metadata:{...f.pod.metadata,uid:'second'}})]),
    f=>f.pod.status.containerStatuses[0].state.terminated.message='x'.repeat(4000),f=>f.pod.status.containerStatuses[0].state.terminated.message='{bad',
    f=>f.job.metadata.ownerReferences[0].uid='other-build']) {
    const f=fixture();edit(f);await assert.rejects(snapshotEvidence(f.k,f.state,'backup',f.settings,'projects'));assert.equal(f.writes.length,0);
  }
});
test('restore requires persisted receipt UID/content and cannot mount a replacement record',async()=>{
  const f=fixture();assert.throws(()=>f.pipeline.previewJob(f.state,'restore'),e=>e.code==='SNAPSHOT_RECEIPT');
  await snapshotEvidence(f.k,f.state,'backup',f.settings,'projects');await verifyRollbackInput(f.k,f.state,f.settings,'projects');
  const spec=f.pipeline.previewJob(f.state,'restore').spec.template.spec;
  assert.equal(spec.containers[0].command.at(-1),'restore-rollback');assert.ok(spec.volumes.some(v=>v.configMap?.name===f.state.rollbackSnapshot.name));
  [...f.objects.values()][0].metadata.uid='replacement';await assert.rejects(verifyRollbackInput(f.k,f.state,f.settings,'projects'),e=>e.code==='SNAPSHOT_EVIDENCE');
});
test('missing or changed build identity is rejected before maintenance or any writes',async()=>{
  const f=fixture();f.record.metadata.uid='replacement';await assert.rejects(f.pipeline.step(f.record),e=>e.code==='SNAPSHOT_CONTEXT');assert.equal(f.writes.length,0);
});
test('private CA Secret is referenced only through explicit files and credentials stay out of the Odoo worker',()=>{
  const f=fixture();f.settings.buildSnapshots.caSecret='snapshot-ca';f.settings.buildSnapshots.caKey='bundle.crt';
  const spec=f.pipeline.previewJob(f.state,'check').spec.template.spec;
  assert.equal(spec.volumes.find(v=>v.name==='snapshot-ca').secret.items[0].key,'bundle.crt');
  assert.ok(!spec.containers.find(c=>c.name==='odoo').env.some(e=>e.name==='ACCESS_SECRET_KEY'));
});
