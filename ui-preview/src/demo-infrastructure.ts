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
 events:[{name:'example-warning',namespace:'example-projects',object:'Pod/example-odoo',reason:'ExampleSchedulingWarning',count:2,timestamp:now}]};}
