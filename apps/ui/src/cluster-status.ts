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
const record=(v:unknown)=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const list=(v:unknown,max:number)=>Array.isArray(v)?v.slice(0,max).map(record):[];
const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;
const str=(v:unknown,max=120)=>typeof v==='string'?v.slice(0,max):'';
const bool=(v:unknown)=>typeof v==='boolean'?v:null;
const status=(v:unknown):Status=>statuses.includes(v as Status)?v as Status:'unknown';
const reasons=(v:unknown):Reason[]=>list(v,12).flatMap(r=>typeof r.text==='string'?[{level:status(r.level),text:r.text.slice(0,240)}]:[]);
const verdict=(r:Record<string,unknown>)=>({status:status(r.status),reasons:reasons(r.reasons)});

export function parseCluster(value:unknown):ClusterStatus{
 const d=record(value),c=record(d.cluster),b=record(d.backups),m=record(d.mirror);
 return {
  error:d.error===true,
  hosts:list(d.hosts,8).flatMap(h=>str(h.host)?[{host:str(h.host),collectedAt:num(h.collectedAt),stale:h.stale===true,
   failedParts:Array.isArray(h.failedParts)?h.failedParts.slice(0,12).map(p=>str(p,40)).filter(Boolean):[]}]:[]),
  cluster:str(c.name)||Array.isArray(c.nodes)?{name:str(c.name),quorate:c.quorate===true,totalVotes:num(c.totalVotes),expectedVotes:num(c.expectedVotes),
   quorumVotes:num(c.quorumVotes),qdeviceVotes:num(c.qdeviceVotes),seenFrom:str(c.seenFrom),...verdict(c),
   nodes:list(c.nodes,16).flatMap(n=>str(n.name)?[{name:str(n.name),nodeid:num(n.nodeid),ip:str(n.ip,40),online:n.online===true}]:[])}:null,
  guests:list(d.guests,200).flatMap(g=>num(g.vmid)!==null?[{vmid:num(g.vmid)!,name:str(g.name),node:str(g.node),type:str(g.type,10),running:g.running===true}]:[]),
  replication:list(d.replication,100).flatMap(r=>str(r.id)?[{id:str(r.id),source:str(r.source),guest:num(r.guest) ?? 0,name:str(r.name),target:str(r.target),
   schedule:str(r.schedule,60),disabled:r.disabled===true,lastSync:num(r.lastSync),lastTry:num(r.lastTry),nextSync:num(r.nextSync),duration:num(r.duration),
   failCount:num(r.failCount) ?? 0,running:r.running===true,error:str(r.error,240),...verdict(r)}]:[]),
  backups:{
   jobs:list(b.jobs,20).flatMap(j=>str(j.id)?[{id:str(j.id),storage:str(j.storage),schedule:str(j.schedule,60),guests:str(j.guests,200),enabled:j.enabled!==false,nextRun:num(j.nextRun)}]:[]),
   lastRuns:list(b.lastRuns,8).flatMap(r=>str(r.host)&&num(r.end)!==null?[{host:str(r.host),start:num(r.start),end:num(r.end)!,ok:r.ok===true,statusText:str(r.statusText,200),...verdict(r)}]:[]),
   guests:list(b.guests,200).flatMap(g=>num(g.vmid)!==null?[{vmid:num(g.vmid)!,storage:str(g.storage),name:str(g.name),latest:num(g.latest),size:num(g.size),
    count:num(g.count),verified:bool(g.verified),...verdict(g)}]:[])},
  pbs:list(d.pbs,8).flatMap(h=>str(h.host)?[{host:str(h.host),
   datastores:list(h.datastores,16).flatMap(s=>str(s.store)?[{store:str(s.store),total:num(s.total),used:num(s.used),fullAt:num(s.fullAt),...verdict(s)}]:[]),
   jobs:list(h.jobs,32).flatMap(j=>str(j.kind)?[{kind:str(j.kind,20),id:str(j.id),store:str(j.store),schedule:str(j.schedule,60),remote:str(j.remote),lastEnd:num(j.lastEnd),
    duration:num(j.duration),ok:bool(j.ok),statusText:str(j.statusText,200),...verdict(j)}]:[])}]:[]),
  mirror:str(m.host)?{host:str(m.host),lastSuccess:num(m.lastSuccess),snapshots:num(m.snapshots),used:num(m.used),failed:m.failed===true,...verdict(m)}:null,
  storage:list(d.storage,64).flatMap(s=>str(s.storage)?[{host:str(s.host),storage:str(s.storage),type:str(s.type,20),content:str(s.content),total:num(s.total),
   used:num(s.used),...verdict(s)}]:[])
 };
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
 return model?model+' · '+(name==='hmpve'?'hmlab2 (hmpve)':name):name;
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
 const text=value.trim();
 if(/^\d{1,2}:\d{2}$/.test(text))return 'Daily '+text;
 const daily=text.match(/^\*-\*-\* (\d{1,2}:\d{2})(?::00)?$/);if(daily)return 'Daily '+daily[1];
 const weekly=text.match(/^(mon|tue|wed|thu|fri|sat|sun) (\d{1,2}:\d{2})$/i);if(weekly)return days[weekly[1].toLowerCase()]+' '+weekly[2];
 const every=text.match(/^\*\/(\d+)$/);if(every)return 'Every '+every[1]+' minutes';
 return text;
}
