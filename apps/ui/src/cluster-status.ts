// Proxmox cluster, replication, backup and RustFS mirror status from /api/infrastructure?view=proxmox
// (proxmox-monitor.mjs clusterStatus). Everything is checked here, so a malformed or older response shows as empty.
import type {Reason,Status} from './disk-health';

export interface ClusterNode {name:string;nodeid:number|null;ip:string;online:boolean}
export interface Cluster {name:string;quorate:boolean;totalVotes:number|null;expectedVotes:number|null;quorumVotes:number|null;qdeviceVotes:number|null;
 nodes:ClusterNode[];seenFrom:string;status:Status;reasons:Reason[]}
export interface Guest {vmid:number;name:string;node:string;type:string;running:boolean}
export interface Replication {id:string;source:string;guest:number;name:string;target:string;schedule:string;disabled:boolean;lastSync:number|null;
 lastTry:number|null;nextSync:number|null;duration:number|null;failCount:number;running:boolean;error:string;status:Status;reasons:Reason[]}
export interface BackupJob {id:string;storage:string;schedule:string;guests:string;enabled:boolean;nextRun:number|null}
export interface BackupRun {host:string;start:number|null;end:number;ok:boolean;statusText:string;status:Status;reasons:Reason[]}
export interface GuestBackup {vmid:number;storage:string;name:string;latest:number|null;size:number|null;count:number|null;verified:boolean|null;status:Status;reasons:Reason[]}
export interface PbsJob {kind:string;id:string;store:string;schedule:string;remote:string;lastEnd:number|null;duration:number|null;ok:boolean|null;statusText:string;status:Status;reasons:Reason[]}
export interface Datastore {store:string;total:number|null;used:number|null;fullAt:number|null;status:Status;reasons:Reason[]}
export interface PbsHost {host:string;datastores:Datastore[];jobs:PbsJob[]}
export interface Mirror {host:string;lastSuccess:number|null;snapshots:number|null;used:number|null;failed:boolean;status:Status;reasons:Reason[]}
export interface StorageItem {host:string;storage:string;type:string;content:string;total:number|null;used:number|null;status:Status;reasons:Reason[]}
export interface CollectorHost {host:string;collectedAt:number|null;stale:boolean;failedParts:string[]}
export interface ClusterStatus {error:boolean;hosts:CollectorHost[];cluster:Cluster|null;guests:Guest[];replication:Replication[];
 backups:{jobs:BackupJob[];lastRuns:BackupRun[];guests:GuestBackup[]};pbs:PbsHost[];mirror:Mirror|null;storage:StorageItem[]}

const statuses:Status[]=['healthy','warning','failing','unknown'];
// Plain JSON with bounded strings and lists (React escapes text). Any `status` or `level` outside the four
// verdicts becomes unknown, and an item with a status always has a reasons list.
function clean(v:unknown,depth=0):unknown{
 if(typeof v==='string')return v.slice(0,240);
 if(typeof v==='number')return Number.isFinite(v)?v:null;
 if(typeof v==='boolean')return v;
 if(!v||typeof v!=='object'||depth>5)return null;
 if(Array.isArray(v))return v.slice(0,200).map(x=>clean(x,depth+1)).filter(x=>x!==null);
 const o:Record<string,unknown>=Object.fromEntries(Object.entries(v).slice(0,40).map(([k,x])=>[k,clean(x,depth+1)]));
 for(const k of ['status','level'])if(k in o&&!statuses.includes(o[k] as Status))o[k]='unknown';
 if('status' in o&&!Array.isArray(o.reasons))o.reasons=[];
 return o;
}
const list=(v:unknown)=>Array.isArray(v)?v:[];
const obj=(v:unknown)=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;

export function parseCluster(value:unknown):ClusterStatus{
 const d=obj(clean(value)) ?? {},c=obj(d.cluster),b=obj(d.backups) ?? {};
 return {error:d.error===true,hosts:list(d.hosts).map(h=>({...h,failedParts:list(h.failedParts)})),
  cluster:c&&{...c,nodes:list(c.nodes)} as unknown as Cluster,guests:list(d.guests),replication:list(d.replication),
  backups:{jobs:list(b.jobs),lastRuns:list(b.lastRuns),guests:list(b.guests)},
  pbs:list(d.pbs).map(h=>({...h,datastores:list(h.datastores),jobs:list(h.jobs)})),mirror:obj(d.mirror) as Mirror|null,storage:list(d.storage)};
}

// The worst status in a list, for the summary cards. An empty list is unknown.
export function worstOf(items:{status:Status}[]):Status{
 const all=items.map(item=>item.status);
 return all.includes('failing')?'failing':all.includes('warning')?'warning':!all.length||all.includes('unknown')&&!all.includes('healthy')?'unknown':'healthy';
}

// Hesham names the hosts by hardware: Proxmox node name and portal host id to that name.
const hardware:Record<string,string>={hmpve:'HP Z6 G4 Gold',hmlab2:'HP Z6 G4 Gold',hmlab3:'HP Z6 G4 Platinum',hmlab:'Mini PC'};
export function hostLabel(name:string):string{
 const model=hardware[name];
 return model?model+' · '+(name==='hmpve'?'hmlab2 (hmpve)':name):String(name ?? '');
}

export function since(seconds:number|null,now=Date.now()/1000):string{
 if(seconds===null)return 'never';
 const ago=Math.max(0,now-seconds);
 return ago<90?'just now':ago<5400?Math.round(ago/60)+' min ago':ago<48*3600?Math.round(ago/3600)+' h ago':Math.floor(ago/86400)+' days ago';
}
export function until(seconds:number|null,now=Date.now()/1000):string{
 if(seconds===null)return '—';
 const left=seconds-now;
 return left<=60?'due now':left<5400?'in '+Math.round(left/60)+' min':'in '+Math.round(left/3600)+' h';
}
export function duration(seconds:number|null):string{
 if(seconds===null)return '—';
 return seconds<90?Math.round(seconds)+' s':seconds<5400?Math.round(seconds/60)+' min':(seconds/3600).toLocaleString('en',{maximumFractionDigits:1})+' h';
}
export const pbsKind:Record<string,string>={sync:'Copy from the other host (pull sync)',verify:'Verify',prune:'Prune old backups',gc:'Garbage collection'};
// Proxmox calendar events as words: "*-*-* 07:00" and "21:30" are daily, "sat 06:00" weekly, "*/15" every 15 minutes.
const days:Record<string,string>={mon:'Mondays',tue:'Tuesdays',wed:'Wednesdays',thu:'Thursdays',fri:'Fridays',sat:'Saturdays',sun:'Sundays'};
export function schedule(value:string):string{
 const text=String(value ?? '').trim();
 if(/^\d{1,2}:\d{2}$/.test(text))return 'Daily '+text;
 const daily=text.match(/^\*-\*-\* (\d{1,2}:\d{2})(?::00)?$/);if(daily)return 'Daily '+daily[1];
 const weekly=text.match(/^(mon|tue|wed|thu|fri|sat|sun) (\d{1,2}:\d{2})$/i);if(weekly)return days[weekly[1].toLowerCase()]+' '+weekly[2];
 const every=text.match(/^\*\/(\d+)$/);if(every)return 'Every '+every[1]+' minutes';
 return text;
}
