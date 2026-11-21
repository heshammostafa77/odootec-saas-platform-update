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
// Kept free for Odoo's main process and live-chat worker (same as the server).
export const reservedMemoryMiB=160;
// The first problem with these limits for this pod, or '' when they can be applied.
export function workerLimitProblem(limits:WorkerLimits,{workers,cronThreads,podMemoryMiB}:{workers:number;cronThreads:number;podMemoryMiB:number|null}):string{
  for(const {field,label,unit,min,max} of workerLimitFields){const n=limits[field];if(!Number.isInteger(n)||n<min||n>max)return `${label} must be ${min} to ${max} ${unit}.`;}
  if(limits.memoryHardMiB<=limits.memorySoftMiB)return 'The memory hard limit must be higher than the soft limit.';
  if(limits.timeReal<limits.timeCpu)return 'The real time limit must be at least the CPU time limit.';
  if(!podMemoryMiB)return '';
  const processes=workers+cronThreads,usable=Math.max(0,podMemoryMiB-reservedMemoryMiB);
  const reserve=` (the pod memory limit of ${podMemoryMiB} MiB minus ${reservedMemoryMiB} MiB for the main and live-chat processes)`;
  if(limits.memoryHardMiB>usable)return `The memory hard limit must be at most ${usable} MiB${reserve}.`;
  if(processes*limits.memorySoftMiB>usable)return `${processes} workers (${workers} HTTP + ${cronThreads} cron) × ${limits.memorySoftMiB} MiB is more than ${usable} MiB${reserve}. Lower the memory soft limit to ${Math.floor(usable/processes)} MiB or less.`;
  return '';
}
// Same as suggestedWorkerLimits on the server: memory limits that fit this pod for these workers,
// with the time and request limits kept from `base`. Without a pod memory limit, Odoo's defaults.
export function suggestedWorkerLimits({workers,cronThreads,podMemoryMiB}:{workers:number;cronThreads:number;podMemoryMiB:number|null},base?:WorkerLimits):WorkerLimits{
  const processes=Math.max(2,workers+cronThreads),usable=podMemoryMiB?podMemoryMiB-reservedMemoryMiB:0;
  const soft=podMemoryMiB?Math.max(128,Math.floor(usable/processes/32)*32):2048;
  const hard=podMemoryMiB?Math.max(soft+32,Math.min(usable,Math.floor(soft*1.25/32)*32)):2560;
  const keep=(field:'timeCpu'|'timeReal'|'request',fallback:number)=>base&&Number.isFinite(base[field])?base[field]:fallback;
  return {memorySoftMiB:soft,memoryHardMiB:hard,timeCpu:keep('timeCpu',60),timeReal:keep('timeReal',120),request:keep('request',65536)};
}
export const memoryProblem=(problem:string)=>/memory|workers \(/.test(problem);
export const workerLimitParams=(limits:WorkerLimits)=>Object.fromEntries(workerLimitFields.map(({field,param})=>[param,String(limits[field])]));
