// Simulation-only integration of the real packaged build pipeline with the
// existing installation journal. No production transport or kubeconfig loader.
import {createHash} from 'node:crypto';
import {isIP} from 'node:net';
import {blocked,getObject,listAll} from './cloud-snapshot.mjs';

export const terminalPhases=new Set(['succeeded','failed','superseded','rolled_back']);
export const livePhases=new Set(['quiescing','backing_up','upgrading','deploying','rollback_stopping','restoring','recovering','recovery_required']);
const hash=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex');
export const owned=(o,entry,c)=>!!o&&o.metadata.namespace===c.namespace&&
  o.metadata.labels?.['odoo-platform.io/installation']===c.installation&&
  o.metadata.labels?.['odoo-platform.io/reservation']===entry.token&&o.metadata.labels?.['hmlab.io/project']===entry.environmentName;
export const references=(o,uid)=>!!uid&&o.metadata.ownerReferences?.some(r=>r.uid===uid);
export function validateEntryState(state,entry,c) {
  if(!state||state.metadata.namespace!==c.namespace||state.metadata.labels?.['odoo-platform.io/installation']!==c.installation||
    state.metadata.labels?.['hmlab.io/project']!==entry.environmentName||state.metadata.uid!==entry.stateUID||state.metadata.deletionTimestamp)
    blocked('STATE_OWNERSHIP','Saved project state was replaced or is deleting');
}
export function paths(c,entry) {
  const ns=c.namespace,name=entry.environmentName;
  return {maps:'/api/v1/namespaces/'+ns+'/configmaps',db:'/apis/postgresql.cnpg.io/v1/namespaces/'+ns+'/clusters/'+entry.dbName,
    deployment:entry.deploymentPath,route:'/apis/gateway.networking.k8s.io/v1/namespaces/'+ns+'/httproutes/'+name+'-odoo',
    jobs:'/apis/batch/v1/namespaces/'+ns+'/jobs',pods:'/api/v1/namespaces/'+ns+'/pods'};
}
export async function conditionalPatch(session,path,object,fields) {
  if(!object.metadata.uid||!object.metadata.resourceVersion)blocked('OBJECT_IDENTITY','UID and resourceVersion are required for mutation');
  await session.assertHeld();
  const r=await session.k(path,{...fields,metadata:{...fields.metadata,uid:object.metadata.uid,resourceVersion:object.metadata.resourceVersion}},'PATCH');
  if(r.status!==200)blocked(r.status===409?'OBJECT_CONFLICT':'API_WRITE','Owned object changed; retry from durable state');
  return r.data;
}
export async function conditionalDelete(session,path,object) {
  if(!object.metadata.uid||!object.metadata.resourceVersion)blocked('OBJECT_IDENTITY','UID and resourceVersion are required for deletion');
  await session.assertHeld();
  const r=await session.k(path,{propagationPolicy:'Foreground',preconditions:{uid:object.metadata.uid,resourceVersion:object.metadata.resourceVersion}},'DELETE');
  if(![200,202,404].includes(r.status))blocked('DELETE_CONFLICT','Owned object changed or could not be removed');
}
export async function environmentResources(session,entry) {
  const p=paths(session.c,entry),state=await getObject(session.k,p.maps+'/'+entry.stateName);
  validateEntryState(state,entry,session.c);
  const db=await getObject(session.k,p.db),deployment=await getObject(session.k,p.deployment),route=await getObject(session.k,p.route);
  if(!owned(db,entry,session.c)||!references(db,entry.stateUID)||db.metadata.uid!==entry.databaseUID||db.metadata.deletionTimestamp||
    !owned(deployment,entry,session.c)||!references(deployment,entry.stateUID)||deployment.metadata.uid!==entry.objectUIDs[p.deployment]||
    !owned(route,entry,session.c)||!references(route,entry.stateUID)||route.metadata.uid!==entry.objectUIDs[p.route])
    blocked('ENVIRONMENT_OWNERSHIP','Database, deployment or route identity changed');
  return {state,db,deployment,route,p};
}
export async function primaryEpoch(session,entry,db,probe) {
  if(!db.status?.conditions?.some(c=>c.type==='Ready'&&c.status==='True')||!db.status.currentPrimary||
    db.status.targetPrimary&&db.status.targetPrimary!==db.status.currentPrimary)
    blocked('PRIMARY_UNSTABLE','Database primary is not stable and ready');
  const pod=await getObject(session.k,'/api/v1/namespaces/'+session.c.namespace+'/pods/'+db.status.currentPrimary);
  if(!owned(pod,entry,session.c)||!references(pod,entry.databaseUID)||pod.metadata.deletionTimestamp||!isIP(pod.status?.podIP||'')||
    !pod.status.conditions?.some(c=>c.type==='Ready'&&c.status==='True'))blocked('PRIMARY_UNSTABLE','Primary Pod identity/readiness is unavailable');
  const sql=await probe({databaseUID:entry.databaseUID,podUID:pod.metadata.uid,address:pod.status.podIP});
  if(sql.inRecovery!==false||sql.address!==pod.status.podIP||typeof sql.started!=='string'||!Number.isFinite(Date.parse(sql.started)))
    blocked('PRIMARY_UNSTABLE','Database probe did not confirm the expected primary endpoint/epoch');
  return {podUID:pod.metadata.uid,address:pod.status.podIP,started:sql.started};
}
export async function stopBuildJobs(session,entry,buildUID) {
  const p=paths(session.c,entry),selector='?labelSelector='+encodeURIComponent('hmlab.io/project='+entry.environmentName);
  const jobs=await listAll(session.k,p.jobs+selector);
  const allowed=new Set(Array.isArray(buildUID)?buildUID:[buildUID]);
  for(const job of jobs) {
    if(!owned(job,entry,session.c)||!job.metadata.ownerReferences?.some(o=>allowed.has(o.uid)))blocked('JOB_OWNERSHIP','Unknown build/backup Job blocks operation cleanup');
    await conditionalDelete(session,p.jobs+'/'+job.metadata.name,job);
  }
  const pods=await listAll(session.k,p.pods+selector);
  const jobUIDs=new Set(jobs.map(j=>j.metadata.uid));
  for(const [path,uid] of Object.entries(entry.buildObjectUIDs||{}))if(path.startsWith(p.jobs+'/'))jobUIDs.add(uid);
  for(const pod of pods.filter(p=>p.metadata.labels?.['hmlab.io/build']==='true')) {
    if(!owned(pod,entry,session.c)||!pod.metadata.ownerReferences?.some(o=>o.kind==='Job'&&jobUIDs.has(o.uid))) {
      // A deleted Job can leave a pod while foreground GC converges. Wait for
      // it; never infer ownership from its name or force-delete an unknown pod.
      return false;
    }
    await conditionalDelete(session,p.pods+'/'+pod.metadata.name,pod);
  }
  return !(await listAll(session.k,p.pods+selector)).some(p=>p.metadata.labels?.['hmlab.io/build']==='true')&&
    !(await listAll(session.k,p.jobs+selector)).length;
}
export async function maintenance(session,entry) {
  const p=paths(session.c,entry);
  const route=await getObject(session.k,p.route,true),deployment=await getObject(session.k,p.deployment,true);
  let conflict=false;
  if(route && (!owned(route,entry,session.c)||route.metadata.uid!==entry.objectUIDs[p.route]||!references(route,entry.stateUID)))conflict=true;
  else if(route) {
    const rules=route.spec.rules.map(r=>({...r,...(r.backendRefs&&{backendRefs:r.backendRefs.map(b=>({...b,name:'build-maintenance'}))})}));
    await conditionalPatch(session,p.route,route,{spec:{rules}});
  }
  if(deployment && (!owned(deployment,entry,session.c)||deployment.metadata.uid!==entry.objectUIDs[p.deployment]||!references(deployment,entry.stateUID)))conflict=true;
  else if(deployment) {
    await conditionalPatch(session,p.deployment,deployment,{spec:{replicas:0}});
  }
  if(conflict)blocked('ENVIRONMENT_OWNERSHIP','Maintenance stopped only proven owned resources; a replaced route/deployment needs review');
}

export function createBuildCoordinator({coordinator,buildFactory,config,probe,installationToken,apiRequest,resolveEnvironment}) {
  if(!coordinator?.exclusive||!config.provisioning?.buildSnapshots)blocked('CLOUD_DISABLED','Cloud build coordinator requires the gated installation runtime');
  async function bind(session,entry,record) {
    const state=JSON.parse(record.data.state);
    if(record.metadata.namespace!==session.c.namespace||record.metadata.labels?.['hmlab.io/build-record']!=='true'||state.environment!==entry.environmentName||record.metadata.name!==state.id)
      blocked('BUILD_IDENTITY','Build record identity or environment differs');
    const labels={'odoo-platform.io/installation':session.c.installation,'odoo-platform.io/reservation':entry.token,'hmlab.io/project':entry.environmentName};
    const context={clusterUID:session.c.clusterUID,stateUID:entry.stateUID,databaseUID:entry.databaseUID,buildRecordUID:record.metadata.uid};
    if(state.cloudSnapshotContext) {
      if(!owned(record,entry,session.c)||!references(record,entry.stateUID)||hash(state.cloudSnapshotContext)!==hash(context)||hash(state.cloudWorkloadLabels)!==hash(labels))
        blocked('BUILD_IDENTITY','Persisted build context changed');
      return record;
    }
    // Only an already owned queued record can be initialized. Never attach
    // ownership to another actor's unlabelled ConfigMap as an adoption shortcut.
    if(state.phase!=='queued'||!owned(record,entry,session.c)||!references(record,entry.stateUID))blocked('BUILD_IDENTITY','Unbound or foreign build cannot be adopted');
    return conditionalPatch(session,paths(session.c,entry).maps+'/'+record.metadata.name,record,{data:{state:JSON.stringify({...state,cloudSnapshotContext:context,cloudWorkloadLabels:labels})}});
  }
  async function quarantine(session,entry,record,reason) {
    entry.activeBuild={id:record.metadata.name,uid:record.metadata.uid,phase:'recovery_required'};
    entry.recovery={reason,buildUID:record.metadata.uid};await session.store(entry); // durable before maintenance/stop
    let stopped=false,ownershipConflict=false;
    try{await maintenance(session,entry);}catch{ownershipConflict=true;}
    try{stopped=await stopBuildJobs(session,entry,record.metadata.uid);}catch{ownershipConflict=true;}
    const current=await getObject(session.k,paths(session.c,entry).maps+'/'+record.metadata.name);
    if(current.metadata.uid!==record.metadata.uid)blocked('BUILD_IDENTITY','Build record changed during quarantine');
    const state=JSON.parse(current.data.state);
    await conditionalPatch(session,paths(session.c,entry).maps+'/'+record.metadata.name,current,{data:{state:JSON.stringify({...state,phase:'recovery_required',message:reason})}});
    return {phase:'recovery_required',automaticReplay:false,workersStopped:stopped,ownershipConflict};
  }
  async function step(environment,id) {
    return coordinator.exclusive(async session=>{
      const ledger=await session.locked(),entry=structuredClone(ledger.data.entries[environment]);
      if(!entry||entry.phase==='deleted'||entry.deletion||entry.manualActive||entry.manualEpoch)blocked('OPERATION_ACTIVE','Environment is unavailable or deleting');
      const p=paths(session.c,entry);let record=await getObject(session.k,p.maps+'/'+id);
      record=await bind(session,entry,record);let state=JSON.parse(record.data.state);
      if(entry.activeBuild && (entry.activeBuild.id!==id||entry.activeBuild.uid!==record.metadata.uid))blocked('BUILD_ACTIVE','Another build or recovery owns this environment');
      if(entry.recovery)return quarantine(session,entry,record,entry.recovery.reason);
      const env=await resolveEnvironment(state);
      if(state.phase==='queued'&&env?.stagingPending)return {phase:'queued',deferred:true};
      let resources;
      try{resources=await environmentResources(session,entry);}
      catch(e){if(livePhases.has(state.phase))return quarantine(session,entry,record,'Environment identity changed during rollout; manual recovery required');throw e;}
      let epoch;
      try {if(!state.development)epoch=await primaryEpoch(session,entry,resources.db,probe);}
      catch(e){if(livePhases.has(state.phase))return quarantine(session,entry,record,'Primary identity/readiness became uncertain; manual recovery required');throw e;}
      if(livePhases.has(state.phase)&&entry.primaryEpoch&&hash(epoch)!==hash(entry.primaryEpoch))
        return quarantine(session,entry,record,'Primary epoch changed during rollout; automatic replay is prohibited');
      if(livePhases.has(state.phase)&&!entry.primaryEpoch) {
        entry.primaryEpoch=epoch;await session.store(entry);
      }
      if(terminalPhases.has(state.phase)) {
        if(!await stopBuildJobs(session,entry,record.metadata.uid))return {phase:'finalizing'};
        if(entry.activeBuild){delete entry.activeBuild;delete entry.primaryEpoch;entry.everBuilt=true;await session.store(entry);}
        return {phase:state.phase};
      }
      entry.activeBuild={id,uid:record.metadata.uid,phase:state.phase};await session.store(entry);
      const intent={...state,cloudPrimary:epoch};
      record=await conditionalPatch(session,p.maps+'/'+id,record,{data:{state:JSON.stringify(intent)}});state=intent;
      // Guard every mutation from the real pipeline: exact object identities,
      // state CAS, idempotent creates and the journal token are rechecked.
      const guarded=async(path,body,method=body?'POST':'GET',options)=>{
        if(method==='GET') {
          const result=await session.k(path,body,method,options);
          if(result.status===200&&entry.buildObjectUIDs?.[path]&&result.data?.metadata?.uid!==entry.buildObjectUIDs[path])
            blocked('BUILD_OBJECT_OWNERSHIP','Previously recorded build object was replaced');
          return result;
        }
        await session.assertHeld();
        const latest=await getObject(session.k,p.maps+'/'+id);
        if(latest.metadata.uid!==record.metadata.uid)blocked('BUILD_IDENTITY','Build record was replaced');
        if(livePhases.has(state.phase)) {
          const current=await environmentResources(session,entry),fresh=await primaryEpoch(session,entry,current.db,probe);
          if(hash(fresh)!==hash(entry.primaryEpoch))blocked('PRIMARY_CHANGED','Primary changed before a live mutation');
        }
        if(method==='PATCH') {
          const existing=await getObject(session.k,path);
          if(path===p.maps+'/'+id) {
            if(body.metadata.resourceVersion!==existing.metadata.resourceVersion)blocked('OBJECT_CONFLICT','Build state CAS changed');
            body={...body,metadata:{...body.metadata,uid:record.metadata.uid}};
          } else if(path===p.deployment||path===p.route) {
            if(!owned(existing,entry,session.c)||existing.metadata.uid!==entry.objectUIDs[path]||!references(existing,entry.stateUID))blocked('ENVIRONMENT_OWNERSHIP','Live workload was replaced');
            body={...body,metadata:{...body.metadata,uid:existing.metadata.uid}};
          } else blocked('UNEXPECTED_WRITE','Build pipeline attempted an unreviewed patch');
          return session.k(path,body,method,options);
        }
        if(method!=='POST'||!['ConfigMap','Job','NetworkPolicy'].includes(body?.kind)||!path.includes('/namespaces/'+session.c.namespace+'/'))
          blocked('UNEXPECTED_WRITE','Build pipeline attempted an unreviewed mutation');
        if(body.kind==='Job'&&['backup','restore'].includes(body.metadata.labels?.['odoo-platform.io/build-phase'])) {
          const deployment=await getObject(session.k,p.deployment);
          const pods=await listAll(session.k,p.pods+'?labelSelector='+encodeURIComponent('hmlab.io/project='+environment));
          if(deployment.spec.replicas!==0||pods.some(pod=>!['Succeeded','Failed'].includes(pod.status?.phase)&&
            !(owned(pod,entry,session.c)&&references(pod,entry.databaseUID)&&pod.metadata.labels?.['cnpg.io/cluster']===entry.dbName)&&
            !(owned(pod,entry,session.c)&&pod.metadata.labels?.['hmlab.io/build']==='true'&&
              pod.metadata.ownerReferences?.some(o=>Object.values(entry.buildObjectUIDs||{}).includes(o.uid))&&
              (['check','backup'].includes(pod.metadata.labels?.['odoo-platform.io/build-phase'])||
                pod.metadata.ownerReferences?.some(o=>o.uid===entry.buildObjectUIDs?.[path+'/'+body.metadata.name])))))
            blocked('APPLICATION_NOT_STOPPED','Application/worker stop could not be verified before snapshot or restore');
        }
        const objectPath=path+'/'+body.metadata.name;
        let wanted=structuredClone(body);
        const ownerUID=wanted.kind==='NetworkPolicy'?entry.stateUID:record.metadata.uid;
        wanted.metadata={...wanted.metadata,namespace:session.c.namespace,labels:{...wanted.metadata.labels,...state.cloudWorkloadLabels},
          ownerReferences:[{apiVersion:'v1',kind:'ConfigMap',name:wanted.kind==='NetworkPolicy'?entry.stateName:id,uid:ownerUID}]};
        const fingerprint=hash({kind:wanted.kind,spec:wanted.spec,data:wanted.data,binaryData:wanted.binaryData});
        wanted.metadata.annotations={...wanted.metadata.annotations,'odoo-platform.io/build-intent':fingerprint};
        let existing=await getObject(session.k,objectPath,true);
        if(!existing) {
          const result=await session.k(path,wanted,'POST',options);
          if(![201,409].includes(result.status))return result;
          existing=await getObject(session.k,objectPath);
        }
        if(!owned(existing,entry,session.c)||!references(existing,ownerUID)||existing.metadata.annotations?.['odoo-platform.io/build-intent']!==fingerprint||existing.metadata.deletionTimestamp||
          entry.buildObjectUIDs?.[objectPath]&&entry.buildObjectUIDs[objectPath]!==existing.metadata.uid)
          blocked('BUILD_OBJECT_OWNERSHIP','Build artifact or Job differs from its original owned intent');
        entry.buildObjectUIDs={...entry.buildObjectUIDs,[objectPath]:existing.metadata.uid};await session.store(entry);
        return {status:201,data:existing};
      };
      const pipeline=buildFactory({kubernetes:guarded,config,installationToken,apiRequest,resolveEnvironment});
      try {await pipeline.step(record);}
      catch(e) {
        if(e.simulateProcessLoss)throw e;
        if(livePhases.has(state.phase))return quarantine(session,entry,record,'Rollout evidence, identity or API operation failed; manual recovery required');
        throw e;
      }
      const after=await getObject(session.k,p.maps+'/'+id),phase=JSON.parse(after.data.state).phase;
      if(phase==='recovery_required')return quarantine(session,entry,after,'Restore/readiness recovery failed; maintenance and operation lock retained');
      if(terminalPhases.has(phase)&&await stopBuildJobs(session,entry,record.metadata.uid)){delete entry.activeBuild;delete entry.primaryEpoch;entry.everBuilt=true;}
      else entry.activeBuild.phase=phase;
      await session.store(entry);
      return {phase};
    });
  }
  async function enqueue(pilot,event,live,development=false) {
    return coordinator.exclusive(async session=>{
      const entry=(await session.locked()).data.entries[pilot.project];
      if(!entry||entry.deletion||entry.phase==='deleted'||entry.recovery||entry.manualActive||entry.manualEpoch)blocked('OPERATION_ACTIVE','Environment cannot accept another build');
      await environmentResources(session,entry);
      const k=async(path,body,method=body?'POST':'GET',options)=>{
        if(method==='GET')return session.k(path,body,method,options);
        await session.assertHeld();
        if(body?.kind!=='ConfigMap'||path!==paths(session.c,entry).maps)blocked('UNEXPECTED_WRITE','Enqueue can create only its owned build record');
        const wanted=structuredClone(body);
        wanted.metadata={...wanted.metadata,namespace:session.c.namespace,labels:{...wanted.metadata.labels,
          'odoo-platform.io/installation':session.c.installation,'odoo-platform.io/reservation':entry.token},
          ownerReferences:[{apiVersion:'v1',kind:'ConfigMap',name:entry.stateName,uid:entry.stateUID}]};
        const existing=await getObject(session.k,path+'/'+wanted.metadata.name,true);
        if(existing) {
          const a=JSON.parse(existing.data.state),b=JSON.parse(wanted.data.state);
          if(!owned(existing,entry,session.c)||!references(existing,entry.stateUID)||['id','environment','sha','branch','repositoryId','fullName','development'].some(key=>a[key]!==b[key]))
            blocked('BUILD_IDENTITY','Existing deterministic build identity differs');
          return {status:409,data:existing};
        }
        return session.k(path,wanted,'POST',options);
      };
      const result=await buildFactory({kubernetes:k,config,installationToken,apiRequest,resolveEnvironment}).enqueue(pilot,event,live,development);
      const record=await getObject(session.k,paths(session.c,entry).maps+'/'+result.build);
      await bind(session,entry,record);return result;
    });
  }
  return {step,enqueue};
}
