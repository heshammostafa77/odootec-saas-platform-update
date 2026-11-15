import {createHash} from 'node:crypto';
import {quantity} from '../vendor/hmlab/chart/app/staging-capacity.mjs';
import {blocked,getObject,listAll} from './cloud-snapshot.mjs';

const clone=structuredClone;
const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const dns=value=>typeof value==='string'&&/^[a-z0-9](?:[a-z0-9.-]{0,61}[a-z0-9])?$/.test(value);
export function snapshotSettings(settings) {
  const s=settings.buildSnapshots;
  if(!s)blocked('SNAPSHOT_CONFIG','Explicit versioned build snapshot storage and worker image are required');
  const allowed=['endpoint','bucket','region','prefix','existingSecret','workerImage','scratchSize','maxArchiveBytes','caSecret','caKey'];
  if(Object.keys(s).some(k=>!allowed.includes(k)))blocked('SNAPSHOT_CONFIG','Unknown snapshot settings; credential values do not belong in configuration');
  let u;try{u=new URL(s.endpoint);}catch{blocked('SNAPSHOT_CONFIG','Invalid snapshot endpoint');}
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||s.endpoint!==u.origin||u.port)
    blocked('SNAPSHOT_CONFIG','Use an exact HTTPS snapshot origin without path, port, credentials or query');
  if(!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(s.bucket)||!/^[a-z0-9-]{1,40}$/.test(s.region)||
    !/^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(s.prefix)||s.prefix.length>120||!dns(s.existingSecret)||
    typeof s.workerImage!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9./_:@-]{1,250}$/.test(s.workerImage))
    blocked('SNAPSHOT_CONFIG','Explicit bucket, region, prefix, Secret reference and worker image are required');
  const bytes=quantity(s.scratchSize);
  if(!Number.isSafeInteger(bytes)||bytes<128*1024**2||bytes>64*1024**3||!Number.isSafeInteger(s.maxArchiveBytes)||s.maxArchiveBytes<1||s.maxArchiveBytes>bytes-64*1024**2)
    blocked('SNAPSHOT_CONFIG','Archive and scratch budgets must be bounded with metadata/free-space headroom');
  if(s.caSecret && (!dns(s.caSecret)||!/^[a-zA-Z0-9._-]{1,63}$/.test(s.caKey||'ca.crt')) || s.caKey&&!s.caSecret)
    blocked('SNAPSHOT_CONFIG','Invalid explicit snapshot CA Secret/key reference');
  return {s,bytes,store:{endpoint:s.endpoint,bucket:s.bucket,region:s.region,prefix:s.prefix,trustRef:s.caSecret?s.caSecret+'/'+(s.caKey||'ca.crt'):'system'}};
}
export function snapshotContext(state,type) {
  const ids=state.cloudSnapshotContext;
  if(!ids || Object.keys(ids).sort().join(',')!=='buildRecordUID,clusterUID,databaseUID,stateUID' || ['clusterUID','stateUID','databaseUID','buildRecordUID'].some(k=>typeof ids[k]!=='string'||!/^[a-zA-Z0-9-]{1,63}$/.test(ids[k]))||
    !/^build-[a-f0-9]{32}$/.test(state.id)||!/^[a-f0-9]{40,64}$/.test(state.sha)||!/^[a-zA-Z0-9-]{1,63}$/.test(state.environment))
    blocked('SNAPSHOT_CONTEXT','Snapshot requires verified cluster/state/database/build-record UIDs and immutable revision');
  return {...ids,buildId:state.id,revision:state.sha,environment:state.environment,kind:type==='check'?'check':'rollback'};
}
export function cloudJobMetadata(state,type,settings) {
  if(state.development||!settings.buildSnapshots)return {};
  const context=snapshotContext(state,type),labels=state.cloudWorkloadLabels;
  if(!labels||Object.keys(labels).sort().join(',')!=='hmlab.io/project,odoo-platform.io/installation,odoo-platform.io/reservation'||
    labels['hmlab.io/project']!==state.environment||!dns(labels['odoo-platform.io/installation'])||!/^[a-f0-9]{32}$/.test(labels['odoo-platform.io/reservation']))
    blocked('SNAPSHOT_CONTEXT','Build requires the exact parent installation/reservation labels');
  return {labels:{...labels,'odoo-platform.io/build-phase':type},ownerReferences:[{apiVersion:'v1',kind:'ConfigMap',name:state.id,uid:context.buildRecordUID}]};
}
export function validateBuildRecord(record,state,settings,namespace) {
  if(state.development||!settings.buildSnapshots)return;
  const m=cloudJobMetadata(state,'backup',settings);
  if(record.metadata.uid!==state.cloudSnapshotContext.buildRecordUID||record.metadata.namespace!==namespace||
    record.metadata.labels?.['hmlab.io/build-record']!=='true'||record.metadata.ownerReferences?.every(o=>o.kind!=='ConfigMap'||o.uid!==state.cloudSnapshotContext.stateUID)!==false||
    Object.entries(m.labels).some(([key,value])=>key!=='odoo-platform.io/build-phase'&&record.metadata.labels?.[key]!==value))
    blocked('SNAPSHOT_CONTEXT','Build record ownership or UID differs from the saved snapshot context');
}
export function validateSnapshotReceipt(receipt,state,type,settings) {
  const {store}=snapshotSettings(settings),context=snapshotContext(state,type);
  if(!receipt||JSON.stringify(receipt).length>3800||Object.keys(receipt).sort().join(',')!=='completion,context,schemaVersion,store,verified'||
    receipt.schemaVersion!==1||receipt.verified!==true||!same(receipt.context,context)||!same(receipt.store,store))
    blocked('SNAPSHOT_RECEIPT','Snapshot receipt is incomplete or belongs to different identities/storage');
  const r=receipt.completion,prefix=[store.prefix,context.clusterUID,context.stateUID,context.databaseUID,context.buildRecordUID,context.buildId,context.kind].join('/')+'/';
  if(!r||Object.keys(r).sort().join(',')!=='key,sha256,size,version'||!r.key?.startsWith(prefix)||
    !/^[a-f0-9]{32}\/complete\.json$/.test(r.key.slice(prefix.length))||typeof r.version!=='string'||!r.version||r.version==='null'||r.version.length>256||/[\x00-\x1f]/.test(r.version)||
    !Number.isSafeInteger(r.size)||r.size<=0||r.size>16384||!/^[a-f0-9]{64}$/.test(r.sha256))
    blocked('SNAPSHOT_RECEIPT','Pinned completion version/hash/key evidence is invalid');
  return receipt;
}
const same=(a,b)=>a&&b&&Object.keys(a).sort().join(',')===Object.keys(b).sort().join(',')&&Object.keys(b).every(k=>a[k]===b[k]);

export function objectSnapshotSpec(spec,state,type,settings) {
  // The frozen regression harness still exercises the legacy factory when this
  // option is absent. The cloud workload compiler always requires this option.
  if(state.development||!settings.buildSnapshots)return spec;
  const {s,bytes,store}=snapshotSettings(settings),context=snapshotContext(state,type);
  spec=clone(spec);
  const backup=spec.volumes.find(v=>v.name==='backups');
  if(!backup)blocked('SNAPSHOT_TEMPLATE','Build template lacks its scratch mount');
  delete backup.persistentVolumeClaim;backup.emptyDir={sizeLimit:s.scratchSize};
  const workerVolume='cloud-snapshot-worker';
  spec.volumes.push({name:workerVolume,configMap:{name:settings.snapshotWorkerConfigMap||'project-build-snapshot-worker'}});
  if(s.caSecret)spec.volumes.push({name:'snapshot-ca',secret:{secretName:s.caSecret,items:[{key:s.caKey||'ca.crt',path:'ca.crt'}]}});
  function worker(original,mode) {
    const c=clone(original);c.image=s.workerImage;c.command=['python3','/cloud-snapshot/build_snapshot.py',mode];delete c.args;
    c.env=(c.env||[]).filter(e=>!['SNAPSHOT_STORE','SNAPSHOT_CONTEXT','PGDATABASE'].includes(e.name));
    c.env.push({name:'PGDATABASE',value:mode==='restore-check'?'postgres':'odoo'},
      ...Object.entries({SNAPSHOT_STORE:JSON.stringify(store),SNAPSHOT_CONTEXT:JSON.stringify(context),SNAPSHOT_MAX_BYTES:String(s.maxArchiveBytes),
        SNAPSHOT_SCRATCH_BYTES:String(bytes),SNAPSHOT_FRESH:state.fresh?'true':'false',SNAPSHOT_TIMEOUT:String(settings.buildTimeoutSeconds||900),AWS_EC2_METADATA_DISABLED:'true',TMPDIR:'/backups'})
        .map(([name,value])=>({name,value})),
      ...['ACCESS_KEY_ID','ACCESS_SECRET_KEY'].map(name=>({name,valueFrom:{secretKeyRef:{name:s.existingSecret,key:name}}})));
    c.volumeMounts=[{name:'backups',mountPath:'/backups'},{name:workerVolume,mountPath:'/cloud-snapshot',readOnly:true},
      ...(s.caSecret?[{name:'snapshot-ca',mountPath:'/snapshot-ca',readOnly:true}]:[])];
    c.resources={requests:{cpu:'100m',memory:'128Mi','ephemeral-storage':s.scratchSize},limits:{cpu:'1',memory:'512Mi','ephemeral-storage':s.scratchSize}};
    c.terminationMessagePolicy='File';c.terminationMessagePath='/dev/termination-log';return c;
  }
  if(type==='check') {
    spec.initContainers=spec.initContainers.map(c=>c.name==='snapshot'?worker(c,'capture-check'):c.name==='restore'?worker(c,'restore-check'):c);
  } else if(type==='backup')spec.containers=[worker(spec.containers[0],'capture-rollback')];
  else if(type==='restore') {
    const reference=state.rollbackSnapshot;
    if(!state.admissionPreview && (!reference||!dns(reference.name)||!reference.uid))
      blocked('SNAPSHOT_RECEIPT','Rollback requires the persisted immutable snapshot receipt');
    const name=state.admissionPreview?'admission-preview-rollback-receipt':reference.name;
    spec.volumes.push({name:'snapshot-input',configMap:{name,items:[{key:'receipt',path:'receipt.json'}]}});
    const c=worker(spec.containers[0],'restore-rollback');c.volumeMounts.push({name:'snapshot-input',mountPath:'/cloud-snapshot-input',readOnly:true});spec.containers=[c];
  }
  if(spec.volumes.some(v=>v.persistentVolumeClaim))blocked('SNAPSHOT_TEMPLATE','Cloud build Jobs cannot use a shared PVC');
  return spec;
}

export async function snapshotEvidence(k,state,type,settings,namespace) {
  const name=state.id+'-'+type,job=await getObject(k,'/apis/batch/v1/namespaces/'+namespace+'/jobs/'+name);
  if(!job.status?.succeeded)return null;
  const meta=cloudJobMetadata(state,type,settings);
  if(job.metadata.namespace!==namespace||Object.entries(meta.labels).some(([key,value])=>job.metadata.labels?.[key]!==value)||
    !job.metadata.ownerReferences?.some(o=>o.kind==='ConfigMap'&&o.uid===state.cloudSnapshotContext.buildRecordUID))
    blocked('SNAPSHOT_EVIDENCE','Snapshot Job belongs to a different build/environment');
  const pods=await listAll(k,'/api/v1/namespaces/'+namespace+'/pods?labelSelector='+encodeURIComponent('job-name='+name));
  const owned=pods.filter(p=>p.metadata.ownerReferences?.some(o=>o.kind==='Job'&&o.uid===job.metadata.uid));
  const candidates=owned.flatMap(p=>(type==='check'?p.status?.initContainerStatuses:p.status?.containerStatuses)||[])
    .filter(c=>c.name===(type==='check'?'snapshot':'database')&&c.state?.terminated?.exitCode===0);
  if(candidates.length!==1)blocked('SNAPSHOT_EVIDENCE','Exactly one successful owned snapshot worker is required');
  const message=candidates[0].state.terminated.message;
  if(typeof message!=='string'||Buffer.byteLength(message)>3800)blocked('SNAPSHOT_EVIDENCE','Snapshot completion message is missing or truncated');
  let receipt;try{receipt=JSON.parse(message);}catch{blocked('SNAPSHOT_EVIDENCE','Snapshot completion message is invalid');}
  validateSnapshotReceipt(receipt,state,type,settings);
  if(type==='check')return receipt;
  const maps='/api/v1/namespaces/'+namespace+'/configmaps',recordName=state.id+'-rollback-snapshot';
  const ownerUID=state.cloudSnapshotContext.buildRecordUID;
  const expected={apiVersion:'v1',kind:'ConfigMap',immutable:true,metadata:{name:recordName,namespace,
    labels:{'hmlab.io/project':state.environment,'odoo-platform.io/build-snapshot':'true'},
    ownerReferences:[{apiVersion:'v1',kind:'ConfigMap',name:state.id,uid:ownerUID}]},data:{receipt:JSON.stringify(receipt)}};
  let existing=await getObject(k,maps+'/'+recordName,true);
  if(!existing) {
    const r=await k(maps,expected,'POST');if(![201,409].includes(r.status))blocked('SNAPSHOT_EVIDENCE','Could not persist verified rollback evidence');
    existing=await getObject(k,maps+'/'+recordName);
  }
  if(existing.immutable!==true||existing.metadata.namespace!==namespace||existing.metadata.labels?.['hmlab.io/project']!==state.environment||
    !existing.metadata.ownerReferences?.some(o=>o.kind==='ConfigMap'&&o.name===state.id&&o.uid===ownerUID)||existing.data?.receipt!==expected.data.receipt)
    blocked('SNAPSHOT_EVIDENCE','Existing rollback evidence differs; automatic adoption is prohibited');
  state.rollbackSnapshot={name:recordName,uid:existing.metadata.uid,receiptSHA256:sha(receipt)};
  return receipt;
}

export async function verifyRollbackInput(k,state,settings,namespace) {
  if(state.admissionPreview)return;
  const ref=state.rollbackSnapshot;
  if(!ref||!dns(ref.name)||!ref.uid)blocked('SNAPSHOT_EVIDENCE','Rollback evidence is missing');
  const cm=await getObject(k,'/api/v1/namespaces/'+namespace+'/configmaps/'+ref.name);
  if(cm.metadata.uid!==ref.uid||cm.metadata.namespace!==namespace||cm.metadata.labels?.['hmlab.io/project']!==state.environment||cm.immutable!==true||
    !cm.metadata.ownerReferences?.some(o=>o.kind==='ConfigMap'&&o.name===state.id&&o.uid===state.cloudSnapshotContext.buildRecordUID))
    blocked('SNAPSHOT_EVIDENCE','Rollback receipt identity changed');
  let receipt;try{receipt=JSON.parse(cm.data.receipt);}catch{blocked('SNAPSHOT_EVIDENCE','Rollback receipt is invalid');}
  validateSnapshotReceipt(receipt,state,'backup',settings);
  if(sha(receipt)!==ref.receiptSHA256)blocked('SNAPSHOT_EVIDENCE','Rollback receipt digest changed');
}
