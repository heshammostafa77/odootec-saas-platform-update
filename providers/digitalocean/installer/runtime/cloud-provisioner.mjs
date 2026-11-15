import {isLiveKubernetes} from './cloud-live-io.mjs';
import {randomUUID} from 'node:crypto';
import {admitCloud,effectiveRequest,revalidateReservations} from './cloud-capacity.mjs';
import {quantity} from '../vendor/hmlab/chart/app/staging-capacity.mjs';
import {captureStorageReceipt,cnpgClaimOwned} from './cloud-storage.mjs';
import {blocked,getObject,collectSnapshot} from './cloud-snapshot.mjs';
import {hash,copy,renderEnvironment,installationLabel,reservationLabel} from './cloud-workloads.mjs';

const fields=['cpu','memory','ephemeral-storage'];
const owner=(o,uid)=>!!uid&&o.metadata?.ownerReferences?.some(r=>r.uid===uid);
const labelled=(o,entry,c)=>o.metadata?.namespace===c.namespace && o.metadata.labels?.[installationLabel]===c.installation &&
  o.metadata.labels?.[reservationLabel]===entry.token && o.metadata.labels?.['hmlab.io/project']===entry.environmentName;
const podFits=(pod,demand)=>fields.every(r=>effectiveRequest(pod.spec,r)<=effectiveRequest(demand.spec,r));
const subset=(wanted,actual)=>Array.isArray(wanted)?Array.isArray(actual)&&wanted.length===actual.length&&wanted.every((v,i)=>subset(v,actual[i])):
  wanted!==null&&typeof wanted==='object'?actual!==null&&typeof actual==='object'&&Object.entries(wanted).every(([k,v])=>subset(v,actual[k])):wanted===actual;

// Count only unmaterialized reservations; actual API objects already contribute
// Pod requests, attach usage and quota.status.used. Ownership, not just names or
// a "configured" boolean, connects observations to a durable reservation.
export function pendingReservation(entry,s,c) {
  const db=s.clusters.find(o=>o.metadata.name===entry.dbName);
  if(db && (!labelled(db,entry,c)||!owner(db,entry.stateUID)||entry.databaseUID&&db.metadata.uid!==entry.databaseUID))
    blocked('RESERVATION_OWNERSHIP','Database identity changed while provisioning');
  const databaseUID=db?.metadata.uid||entry.databaseUID;
  const activePods=s.pods.filter(p=>!['Succeeded','Failed'].includes(p.status?.phase));
  const dbPods=activePods.filter(p=>labelled(p,entry,c)&&owner(p,databaseUID)&&p.metadata.labels?.['cnpg.io/cluster']===entry.dbName);
  const dbClaims=s.claims.filter(p=>labelled(p,entry,c)&&cnpgClaimOwned(p,{databaseUID,stateUID:entry.stateUID})&&p.metadata.labels?.['cnpg.io/cluster']===entry.dbName);
  const original=entry.demand.pods.filter(p=>p.role==='database');
  if(dbPods.length>original.length||dbClaims.length>original.length)blocked('OPERATOR_PROFILE','Unexpected extra database Pods/PVCs need capacity review');
  if(dbPods.some(p=>!podFits(p,original[0])))blocked('OPERATOR_PROFILE','Actual operator Pod requests exceed the admitted template');
  const actualClaims=[...dbClaims].sort((a,b)=>a.metadata.uid.localeCompare(b.metadata.uid));
  const pods=copy(entry.demand.pods),claims=copy(entry.demand.claims);
  const satisfied=new Set();
  original.forEach((d,i)=>{
    if(i<dbPods.length)satisfied.add(d.id);
    if(actualClaims[i])for(const p of pods) p.claimIds=p.claimIds.map(id=>id===d.claimIds[0]?actualClaims[i].metadata.name:id);
  });
  for(const d of pods.filter(p=>p.role!=='database')) {
    const actual=activePods.filter(p=>{
      if(!labelled(p,entry,c))return false;
      if(d.role==='application') {
        const deploymentUID=entry.objectUIDs[entry.deploymentPath];
        return s.replicaSets.some(rs=>owner(rs,deploymentUID)&&owner(p,rs.metadata.uid));
      }
      return s.jobs.some(j=>(owner(j,entry.stateUID)||(s.buildRecords||[]).some(record=>labelled(record,entry,c)&&owner(record,entry.stateUID)&&owner(j,record.metadata.uid)))&&
        j.metadata.labels?.['odoo-platform.io/build-phase']===d.phase&&owner(p,j.metadata.uid));
    });
    if(actual.length>1||actual.some(p=>!podFits(p,d)))blocked('WORKLOAD_PROFILE','Unexpected workload count or resource requests');
    if(actual.length)satisfied.add(d.id);
  }
  const missingClaims=claims.filter(claim=>{
    const dbIndex=original.findIndex(d=>d.claimIds[0]===claim.id);
    if(dbIndex>=0)return !actualClaims[dbIndex];
    const present=s.claims.find(o=>o.metadata.namespace===c.namespace&&o.metadata.name===claim.id);
    if(present && (!labelled(present,entry,c)||!owner(present,entry.stateUID)))blocked('RESERVATION_OWNERSHIP','Rollout claim ownership changed');
    return !present;
  });
  const pending=pods.filter(p=>!satisfied.has(p.id));
  // Claim quota and attach slots are independent: a claim can exist before a Pod
  // or be shared by several sequential build phases. Keep all missing claims.
  for(const [path,operation] of Object.entries(entry.manualJobs||{})) {
    const job=s.jobs.find(j=>j.metadata.name===operation.name);
    if(!job&&operation.uid&&!activePods.some(p=>owner(p,operation.uid)))continue; // Complete inventory proves old Job/Pods are gone.
    if(job&&(!labelled(job,entry,c)||!owner(job,entry.stateUID)||operation.uid&&job.metadata.uid!==operation.uid))blocked('MANUAL_JOB_OWNERSHIP','Manual Job identity changed');
    const materialized=job&&activePods.filter(p=>labelled(p,entry,c)&&owner(p,job.metadata.uid));
    if(materialized?.length>1||materialized?.some(p=>!podFits(p,operation.demand)))blocked('MANUAL_JOB_PROFILE','Manual Pod requests exceed the admitted Job');
    if(!job||!job.status?.succeeded&&!job.status?.conditions?.some(c=>c.type==='Failed'&&c.status==='True')) {
      if(!materialized?.length)pending.push(copy(operation.demand));
    }
  }
  return {id:entry.token,namespace:c.namespace,pods:pending,claims:missingClaims};
}

export function createCloudCoordinator({transport,metrics,c,holder,baseProvision,buildFactory,now=()=>Date.now()/1000}) {
  // Defaults remain simulation-only; the separate pilot workflow supplies a
  // branded native API after explicit account/cluster/plan-bound activation.
  if(transport?.kind!=='in-memory-test'&&!isLiveKubernetes(transport))blocked('CLOUD_DISABLED','Cloud project lifecycle stays disabled until 1D-1F and installer acceptance');
  const k=transport.request,core='/api/v1/namespaces/'+c.namespace,maps=core+'/configmaps',ledgerPath=maps+'/'+c.journalName;
  let busy=false,lock;
  const checkOwner=o=>{
    if(!c.journalUID || o.metadata.uid!==c.journalUID || o.metadata.namespace!==c.namespace || o.metadata.labels?.[installationLabel]!==c.installation || o.metadata.deletionTimestamp)
      blocked('JOURNAL_OWNERSHIP','Journal identity or installation ownership does not match');
  };
  async function ledger() {
    const o=await getObject(k,ledgerPath);checkOwner(o);
    if(!o.metadata.resourceVersion)blocked('JOURNAL_VERSION','Journal resourceVersion is required');
    let data;try{data=JSON.parse(o.data.journal);}catch{blocked('JOURNAL_SCHEMA','Invalid cloud reservation journal');}
    if(data.schemaVersion!==1||!data.entries||Array.isArray(data.entries)||!('active' in data))blocked('JOURNAL_SCHEMA','Unknown reservation schema');
    return {o,data};
  }
  async function write(current,data) {
    if(JSON.stringify(data).length>500000)blocked('JOURNAL_FULL','Journal capacity reached; administrator review required');
    const r=await k(ledgerPath,{metadata:{uid:current.o.metadata.uid,resourceVersion:current.o.metadata.resourceVersion},data:{journal:JSON.stringify(data)}},'PATCH');
    if(r.status!==200)blocked(r.status===409?'JOURNAL_CONFLICT':'JOURNAL_WRITE','Reservation journal changed or could not be persisted');
  }
  async function alive(actor) {
    const pod=await getObject(k,'/api/v1/namespaces/'+actor.namespace+'/pods/'+actor.name,true);
    return !!pod && pod.metadata.uid===actor.uid && pod.status?.containerStatuses?.some(s=>s.name===actor.container&&s.containerID===actor.containerID&&s.state?.running);
  }
  async function acquire() {
    if(!holder?.uid||!holder.containerID||!await alive(holder))blocked('HOLDER_IDENTITY','Current coordinator Pod/container identity is not running');
    for(let i=0;i<5;i++) {
      const l=await ledger();
      if(l.data.active && await alive(l.data.active.holder))blocked('COORDINATOR_BUSY','Another live coordinator holds provisioning; do not expire or steal its lock');
      const token=randomUUID();
      try {await write(l,{...l.data,active:{token,holder:copy(holder)}});lock=token;return;}
      catch(e){if(e.code!=='JOURNAL_CONFLICT')throw e;}
    }
    blocked('JOURNAL_CONFLICT','Could not acquire the provisioning coordinator');
  }
  async function locked() {
    const l=await ledger();if(l.data.active?.token!==lock)blocked('COORDINATOR_LOST','Coordinator fencing token changed');return l;
  }
  async function store(entry) {
    const l=await locked();await write(l,{...l.data,entries:{...l.data.entries,[entry.environmentName]:entry}});
  }
  async function release() {const l=await locked();await write(l,{...l.data,active:null});lock=undefined;}
  async function ownedState(pilot) {
    const state=await getObject(k,maps+'/'+pilot.stateName);
    if(state.metadata.uid!==pilot.record.metadata.uid)blocked('STATE_REPLACED','Environment state UID changed');
    return state;
  }
  async function snapshot(entries) {
    const s=await collectSnapshot(k,metrics,c,now);
    s.reservations=Object.values(entries).filter(e=>e.phase!=='deleted').map(e=>pendingReservation(e,s,c));
    s.stages=Object.values(entries).filter(e=>e.phase!=='deleted'&&e.demand.environment==='staging').map(e=>({project:e.demand.project,name:e.environmentName}));
    return s;
  }
  async function ensureObject(object,entry) {
    await locked(); // no writes after a lost coordinator token
    const path=object.path+'/'+object.body.metadata.name;
    let existing=await getObject(k,path,true);
    if(!existing) {
      const r=await k(object.path,object.body,'POST');
      if(![201,409].includes(r.status))blocked('PROVISION_WRITE','Could not create the owned workload; retry preserves its reservation');
      existing=await getObject(k,path);
    }
    const b=object.body;
    if(!labelled(existing,entry,c)||!owner(existing,entry.stateUID)||existing.metadata.deletionTimestamp||
      existing.metadata.annotations?.['odoo-platform.io/intent']!==entry.fingerprint ||
      entry.objectUIDs[path]&&entry.objectUIDs[path]!==existing.metadata.uid || !subset(b.spec,existing.spec))
      blocked('WORKLOAD_OWNERSHIP','Existing workload identity, ownership or intended spec differs; automatic adoption is prohibited');
    if(b.kind==='Secret') {
      for(const [key,value] of Object.entries(b.stringData||{}))if(existing.data?.[key]!==Buffer.from(value).toString('base64'))
        blocked('SECRET_IDENTITY','Existing connection identity changed; credentials were not overwritten');
    }
    entry.objectUIDs[path]=existing.metadata.uid;
    if(b.kind==='Cluster') {
      entry.databaseUID=existing.metadata.uid;
      const annotations=existing.spec.inheritedMetadata.annotations||{},key='odoo-platform.io/database-uid';
      if(annotations[key]&&annotations[key]!==existing.metadata.uid)blocked('DATABASE_INHERITANCE','Database inherited UID was replaced');
      if(!annotations[key]) {
        await locked();
        const r=await k(path,{metadata:{uid:existing.metadata.uid,resourceVersion:existing.metadata.resourceVersion},
          spec:{inheritedMetadata:{...existing.spec.inheritedMetadata,annotations:{...annotations,[key]:existing.metadata.uid}}}},'PATCH');
        if(r.status!==200)blocked('DATABASE_INHERITANCE','Could not persist database UID inheritance with resourceVersion; reservation retained');
      }
    }
    await store(entry); // survives a lost POST response or process restart
  }
  async function receipt(entry,s) {
    const selected=s.claims.filter(o=>labelled(o,entry,c));
    if(selected.length>entry.demand.claims.length)blocked('UNRESERVED_STORAGE','Extra environment claims need capacity/ownership review');
    if(selected.length<entry.demand.claims.length || selected.some(o=>o.status?.phase!=='Bound'))return false;
    const captured=captureStorageReceipt(s,{clusterUID:c.clusterUID,installation:c.installation,namespace:c.namespace,
      environment:entry.environmentName,stateUID:entry.stateUID,databaseUID:entry.databaseUID,storageClass:c.policy.storageClass,driver:c.policy.driver});
    const name='cloud-storage-'+entry.token;
    const body={apiVersion:'v1',kind:'ConfigMap',immutable:true,metadata:{name,namespace:c.namespace,
      labels:{[installationLabel]:c.installation,[reservationLabel]:entry.token,'hmlab.io/project':entry.environmentName},
      ownerReferences:[{apiVersion:'v1',kind:'ConfigMap',name:c.journalName,uid:(await locked()).o.metadata.uid}]},data:{receipt:JSON.stringify(captured)}};
    let existing=await getObject(k,maps+'/'+name,true);
    if(!existing) {
      await locked();const r=await k(maps,body,'POST');if(![201,409].includes(r.status))blocked('RECEIPT_WRITE','Could not persist immutable storage evidence');
      existing=await getObject(k,maps+'/'+name);
    }
    if(!labelled(existing,entry,c)||existing.immutable!==true||!owner(existing,(await locked()).o.metadata.uid)||existing.data?.receipt!==body.data.receipt)
      blocked('RECEIPT_OWNERSHIP','Immutable storage receipt differs; cleanup must remain blocked');
    entry.receiptUID=existing.metadata.uid;await store(entry);return true;
  }
  async function provision({config,pilot,key,sourceProject,contract}) {
    if(busy)blocked('COORDINATOR_BUSY','A provisioning request is already active in this process');
    busy=true;let processLost=false;
    try {
      await acquire();
      const state=await ownedState(pilot);
      if(config.installation!==c.installation||pilot.workloadNamespace!==c.namespace||config.provisioning.storageClass!==c.policy.storageClass)
        blocked('TARGET_IDENTITY','Workload target differs from the saved coordinator configuration');
      const compiled=await renderEnvironment({baseProvision,buildFactory,config,pilot,key,sourceProject,state,contract});
      const l=await locked(),old=l.data.entries[pilot.project];
      const s=await snapshot(l.data.entries);
      if(contract.operatorImage!==s.operatorImage)blocked('OPERATOR_CONTRACT','Observed operator image differs from the explicit Pod contract');
      if(sourceProject) {
        const source=s.clusters.find(o=>o.metadata.name===sourceProject+'-db');
        const parent=l.data.entries[sourceProject];
        if(!parent || parent.deletion || parent.recovery || parent.activeBuild || parent.phase==='deleted' || !source || parent.databaseUID!==source.metadata.uid || !labelled(source,parent,c)||!owner(source,parent.stateUID))
          blocked('SOURCE_OWNERSHIP','Production source must belong to the saved parent reservation and database UID');
        const sample=s.databaseSizes.find(m=>m.databaseUID===source?.metadata.uid);
        if(!source?.status?.conditions?.some(x=>x.type==='Ready'&&x.status==='True')||!sample||sample.timestamp<now()-c.policy.maxAgeSeconds||sample.timestamp>now()+5||!Number.isFinite(sample.bytes)||sample.bytes<0)
          blocked('SOURCE_NOT_READY','Fresh Production database readiness/size evidence is required');
        if([config.provisioning.storageSize,config.provisioning.buildBackupSize||'10Gi',config.provisioning.buildTestDatabaseSize||'4Gi'].some(size=>sample.bytes*2>quantity(size)*.8))
          blocked('SOURCE_TOO_LARGE','Production copy exceeds database, rollback or isolated-check storage budget');
      }
      let entry=old;
      if(old) {
        if(old.deletion||old.phase==='deleted'||old.activeBuild||old.everBuilt)blocked('OPERATION_ACTIVE','Environment has progressed beyond initial provisioning; do not replay its initial spec');
        if(old.stateUID!==state.metadata.uid||old.fingerprint!==compiled.fingerprint)blocked('RESUME_DRIFT','Saved provisioning intent changed; review rather than overwrite');
      } else {
        const plan=admitCloud(s,compiled.demand,c.policy,now());
        entry={schemaVersion:1,environmentName:pilot.project,stateName:pilot.stateName,stateUID:state.metadata.uid,
          token:compiled.token,fingerprint:compiled.fingerprint,dbName:compiled.dbName,demand:compiled.demand,objectUIDs:{},
          deploymentPath:compiled.objects.find(o=>o.body.kind==='Deployment').path+'/'+pilot.workloadDeployment,
          admittedAt:now(),planExpiresAt:plan.expiresAt,phase:'reserved'};
        await store(entry); // BEFORE the first Cluster/PVC/workload creation
      }
      const checked=revalidateReservations(await snapshot((await locked()).data.entries),c.policy,now());
      entry.planExpiresAt=checked.expiresAt;await store(entry);
      if(now()>entry.planExpiresAt)blocked('STALE_PLAN','Admission expired before workload creation');
      for(const object of compiled.objects) {
        if(now()>entry.planExpiresAt)blocked('STALE_PLAN','Admission expired during provisioning; reservation retained for review/retry');
        await ensureObject(object,entry);
      }
      entry.phase='workloads-created';await store(entry);
      const fresh=await snapshot((await locked()).data.entries);
      const captured=await receipt(entry,fresh);
      return {simulation:transport.kind==='in-memory-test',cloudLifecycleEnabled:isLiveKubernetes(transport),environment:pilot.project,phase:captured?'storage-receipted':'waiting-for-owned-bound-storage',
        databaseInstances:compiled.demand.environment==='production'?3:1,receiptPersisted:captured};
    } catch(e) {processLost=e.simulateProcessLoss===true;throw e;}
    finally {try {if(lock&&!processLost)await release();}finally{if(processLost)lock=undefined;busy=false;}}
  }
  async function exclusive(operation) {
    if(busy)blocked('COORDINATOR_BUSY','Another installation operation is active');
    busy=true;let processLost=false;
    try {
      await acquire();
      if((await getObject(k,'/api/v1/namespaces/kube-system')).metadata.uid!==c.clusterUID)
        blocked('CLUSTER_IDENTITY','Target cluster identity changed');
      return await operation({k,c,locked,store,snapshot,assertHeld:locked,now});
    } catch(e){processLost=e.simulateProcessLoss===true;throw e;}
    finally{try{if(lock&&!processLost)await release();}finally{if(processLost)lock=undefined;busy=false;}}
  }
  return {provision,exclusive};
}
