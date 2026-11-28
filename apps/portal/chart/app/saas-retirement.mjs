import {randomBytes} from 'node:crypto';
import {environmentRoutes} from './project-envoy.mjs';
import {stagingEnvironments} from './subscriptions.mjs';
import {updateInProgress} from './saas-updates.mjs';

// Deleting a retired subscription keeps its final backup plus the newest `keepOthers` other backups,
// removes every other stored backup, archives its GitHub repository and expires the kept backups after
// `retentionMonths` (deleting them too).
export const purgeDefaults = { keepOthers: 2, retentionMonths: 12 };
export const addMonths = (date, months) => {
  const next = new Date(date);
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + months);
  next.setUTCDate(Math.min(day, new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate()));
  return next;
};

export function saasRetirement({kubernetes:k, catalogRequest, projectMaps, managedRecord, pilotFor, backups,
  hasWork, provisionOne, cleanup, archiveRepository, keepOthers = purgeDefaults.keepOthers,
  retentionMonths = purgeDefaults.retentionMonths, now = () => new Date()}) {
  const view = state => ({retirement:state});
  const conflict = error => [409,{error}];
  const read = record => JSON.parse(record.data.saasRetirement || 'null');
  const save = async (record,state,extra={}) => {
    const result=await catalogRequest(projectMaps+'/'+record.metadata.name,{
      metadata:{resourceVersion:record.metadata.resourceVersion},
      data:{saasRetirement:JSON.stringify(state),...extra}
    },'PATCH');
    if (result.status!==200) throw Object.assign(Error('The subscription changed. Refresh and retry.'),{status:409});
  };
  const database = pilot => '/apis/postgresql.cnpg.io/v1/namespaces/'+pilot.workloadNamespace+'/clusters/'+pilot.project+'-db';

  async function action(id,command,confirmation) {
    const operation=async () => {
      const record=await managedRecord(id);
      // A subscription that failed during provisioning never served a customer (`failed` is only
      // set while queued or provisioning), so it is discarded without a final backup.
      if (!record && command==='discard') return [200,view({phase:'retired',discarded:true,missing:true})];
      if (record?.data.saasOrderId===id && (record.data.saasPhase==='failed' || read(record)?.discarded))
        return discard(record,command,confirmation);
      if (command==='discard') return conflict('Only subscriptions that failed during provisioning can be discarded.');
      if (!backups || record?.data.saasOrderId!==id || record.data.saasPhase!=='ready')
        return [404,{error:'Managed subscription retirement unavailable.'}];
      const state=read(record), pilot=pilotFor(record);
      if (!command) return [200,view(state)];
      if (confirmation!==(record.data.host || record.data.retiredHost)) return conflict('Type the exact Odoo hostname to confirm.');
      if (command==='purge') {
        if (!state || state.phase!=='retired' || state.discarded || !state.backup)
          return conflict('Only a retired subscription with a verified final backup can be deleted.');
        if (state.purge && state.purge.phase!=='failed') return [202,view(state)];
        const next={...state,purge:{phase:'queued',requestedAt:now().toISOString()}};
        await save(record,next);
        return [202,view(next)];
      }
      if (command==='prepare') {
        if (stagingEnvironments(record.data).length) return conflict('Remove Staging environments before retiring this subscription.');
        if (state && state.phase!=='backup_failed') return [202,view(state)];
        if (updateInProgress(record.data)) return conflict('Wait for the SaaS Kit update to finish.');
        if (record.data.deleting || await hasWork(pilot) || (await backups.running(pilot.project)))
          return conflict('Wait for builds, imports, backups and recovery to finish.');
        const live=await k(database(pilot));
        if (live.status!==200 || live.data.metadata.labels?.['hmlab.io/project']!==pilot.project || !live.data.status?.readyInstances)
          return conflict('The subscription database is unavailable.');
        const next={phase:'quiescing',backupId:'final-'+pilot.project+'-'+randomBytes(6).toString('hex'),
          databaseUid:live.data.metadata.uid, requestedAt:new Date().toISOString()};
        await save(record,next,{saasSuspended:'true'});
        return [202,view(next)];
      }
      if (command!=='delete' || !state || !['verified','deleting','retired'].includes(state.phase)) return conflict('Verify a final backup before deleting.');
      if (state.phase!=='verified') return [202,view(state)];
      const next={...state,phase:'deleting'};
      await save(record,next,{deleting:'true'});
      return [202,view(next)];
    };
    // provisionOne(operation, id) holds this subscription's project lock (see project-locks.mjs).
    const [status,body]=command ? await provisionOne(operation,id) : await operation();
    return {status,body};
  }

  async function discard(record,command,confirmation) {
    const state=read(record), pilot=pilotFor(record);
    const hostname=record.data.host || record.data.retiredHost || record.data.name || null;
    if (!command) return [200,{...view(state),discard:true,hostname}];
    if (command!=='discard') return conflict('This subscription never became ready. Discard it instead.');
    if (state) return [202,view(state)];
    if (!hostname || confirmation!==hostname) return conflict('Type the exact Odoo hostname to confirm.');
    if (stagingEnvironments(record.data).length) return conflict('Remove Staging environments before retiring this subscription.');
    if (record.data.deleting || await hasWork(pilot)) return conflict('Wait for builds and imports to finish.');
    const live=await k(database(pilot));
    if (![200,404].includes(live.status)) return conflict('The subscription database state is unavailable.');
    if (live.status===200 && live.data.metadata.labels?.['hmlab.io/project']!==pilot.project)
      return conflict('The subscription database is not owned by this subscription.');
    const next={phase:'discarding',discarded:true,databaseUid:live.status===200 ? live.data.metadata.uid : null,
      requestedAt:new Date().toISOString()};
    await save(record,next,{deleting:'true'});
    return [202,view(next)];
  }

  async function reconcile(record) {
    const state=read(record);
    const pilot=pilotFor(record);
    if (state?.phase==='retired' && state.purge) return purge(record,state,pilot);
    if (!state || !['quiescing','backing_up','deleting','discarding'].includes(state.phase)) return;
    if (await hasWork(pilot) || stagingEnvironments(record.data).length) return;
    const live=await k(database(pilot));
    if (live.status!==200 && !(['deleting','discarding'].includes(state.phase) && live.status===404)) throw Error('The original database could not be verified.');
    if (live.status===200 && (live.data.metadata.uid!==state.databaseUid ||
        live.data.metadata.labels?.['hmlab.io/project']!==pilot.project)) throw Error('Database identity changed.');
    if (state.phase==='discarding') {
      // Removes whatever the failed provisioning created (workload, database, volumes, routes, DNS).
      await cleanup(pilot,state.databaseUid || undefined);
      await save(record,{...state,phase:'retired',retiredAt:new Date().toISOString()},
        {provisioned:null,host:null,retiredHost:record.data.host || record.data.retiredHost});
      return;
    }
    if (state.phase==='quiescing') {
      const ns=pilot.workloadNamespace;
      const [deployment,pods,routes]=await Promise.all([
        k('/apis/apps/v1/namespaces/'+ns+'/deployments/'+pilot.workloadDeployment),
        k('/api/v1/namespaces/'+ns+'/pods?labelSelector='+encodeURIComponent('hmlab.io/project='+pilot.project)),
        environmentRoutes(k,ns,pilot.project)
      ]);
      if (deployment.status!==200 || pods.status!==200 || deployment.data.spec.replicas!==0 ||
          deployment.data.status?.replicas || pods.data.items.some(p=>p.spec.containers.some(c=>c.name==='odoo') &&
          !['Succeeded','Failed'].includes(p.status.phase)) ||
          routes.some(route=>{
            const backends=route.spec.rules.flatMap(rule=>rule.backendRefs || []);
            return !backends.length || backends.some(ref=>ref.name!=='subscription-suspended');
          })) return;
      await save(record,{...state,phase:'backing_up'});
      return;
    }
    if (state.phase==='backing_up') {
      const job=await backups.finalJob(pilot,state.backupId,state.databaseUid);
      if (job==='running') return;
      let backup;
      try {
        if (job==='completed') backup=await backups.verifyFinal(pilot,state.backupId,state.databaseUid);
      } catch (error) { console.error('Final backup verification:',pilot.project,error.message); }
      await save(record,backup ? {...state,phase:'verified',backup,verifiedAt:new Date().toISOString()} : {...state,phase:'backup_failed'});
      return;
    }
    const backup=await backups.verifyFinal(pilot,state.backupId,state.databaseUid);
    if (backup.sha256!==state.backup.sha256 || backup.size!==state.backup.size) throw Error('Final backup changed after verification.');
    await cleanup(pilot,state.databaseUid);
    // Keep the order-bound tombstone and backup evidence across retries and restarts.
    await save(record,{...state,phase:'retired',retiredAt:new Date().toISOString()},
      {provisioned:null,host:null,retiredHost:record.data.host});
  }

  async function purge(record,state,pilot) {
    const job=state.purge;
    const at=now();
    if (job.phase==='queued') {
      const fail=error=>save(record,{...state,purge:{...job,phase:'failed',error,failedAt:at.toISOString()}});
      const stored=await backups.entries(pilot.project);
      const final=stored.find(entry=>entry.type==='final' && entry.id===state.backup.id);
      if (!final) return fail('The final backup is missing. Nothing was deleted.');
      const others=stored.filter(entry=>entry.type!=='final').slice(0,keepOthers);
      const kept=[];
      try { for (const entry of [final,...others]) kept.push(await backups.verifyEntry(pilot.project,entry)); }
      catch (error) { return fail(error.message+' Nothing was deleted.'); }
      if (kept[0].sha256!==state.backup.sha256 || kept[0].size!==state.backup.size)
        return fail('The final backup changed after retirement. Nothing was deleted.');
      const removed=await backups.removeExcept(pilot.project,kept.map(entry=>entry.id));
      let repositoryArchived=false;
      try { repositoryArchived=Boolean(record.data.fullName && await archiveRepository?.(record.data.fullName)); }
      catch (error) { console.error('Archive repository:',record.data.fullName,error.message); }
      return save(record,{...state,purge:{phase:'done',requestedAt:job.requestedAt,completedAt:at.toISOString(),
        kept,removed,repositoryArchived,expiresAt:addMonths(at,retentionMonths).toISOString()}});
    }
    // Until the repository is archived (for example by hand when the GitHub App may not archive), check hourly.
    if (job.phase==='done' && !job.repositoryArchived && record.data.fullName &&
        at.getTime()-Date.parse(job.archiveCheckedAt || job.completedAt)>=3600000) {
      let repositoryArchived=false;
      try { repositoryArchived=Boolean(await archiveRepository?.(record.data.fullName)); }
      catch (error) { console.error('Archive repository:',record.data.fullName,error.message); }
      return save(record,{...state,purge:{...job,repositoryArchived,archiveCheckedAt:at.toISOString()}});
    }
    if (job.phase==='done' && !job.expired && Date.parse(job.expiresAt)<=at.getTime()) {
      const removed=await backups.removeExcept(pilot.project,[]);
      return save(record,{...state,purge:{...job,expired:true,expiredAt:at.toISOString(),removedAtExpiry:removed}});
    }
  }

  return {action,reconcile};
}
