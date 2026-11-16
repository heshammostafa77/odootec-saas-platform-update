import {randomBytes} from 'node:crypto';
import {environmentRoutes} from './project-envoy.mjs';
import {stagingEnvironments} from './subscriptions.mjs';

export function saasRetirement({kubernetes:k, catalogRequest, projectMaps, managedRecord, pilotFor, backups,
  hasWork, provisionOne, cleanup}) {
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
      if (command==='prepare') {
        if (stagingEnvironments(record.data).length) return conflict('Remove Staging environments before retiring this subscription.');
        if (state && state.phase!=='backup_failed') return [202,view(state)];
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
    const [status,body]=command ? await provisionOne(operation) : await operation();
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

  return {action,reconcile};
}
