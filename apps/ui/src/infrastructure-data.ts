import {isLiveUi,uiBase} from './ui-location.ts';
import {object} from './branch-history.ts';
import {parseCapacityPlan,type CapacityPlan} from './capacity-plan.ts';
export type Row=Record<string,unknown>;
export const collections=['nodes','namespaces','pods','workloads','databases','backups','schedules','stores','pvcs','pvs','services','gateways','routes','certificates','events'] as const;
export type Inventory=typeof collections[number];
export type Snapshot=Record<Inventory,Row[]>&{checkedAt:string;version:string;apiReady:boolean|null;errors:Row[];capacity?:{budget:Row;workers:Row[]};capacityPlan?:CapacityPlan|null;projectResources?:{environments:Row[];jobs:Row[]};openebs?:{nodes:Row[];volumes:Row[];missing:Row[]}|null;metrics:Record<'cpu'|'memory'|'volumes'|'scrapeTargets',Row[]>};
export const rows=(v:unknown):Row[]=>Array.isArray(v)?v.map(object):[];
export const text=(v:unknown)=>typeof v==='string'?v:typeof v==='number'&&Number.isFinite(v)?String(v):'—';
export const count=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;
export const date=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleString():'Not reported';
export function parseInfrastructure(value:unknown):Snapshot{const d=object(value),m=object(d.metrics);if(typeof d.checkedAt!=='string'||!Number.isFinite(Date.parse(d.checkedAt))||!Array.isArray(d.errors)||![true,false,null].includes(d.apiReady as boolean|null))throw Error('Infrastructure snapshot is incomplete.');for(const key of collections)if(!Array.isArray(d[key]))throw Error('Infrastructure inventory is incomplete.');for(const key of ['cpu','memory','volumes','scrapeTargets'])if(!Array.isArray(m[key]))throw Error('Infrastructure metrics are incomplete.');return {...Object.fromEntries(collections.map(key=>[key,rows(d[key])])),checkedAt:d.checkedAt,version:typeof d.version==='string'?d.version:'Version unavailable',apiReady:d.apiReady,errors:rows(d.errors),capacity:d.capacity?{budget:object(object(d.capacity).budget),workers:rows(object(d.capacity).workers)}:undefined,capacityPlan:parseCapacityPlan(d.capacityPlan),projectResources:d.projectResources?{environments:rows(object(d.projectResources).environments),jobs:rows(object(d.projectResources).jobs)}:undefined,openebs:d.openebs?{nodes:rows(object(d.openebs).nodes),volumes:rows(object(d.openebs).volumes),missing:rows(object(d.openebs).missing)}:null,metrics:Object.fromEntries(['cpu','memory','volumes','scrapeTargets'].map(key=>[key,rows(m[key])]))} as Snapshot;}
export const filterRows=(items:Row[],namespace:string,query:string,global=false)=>items.filter(row=>(global||!namespace||row.namespace===namespace)&&(!query.trim()||JSON.stringify(row).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));
export function metric(items:Row[],labels:Record<string,string>):number|null{const row=items.find(item=>item.labels&&typeof item.labels==='object'&&Object.entries(labels).every(([k,v])=>(item.labels as Row)[k]===v));return count(row?.value);}
export const conditions=(r:Row)=>rows(r.conditions).map(c=>text(c.type)+'='+text(c.status)+(c.reason?' ('+text(c.reason)+')':'')).join('; ')||'Not reported';
export function concerns(s:Snapshot):Row[]{return [...s.nodes.filter(n=>n.ready===false||rows(n.conditions).some(c=>['MemoryPressure','DiskPressure','PIDPressure','NetworkUnavailable'].includes(text(c.type))&&c.status==='True')).map(n=>({...n,namespace:'',reason:conditions(n)})),...s.pods.filter(p=>!p.ready&&!p.deleting&&p.phase!=='Succeeded').map(p=>({...p,reason:text(p.phase)+' '+rows(p.containers).map(c=>c.reason||'').join(' ')})),...s.workloads.filter(w=>count(w.ready)!==null&&count(w.desired)!==null&&Number(w.ready)<Number(w.desired)).map(w=>({...w,reason:text(w.kind)+' ready '+text(w.ready)+'/'+text(w.desired)})),...s.databases.filter(d=>!d.healthy||d.ha==='Degraded or starting').map(d=>({...d,reason:text(d.phase)+' · '+text(d.ha)})),...s.pvcs.filter(p=>p.phase!=='Bound').map(p=>({...p,reason:'Volume claim '+text(p.phase)})),...s.backups.filter(b=>b.phase==='failed').map(b=>({...b,reason:'Retained failed backup '+text(b.createdAt)}))];}
export const infrastructureViews=['Overview','Capacity','Resource usage','Running environments','DigitalOcean Cost','Oracle OCI Cost','Proxmox','Nodes','Namespaces','Pods','Workloads','PostgreSQL','Backups','Storage','OpenEBS','Networking','Events'] as const;
export function infrastructureSelection(search:string){const q=new URLSearchParams(search);return {view:infrastructureViews.find(v=>v.toLowerCase()===q.get('view'))||'Overview',namespace:q.get('namespace')||'',query:q.get('search')||''};}
export function infrastructureHref(demo=false){return isLiveUi()?'/infrastructure'+(demo?'?demo=1':''):uiBase+'?'+new URLSearchParams({...(demo?{demo:'1'}:{}),screen:'infrastructure'});}

export function splitResourceScope(scope:string):[string,string]{
 const [kind,...id]=scope.split(':');
 return [kind,id.join(':')];
}
export function resourceMatches(row:Row,scope:string){
 const [kind,id]=splitResourceScope(scope);
 if(kind==='all')return true;
 if(kind==='project')return !row.subscription&&(row.project||row.environment||row.name)===id;
 if(kind==='subscription')return row.subscription===id;
 return kind==='build'&&typeof row.name==='string'&&['check','backup','upgrade','restore'].some(phase=>row.name===id+'-'+phase);
}
export function resourceTotal(data:Row[],key:string,aggregate:'sum'|'max'){
 const values=data.flatMap(row=>{const value=count(row[key]);return value===null?[]:[value];});
 return {value:values.length?(aggregate==='max'?Math.max(...values):values.reduce((a,b)=>a+b,0)):null,missing:data.length-values.length};
}
