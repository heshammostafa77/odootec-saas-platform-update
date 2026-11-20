// Settings → Odoo Workers: per-worker limits. Mirrors apps/portal/chart/app/worker-limits.mjs;
// the server checks again and is the authority.
export interface WorkerLimits {memorySoftMiB:number;memoryHardMiB:number;timeCpu:number;timeReal:number;request:number}
export type WorkerLimitField=keyof WorkerLimits;
export const workerLimitFields:{field:WorkerLimitField;label:string;unit:string;min:number;max:number;param:string;help:string}[]=[
  {field:'memorySoftMiB',label:'Memory soft limit',unit:'MiB',min:128,max:16384,param:'limitMemorySoft',help:'A worker above this is replaced after its current request.'},
  {field:'memoryHardMiB',label:'Memory hard limit',unit:'MiB',min:160,max:16384,param:'limitMemoryHard',help:'A worker above this is stopped at once.'},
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
// The first problem with these limits for this pod, or '' when they can be applied.
export function workerLimitProblem(limits:WorkerLimits,{workers,cronThreads,podMemoryMiB}:{workers:number;cronThreads:number;podMemoryMiB:number|null}):string{
  for(const {field,label,unit,min,max} of workerLimitFields){const n=limits[field];if(!Number.isInteger(n)||n<min||n>max)return `${label} must be ${min} to ${max} ${unit}.`;}
  if(limits.memoryHardMiB<=limits.memorySoftMiB)return 'The memory hard limit must be higher than the soft limit.';
  if(limits.timeReal<limits.timeCpu)return 'The real time limit must be at least the CPU time limit.';
  if(!podMemoryMiB)return '';
  if(limits.memoryHardMiB>podMemoryMiB)return `The memory hard limit must fit in the pod memory limit of ${podMemoryMiB} MiB.`;
  const processes=workers+cronThreads;
  if(processes*limits.memorySoftMiB>podMemoryMiB)return `${processes} workers (${workers} HTTP + ${cronThreads} scheduled actions) × ${limits.memorySoftMiB} MiB is more than the pod memory limit of ${podMemoryMiB} MiB. Lower the memory soft limit to ${Math.floor(podMemoryMiB/processes)} MiB or less.`;
  return '';
}
export const workerLimitParams=(limits:WorkerLimits)=>Object.fromEntries(workerLimitFields.map(({field,param})=>[param,String(limits[field])]));
