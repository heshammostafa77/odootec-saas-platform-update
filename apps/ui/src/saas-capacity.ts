import {count,type Snapshot} from './infrastructure-data.ts';

export const gib = 1024 ** 3;

export function saasCapacityInputs(snapshot: Snapshot) {
 const usage = snapshot.projectResources;
 if (!usage || snapshot.errors.some(error => ['pods','project names','persistent volume claims'].includes(String(error.source)))) return null;
 const tenants = usage.environments.filter(row => typeof row.subscription === 'string' && row.subscription &&
  row.name === row.project && (count(row.activePods) ?? 0) > 0);
 if (!tenants.length) return null;
 const capacity = tenants.map(row => {
  const claims = snapshot.pvcs.filter(claim => claim.environment === row.name && claim.namespace === row.namespace);
  return {row, volumes:claims.length, project:count(row.storageRequest), backup:count(row.buildStorageRequest),
   measuredCpu:count(row.cpu), measuredMemory:count(row.memory), requestedCpu:count(row.cpuRequest),
   requestedMemory:count(row.memoryRequest)};
 });
 const complete = capacity.every(item => item.volumes > 0 && item.project !== null && item.project > 0 &&
  item.backup !== null && item.requestedCpu !== null && item.requestedCpu > 0 &&
  item.requestedMemory !== null && item.requestedMemory > 0);
 const peak = (key: string) => Math.max(0, ...usage.jobs.map(row => count(row[key]) ?? 0));
 return {capacity, complete,
  cpu:Math.max(...capacity.map(item => Math.max(item.requestedCpu ?? 0, (item.measuredCpu ?? 0) * 1.25))),
  memory:Math.max(...capacity.map(item => Math.max(item.requestedMemory ?? 0, (item.measuredMemory ?? 0) * 1.25))),
  volumes:Math.max(...capacity.map(item => item.volumes)),
  buildCpu:Math.max(2, peak('peakCpu')),
  buildMemory:Math.max(2.5 * gib, peak('peakMemory')),
  buildScratch:Math.max(6.125 * gib, peak('scratchLimit'), peak('scratchPeak'))};
}

export function workerCapacity(plan: {cpu:number; allocatable:number}, inputs: NonNullable<ReturnType<typeof saasCapacityInputs>>, overlap: boolean) {
 // Allow for the platform and growth, plus a build and an optional concurrent backup.
 const reserve = {cpu:inputs.buildCpu+(overlap?1:0), memory:inputs.buildMemory+(overlap?0.5*gib:0),
  scratch:inputs.buildScratch+(overlap?4*gib:0)};
 const limits = [
  {name:'CPU', slots:Math.max(0,Math.floor((plan.cpu*0.8-reserve.cpu)/inputs.cpu))},
  {name:'Memory', slots:Math.max(0,Math.floor((plan.allocatable*gib*0.8-reserve.memory)/inputs.memory))},
  {name:'Volume attachments', slots:Math.floor(13/inputs.volumes)}
 ];
 const slots = Math.min(...limits.map(limit => limit.slots));
 return {slots, limiting:limits.filter(limit => limit.slots === slots).map(limit => limit.name).join(' / '), reserve};
}
