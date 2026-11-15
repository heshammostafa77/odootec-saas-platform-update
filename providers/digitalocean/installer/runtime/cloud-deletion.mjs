// Resumable CSI cleanup. Called only through the simulation-gated coordinator.
import {blocked,getObject,listAll} from './cloud-snapshot.mjs';
import {planStorageCleanup} from './cloud-storage.mjs';
import {owned,references,paths,validateEntryState,conditionalDelete,maintenance,stopBuildJobs,terminalPhases} from './cloud-lifecycle.mjs';

export function createDeletionCoordinator({coordinator}) {
  async function step(environment,confirmationUID) {
    return coordinator.exclusive(async session=>{
      const entries=(await session.locked()).data.entries,entry=structuredClone(entries[environment]);
      if(!entry||entry.stateUID!==confirmationUID)blocked('DELETE_CONFIRMATION','Deletion requires the saved original project-state UID');
      if(entry.activeBuild||entry.recovery||entry.manualActive||entry.manualEpoch)blocked('BUILD_ACTIVE','Active build or recovery must be resolved before deleting storage');
      if(Object.values(entries).some(e=>e.environmentName!==environment&&e.phase!=='deleted'&&e.demand?.project===environment))
        blocked('CHILD_ENVIRONMENTS','Delete/review owned Staging environments before their Production parent');
      const p=paths(session.c,entry),selector='?labelSelector='+encodeURIComponent('hmlab.io/project='+environment);
      const receiptPath=p.maps+'/cloud-storage-'+entry.token;
      const receiptCM=await getObject(session.k,receiptPath,true);
      if(entry.phase==='deleted'&&!receiptCM)return {phase:'deleted',complete:true};
      if(!receiptCM||receiptCM.metadata.uid!==entry.receiptUID||receiptCM.immutable!==true||!owned(receiptCM,entry,session.c)||!references(receiptCM,session.c.journalUID))
        blocked('DELETE_RECEIPT','Original immutable CSI receipt is required before any deletion');
      const receipt=JSON.parse(receiptCM.data.receipt);
      if(receipt.identity.clusterUID!==session.c.clusterUID||receipt.identity.stateUID!==entry.stateUID||receipt.identity.databaseUID!==entry.databaseUID||
        receipt.identity.environment!==environment||receipt.identity.installation!==session.c.installation||receipt.identity.namespace!==session.c.namespace)
        blocked('DELETE_RECEIPT','CSI receipt belongs to a different environment or database');
      const state=await getObject(session.k,p.maps+'/'+entry.stateName,true);
      if(state)validateEntryState(state,entry,session.c);
      else if(!entry.deletion)blocked('STATE_OWNERSHIP','State disappeared before deletion intent was recorded');
      const snapshot=await session.snapshot((await session.locked()).data.entries);
      const db=snapshot.clusters.find(o=>o.metadata.name===entry.dbName);
      if(db&&(!owned(db,entry,session.c)||db.metadata.uid!==entry.databaseUID||!references(db,entry.stateUID)))blocked('DATABASE_OWNERSHIP','Database was replaced during deletion');
      // Validate every original binding / reclaim policy BEFORE scaling or
      // removing anything. Retain/unbound/rebound/foreign storage stops here.
      for(const [path,uid] of Object.entries(entry.objectUIDs||{}).filter(([path])=>path.startsWith('/apis/gateway.envoyproxy.io/'))){
        const object=await getObject(session.k,path,true);
        if(object&&(!owned(object,entry,session.c)||object.metadata.uid!==uid||!references(object,entry.stateUID)))blocked('POLICY_OWNERSHIP','Saved Envoy policy was replaced; deletion requires review');
      }
      const initial=planStorageCleanup({...snapshot,databasePresent:!!db,workloadsStopped:false},receipt);
      void initial;
      const records=await listAll(session.k,p.maps+'?labelSelector='+encodeURIComponent('hmlab.io/project='+environment+',hmlab.io/build-record=true'),{metadataOnly:true});
      const buildUIDs=new Set(entry.deletion?.buildUIDs||[]);
      for(const record of records) {
        if(!owned(record,entry,session.c)||!references(record,entry.stateUID))blocked('BUILD_IDENTITY','Unknown build record blocks deletion');
        const full=await getObject(session.k,p.maps+'/'+record.metadata.name),build=JSON.parse(full.data.state);
        if(!terminalPhases.has(build.phase))blocked('BUILD_ACTIVE','Incomplete or recovery-required build blocks deletion');
        buildUIDs.add(record.metadata.uid);
      }
      if(!entry.deletion) {
        entry.deletion={stateUID:entry.stateUID,receiptUID:entry.receiptUID,buildUIDs:[...buildUIDs],stage:'stopping'};
        entry.phase='deleting';await session.store(entry);
      }
      if(entry.deletion.stage==='stopping') {
        await maintenance(session,entry);
        const cronsPath='/apis/batch/v1/namespaces/'+session.c.namespace+'/cronjobs';
        for(const cron of await listAll(session.k,cronsPath+selector)) {
          if(!owned(cron,entry,session.c)||!references(cron,entry.stateUID))blocked('CRON_OWNERSHIP','Unknown scheduled workload blocks deletion');
          await conditionalDelete(session,cronsPath+'/'+cron.metadata.name,cron);
        }
        if((await listAll(session.k,cronsPath+selector)).length)return {phase:'waiting-for-schedules',complete:false};
        if(!await stopBuildJobs(session,entry,[entry.stateUID,...buildUIDs]))return {phase:'waiting-for-jobs',complete:false};
        const deployment=await getObject(session.k,p.deployment,true);
        if(deployment)await conditionalDelete(session,p.deployment,deployment);
        if(await getObject(session.k,p.deployment,true))return {phase:'waiting-for-deployment',complete:false};
        const pods=await listAll(session.k,p.pods+selector);
        if(pods.some(p=>p.metadata.labels?.['cnpg.io/cluster']!==entry.dbName))return {phase:'waiting-for-application-pods',complete:false};
        entry.deletion.stage='database';await session.store(entry);
      }
      if(entry.deletion.stage==='database') {
        const database=await getObject(session.k,p.db,true);
        if(database) {
          if(database.metadata.uid!==entry.databaseUID||!owned(database,entry,session.c))blocked('DATABASE_OWNERSHIP','Database identity changed before removal');
          await conditionalDelete(session,p.db,database);
        }
        if(await getObject(session.k,p.db,true))return {phase:'waiting-for-database',complete:false};
        entry.deletion.stage='claims';await session.store(entry);
      }
      if(entry.deletion.stage==='claims') {
        const current=await session.snapshot((await session.locked()).data.entries);
        if(current.clusters.some(o=>o.metadata.name===entry.dbName))blocked('DATABASE_OWNERSHIP','A database reappeared during storage cleanup');
        const plan=planStorageCleanup({...current,databasePresent:false,workloadsStopped:true},receipt);
        if(plan.blockedBy)return {phase:'waiting-for-storage-users',complete:false};
        for(const action of plan.actions.filter(a=>a.action==='delete-owned-pvc')) {
          await session.assertHeld();
          const r=await session.k('/api/v1/namespaces/'+session.c.namespace+'/persistentvolumeclaims/'+action.name,
            {propagationPolicy:'Foreground',preconditions:action.preconditions},'DELETE');
          if(![200,202,404].includes(r.status))blocked('CLAIM_CONFLICT','PVC changed before deletion; receipt retained');
        }
        if(!plan.complete)return {phase:'waiting-for-csi-deletion',complete:false};
        entry.deletion.stage='metadata';await session.store(entry);
      }
      if(entry.deletion.stage==='metadata') {
        // Metadata-only discovery avoids loading retained source archives.
        const collections=['/apis/gateway.envoyproxy.io/v1alpha1/namespaces/'+session.c.namespace+'/backendtrafficpolicies','/apis/gateway.envoyproxy.io/v1alpha1/namespaces/'+session.c.namespace+'/envoyextensionpolicies',p.route.slice(0,p.route.lastIndexOf('/')),'/api/v1/namespaces/'+session.c.namespace+'/services',
          '/apis/networking.k8s.io/v1/namespaces/'+session.c.namespace+'/networkpolicies',
          '/api/v1/namespaces/'+session.c.namespace+'/secrets',p.maps];
        const objects=[];
        for(const collection of collections)for(const object of await listAll(session.k,collection+selector,{metadataOnly:true})) {
          if(object.metadata.uid===receiptCM.metadata.uid||object.metadata.uid===entry.stateUID)continue;
          if(!owned(object,entry,session.c)||!object.metadata.ownerReferences?.some(o=>o.uid===entry.stateUID||buildUIDs.has(o.uid)))
            blocked('METADATA_OWNERSHIP','Foreign metadata blocks deletion completion');
          const savedUID=entry.objectUIDs?.[collection+'/'+object.metadata.name];
          if(savedUID&&savedUID!==object.metadata.uid)blocked('METADATA_OWNERSHIP','Saved workload metadata was replaced');
          objects.push({collection,object});
        }
        // Source/rollback artifacts first, then their build-record owners.
        objects.sort((a,b)=>Number(buildUIDs.has(a.object.metadata.uid))-Number(buildUIDs.has(b.object.metadata.uid)));
        for(const {collection,object} of objects)await conditionalDelete(session,collection+'/'+object.metadata.name,object);
        for(const collection of collections)if((await listAll(session.k,collection+selector,{metadataOnly:true})).some(o=>![entry.stateUID,receiptCM.metadata.uid].includes(o.metadata.uid)))
          return {phase:'waiting-for-metadata',complete:false};
        if(state)await conditionalDelete(session,p.maps+'/'+entry.stateName,state);
        if(await getObject(session.k,p.maps+'/'+entry.stateName,true))return {phase:'waiting-for-state',complete:false};
        entry.phase='deleted';entry.deletion.stage='receipt';await session.store(entry); // tombstone BEFORE receipt removal
      }
      if(entry.deletion.stage==='receipt') {
        await conditionalDelete(session,receiptPath,receiptCM);
        if(await getObject(session.k,receiptPath,true))return {phase:'waiting-for-receipt',complete:false};
        return {phase:'deleted',complete:true};
      }
      blocked('DELETE_STATE','Unknown durable deletion stage');
    });
  }
  return {step};
}
