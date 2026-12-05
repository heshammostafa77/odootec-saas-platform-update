// Capacity planner (Infrastructure > Capacity). The portal sends what is booked and used per node and per
// area, and what one more environment of each kind books. This module checks how many more fit:
//  - "Now": place environments one at a time on the usable worker with the most free memory, as the
//    scheduler and the portal's create check would (including the free headroom that check requires).
//  - "If a worker fails": room on the workers that take new environments after losing the largest of them, never
//    more than fit now. The KubeCPUOvercommit / KubeMemoryOvercommit rule (all nodes) is shown separately.
// Sizes: a kind can be resized for planning (a Production size preset, a worker count, a running client's sizes,
// a disk size or an import), see sizedKind.
export type Pair={allocatable:number;booked:number;used:number};
export type PlanNode={name:string;role:string;ready:boolean;usable:boolean;reason:string|null;cpu:Pair;memory:Pair;hostAvailableMemory:number|null;storageFree:number|null};
export type Res={cpu:number;memory:number};
export type Kind={id:string;label:string;source:string;cpu:number;memory:number;storage:number|null;databaseInstances:number;
 headroom:Res|null;limit:{max:number;current:number}|null;perProject:number|null;
 parts:{odoo:Res;database:Res;gateway:Res}|null;disk:{database:number;backup:number}|null;
 sharedDatabase:{servers:number;clients:number|null;serverBooked:Res;per:number|null}|null};
export type Client={id:string;label:string;kind:string;cpu:number;memory:number;storage:number|null;databaseInstances:number};
export type Size={id:string;label:string;cpu:number;memory:number};
export type Area={id:string;label:string;environments:number;cpu:{booked:number;used:number};memory:{booked:number;used:number}};
export type AlertSide={allocatable:number;largest:number;booked:number;source:string};
export type CapacityPlan={complete:boolean;nodes:PlanNode[];alert:{cpu:AlertSide;memory:AlertSide};kinds:Kind[];clients:Client[];sizes:Size[];areas:Area[];storage:string|null;demoNamespaces:string[]};

const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;
const obj=(v:unknown)=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const list=(v:unknown)=>Array.isArray(v)?v.map(obj):[];
const str=(v:unknown)=>typeof v==='string'?v:'';
const pair=(v:unknown):Pair=>{const o=obj(v);return {allocatable:num(o.allocatable)??0,booked:num(o.booked)??0,used:num(o.used)??0};};
const res=(v:unknown):Res|null=>{const o=obj(v);return num(o.cpu)!==null&&num(o.memory)!==null?{cpu:num(o.cpu)!,memory:num(o.memory)!}:null;};
const side=(v:unknown):AlertSide=>{const o=obj(v);return {allocatable:num(o.allocatable)??0,largest:num(o.largest)??0,booked:num(o.booked)??0,source:str(o.source)};};

export function parseCapacityPlan(value:unknown):CapacityPlan|null{
 if(!value||typeof value!=='object')return null;
 const d=obj(value),alert=obj(d.alert);
 const kinds=list(d.kinds).flatMap(k=>{
  const cpu=num(k.cpu),memory=num(k.memory);
  if(!str(k.id)||cpu===null||memory===null||cpu<0||memory<0)return [];
  const l=k.limit?obj(k.limit):null,p=obj(k.parts),d=obj(k.disk),sd=obj(k.sharedDatabase),booked=res(sd.serverBooked);
  const parts=res(p.odoo)&&res(p.database)&&res(p.gateway)?{odoo:res(p.odoo)!,database:res(p.database)!,gateway:res(p.gateway)!}:null;
  return [{id:str(k.id),label:str(k.label)||str(k.id),source:str(k.source),cpu,memory,storage:num(k.storage),
   databaseInstances:num(k.databaseInstances)??1,headroom:k.headroom?res(k.headroom):null,
   limit:l&&num(l.max)!==null?{max:num(l.max)!,current:num(l.current)??0}:null,perProject:num(k.perProject),parts,
   disk:num(d.database)!==null&&num(d.backup)!==null?{database:num(d.database)!,backup:num(d.backup)!}:null,
   sharedDatabase:booked&&num(sd.servers)!==null?{servers:num(sd.servers)!,clients:num(sd.clients),serverBooked:booked,per:num(sd.per)}:null}];
 });
 const clients=list(d.clients).flatMap(c=>{const r=res(c);return str(c.id)&&r?[{id:str(c.id),label:str(c.label)||str(c.id),kind:str(c.kind)||'projects',
  ...r,storage:num(c.storage),databaseInstances:num(c.databaseInstances)??1}]:[];});
 const sizes=list(d.sizes).flatMap(z=>{const r=res(z);return str(z.id)&&r?[{id:str(z.id),label:str(z.label)||str(z.id),...r}]:[];});
 return {complete:d.complete!==false,storage:str(d.storage)||null,demoNamespaces:Array.isArray(d.demoNamespaces)?d.demoNamespaces.filter((x):x is string=>typeof x==='string'):[],
  clients,sizes,
  nodes:list(d.nodes).filter(n=>str(n.name)).map(n=>({name:str(n.name),role:str(n.role)||'worker',ready:n.ready===true,usable:n.usable===true,
   reason:str(n.reason)||null,
   cpu:pair(n.cpu),memory:pair(n.memory),hostAvailableMemory:num(n.hostAvailableMemory),storageFree:num(n.storageFree)})),
  alert:{cpu:side(alert.cpu),memory:side(alert.memory)},kinds,
  areas:list(d.areas).filter(a=>str(a.id)).map(a=>{const c=obj(a.cpu),m=obj(a.memory);return {id:str(a.id),label:str(a.label)||str(a.id),
   environments:num(a.environments)??0,cpu:{booked:num(c.booked)??0,used:num(c.used)??0},memory:{booked:num(m.booked)??0,used:num(m.used)??0}};})};
}

const gibText=(v:number)=>Math.round(v/2**30*10)/10+' GiB';
type Slot={name:string;cpu:number;memory:number;host:number|null;storage:number|null};
export type Placement={placed:Record<string,number>;blocked:{kind:string;reason:string}|null;workers:Slot[]};
const reasons=(slot:Slot,kind:Kind):string[]=>{
 const needCpu=Math.max(kind.cpu,kind.headroom?.cpu??0),needMemory=Math.max(kind.memory,kind.headroom?.memory??0);
 const out:string[]=[];
 if(slot.cpu<needCpu)out.push('CPU');
 if(slot.memory<needMemory)out.push('memory');
 if(kind.headroom&&slot.host!==null&&slot.host<needMemory)out.push('host memory');
 if(kind.storage!==null&&slot.storage!==null&&slot.storage<kind.storage)out.push('disk');
 return out;
};
// Places the requested environments in order (largest memory first) on usable workers. Stops at the first
// environment that fits nowhere and says which resource ran out.
export function placeOnWorkers(plan:CapacityPlan,demand:{kind:Kind;count:number}[],cap=1000):Placement{
 const workers:Slot[]=plan.nodes.filter(n=>n.usable).map(n=>({name:n.name,cpu:n.cpu.allocatable-n.cpu.booked,memory:n.memory.allocatable-n.memory.booked,
  host:n.hostAvailableMemory,storage:n.storageFree}));
 const placed:Record<string,number>={};
 const queue=[...demand].sort((a,b)=>b.kind.memory-a.kind.memory);
 for(const {kind,count} of queue){
  placed[kind.id]=0;
  for(let i=0;i<Math.min(count,cap);i++){
   if(kind.limit&&kind.limit.current+placed[kind.id]>=kind.limit.max)return {placed,blocked:{kind:kind.id,reason:'it would pass the platform limit of '+kind.limit.max+' at once'},workers};
   const fits=workers.filter(w=>!reasons(w,kind).length).sort((a,b)=>b.memory-a.memory)[0];
   if(!fits){
    const missing=[...new Set(workers.flatMap(w=>reasons(w,kind)))];
    return {placed,blocked:{kind:kind.id,reason:workers.length?'no worker has enough free '+(missing.join(' and ')||'capacity')+(kind.headroom?' (the create check keeps '+gibText(kind.headroom.memory)+' free)':''):'no worker takes new environments'},workers};
   }
   fits.cpu-=kind.cpu;fits.memory-=kind.memory;
   if(fits.host!==null)fits.host-=kind.memory;
   if(fits.storage!==null&&kind.storage!==null)fits.storage-=kind.storage;
   placed[kind.id]++;
  }
 }
 return {placed,blocked:null,workers};
}
export const maxNow=(plan:CapacityPlan,kind:Kind,cap=1000)=>placeOnWorkers(plan,[{kind,count:cap}],cap);

// Spare room if the largest node fails, per the overcommit alert: sum(allocatable) - max(allocatable) - booked.
// The alert counts every node, the control plane and workers that take no new environments included.
export function failureHeadroom(plan:CapacityPlan,extra={cpu:0,memory:0}){
 const spare=(s:AlertSide,add:number)=>s.allocatable-s.largest-s.booked-add;
 return {cpu:spare(plan.alert.cpu,extra.cpu),memory:spare(plan.alert.memory,extra.memory)};
}
// Room for new environments if one worker fails: the workers that take new environments, less the largest of them,
// less everything already booked on them. Pods on other nodes are left where they are.
export function workerFailureRoom(plan:CapacityPlan,extra={cpu:0,memory:0}){
 const usable=plan.nodes.filter(n=>n.usable);
 const room=(key:'cpu'|'memory',add:number)=>usable.reduce((t,n)=>t+n[key].allocatable-n[key].booked,0)-
  (usable.length?Math.max(...usable.map(n=>n[key].allocatable)):0)-add;
 return {cpu:room('cpu',extra.cpu),memory:room('memory',extra.memory),workers:usable.length};
}
// How many of this kind still fit if one worker fails: never more than fit now.
export function maxIfLargestFails(plan:CapacityPlan,kind:Kind){
 const room=workerFailureRoom(plan);
 const by=(free:number,need:number)=>need>0?Math.max(0,Math.floor(free/need+1e-9)):Infinity;
 const cpu=by(room.cpu,kind.cpu),memory=by(room.memory,kind.memory);
 const limit=kind.limit?Math.max(0,kind.limit.max-kind.limit.current):Infinity;
 const now=maxNow(plan,kind,500).placed[kind.id]??0;
 const count=Math.min(cpu,memory,limit,now);
 const limiting=limit<=Math.min(cpu,memory,now)?'The platform limit':now<Math.min(cpu,memory)?'Fit now':cpu<memory?'CPU':memory<cpu?'Memory':'CPU and memory';
 return {count:Number.isFinite(count)?count:null,limiting};
}

// Planning sizes. size: 'default' (portal settings), a Production size preset id (small, medium, large), 'workers'
// (planned sizing from the 2026-12-02 load test: 0.5 CPU + 384 MiB per Odoo worker on a 0.5 CPU / 512 MiB base;
// the portal does not book by workers yet) or 'client:<environment>' (a running client's own bookings and disks).
// diskGiB replaces the database disk; importGiB grows the disks as a database import does (production-size.mjs
// importDiskGiB: database 2 x import + 2 GiB, rollback 3.5 x import).
export type Choice={kind:string;size:string;workers:number;diskGiB:number;importGiB:number;count:number};
const GiB=2**30,MiB=2**20;
export const workerSizing=(workers:number):Res=>({cpu:0.5+0.5*workers,memory:512*MiB+384*MiB*workers});
export const sizeChoices=(plan:CapacityPlan,kind:Kind)=>[{id:'default',label:'Portal default'},
 ...(kind.parts&&kind.id!=='staging'?[...plan.sizes.map(z=>({id:z.id,label:z.label+' size'})),{id:'workers',label:'By Odoo workers (planned)'}]:[]),
 ...(['projects','saas'].includes(kind.id)?plan.clients.map(c=>({id:'client:'+c.id,label:'Like '+c.label+(c.kind==='saas'?' (SaaS)':'')})):[])];
export function sizedKind(plan:CapacityPlan,kind:Kind,choice:Omit<Choice,'count'|'kind'>,id=kind.id):Kind{
 let cpu=kind.cpu,memory=kind.memory,instances=kind.databaseInstances,label=kind.label,storage=kind.storage;
 let database=kind.disk?.database??null,backup=kind.disk?.backup??null;
 const client=choice.size.startsWith('client:')?plan.clients.find(c=>'client:'+c.id===choice.size):null;
 const odoo=choice.size==='workers'?workerSizing(Math.max(1,Math.floor(choice.workers)||1)):plan.sizes.find(z=>z.id===choice.size)||null;
 if(client){
  cpu=client.cpu;memory=client.memory;instances=client.databaseInstances;label=kind.label+' like '+client.label;
  storage=client.storage;database=null;backup=null;
 }else if(odoo&&kind.parts){
  cpu=odoo.cpu+instances*kind.parts.database.cpu+kind.parts.gateway.cpu;
  memory=odoo.memory+instances*kind.parts.database.memory+kind.parts.gateway.memory;
  label=kind.label+(choice.size==='workers'?', '+(Math.max(1,Math.floor(choice.workers)||1))+' workers':', '+(plan.sizes.find(z=>z.id===choice.size)?.label||choice.size));
 }
 const imported=choice.importGiB>0?{database:Math.ceil(2*choice.importGiB+2)*GiB,backup:Math.ceil(3.5*choice.importGiB)*GiB}:null;
 if(storage!==null){
  if(database!==null&&backup!==null){
   if(choice.diskGiB>0)database=choice.diskGiB*GiB;
   if(imported){database=Math.max(database,imported.database);backup=Math.max(backup,imported.backup);}
   storage=database*instances+backup;
  }else if(imported)storage=Math.max(storage,imported.database*instances+imported.backup);
 }
 if(choice.diskGiB>0||choice.importGiB>0)label+=choice.importGiB>0?', '+choice.importGiB+' GiB import':', '+choice.diskGiB+' GiB disk';
 const headroom=kind.headroom?{cpu:Math.max(kind.headroom.cpu,cpu+0.5),memory:kind.headroom.memory}:null;
 return {...kind,id,label,cpu,memory,storage,databaseInstances:instances,headroom};
}
