// Pure CSI admission planning. No network, Kubernetes client or provider mutation.
// The caller must hold the single provisioning coordinator while collecting a
// complete snapshot and durably reserving this plan. This is not the scheduler.
import { quantity } from '../vendor/hmlab/chart/app/staging-capacity.mjs';

const resources = ['cpu', 'memory', 'ephemeral-storage'];
const terminal = new Set(['Succeeded', 'Failed']);
const fail = (code, message) => { throw Object.assign(new Error(message), {code}); };
const q = value => {
  const n = quantity(value);
  if (!Number.isFinite(n) || n < 0) fail('INVALID_QUANTITY', 'Invalid resource quantity');
  return n;
};
const request = (container, resource) => q(container.resources?.requests?.[resource] ?? container.resources?.limits?.[resource] ?? 0);

// Includes restartable init sidecars, sequential init peaks and Pod overhead.
// Pod-level resources override the container aggregate for CPU/memory only.
export function effectiveRequest(spec, resource) {
  let sidecars = 0, peak = 0;
  for (const c of spec.initContainers || []) {
    const amount = request(c, resource);
    if (c.restartPolicy === 'Always') sidecars += amount;
    peak = Math.max(peak, sidecars + (c.restartPolicy === 'Always' ? 0 : amount));
  }
  const regular = (spec.containers || []).reduce((s,c) => s + request(c,resource),sidecars);
  const pod = ['cpu','memory'].includes(resource) ? spec.resources?.requests?.[resource] ?? spec.resources?.limits?.[resource] : undefined;
  return (pod === undefined ? Math.max(regular,peak) : q(pod)) + q(spec.overhead?.[resource] ?? 0);
}

function fresh(value, now, maxAge, name) {
  if (!Number.isFinite(value) || value > now + 5 || value < now - maxAge)
    fail('STALE_SNAPSHOT', name + ' is missing, stale or from the future');
}
function identity(o) { return o.metadata.namespace + '/' + o.metadata.name; }
function validateDemand(d) {
  if (!d.id || !d.spec?.containers?.length || !Number.isInteger(d.volumes) || d.volumes < 0)
    fail('INVALID_DEMAND', 'Every workload needs identity, containers and a CSI volume count');
  if (d.spec.nodeName || d.spec.affinity || d.spec.topologySpreadConstraints || d.spec.schedulingGates || d.spec.resourceClaims || d.spec.schedulerName && d.spec.schedulerName !== 'default-scheduler')
    fail('UNSUPPORTED_CONSTRAINT', 'Custom placement constraints need a separate reviewed admission adapter');
  for (const c of [...d.spec.containers,...(d.spec.initContainers||[])]) {
    if (c.ports?.some(p=>p.hostPort) || c.resizePolicy || c.resources?.claims)
      fail('UNSUPPORTED_CONSTRAINT', 'Host ports, resize and DRA require separate admission support');
    for (const r of resources) {
      if (c.resources?.requests?.[r] === undefined || q(c.resources.requests[r]) <= 0)
        fail('UNBOUNDED_DEMAND', 'Candidate containers require explicit positive CPU, memory and ephemeral storage requests');
      const limit = c.resources?.limits?.[r];
      if (limit !== undefined && q(limit) < q(c.resources.requests[r])) fail('INVALID_DEMAND','Request exceeds limit');
    }
    if (Object.keys(c.resources?.requests||{}).some(r=>!resources.includes(r)))
      fail('UNSUPPORTED_RESOURCE','Extended resources require a dedicated planner');
  }
}

export function admitCloud(snapshot, desired, policy, now = Date.now()/1000) {
  return planCapacity(snapshot,desired,policy,now,false);
}
export function revalidateReservations(snapshot,policy,now=Date.now()/1000) {
  return planCapacity(snapshot,{environment:'production',project:'reservation-revalidation',pods:[],claims:[]},policy,now,true);
}
function planCapacity(snapshot,desired,policy,now,recheck) {
  if (snapshot.schemaVersion !== 1 || snapshot.complete !== true || !snapshot.clusterUID ||
      !snapshot.namespace || !Array.isArray(snapshot.reservations))
    fail('INCOMPLETE_SNAPSHOT','A complete, explicit cluster/namespace snapshot and durable reservations are required');
  for (const name of ['nodes','pods','claims','volumes','attachments','csiNodes','quotas','limitRanges','metrics'])
    if (!Array.isArray(snapshot[name])) fail('INCOMPLETE_SNAPSHOT','Missing snapshot inventory: '+name);
  if (!Number.isInteger(policy.maxAgeSeconds) || policy.maxAgeSeconds<1 || policy.maxAgeSeconds>120)
    fail('INVALID_POLICY','Snapshot age must be explicitly bounded to 1-120 seconds');
  fresh(snapshot.capturedAt,now,policy.maxAgeSeconds,'Snapshot');
  if (!['production','staging'].includes(desired.environment) || !Array.isArray(desired.pods) || !Array.isArray(desired.claims))
    fail('INVALID_DEMAND','Choose a Production or Staging demand');
  if (!Number.isInteger(policy.maxPerProject) || policy.maxPerProject < 1 || !Number.isInteger(policy.maxTotal) || policy.maxTotal < 1)
    fail('INVALID_POLICY','Explicit positive Staging limits are required');
  if (!Array.isArray(snapshot.stages) || !desired.project) fail('INCOMPLETE_SNAPSHOT','Project/Staging reservations are required');
  if (desired.environment==='staging' && (snapshot.stages.filter(s=>s.project===desired.project).length>=policy.maxPerProject || snapshot.stages.length>=policy.maxTotal))
    fail('STAGING_LIMIT','Staging limit reached, including in-progress and deleting environments');
  if (snapshot.limitRanges.length) fail('LIMIT_RANGE_REVIEW','LimitRanges need workload-specific validation before admission');
  const sc=snapshot.storageClass;
  if (!sc || sc.metadata?.name!==policy.storageClass || sc.provisioner!==policy.driver ||
      policy.driver!=='dobs.csi.digitalocean.com' || sc.reclaimPolicy!=='Delete' ||
      sc.volumeBindingMode!=='WaitForFirstConsumer' || sc.allowedTopologies?.length || sc.mountOptions?.length)
    fail('STORAGE_POLICY','Require reviewed Delete/WFFC CSI class without unhandled topology/mount restrictions');
  // Retain is never converted to Delete or automatically scrubbed/recycled.
  // WFFC is mandatory so admission does not prebind all replicas into one zone.
  const reservations = snapshot.reservations;
  if (reservations.some(r=>r.namespace!==snapshot.namespace || !r.id || !Array.isArray(r.pods)||!Array.isArray(r.claims)))
    fail('INVALID_RESERVATION','Invalid durable reservation inventory');
  const demands=[...reservations.flatMap(r=>r.pods),...desired.pods];
  const claims=[...reservations.flatMap(r=>r.claims),...desired.claims];
  if (new Set(demands.map(d=>d.id)).size!==demands.length || new Set(claims.map(c=>c.id)).size!==claims.length)
    fail('INVALID_RESERVATION','Duplicate desired/reserved identity');
  demands.forEach(validateDemand);
  if (claims.some(c=>!c.id || c.storageClass!==policy.storageClass || q(c.size)<=0))
    fail('INVALID_DEMAND','Claims must request positive storage from the reviewed CSI class');
  if(demands.every(d=>Array.isArray(d.claimIds))) {
    const requested=new Set(claims.map(c=>c.id)),observed=new Set(snapshot.claims.filter(c=>c.metadata.namespace===snapshot.namespace).map(c=>c.metadata.name));
    if(demands.some(d=>d.claimIds.length!==d.volumes || d.claimIds.some(id=>!requested.has(id)&&!observed.has(id))))
      fail('INVALID_DEMAND','Every attach slot must reference an explicit new or already observed claim');
  } else if (claims.length!==demands.reduce((s,d)=>s+d.volumes,0))
    fail('INVALID_DEMAND','Demand volume count must match the not-yet-created claim inventory');
  const db=desired.pods.filter(p=>p.role==='database');
  const count=desired.environment==='production'?3:1;
  if (!recheck && (db.length!==count || db.some(p=>!p.distinctGroup || p.distinctGroup!==db[0].distinctGroup || p.volumes!==1)))
    fail('DATABASE_PROFILE','Production needs three database workloads with one volume each and required distinct workers; Staging needs one');
  const active=snapshot.pods.filter(p=>!terminal.has(p.status?.phase));
  if (active.some(p=>!p.spec?.nodeName)) fail('PENDING_WORKLOAD','Unscheduled workloads exist; wait or investigate before reserving more capacity');
  if (active.some(p=>p.status?.conditions?.some(c=>['PodResizePending','PodResizeInProgress'].includes(c.type)&&c.status==='True') ||
      [...(p.status?.containerStatuses||[]),...(p.status?.initContainerStatuses||[])].some(c=>Object.keys(c.allocatedResources||{}).some(r=>
        q(c.allocatedResources[r])>request([...(p.spec.containers||[]),...(p.spec.initContainers||[])].find(s=>s.name===c.name)||{},r)))))
    fail('RESIZING_WORKLOAD','In-place resource resize needs reconciled requests before more admission');
  if (active.some(p=>p.spec.resourceClaims?.length || p.spec.containers?.some(c=>Object.keys(c.resources?.requests||{}).some(r=>!resources.includes(r)))))
    fail('UNSUPPORTED_RESOURCE','Existing DRA/extended resources need reviewed capacity handling');
  const observedIDs=new Set(active.map(p=>identity(p)));
  if (demands.some(d=>observedIDs.has(snapshot.namespace+'/'+d.id)) || claims.some(c=>snapshot.claims.some(h=>identity(h)===snapshot.namespace+'/'+c.id)))
    fail('INVALID_RESERVATION','Reservations must contain only not-yet-created pods/claims');
  // ResourceQuota admission uses apiserver-reported usage; never substitute an
  // empty usage report with zero. All matching quotas must allow the request.
  const increments = {pods:demands.length,persistentvolumeclaims:claims.length,'requests.storage':claims.reduce((s,c)=>s+q(c.size),0),
    [policy.storageClass+'.storageclass.storage.k8s.io/requests.storage']:claims.reduce((s,c)=>s+q(c.size),0),
    [policy.storageClass+'.storageclass.storage.k8s.io/persistentvolumeclaims']:claims.length};
  for (const r of resources) {
    increments['requests.'+r]=demands.reduce((s,d)=>s+effectiveRequest(d.spec,r),0);
    increments['limits.'+r]=demands.reduce((s,d)=>s+effectiveRequest({...d.spec,resources:undefined,
      containers:d.spec.containers.map(c=>({...c,resources:{requests:c.resources?.limits||{}}})),
      initContainers:(d.spec.initContainers||[]).map(c=>({...c,resources:{requests:c.resources?.limits||{}}}))},r),0);
  }
  for (const quota of snapshot.quotas) {
    if (quota.spec?.scopes?.length || quota.spec?.scopeSelector) fail('QUOTA_SCOPE_REVIEW','Scoped ResourceQuota requires separate evaluation');
    const hard=quota.status?.hard,used=quota.status?.used;
    if (!hard || !used || Object.keys(hard).length!==Object.keys(quota.spec?.hard||{}).length ||
        Object.keys(hard).some(k=>quota.spec.hard[k]===undefined || q(hard[k])!==q(quota.spec.hard[k])))
      fail('QUOTA_USAGE_MISSING','Quota usage or controller reconciliation is missing');
    for (const key of Object.keys(hard)) {
      if (!(key in increments)) fail('QUOTA_RESOURCE_REVIEW','Quota resource requires separate evaluation: '+key);
      if (used[key]===undefined || q(used[key])+increments[key]>q(hard[key])) fail('QUOTA_EXCEEDED','Insufficient quota: '+key);
      if (key.startsWith('limits.') && demands.some(d=>[...d.spec.containers,...(d.spec.initContainers||[])].some(c=>c.resources?.limits?.[key.slice(7)]===undefined)))
        fail('QUOTA_LIMIT_MISSING','Quota requires explicit container limits');
    }
  }
  const reserve=Object.fromEntries(resources.map(r=>[r,q(policy.reserve?.[r]??fail('INVALID_POLICY','Explicit per-worker reserves are required'))]));
  const states=[];
  for (const node of snapshot.nodes) {
    if (!node.metadata.uid || !node.status?.conditions?.some(c=>c.type==='Ready'&&c.status==='True') || node.metadata.deletionTimestamp || node.spec?.unschedulable ||
        node.spec?.taints?.some(t=>['NoSchedule','NoExecute'].includes(t.effect)) ||
        node.status.conditions.some(c=>['MemoryPressure','DiskPressure','PIDPressure'].includes(c.type)&&c.status==='True') ||
        node.status.nodeInfo?.architecture!=='amd64' || node.status.nodeInfo?.operatingSystem!=='linux' ||
        !node.spec?.providerID?.startsWith('digitalocean://')) continue;
    const name=node.metadata.name,metric=snapshot.metrics.find(m=>m.nodeUID===node.metadata.uid);
    if (!metric) continue;
    try {fresh(metric.timestamp,now,policy.maxAgeSeconds??120,'Worker telemetry');} catch {continue;}
    if (!Number.isFinite(metric.memoryAvailableBytes)||metric.memoryAvailableBytes<0 || !Number.isFinite(metric.ephemeralAvailableBytes)||metric.ephemeralAvailableBytes<0) continue;
    const driver=snapshot.csiNodes.find(c=>c.metadata.name===name)?.spec?.drivers?.find(d=>d.name===policy.driver);
    if (!Number.isInteger(driver?.allocatable?.count) || driver.allocatable.count<1) continue;
    const assigned=active.filter(p=>p.spec.nodeName===name), handles=new Set();
    for (const attachment of snapshot.attachments.filter(a=>a.spec?.nodeName===name && a.spec.attacher===policy.driver)) {
      const pv=snapshot.volumes.find(v=>v.metadata.name===attachment.spec.source?.persistentVolumeName);
      if (!pv?.spec?.csi?.volumeHandle || pv.spec.csi.driver!==policy.driver)
        fail('INCOMPLETE_SNAPSHOT','Attached CSI volume is missing from the snapshot');
      // Include attaching/detaching volumes until the attachment disappears.
      handles.add(pv.spec.csi.volumeHandle);
    }
    for (const pod of assigned) for (const volume of pod.spec.volumes||[]) {
      if (!volume.persistentVolumeClaim) continue;
      const claim=snapshot.claims.find(c=>identity(c)===pod.metadata.namespace+'/'+volume.persistentVolumeClaim.claimName);
      if (!claim) fail('INCOMPLETE_SNAPSHOT','Pod claim missing from complete snapshot');
      if (claim.spec.storageClassName!==policy.storageClass) continue;
      const pv=snapshot.volumes.find(v=>v.metadata.name===claim.spec.volumeName);
      if (!pv?.spec?.csi?.volumeHandle || pv.spec.csi.driver!==policy.driver || pv.spec.claimRef?.uid!==claim.metadata.uid)
        fail('VOLUME_OWNERSHIP','Cannot verify CSI claim/volume binding');
      handles.add(pv.spec.csi.volumeHandle);
    }
    const free=Object.fromEntries(resources.map(r=>[r,q(node.status.allocatable?.[r]??0)-assigned.reduce((s,p)=>s+effectiveRequest(p.spec,r),0)-reserve[r]]));
    free.memory=Math.min(free.memory,metric.memoryAvailableBytes-reserve.memory);
    free['ephemeral-storage']=Math.min(free['ephemeral-storage'],metric.ephemeralAvailableBytes-reserve['ephemeral-storage']);
    states.push({name,uid:node.metadata.uid,labels:node.metadata.labels||{},free,slots:driver.allocatable.count-handles.size,
      podSlots:q(node.status.allocatable?.pods??0)-assigned.length,
      groups:new Set(assigned.map(p=>p.metadata.labels?.['cnpg.io/cluster']).filter(Boolean))});
  }
  // Deterministic conservative first-fit decreasing. A rejection is not proof
  // that the scheduler could never fit it; an approval is a provisional reserve.
  const placements=[];
  for (const d of [...demands].sort((a,b)=>effectiveRequest(b.spec,'memory')-effectiveRequest(a.spec,'memory') || a.id.localeCompare(b.id))) {
    const need=Object.fromEntries(resources.map(r=>[r,effectiveRequest(d.spec,r)]));
    const node=states.find(n=>n.podSlots>0 && n.slots>=d.volumes && (!d.distinctGroup||!n.groups.has(d.distinctGroup)) &&
      Object.entries(d.spec.nodeSelector||{}).every(([k,v])=>n.labels[k]===v) && resources.every(r=>n.free[r]>=need[r]));
    if (!node) fail('WORKER_CAPACITY','Cannot reserve CPU, memory, ephemeral storage, pod/CSI slots and distinct-worker placement for '+d.id);
    resources.forEach(r=>node.free[r]-=need[r]);node.slots-=d.volumes;node.podSlots--;
    if (d.distinctGroup) node.groups.add(d.distinctGroup);
    placements.push({id:d.id,node:node.name,nodeUID:node.uid,requests:need});
  }
  return {schemaVersion:1,admitted:true,executed:false,placementProvisional:true,readyForPortal:false,
    clusterUID:snapshot.clusterUID,namespace:snapshot.namespace,snapshotCapturedAt:snapshot.capturedAt,
    expiresAt:Math.min(snapshot.capturedAt+(policy.maxAgeSeconds??120),now+(policy.maxAgeSeconds??120)),
    databaseInstances:count,storageClass:policy.storageClass,claimCount:claims.length,placements,
    next:'Persist only not-yet-created reservations under the single provisioning coordinator; revalidate before writes. Cloud lifecycle integration is not enabled.'};
}
