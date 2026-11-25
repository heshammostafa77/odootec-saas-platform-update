// Settings → Odoo Workers: per-worker limits. Mirrors apps/portal/chart/app/worker-limits.mjs;
// the server checks again and is the authority.
export interface WorkerLimits {memorySoftMiB:number;memoryHardMiB:number;timeCpu:number;timeReal:number;request:number}
export type WorkerLimitField=keyof WorkerLimits;
export const workerLimitFields:{field:WorkerLimitField;label:string;unit:string;min:number;max:number;param:string;help:string}[]=[
  {field:'memorySoftMiB',label:'Memory soft limit',unit:'MiB',min:448,max:16384,param:'limitMemorySoft',help:'A worker whose address space passes this is replaced after its current request. Odoo counts address space: an idle worker already has about 300 MiB.'},
  {field:'memoryHardMiB',label:'Memory hard limit',unit:'MiB',min:576,max:16384,param:'limitMemoryHard',help:'Address space a worker can never pass; a request that needs more fails. Keep at least 128 MiB above the soft limit.'},
  {field:'timeCpu',label:'CPU time limit',unit:'seconds',min:10,max:3600,param:'limitTimeCpu',help:'Longest CPU time for one request. Long reports and imports need more.'},
  {field:'timeReal',label:'Real time limit',unit:'seconds',min:20,max:7200,param:'limitTimeReal',help:'Longest wall-clock time for one request or scheduled action.'},
  {field:'request',label:'Requests per worker',unit:'requests',min:100,max:1000000,param:'limitRequest',help:'A worker is recycled after this many requests.'}
];
export function parseWorkerLimits(value:unknown):WorkerLimits|null{
  if(!value||typeof value!=='object')return null;
  const v=value as Record<string,unknown>,out={} as WorkerLimits;
  for(const {field} of workerLimitFields){const n=v[field];if(typeof n!=='number'||!Number.isInteger(n)||n<0)return null;out[field]=n;}
  return out;
}
export const workerLimitsEqual=(a:WorkerLimits|null,b:WorkerLimits|null)=>Boolean(a&&b&&workerLimitFields.every(({field})=>a[field]===b[field]));
// Same constants and rules as the server (worker-limits.mjs): Odoo's limits count address space,
// about 160 MiB more than the memory a worker holds.
export const reservedMemoryMiB=160,addressSpaceOverheadMiB=160,minimumSoftMiB=448,minimumHeadroomMiB=128,idleWorkerMiB=150;
// The first problem with these limits for this pod, or '' when they can be applied.
export function workerLimitProblem(limits:WorkerLimits,{workers,cronThreads,podMemoryMiB}:{workers:number;cronThreads:number;podMemoryMiB:number|null}):string{
  for(const {field,label,unit,min,max} of workerLimitFields){const n=limits[field];if(!Number.isInteger(n)||n<min||n>max)return `${label} must be ${min} to ${max} ${unit}.`;}
  if(limits.memoryHardMiB<limits.memorySoftMiB+minimumHeadroomMiB)return `The memory hard limit must be at least ${minimumHeadroomMiB} MiB above the soft limit (${limits.memorySoftMiB+minimumHeadroomMiB} MiB), so a request that passes the soft limit, such as building the web assets or a large report, can finish.`;
  if(limits.timeReal<limits.timeCpu)return 'The real time limit must be at least the CPU time limit.';
  if(!podMemoryMiB)return '';
  const processes=workers+cronThreads,usable=Math.max(0,podMemoryMiB-reservedMemoryMiB);
  const reserve=` (the pod memory limit of ${podMemoryMiB} MiB minus ${reservedMemoryMiB} MiB for the main and live-chat processes)`;
  if(limits.memoryHardMiB-addressSpaceOverheadMiB>usable)return `The memory hard limit must be at most ${usable+addressSpaceOverheadMiB} MiB: a worker at the hard limit holds about ${addressSpaceOverheadMiB} MiB less than it, which must fit in ${usable} MiB${reserve}.`;
  if(processes*idleWorkerMiB>usable)return `${processes} workers (${workers} HTTP + ${cronThreads} cron) need about ${processes*idleWorkerMiB} MiB even when idle, more than ${usable} MiB${reserve}. Use at most ${Math.floor(usable/idleWorkerMiB)} workers in total, or a larger size.`;
  return '';
}
// Same as suggestedWorkerLimits on the server, with the time and request limits kept from `base`.
// Without a pod memory limit, Odoo's defaults.
export function suggestedWorkerLimits({workers,cronThreads,podMemoryMiB}:{workers:number;cronThreads:number;podMemoryMiB:number|null},base?:WorkerLimits):WorkerLimits{
  const processes=Math.max(2,workers+cronThreads),usable=podMemoryMiB?podMemoryMiB-reservedMemoryMiB:0;
  const soft=podMemoryMiB?Math.max(minimumSoftMiB,Math.floor((usable/processes+addressSpaceOverheadMiB+128)/32)*32):2048;
  const hard=podMemoryMiB?Math.max(soft+minimumHeadroomMiB,Math.min(usable+addressSpaceOverheadMiB,soft+384)):2560;
  const keep=(field:'timeCpu'|'timeReal'|'request',fallback:number)=>base&&Number.isFinite(base[field])?base[field]:fallback;
  return {memorySoftMiB:soft,memoryHardMiB:hard,timeCpu:keep('timeCpu',60),timeReal:keep('timeReal',120),request:keep('request',65536)};
}
export const memoryProblem=(problem:string)=>/memory|workers \(/.test(problem);
export const workerLimitParams=(limits:WorkerLimits)=>Object.fromEntries(workerLimitFields.map(({field,param})=>[param,String(limits[field])]));
