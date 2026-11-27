// NVMe SMART and ZFS pool health from /api/infrastructure?view=proxmox (proxmox-monitor.mjs diskHealth).
export type Status='healthy'|'warning'|'failing'|'unknown';
export interface Reason {level:Status;text:string}
export interface Drive {device:string;model:string;serial:string;firmware:string;status:Status;reasons:Reason[];temperature:number|null;high:number|null;critical:number|null;
 smartPassed:boolean|null;criticalWarning:number|null;availableSpare:number|null;spareThreshold:number|null;percentageUsed:number|null;mediaErrors:number|null;
 errorLogEntries:number|null;unsafeShutdowns:number|null;powerOnHours:number|null;dataWritten:number|null;dataRead:number|null;capacity:number|null}
export interface Pool {name:string;state:string;layout:string;redundant:boolean|null;devices:number|null;readErrors:number|null;writeErrors:number|null;checksumErrors:number|null;
 dataErrors:number|null;size:number|null;allocated:number|null;lastScrub:number|null;scrubErrors:number|null;scrubRunning:boolean;created:number|null;status:Status;reasons:Reason[]}
export interface DiskHealth {collectedAt:number|null;stale:boolean;error:boolean;poolsError:boolean;drives:Drive[];pools:Pool[]}

const statuses:Status[]=['healthy','warning','failing','unknown'];
const record=(v:unknown)=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;
const str=(v:unknown,max=120)=>typeof v==='string'?v.slice(0,max):'';
const bool=(v:unknown)=>typeof v==='boolean'?v:null;
const status=(v:unknown):Status=>statuses.includes(v as Status)?v as Status:'unknown';
const reasons=(v:unknown):Reason[]=>Array.isArray(v)?v.flatMap(item=>{const r=record(item);return typeof r.text==='string'?[{level:status(r.level),text:r.text.slice(0,240)}]:[];}).slice(0,12):[];
const nums=<K extends string>(r:Record<string,unknown>,keys:readonly K[])=>Object.fromEntries(keys.map(k=>[k,num(r[k])])) as Record<K,number|null>;

export function parseHealth(value:unknown):DiskHealth{
 const d=record(value);
 const drives=Array.isArray(d.drives)?d.drives.slice(0,32).flatMap(item=>{const r=record(item);if(!/^nvme\d+$/.test(str(r.device)))return [];
  return [{device:str(r.device),model:str(r.model),serial:str(r.serial),firmware:str(r.firmware),status:status(r.status),reasons:reasons(r.reasons),smartPassed:bool(r.smartPassed),
   ...nums(r,['temperature','high','critical','criticalWarning','availableSpare','spareThreshold','percentageUsed','mediaErrors','errorLogEntries','unsafeShutdowns','powerOnHours','dataWritten','dataRead','capacity'] as const)}];}):[];
 const pools=Array.isArray(d.pools)?d.pools.slice(0,16).flatMap(item=>{const r=record(item);if(!str(r.name))return [];
  return [{name:str(r.name),state:str(r.state)||'UNKNOWN',layout:str(r.layout),redundant:bool(r.redundant),scrubRunning:r.scrubRunning===true,status:status(r.status),reasons:reasons(r.reasons),
   ...nums(r,['devices','readErrors','writeErrors','checksumErrors','dataErrors','size','allocated','lastScrub','scrubErrors','created'] as const)}];}):[];
 return {collectedAt:num(d.collectedAt),stale:d.stale===true,error:d.error===true,poolsError:d.poolsError===true,drives,pools};
}

export const statusLabel:Record<Status,string>={healthy:'Healthy',warning:'Warning',failing:'Failing',unknown:'Unknown'};
// Overall verdict for the summary line: the worst drive or pool status.
export function overall(health:DiskHealth):Status{
 const all=[...health.drives,...health.pools].map(item=>item.status);
 return all.includes('failing')?'failing':all.includes('warning')?'warning':all.includes('unknown')||!all.length?'unknown':'healthy';
}
// Decimal units, as drive makers and smartctl print them (2 TB, 13.1 TB written).
export function decimalBytes(value:number|null):string{
 if(value===null)return '—';
 const units=['B','KB','MB','GB','TB','PB'];let power=0;
 while(Math.abs(value)>=1000&&power<units.length-1){value/=1000;power++;}
 return value.toLocaleString('en',{maximumFractionDigits:value<10?2:1})+' '+units[power];
}
export function powerOn(hours:number|null):string{
 if(hours===null)return '—';
 const years=hours/8766;
 return hours.toLocaleString('en')+' h'+(years>=0.1?' ('+years.toLocaleString('en',{maximumFractionDigits:1})+' years)':'');
}
export function ago(seconds:number|null,now=Date.now()/1000):string{
 if(seconds===null)return 'never';
 const days=Math.floor((now-seconds)/86400);
 return days<1?'today':days===1?'1 day ago':days+' days ago';
}

// Disk alerts Alertmanager is e-mailing for this host (proxmox-monitor.mjs diskAlerts).
export interface DiskAlert {name:string;severity:'critical'|'warning';text:string}
export function parseAlerts(value:unknown):{error:boolean;firing:DiskAlert[]}{
 const d=record(value);
 const firing=Array.isArray(d.firing)?d.firing.slice(0,30).flatMap(item=>{const r=record(item);
  return typeof r.text==='string'&&typeof r.name==='string'?[{name:r.name.slice(0,60),severity:r.severity==='critical'?'critical' as const:'warning' as const,text:r.text.slice(0,240)}]:[];}):[];
 return {error:d.error===true,firing};
}
