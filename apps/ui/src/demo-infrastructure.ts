import {collections} from './infrastructure-data.ts';
// Synthetic development inventory only; no real cluster data.
export function demoInfrastructure(){const ns='example-platform',now=new Date().toISOString();return {...Object.fromEntries(collections.map(k=>[k,[]])),checkedAt:now,apiReady:true,version:'v1.37.2',errors:[{source:'example metrics',message:'Sample partial collection: missing volume metric stays unknown.'}],metrics:{cpu:[{labels:{node:'example-worker-1'},value:0.3}],memory:[{labels:{node:'example-worker-1'},value:1073741824}],volumes:[],scrapeTargets:[]},
 nodes:[{name:'example-worker-1',ready:true,roles:[],version:'v1.37.2',allocatable:{cpu:'4',memory:'8Gi'},conditions:[{type:'Ready',status:'True'}]},{name:'example-worker-2',ready:false,roles:[],version:'v1.37.2',conditions:[{type:'MemoryPressure',status:'True',reason:'Example pressure'}]}],
 namespaces:[{name:ns,phase:'Active'},{name:'example-projects',phase:'Active'}],
 pods:[{name:'example-db-1',namespace:ns,node:'example-worker-1',phase:'Running',ready:true,containers:[{name:'postgres',state:'running',ready:true,restarts:0}],resources:[{name:'postgres',requests:{memory:'1Gi'},limits:{memory:'2Gi'}}],createdAt:now},{name:'example-odoo',namespace:'example-projects',node:'example-worker-2',phase:'Pending',ready:false,containers:[{name:'odoo',state:'waiting',ready:false,restarts:2,reason:'Example waiting'}],resources:[],createdAt:now}],
 workloads:[{name:'example-portal',namespace:ns,kind:'Deployment',ready:1,desired:1,updated:1,conditions:[{type:'Available',status:'True'}]}],
 databases:[{name:'example-platform-db',namespace:ns,main:true,healthy:true,ha:'Ready across nodes',ready:2,desired:2,primary:'example-db-1',instanceNodes:['example-worker-1','example-worker-2'],storage:'20Gi',storageClass:'example-local',lastBackup:now,objectStore:'example-rustfs',recoveryPoint:now,conditions:[{type:'Ready',status:'True'},{type:'ContinuousArchiving',status:'True'}]}],
 schedules:[{name:'example-daily',namespace:ns,cluster:'example-platform-db',schedule:'0 0 1 * * *',suspended:false,lastRun:now,nextRun:now}],
 backups:[{name:'example-full',namespace:ns,cluster:'example-platform-db',phase:'completed',method:'plugin',createdAt:now,startedAt:now,stoppedAt:now}],
 stores:[{name:'example-rustfs',namespace:ns,retention:'7d',recoveryWindows:[{server:'example-platform-db',lastBackup:now,firstRecovery:now}],conditions:[]}],
 pvcs:[{name:'example-db-volume',namespace:ns,phase:'Bound',requested:'20Gi',capacity:'20Gi',storageClass:'example-local',volume:'example-pv'}],
 pvs:[{name:'example-pv',phase:'Bound',capacity:'20Gi',claim:ns+'/example-db-volume',driver:'Local',nodes:['example-worker-1'],storageClass:'example-local',reclaim:'Retain'}],
 gateways:[{name:'example-gateway',namespace:ns,addresses:['192.0.2.10'],conditions:[{type:'Accepted',status:'True'},{type:'Programmed',status:'True'}],listeners:[]}],
 routes:[{name:'example-route',namespace:ns,hostnames:['example.invalid'],parents:[{name:'example-gateway',conditions:[{type:'Accepted',status:'True'}]}]}],
 certificates:[{name:'example-expired',namespace:ns,domains:['*.example.invalid'],ready:true,expiresAt:'2020-01-01T00:00:00Z',renewAt:'2019-12-01T00:00:00Z'}],
 services:[{name:'example-portal',namespace:ns,type:'ClusterIP',address:'192.0.2.20',external:'',ports:'8080/TCP'}],
 events:[{name:'example-warning',namespace:'example-projects',object:'Pod/example-odoo',reason:'ExampleSchedulingWarning',count:2,timestamp:now}],capacityPlan:demoCapacityPlan()};}
const gi=1024**3;
// Synthetic capacity snapshot shaped like a small three-node lab.
function demoCapacityPlan(){
 const node=(name:string,role:string,cpu:number[],memory:number[],host:number|null,storage:number|null)=>({name,role,ready:true,usable:role==='worker'&&!name.endsWith('-3'),
  reason:role!=='worker'?'control plane':name.endsWith('-3')?'tainted example=dedicated':null,
  cpu:{allocatable:cpu[0],booked:cpu[1],used:cpu[2]},memory:{allocatable:memory[0]*gi,booked:memory[1]*gi,used:memory[2]*gi},hostAvailableMemory:host===null?null:host*gi,storageFree:storage===null?null:storage*gi});
 const area=(id:string,label:string,environments:number,cpu:number[],memory:number[])=>({id,label,environments,cpu:{booked:cpu[0],used:cpu[1]},memory:{booked:memory[0]*gi,used:memory[1]*gi}});
 return {complete:true,storage:'example-lvm',demoNamespaces:['example-demos'],
  nodes:[node('example-control-plane','control-plane',[4,1.1,0.6],[15,3.2,5.1],null,null),
   node('example-worker-1','worker',[20,3.1,1.4],[47,15.5,13.2],29,180),
   node('example-worker-2','worker',[16,3.1,1.3],[39,16.3,14.1],20,160),
   node('example-worker-3','worker',[8,0.5,0.2],[16,1,0.8],14,60)],
  alert:{cpu:{allocatable:48,largest:20,booked:7.8,source:'prometheus'},memory:{allocatable:117*gi,largest:47*gi,booked:36*gi,source:'prometheus'}},
  kinds:[
   {id:'projects',label:'Project (Production)',source:'Portal settings',cpu:0.375,memory:1.516*gi,storage:4*gi,databaseInstances:1,headroom:{cpu:1.5,memory:8*gi},limit:null,parts:{odoo:{cpu:0.25,memory:0.5*gi},database:{cpu:0.1,memory:gi},gateway:{cpu:0.025,memory:16*1024**2}},disk:{database:2*gi,backup:2*gi},},
   {id:'staging',label:'Staging copy',source:'Portal settings',cpu:0.125,memory:0.766*gi,storage:4*gi,databaseInstances:1,headroom:{cpu:1.1,memory:8*gi},limit:null,perProject:2,disk:{database:2*gi,backup:2*gi}},
   {id:'saas',label:'SaaS client',source:'Portal settings · smallest package storage',cpu:0.375,memory:1.516*gi,storage:4*gi,databaseInstances:1,headroom:{cpu:1.5,memory:8*gi},limit:null,parts:{odoo:{cpu:0.25,memory:0.5*gi},database:{cpu:0.1,memory:gi},gateway:{cpu:0.025,memory:16*1024**2}},disk:{database:2*gi,backup:2*gi},},
   {id:'demos',label:'Demo client',source:'Newest running demo (example-demo)',cpu:0.2,memory:1.5*gi,storage:3*gi,databaseInstances:1,headroom:null,limit:null},
   {id:'development',label:'Development instance',source:'Portal settings · database on scratch space',cpu:0.125,memory:0.484*gi,storage:null,databaseInstances:0,headroom:null,limit:{max:10,current:2}},
   {id:'builds',label:'Build or check',source:'Build job definition · scratch disk on the worker',cpu:0.15,memory:0.3125*gi,storage:null,databaseInstances:0,headroom:null,limit:null}],
  clients:[{id:'example-large',label:'Example Large Co',kind:'projects',cpu:1.6,memory:3.02*gi,storage:22*gi,databaseInstances:1},
   {id:'example-shop',label:'Example Shop',kind:'saas',cpu:0.375,memory:1.516*gi,storage:4*gi,databaseInstances:1}],
  sizes:[{id:'small',label:'Small',cpu:0.25,memory:0.5*gi},{id:'medium',label:'Medium',cpu:0.5,memory:gi},{id:'large',label:'Large',cpu:1,memory:2*gi}],
  areas:[area('projects','Projects (Production)',6,[1.65,0.31],[9.1,5.4]),area('staging','Projects (Staging)',5,[0.62,0.12],[3.8,2.6]),
   area('saas','SaaS clients',4,[1.1,0.22],[6.1,3.9]),area('demos','Demo clients',3,[0.6,0.18],[4.5,2.8]),
   area('builds','Builds and jobs',0,[0,0],[0,0]),area('platform','Platform and system',0,[3.33,2.47],[11.5,17.7])]};
}
