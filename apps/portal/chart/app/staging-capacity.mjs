import { databaseTarget, saasStagingServer } from './shared-database.mjs';
// Admission is deliberately conservative: a local staging environment and its
// build scratch must fit on one healthy storage node, leaving production headroom.
export const stagingResources = {
  odoo: {requests:{cpu:'250m',memory:'512Mi'},limits:{cpu:'1',memory:'1Gi'}},
  database: {requests:{cpu:'100m',memory:'256Mi'},limits:{cpu:'1',memory:'1Gi'}},
  gateway: {requests:{cpu:'25m',memory:'16Mi'},limits:{cpu:'250m',memory:'128Mi'}}
};
// Production databases use databaseInstances; Staging copies use stagingCapacity.databaseInstances
// (default 1), since they can be recreated from Production (docs/PORTAL-PROVIDERS.md, phase 4).
export function databaseInstances(settings, production) {
  const count = production ? settings.databaseInstances ?? 1 : settings.stagingCapacity?.databaseInstances ?? 1;
  if (!Number.isInteger(count) || count < 1) throw Error('Database instances must be a positive whole number.');
  return count;
}
export function stagingStorage(settings) {
  const {storageClass,storageSize,buildBackupSize}=settings.stagingCapacity || {};
  return {
    storageClass:storageClass ?? settings.storageClass,
    storageSize:storageSize ?? settings.storageSize,
    buildBackupSize:buildBackupSize ?? settings.buildBackupSize
  };
}
export const productionResources = {
  ...stagingResources,
  database: {requests:{cpu:'500m',memory:'1Gi'},limits:{cpu:'2',memory:'1Gi'}}
};

// Optional per-install CPU reservations (github.provisioning.cpuRequests), for example on a small lab:
//   cpuRequests: {production: {odoo: 100m, database: 150m}, staging: {odoo: 50m, database: 50m}}
// Only requests change (what the scheduler and the capacity checks book); limits stay, so a busy tenant can
// still burst. Without the setting the profiles above apply unchanged (DigitalOcean/OCI defaults).
export function resourceProfile(settings, production) {
  const base = withMemoryProfile(production ? productionResources : stagingResources, settings, production);
  const wanted = settings?.cpuRequests?.[production ? 'production' : 'staging'];
  if (!wanted) return base;
  const profile = {...base};
  for (const key of ['odoo', 'database']) {
    if (wanted[key] === undefined) continue;
    if (typeof wanted[key] !== 'string' || !/^[1-9][0-9]{0,4}m$/.test(wanted[key]) || quantity(wanted[key]) > quantity(base[key].limits.cpu))
      throw Error('cpuRequests.' + (production ? 'production' : 'staging') + '.' + key + ' must be a millicore value such as 100m, no higher than the CPU limit.');
    profile[key] = {...base[key], requests:{...base[key].requests, cpu:wanted[key]}};
  }
  return profile;
}

// Optional per-install memory sizes (github.provisioning.memory), for a lab where tenants use far less than the
// DigitalOcean/OCI defaults above. Unlike cpuRequests this sets the limit too, so new environments get both:
//   memory:
//     production: {odoo: {request: 384Mi, limit: 768Mi}, database: {request: 512Mi, limit: 768Mi}}
//     staging:    {odoo: {request: 256Mi, limit: 768Mi}, database: {request: 256Mi, limit: 512Mi}}
//     saas:       {odoo: {request: 256Mi}}        SaaS limits stay with the subscription's plan (saasSizing)
//     import:     {odoo: 2Gi, database: 2Gi}      limits while a database import runs (import-memory.mjs)
// Existing environments keep what they run; scripts/apply-memory-profile.py moves them, one stage at a time.
const memoryKeys = {production: ['odoo', 'database'], staging: ['odoo', 'database'], saas: ['odoo'], import: ['odoo', 'database']};
const minimumMemory = {odoo: 256 * 1024 ** 2, database: 256 * 1024 ** 2};
const memoryValue = value => typeof value === 'string' && /^[1-9][0-9]{0,5}(Mi|Gi)$/.test(value);
export function memorySettings(settings) {
  const input = settings?.memory;
  if (input === undefined || input === null) return null;
  const fail = () => { throw Error('github.provisioning.memory must be {production, staging: {odoo, database: {request, limit}}, saas: {odoo: {request}}, import: {odoo, database}} with sizes such as 512Mi or 2Gi.'); };
  if (typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(kind => !memoryKeys[kind])) fail();
  for (const [kind, keys] of Object.entries(memoryKeys)) {
    const group = input[kind];
    if (group === undefined) continue;
    if (!group || typeof group !== 'object' || Object.keys(group).some(key => !keys.includes(key))) fail();
    for (const [key, value] of Object.entries(group)) {
      if (kind === 'import') { if (!memoryValue(value) || quantity(value) < minimumMemory[key]) fail(); continue; }
      const fields = kind === 'saas' ? ['request'] : ['request', 'limit'];
      if (!value || typeof value !== 'object' || Object.keys(value).some(field => !fields.includes(field))) fail();
      for (const field of fields) if (value[field] !== undefined && (!memoryValue(value[field]) || quantity(value[field]) < minimumMemory[key])) fail();
      if (value.request && value.limit && quantity(value.request) > quantity(value.limit))
        throw Error('github.provisioning.memory.' + kind + '.' + key + ': the request cannot be larger than the limit.');
    }
  }
  return input;
}
function withMemoryProfile(base, settings, production) {
  const wanted = memorySettings(settings)?.[production ? 'production' : 'staging'];
  if (!wanted) return base;
  const profile = {...base};
  for (const key of ['odoo', 'database']) {
    const size = wanted[key];
    if (!size) continue;
    const requests = {...base[key].requests, ...(size.request && {memory: size.request})};
    const limits = {...base[key].limits, ...(size.limit && {memory: size.limit})};
    if (quantity(requests.memory) > quantity(limits.memory))
      throw Error('github.provisioning.memory.' + (production ? 'production' : 'staging') + '.' + key + ': the request cannot be larger than the limit.');
    profile[key] = {...base[key], requests, limits};
  }
  return profile;
}
// PostgreSQL settings for a Production database with this memory limit. The defaults (512 MB shared buffers) suit
// 1 GiB or more; under that, shared buffers are a quarter of the limit, so a smaller pod is not killed for memory.
export function postgresParametersFor(limit) {
  const mib = limit ? Math.floor(quantity(limit) / 1024 ** 2) : null;
  if (!mib || mib >= 1024) return productionPostgresParameters;
  return {...productionPostgresParameters, shared_buffers: Math.floor(mib / 4) + 'MB', effective_cache_size: Math.floor(mib / 2) + 'MB'};
}
// Tenant PostgreSQL waits at most this long for clients (Odoo keeps connections open) before a
// fast shutdown. CloudNativePG's default of 180 s made every resize, upgrade or drain take ~3.5 min;
// with 15 s a restart takes ~30 s. Changing it on a running cluster does not restart PostgreSQL.
export const tenantSmartShutdownSeconds = 15;
export const productionPostgresParameters = {
  shared_buffers:'512MB', effective_cache_size:'1GB', work_mem:'4MB',
  maintenance_work_mem:'64MB', max_connections:'100'
};
export function quantity(value) {
  const m=/^([0-9]+(?:\.[0-9]+)?)([KMGTPE]i?|m)?$/.exec(String(value ?? '0'));
  if(!m) throw Error('Unrecognized resource quantity: '+value);
  if(m[2]==='m') return Number(m[1])/1000;
  const unit=m[2]||'';
  return Number(m[1])*(unit ? (unit.endsWith('i')?1024:1000)**('KMGTPE'.indexOf(unit[0])+1):1);
}
export function podRequest(pod,resource) {
  let sidecars=0,init=0;
  for(const c of pod.spec.initContainers||[]) {
    const q=quantity(c.resources?.requests?.[resource]||c.resources?.limits?.[resource]||0);
    if(c.restartPolicy==='Always') sidecars+=q;
    init=Math.max(init,sidecars+(c.restartPolicy==='Always'?0:q));
  }
  const main=(pod.spec.containers||[]).reduce((s,c)=>s+quantity(c.resources?.requests?.[resource]||c.resources?.limits?.[resource]||0),sidecars);
  return Math.max(main,init)+quantity(pod.spec.overhead?.[resource]||0);
}
const ready = o => o.status?.conditions?.some(c=>c.type==='Ready'&&c.status==='True');
// A Staging Odoo scaled to zero on purpose (subscription paused or expired, or the idle stop) is not
// "starting or needing recovery"; counting it blocked every new environment and SaaS order (2026-11-30).
// Annotation names: subscriptions.mjs pausedAnnotation, staging-idle.mjs stoppedAnnotation.
export const intentionallyStopped = d => d?.spec?.replicas===0 &&
  Boolean(d.metadata?.annotations?.['hmlab.io/subscription-paused']==='true'||d.metadata?.annotations?.['hmlab.io/staging-idle-stopped']);
export async function operatorReady(k,settings={}) {
  const r=await k('/apis/apps/v1/namespaces/'+(settings.operatorNamespace||'cnpg-system')+'/deployments/'+(settings.operatorDeployment||'cnpg-controller-manager'));
  if(r.status!==200||r.data.status?.observedGeneration!==r.data.metadata.generation||!r.data.status?.availableReplicas)
    throw Error('Database service is unavailable. The administrator must restore the PostgreSQL operator before creating or building Staging.');
}
// HMLAB growable storage (providers/hmlab/manifests/openebs-lvm): with growableNewEnvironments, new
// environments get their database and rollback volume from growableStorageClass (OpenEBS LVM) instead of
// pre-made pool volumes. Placement then needs free space in that class on the worker (CSIStorageCapacity),
// and the worker root disk no longer holds those volumes.
export const growableProvisioning = settings => Boolean(settings?.growableStorageClass && settings.growableNewEnvironments);
export const withGrowableStorage = settings => growableProvisioning(settings)
  ? {...settings, storageClass: settings.growableStorageClass} : settings;
export function growableFree(capacities, storageClass, node) {
  const match = capacities.filter(c => c.storageClassName === storageClass &&
    c.nodeTopology?.matchLabels?.['kubernetes.io/hostname'] === node && c.capacity);
  return match.length ? Math.max(...match.map(c => quantity(c.capacity))) : null;
}
export function placementBudget(settings, production) {
  const policy={...settings.stagingCapacity,...(production ? settings.projectCapacity : {})};
  const profile=resourceProfile(settings,production);
  const db=quantity(settings.storageSize),backup=quantity(settings.buildBackupSize||'10Gi');
  const scratch=quantity(settings.buildTestDatabaseSize||'4Gi');
  const onRoot = growableProvisioning(settings) ? 0 : db*settings.databaseInstances+backup;
  return {db,backup,scratch,disk:quantity(policy.diskReserve||'20Gi')+onRoot+scratch,
    memory:quantity(policy.environmentMemory||'6Gi')+quantity(policy.memoryReserve||'2Gi'),
    cpu:Math.max(quantity(policy.environmentCpu||(production?'1':'600m')),
      Object.values(profile).reduce((sum,r)=>sum+quantity(r.requests.cpu),0))+.5};
}
// A Staging copy of a Production database that is too large for the configured disks gets larger growable ones: room for
// the copied dump next to the restored database (2.5 times it, plus 2 GiB), and 3.5 times it for the rollback disk, as a
// database import (importDiskGiB). Small databases keep the configured sizes; null when they fit, or cannot be sized.
export function stagingDisks(settings,sourceBytes) {
  const GiB=2**30,fits=size=>sourceBytes*2<=quantity(size)*.8;
  if(!growableProvisioning(settings)||[settings.storageSize,settings.buildBackupSize||'10Gi',settings.buildTestDatabaseSize||'4Gi'].every(fits))return null;
  const larger=(size,gib)=>gib*GiB>quantity(size)?gib+'Gi':size;
  const database=Math.ceil(2.5*sourceBytes/GiB+2),rollback=Math.ceil(3.5*sourceBytes/GiB);
  if(Math.max(database,rollback)>200)return null;
  return {storageSize:larger(settings.storageSize,database),buildBackupSize:larger(settings.buildBackupSize||'10Gi',rollback)};
}
export function choosePlacement({nodes,pods,volumes,claims,disk,memory,sourceBytes,settings,production=false,capacities=[]}) {
  const budget=placementBudget(settings,production);
  const {db,backup,scratch}=budget;
  // Include WAL/index/import overhead and multiple rollback snapshots.
  const copy=sourceBytes*2;
  if(copy>db*.8||copy>backup*.8||copy>scratch*.8)
    throw Error('Production data is too large for the configured Staging database, rollback storage, or build workspace. Increase their sizes before creating Staging.');
  const names=new Set(claims.map(c=>c.spec.volumeName).filter(Boolean));
  let slots=false,telemetry=false,diskEnough=false;
  for(const node of nodes) {
    const name=node.metadata.name;
    if(!ready(node)||node.spec?.unschedulable||node.spec?.taints?.some(t=>['NoSchedule','NoExecute'].includes(t.effect))||
       node.status.conditions.some(c=>['DiskPressure','MemoryPressure','PIDPressure'].includes(c.type)&&c.status==='True')) continue;
    const pool=volumes.filter(v=>v.spec.storageClassName===settings.storageClass&&v.spec.local&&
      v.status?.phase==='Available'&&!v.spec.claimRef&&!v.metadata.deletionTimestamp&&!names.has(v.metadata.name)&&
      v.spec.accessModes.includes('ReadWriteOnce')&&
      v.spec.nodeAffinity?.required?.nodeSelectorTerms?.some(t=>t.matchExpressions?.length===1&&
        t.matchExpressions[0].key==='kubernetes.io/hostname'&&t.matchExpressions[0].operator==='In'&&t.matchExpressions[0].values.includes(name)));
    const growable=growableProvisioning(settings);
    const free=growable&&growableFree(capacities,settings.growableStorageClass,name);
    const backupVolume=!growable&&pool.find(v=>quantity(v.spec.capacity.storage)>=backup&&pool.filter(x=>x!==v&&quantity(x.spec.capacity.storage)>=db).length>=settings.databaseInstances);
    if(growable ? !(free>=db*settings.databaseInstances+backup) : !backupVolume) continue;
    slots=true;
    const d=disk.find(x=>x.metric.nodename===name),m=memory.find(x=>x.metric.nodename===name);
    if(!d||!m) continue;
    telemetry=true;
    if(Number(d.value[1])<budget.disk) continue;
    diskEnough=true;
    const running=pods.filter(p=>p.spec.nodeName===name&&!['Succeeded','Failed'].includes(p.status?.phase));
    const reserved=running.reduce((s,p)=>s+podRequest(p,'memory'),0);
    const cpu=running.reduce((s,p)=>s+podRequest(p,'cpu'),0);
    if(quantity(node.status.allocatable.memory)-reserved<budget.memory||Number(m.value[1])<budget.memory||
       quantity(node.status.allocatable.cpu)-cpu<budget.cpu) continue;
    return growable?{node:name}:{node:name,backupVolume:backupVolume.metadata.name};
  }
  if(!slots&&growableProvisioning(settings)) throw Error('No worker has enough free '+settings.growableStorageClass+' storage for another '+(production?'Production':'Staging')+' database and rollback volume.');
  if(!slots) throw Error('No eligible local volumes are available for another '+(production?'Production':'Staging')+' database and rollback snapshot on the same worker.');
  if(!telemetry) throw Error('Capacity monitoring is unavailable or stale. Staging creation is paused until current disk and memory measurements are available.');
  if(!diskEnough) throw Error('Worker disk capacity is insufficient for another Staging environment while preserving Production headroom.');
  throw Error('Worker memory or CPU capacity is insufficient for another '+(production?'Production':'Staging')+' environment while preserving Production headroom.');
}
// Where tenant volumes live (docs/PORTAL-PROVIDERS.md). 'local': node-local PersistentVolumes chosen
// by this module (HMLAB). 'csi': dynamically provisioned volumes (e.g. DigitalOcean Block Storage);
// the scheduler places pods, so node-local placement, disk telemetry and volume recycling are off.
export const storageModes=['local','csi'];
export function storageMode(settings) {
  const mode=settings?.storage?.mode||'local';
  if(!storageModes.includes(mode))throw Error('Unknown storage mode "'+mode+'". Use local or csi.');
  return mode;
}
export function assertStorageSettings(settings) {
  if(!settings||storageMode(settings)!=='csi')return;
  const local=[settings.checkLocalCapacity&&'checkLocalCapacity',settings.localVolumeRecycling?.enabled&&'localVolumeRecycling',
    settings.legacyProjectStorageClass&&'legacyProjectStorageClass'].filter(Boolean);
  if(local.length)throw Error('storage.mode csi cannot be combined with node-local storage settings: '+local.join(', ')+'.');
  if(!settings.storageClass)throw Error('storage.mode csi needs github.provisioning.storageClass.');
}
// CSI node-capacity admission (docs/PORTAL-PROVIDERS.md, phase 3). Conservative and read-only: an
// environment is admitted only if its Odoo pod, each database instance (on distinct workers) and its
// build-backup volume fit in node allocatable minus current pod requests, a per-node reserve and the
// CSI attach slots (DigitalOcean: 15 volumes per node). The scheduler still places the pods.
const terminalPhases=new Set(['Succeeded','Failed']);
const pressure=['DiskPressure','MemoryPressure','PIDPressure'];
export function csiDemands(settings,production) {
  const profile=resourceProfile(settings,production);
  const instances=databaseInstances(settings,production);
  const need=r=>({cpu:quantity(r.requests.cpu),memory:quantity(r.requests.memory),pods:1});
  return [{id:'odoo',...need(profile.odoo),volumes:0},
    ...Array.from({length:instances},(_,i)=>({id:'database-'+(i+1),...need(profile.database),volumes:1,distinct:true})),
    ...(settings.buildBackups?.target==='objectStore' ? [] : [{id:'build-backups',cpu:0,memory:0,pods:0,volumes:1}])];
}
export function chooseCsiPlacement({nodes,pods,csiNodes,attachments,driver,demands,reserve={}}) {
  const waiting=pods.filter(p=>!p.spec?.nodeName&&!terminalPhases.has(p.status?.phase));
  if(waiting.length)throw Error(waiting.length+' pod(s) are still waiting for a worker. Wait for them to start or add a worker before creating another environment.');
  const keep={cpu:quantity(reserve.cpu||'100m'),memory:quantity(reserve.memory||'512Mi')};
  const workers=nodes.filter(node=>ready(node)&&!node.metadata.deletionTimestamp&&!node.spec?.unschedulable&&
    !node.spec?.taints?.some(t=>['NoSchedule','NoExecute'].includes(t.effect))&&
    !node.status.conditions.some(c=>pressure.includes(c.type)&&c.status==='True')).flatMap(node=>{
    const name=node.metadata.name,count=csiNodes.find(c=>c.metadata.name===name)?.spec?.drivers?.find(d=>d.name===driver)?.allocatable?.count;
    if(!Number.isInteger(count))return [];
    const assigned=pods.filter(p=>p.spec?.nodeName===name&&!terminalPhases.has(p.status?.phase));
    const free=r=>quantity(node.status.allocatable?.[r]||'0')-assigned.reduce((sum,p)=>sum+podRequest(p,r),0)-keep[r];
    return [{name,cpu:free('cpu'),memory:free('memory'),pods:quantity(node.status.allocatable?.pods||'0')-assigned.length,
      slots:count-attachments.filter(a=>a.spec?.nodeName===name&&a.spec?.attacher===driver).length,distinct:false}];
  });
  if(!workers.length)throw Error('No ready worker reports '+driver+' volume capacity. Check the workers before creating environments.');
  const placements=[];
  for(const d of [...demands].sort((a,b)=>b.memory-a.memory||b.volumes-a.volumes||a.id.localeCompare(b.id))) {
    const fits=workers.filter(w=>w.cpu>=d.cpu&&w.memory>=d.memory&&w.pods>=d.pods&&w.slots>=d.volumes&&!(d.distinct&&w.distinct));
    const node=fits.sort((a,b)=>b.memory-a.memory||b.slots-a.slots)[0];
    if(!node)throw Error('Workers do not have enough free '+(d.memory?'memory, CPU or volume slots':'volume slots')+' for the new environment ('+d.id+
      (d.distinct?', each database instance on its own worker':'')+'). Add a worker or free capacity, then retry.');
    node.cpu-=d.cpu;node.memory-=d.memory;node.pods-=d.pods;node.slots-=d.volumes;
    if(d.distinct)node.distinct=true;
    placements.push({id:d.id,node:node.name});
  }
  return placements;
}
export function stagingAdmission(k,config,metricFetch=fetch) {
  const settings=config.provisioning,policy=settings.stagingCapacity||{};
  const ns=settings.namespace;
  async function list(path) {const r=await k(path);if(r.status!==200)throw Error('Could not verify Staging capacity; creation is paused.');return r.data.items;}
  async function metric(query) {
    if(!config.prometheusUrl) throw Error('Capacity monitoring is not configured; Staging creation is paused.');
    try {
      const url=new URL('/api/v1/query',config.prometheusUrl);url.searchParams.set('query',query);
      const r=await metricFetch(url,{signal:AbortSignal.timeout(6500)}),data=await r.json();
      if(!r.ok||data.status!=='success'||data.data.resultType!=='vector')throw Error();
      return data.data.result.filter(x=>Number.isFinite(Number(x.value[1]))&&Number(x.value[1])>=0);
    } catch {throw Error('Capacity monitoring is unavailable; Staging creation is paused.');}
  }
  return async ({project,stages=[],projects,production=false,overrides,limit})=>{
    if(production ? !settings.projectCapacity?.enabled : !policy?.enabled)return null;
    const csi=storageMode(settings)==='csi';
    if(!csi&&settings.databaseInstances!==1)throw Error('This local Staging capacity policy requires a single-instance database. Configure a multi-node placement policy before enabling replicas.');
    const perProject=Number.isInteger(limit)?limit:(policy.maxPerProject||2);
    if(!production && stages.length>=perProject)throw Error('This project has reached its limit of '+perProject+' Staging environments. Delete an unused environment before creating another.');
    const allStages=projects.flatMap(p=>JSON.parse(p.record.data.stagingEnvironments||'[]').concat(p.record.data.stagingName?[{name:p.record.data.stagingName}]:[]));
    // No platform-wide count cap: per-project limits plus the CPU, memory and disk admission below decide.
    await operatorReady(k,policy);
    const none=Promise.resolve([]);
    const [nodes,pods,volumes,claims,clusters,deployments]=await Promise.all([
      list('/api/v1/nodes'),list('/api/v1/pods'),csi?none:list('/api/v1/persistentvolumes'),
      csi?none:list('/api/v1/namespaces/'+ns+'/persistentvolumeclaims'),list('/apis/postgresql.cnpg.io/v1/namespaces/'+ns+'/clusters'),
      list('/apis/apps/v1/namespaces/'+ns+'/deployments')]);
    // Production's database: its own cluster, or its login on a shared SaaS server (shared-database.mjs); a Staging
    // copy on a shared Staging server has no cluster of its own, so its server's readiness counts.
    const owner=projects.find(p=>p.project===project)?.record.data||{};
    const sourceTarget=databaseTarget(project,owner);
    const source=clusters.find(c=>c.metadata.name===sourceTarget.cluster);
    if(!production && (!source||!ready(source)))throw Error('Production database is not ready. Wait for it to recover before copying data to Staging.');
    const stageCluster=s=>saasStagingServer(s.sharedDatabase)?s.sharedDatabase:s.name+'-db';
    if(allStages.some(s=>!clusters.some(c=>c.metadata.name===stageCluster(s)&&ready(c))))
      throw Error('Another Staging database is still provisioning or needs recovery. Finish or remove it before creating another.');
    if(allStages.some(s=>!deployments.some(d=>d.metadata.name===s.name+'-odoo'&&(intentionallyStopped(d)||
       d.status?.availableReplicas&&d.status.observedGeneration>=d.metadata.generation))))
      throw Error('Another Staging deployment is still starting or needs recovery. Finish or remove it before creating another.');
    if(csi) {
      // CSI: reserve on node allocatable and attach slots; the scheduler still places the pods.
      const [classes,csiNodes,attachments]=await Promise.all([list('/apis/storage.k8s.io/v1/storageclasses'),
        list('/apis/storage.k8s.io/v1/csinodes'),list('/apis/storage.k8s.io/v1/volumeattachments')]);
      const storageClass=(!production&&stagingStorage(settings).storageClass)||settings.storageClass;
      const driver=classes.find(c=>c.metadata.name===storageClass)?.provisioner;
      if(!driver)throw Error('Storage class '+storageClass+' is missing. The administrator must restore it before creating environments.');
      const capacity={...settings,...overrides};
      chooseCsiPlacement({nodes,pods,csiNodes,attachments,driver,demands:csiDemands(capacity,production),
        reserve:{...policy,...(production?settings.projectCapacity:{})}.nodeReserve});
      return null;
    }
    const fresh=q=>'('+q+') and (time() - timestamp('+q+') < 120)';
    const host=q=>'('+fresh(q)+') * on(instance) group_left(nodename) node_uname_info';
    const [disk,memory,sourceSize]=await Promise.all([
      metric(host('node_filesystem_avail_bytes{mountpoint='+JSON.stringify(policy.diskMountpoint||'/')+'}')),
      metric(host('node_memory_MemAvailable_bytes')),
      production ? Promise.resolve([]) : metric(fresh('cnpg_pg_database_size_bytes{namespace='+JSON.stringify(ns)+',cnpg_cluster='+JSON.stringify(sourceTarget.cluster)+',datname='+JSON.stringify(sourceTarget.name)+'}'))]);
    if(!production && !sourceSize.length)throw Error('Production database size monitoring is unavailable or stale; Staging creation is paused.');
    const capacities=growableProvisioning(settings)?await list('/apis/storage.k8s.io/v1/csistoragecapacities'):[];
    const sourceBytes=production?0:Math.max(...sourceSize.map(x=>Number(x.value[1])));
    const chosen={...settings,...(!production && stagingStorage(settings)),...overrides};
    // Trials and subscriptions keep the disks of their plan.
    const disks=production||owner.trial==='true'||owner.saasOrderId||owner.saasWorkspaceOrderId?null:stagingDisks(chosen,sourceBytes);
    // A build's check database may use as much as the database disk, on the worker's own disk (builds.mjs).
    const scratch=disks&&{buildTestDatabaseSize:quantity(disks.storageSize)>quantity(settings.buildTestDatabaseSize||'4Gi')?disks.storageSize:settings.buildTestDatabaseSize};
    const plan=choosePlacement({nodes,pods,volumes,claims,disk,memory,capacities,sourceBytes:disks?0:sourceBytes,settings:{...chosen,...disks,...scratch},production});
    return {...plan,...disks};
  };
}
