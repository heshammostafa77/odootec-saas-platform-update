// Capacity planner (Infrastructure > Capacity). The portal sends what is booked and used per node and per
// area, and what one more environment of each kind books. This module checks how many more fit:
//  - "Now": place environments one at a time on the usable worker with the most free memory, as the
//    scheduler and the portal's create check would (including the free headroom that check requires).
//  - "If the largest node fails": the KubeCPUOvercommit / KubeMemoryOvercommit rule, so the two agree.
export type Pair={allocatable:number;booked:number;used:number};
export type PlanNode={name:string;role:string;ready:boolean;usable:boolean;cpu:Pair;memory:Pair;hostAvailableMemory:number|null;storageFree:number|null};
export type Kind={id:string;label:string;source:string;cpu:number;memory:number;storage:number|null;databaseInstances:number;
 headroom:{cpu:number;memory:number}|null;limit:{max:number;current:number;perProject:number|null}|null};
export type Area={id:string;label:string;environments:number;cpu:{booked:number;used:number};memory:{booked:number;used:number}};
export type AlertSide={allocatable:number;largest:number;booked:number;source:string};
export type CapacityPlan={complete:boolean;nodes:PlanNode[];alert:{cpu:AlertSide;memory:AlertSide};kinds:Kind[];areas:Area[];storage:string|null;demoNamespaces:string[]};

const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;
const obj=(v:unknown)=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const list=(v:unknown)=>Array.isArray(v)?v.map(obj):[];
const str=(v:unknown)=>typeof v==='string'?v:'';
const pair=(v:unknown):Pair=>{const o=obj(v);return {allocatable:num(o.allocatable)??0,booked:num(o.booked)??0,used:num(o.used)??0};};
const side=(v:unknown):AlertSide=>{const o=obj(v);return {allocatable:num(o.allocatable)??0,largest:num(o.largest)??0,booked:num(o.booked)??0,source:str(o.source)};};

export function parseCapacityPlan(value:unknown):CapacityPlan|null{
 if(!value||typeof value!=='object')return null;
 const d=obj(value),alert=obj(d.alert);
 const kinds=list(d.kinds).flatMap(k=>{
  const cpu=num(k.cpu),memory=num(k.memory);
  if(!str(k.id)||cpu===null||memory===null||cpu<0||memory<0)return [];
  const h=k.headroom?obj(k.headroom):null,l=k.limit?obj(k.limit):null;
  return [{id:str(k.id),label:str(k.label)||str(k.id),source:str(k.source),cpu,memory,storage:num(k.storage),
   databaseInstances:num(k.databaseInstances)??1,
   headroom:h&&num(h.cpu)!==null&&num(h.memory)!==null?{cpu:num(h.cpu)!,memory:num(h.memory)!}:null,
   limit:l&&num(l.max)!==null?{max:num(l.max)!,current:num(l.current)??0,perProject:num(l.perProject)}:null}];
 });
 return {complete:d.complete!==false,storage:str(d.storage)||null,demoNamespaces:Array.isArray(d.demoNamespaces)?d.demoNamespaces.filter((x):x is string=>typeof x==='string'):[],
  nodes:list(d.nodes).filter(n=>str(n.name)).map(n=>({name:str(n.name),role:str(n.role)||'worker',ready:n.ready===true,usable:n.usable===true,
   cpu:pair(n.cpu),memory:pair(n.memory),hostAvailableMemory:num(n.hostAvailableMemory),storageFree:num(n.storageFree)})),
  alert:{cpu:side(alert.cpu),memory:side(alert.memory)},kinds,
  areas:list(d.areas).filter(a=>str(a.id)).map(a=>{const c=obj(a.cpu),m=obj(a.memory);return {id:str(a.id),label:str(a.label)||str(a.id),
   environments:num(a.environments)??0,cpu:{booked:num(c.booked)??0,used:num(c.used)??0},memory:{booked:num(m.booked)??0,used:num(m.used)??0}};})};
}

type Slot={name:string;cpu:number;memory:number;host:number|null;storage:number|null};
export type Placement={placed:Record<string,number>;blocked:{kind:string;reason:string}|null;workers:Slot[]};
const reasons=(slot:Slot,kind:Kind)=>{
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
   if(kind.limit&&kind.limit.current+placed[kind.id]>=kind.limit.max)return {placed,blocked:{kind:kind.id,reason:'the configured limit of '+kind.limit.max},workers};
   const fits=workers.filter(w=>!reasons(w,kind).length).sort((a,b)=>b.memory-a.memory)[0];
   if(!fits){
    const missing=[...new Set(workers.flatMap(w=>reasons(w,kind)))];
    return {placed,blocked:{kind:kind.id,reason:workers.length?'free '+(missing.join(' and ')||'capacity')+' on every worker':'no usable worker'},workers};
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
export function failureHeadroom(plan:CapacityPlan,extra={cpu:0,memory:0}){
 const spare=(s:AlertSide,add:number)=>s.allocatable-s.largest-s.booked-add;
 return {cpu:spare(plan.alert.cpu,extra.cpu),memory:spare(plan.alert.memory,extra.memory)};
}
export function maxIfLargestFails(plan:CapacityPlan,kind:Kind){
 const room=failureHeadroom(plan);
 const by=(free:number,need:number)=>need>0?Math.max(0,Math.floor(free/need+1e-9)):Infinity;
 const cpu=by(room.cpu,kind.cpu),memory=by(room.memory,kind.memory);
 const limit=kind.limit?Math.max(0,kind.limit.max-kind.limit.current):Infinity;
 const count=Math.min(cpu,memory,limit);
 return {count:Number.isFinite(count)?count:null,limiting:limit<=Math.min(cpu,memory)?'The configured limit':cpu<memory?'CPU':memory<cpu?'Memory':'CPU and memory'};
}
