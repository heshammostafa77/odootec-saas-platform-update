import { productionResources, productionPostgresParameters } from '../chart/app/staging-capacity.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {assertStorageSettings,databaseInstances,chooseCsiPlacement,choosePlacement,stagingDisks,growableFree,withGrowableStorage,csiDemands,podRequest,quantity,stagingAdmission,storageMode,operatorReady,stagingResources} from '../chart/app/staging-capacity.mjs';
import {provisionProject} from '../chart/app/project-workload.mjs';
import {githubRoutes} from '../chart/app/github.mjs';
import {saasProvisioningOverrides,saasSizingDefaults,saasWorkloadResources,demoSaasSizing} from '../chart/app/saas-sizing.mjs';
function fixture(){
 const node={metadata:{name:'worker'},spec:{},status:{allocatable:{memory:'16Gi',cpu:'8'},conditions:[{type:'Ready',status:'True'}]}};
 const volume=name=>({metadata:{name},status:{phase:'Available'},spec:{local:{path:'/data/'+name},storageClassName:'local',accessModes:['ReadWriteOnce'],capacity:{storage:'10Gi'},nodeAffinity:{required:{nodeSelectorTerms:[{matchExpressions:[{key:'kubernetes.io/hostname',operator:'In',values:['worker']}]}]}}}});
 return {nodes:[node],pods:[],volumes:[volume('db'),volume('backup')],claims:[],disk:[{metric:{nodename:'worker'},value:[0,quantity('100Gi')]}],memory:[{metric:{nodename:'worker'},value:[0,quantity('12Gi')]}],sourceBytes:quantity('100Mi'),settings:{storageSize:'10Gi',buildBackupSize:'10Gi',databaseInstances:1,storageClass:'local'}};
}
test('admission chooses a node with distinct database/backup volumes and headroom',()=>{
 assert.deepEqual(choosePlacement(fixture()),{node:'worker',backupVolume:'db'});
});
test('admission refuses low disk, missing measurements, memory pressure and unavailable slots',()=>{
 const f=fixture();f.disk[0].value[1]=quantity('30Gi');assert.throws(()=>choosePlacement(f),/disk capacity/);
 const g=fixture();g.memory=[];assert.throws(()=>choosePlacement(g),/monitoring/);
 const h=fixture();h.memory[0].value[1]=quantity('7Gi');assert.throws(()=>choosePlacement(h),/memory or CPU/);
 const i=fixture();i.volumes[0].spec.claimRef={name:'reserved'};assert.throws(()=>choosePlacement(i),/No eligible/);
 const j=fixture();j.nodes[0].spec.taints=[{effect:'NoSchedule'}];assert.throws(()=>choosePlacement(j),/No eligible/);
});
test('capacity checks pending claim reservations and source copy expansion',()=>{
 const f=fixture();f.claims=[{spec:{volumeName:'backup'}}];assert.throws(()=>choosePlacement(f),/No eligible/);
 const g=fixture();g.sourceBytes=quantity('2Gi');assert.throws(()=>choosePlacement(g),/too large/);
});
test('resource reservation handles restartable init sidecars, sequential init and overhead',()=>{
 assert.equal(podRequest({spec:{containers:[{resources:{requests:{memory:'100Mi'}}}],initContainers:[{restartPolicy:'Always',resources:{requests:{memory:'20Mi'}}},{resources:{requests:{memory:'200Mi'}}}],overhead:{memory:'10Mi'}}},'memory'),quantity('230Mi'));
});
test('operator availability and observed generation gate database operations',async()=>{
 await assert.rejects(operatorReady(async()=>({status:200,data:{metadata:{generation:2},status:{observedGeneration:1,availableReplicas:1}}}),{}),/Database service/);
});
test('the per-project staging limit rejects before touching infrastructure; there is no platform count cap',async()=>{
 const config={provisioning:{namespace:'test',databaseInstances:1,stagingCapacity:{enabled:true,maxPerProject:2,maxTotal:2}}};
 const admit=stagingAdmission(()=>{throw Error('unexpected call');},config);
 await assert.rejects(admit({project:'p',stages:[{},{}],projects:[]}),/project has reached its limit of 2/);
 await assert.rejects(admit({project:'p',stages:[{}],limit:1,projects:[]}),/project has reached its limit of 1/);
 // Many Staging environments elsewhere no longer stop admission by count; it goes on to the live capacity checks.
 const many=JSON.stringify(Array.from({length:20},(_,i)=>({name:'s'+i})));
 await assert.rejects(admit({project:'p',stages:[],limit:5,projects:[{record:{data:{stagingEnvironments:many}}}]}),/unexpected call/);
});
test('full admission requires current metrics and never mutates infrastructure',async()=>{
 const f=fixture();let stale=false;
 const k=async(path,body)=>{
  assert.equal(body,undefined);
  if(path.endsWith('/cnpg-controller-manager'))return{status:200,data:{metadata:{generation:1},status:{observedGeneration:1,availableReplicas:1}}};
  const items=path.endsWith('/nodes')?f.nodes:path.endsWith('/pods')?f.pods:path.endsWith('/persistentvolumes')?f.volumes:path.endsWith('/persistentvolumeclaims')?[]:path.endsWith('/clusters')?[{metadata:{name:'p-db'},status:{conditions:[{type:'Ready',status:'True'}]}}]:[];
  return{status:200,data:{items}};
 };
 const metrics=async url=>{
  const q=url.searchParams.get('query');assert.match(q,/timestamp/);
  const result=stale?[]:q.includes('filesystem')?f.disk:q.includes('MemAvailable')?f.memory:[{value:[0,f.sourceBytes]}];
  return{ok:true,json:async()=>({status:'success',data:{resultType:'vector',result}})};
 };
 const admit=stagingAdmission(k,{prometheusUrl:'http://metrics',provisioning:{...f.settings,namespace:'test',stagingCapacity:{enabled:true}}},metrics);
 assert.equal((await admit({project:'p',stages:[],projects:[]})).node,'worker');
 stale=true;await assert.rejects(admit({project:'p',stages:[],projects:[]}),/monitoring.*unavailable/);
});
test('new staging resources and placement preserve production templates',async()=>{
 for(const source of [undefined,'production']){
  const objects=[];
  await provisionProject(async(path,o)=>{
   if(path.endsWith('/deployments/production-odoo'))return{status:200,data:{spec:{template:{spec:{
    containers:[{name:'odoo',image:'image',args:['--addons-path=/mnt/extra-addons']}],
    volumes:[{name:'module',configMap:{name:'project-shared-state-v2'}}]
   }}}}};
   objects.push(o);return{status:201};
  },{owner:'admin',provisioning:{odooImage:'image',databaseInstances:1,buildsEnabled:true,stagingCapacity:{enabled:true}}},{project:'sample',workloadNamespace:'test',workloadDeployment:'sample-odoo',record:{data:{}}},'test',source,source?{node:'worker',backupVolume:'backup'}:undefined);
  const pod=objects.find(o=>o.kind==='Deployment').spec.template.spec,db=objects.find(o=>o.kind==='Cluster');
  assert.deepEqual(pod.containers[0].resources,source?stagingResources.odoo:undefined);
  assert.deepEqual(db.spec.resources,source?stagingResources.database:undefined);
  assert.equal(pod.nodeSelector?.['kubernetes.io/hostname'],source?'worker':undefined);
  assert.equal(objects.find(o=>o.kind==='PersistentVolumeClaim').spec.volumeName,source?'backup':undefined);
 }
});
test('staging deletion refuses unauthorized requests, production and missing typed confirmation',async()=>{
 const config={enabled:true,owner:'admin',allowedUsers:['admin'],installationId:'1',origin:'https://portal.test',provisioning:{namespace:'test',buildsEnabled:false}};
 const credentials={clientId:'id',clientSecret:'test',appId:'1',privateKey:'test',webhookSecret:'test',sessionKey:'test'};
 const writes=[];
 const k=async(path,body)=>{
  if(body)writes.push(body);
  if(path.includes('build-record'))return{status:200,data:{items:[]}};
  return{status:200,data:{items:[{metadata:{name:'project-sample',resourceVersion:'1'},data:{name:'sample',branch:'main',stagingEnvironments:'[{"name":"sample-stg-123","branch":"STG","configured":true}]'}}]}};
 };
 const handler=githubRoutes({config,credentials,kubernetes:k,projectSubscriptions:{}});
 const value=Buffer.from(JSON.stringify({login:'admin',exp:Date.now()+60000})).toString('base64url');
 const cookie='__Host-hmlab_session='+value+'.'+createHmac('sha256','test').update('portal-session-v2:'+value).digest('base64url');
 async function call(branch,headers){let result;await handler({url:'/api/staging-environment?project=sample&branch='+branch,method:'DELETE',headers},{},(status,body)=>{result={status,body};});return result;}
 assert.equal((await call('STG',{})).status,403);
 const headers={cookie,origin:config.origin,'x-hmlab-project':'1'};
 assert.equal((await call('main',headers)).status,400);
 assert.equal((await call('STG',headers)).status,400);
 assert.deepEqual(writes,[]);
});

test('new Production admission checks real headroom without requiring an existing source database',async()=>{
 const f=fixture();let low=false;
 const k=async path=>{
  if(path.endsWith('/cnpg-controller-manager'))return{status:200,data:{metadata:{generation:1},status:{observedGeneration:1,availableReplicas:1}}};
  return{status:200,data:{items:path.endsWith('/nodes')?f.nodes:path.endsWith('/pods')?f.pods:path.endsWith('/persistentvolumes')?f.volumes:[]}};
 };
 const metric=async url=>{
  const q=url.searchParams.get('query');assert.equal(q.includes('cnpg_pg_database_size'),false);
  return{ok:true,json:async()=>({status:'success',data:{resultType:'vector',result:q.includes('filesystem')?(low?[]:f.disk):f.memory}})};
 };
 const admit=stagingAdmission(k,{prometheusUrl:'http://metrics',provisioning:{...f.settings,namespace:'test',stagingCapacity:{enabled:true},projectCapacity:{enabled:true}}},metric);
 assert.equal((await admit({project:'new-project',production:true,projects:[]})).node,'worker');
 low=true;await assert.rejects(admit({project:'new-project',production:true,projects:[]}),/monitoring/);
});
test('new Production templates can have bounded resources and placement without changing existing workloads',async()=>{
 const objects=[];await provisionProject(async(p,o)=>{objects.push(o);return {status:201};},{owner:'admin',provisioning:{odooImage:'image',databaseInstances:1,buildsEnabled:true,projectCapacity:{enabled:true}}},
  {project:'new',workloadNamespace:'test',workloadDeployment:'new-odoo',record:{data:{}}},'synthetic',undefined,{node:'worker',backupVolume:'backup'});
 const pod=objects.find(o=>o.kind==='Deployment').spec.template.spec;
 assert.deepEqual(pod.containers[0].resources,stagingResources.odoo);assert.equal(pod.nodeSelector['kubernetes.io/hostname'],'worker');
 const db=objects.find(o=>o.kind==='Cluster');
 assert.deepEqual(db.spec.resources,productionResources.database);
 assert.deepEqual(db.spec.postgresql.parameters,productionPostgresParameters);
});


test('Production CPU admission counts the larger PostgreSQL request and preserves Staging budget',()=>{
 const f=fixture();
 // Only 1.25 CPUs free: adequate for old Staging .6 + .5 reserve,
 // insufficient for Production 1 + .5 reserve.
 f.nodes[0].status.allocatable.cpu='1250m';f.pods=[];
 assert.equal(choosePlacement(f).node,'worker');
 assert.throws(()=>choosePlacement({...f,production:true}),/CPU/);
});

test('new SaaS reservations use their own volume requests and compute limits',async()=>{
 const objects=[];
 const sizing={databaseGiB:2,backupGiB:2,odooCpuMillis:1250,odooMemoryMiB:1536,
   postgresCpuMillis:1500,postgresMemoryMiB:2048};
 await provisionProject(async(_,object)=>{objects.push(object);return{status:201};},
   {owner:'admin',provisioning:{odooImage:'image',storageSize:'10Gi',buildBackupSize:'10Gi',databaseInstances:1,buildsEnabled:true}},
   {project:'saas-test',workloadNamespace:'test',record:{data:{saasSizing:JSON.stringify(sizing)}}},'fixture');
 const deploy=objects.find(o=>o.kind==='Deployment');
 const db=objects.find(o=>o.kind==='Cluster');
 assert.deepEqual(deploy.spec.template.spec.containers[0].resources,
   {requests:{cpu:'250m',memory:'512Mi'},limits:{cpu:'1250m',memory:'1536Mi'}});
 assert.deepEqual(db.spec.resources,{requests:{cpu:'500m',memory:'1Gi'},limits:{cpu:'1500m',memory:'2048Mi'}});
 assert.equal(db.spec.storage.size,'2Gi');
 assert.equal(objects.find(o=>o.kind==='PersistentVolumeClaim').spec.resources.requests.storage,'2Gi');
});

test('demo sizing allows 1 GiB volumes, caps PostgreSQL and keeps WAL below a small volume',async()=>{
 const sizing=demoSaasSizing({databaseGiB:1,backupGiB:1,postgresCpuMillis:1000});
 assert.deepEqual(sizing,{...saasSizingDefaults,databaseGiB:1,backupGiB:1,postgresCpuMillis:1000});
 assert.equal(demoSaasSizing(undefined),null);
 assert.equal(demoSaasSizing({databaseGiB:0}),null);
 assert.equal(demoSaasSizing({postgresCpuMillis:250}),null);
 assert.equal(demoSaasSizing({diskGiB:1}),null);
 const objects=[];
 await provisionProject(async(_,object)=>{objects.push(object);return{status:201};},
   {owner:'admin',provisioning:{odooImage:'image',storageSize:'2Gi',buildBackupSize:'2Gi',databaseInstances:1,buildsEnabled:true}},
   {project:'saas-demo',workloadNamespace:'test',record:{data:{saasSizing:JSON.stringify(sizing)}}},'fixture');
 const db=objects.find(o=>o.kind==='Cluster');
 assert.equal(db.spec.storage.size,'1Gi');
 assert.deepEqual(db.spec.resources.limits,{cpu:'1000m',memory:'1024Mi'});
 assert.equal(db.spec.postgresql.parameters.max_wal_size,'256MB');
 assert.equal(objects.find(o=>o.kind==='PersistentVolumeClaim').spec.resources.requests.storage,'1Gi');
 // Regular 2 GiB SaaS volumes keep the PostgreSQL default WAL size.
 const regular=[];
 await provisionProject(async(_,object)=>{regular.push(object);return{status:201};},
   {owner:'admin',provisioning:{odooImage:'image',storageSize:'2Gi',buildBackupSize:'2Gi',databaseInstances:1,buildsEnabled:true}},
   {project:'saas-test',workloadNamespace:'test',record:{data:{saasSizing:JSON.stringify(saasSizingDefaults)}}},'fixture');
 assert.equal(regular.find(o=>o.kind==='Cluster').spec.postgresql.parameters.max_wal_size,undefined);
});

test('default SaaS limits match Git production projects and larger reservations use the larger volume pool',()=>{
 const {odoo,database}=saasWorkloadResources(saasSizingDefaults);
 for(const [saas,regular] of [[odoo,productionResources.odoo],[database,productionResources.database]]) {
  assert.deepEqual(saas.requests,regular.requests);
  assert.equal(quantity(saas.limits.memory),quantity(regular.limits.memory));
  assert.equal(quantity(saas.limits.cpu),quantity(regular.limits.cpu));
 }
 assert.equal(quantity(odoo.limits.cpu),1);
 assert.equal(quantity(database.limits.cpu),2);
 const settings={legacyProjectStorageClass:'legacy'};
 assert.deepEqual(saasProvisioningOverrides(saasSizingDefaults,settings),{storageSize:'2Gi',buildBackupSize:'2Gi'});
 assert.deepEqual(saasProvisioningOverrides({...saasSizingDefaults,backupGiB:10},settings),
  {storageSize:'2Gi',buildBackupSize:'10Gi',storageClass:'legacy'});
});
test('storage mode defaults to local and rejects unknown modes',()=>{
 assert.equal(storageMode({}),'local');
 assert.equal(storageMode({storage:{mode:'csi'}}),'csi');
 assert.throws(()=>storageMode({storage:{mode:'nfs'}}),/Unknown storage mode/);
 assert.doesNotThrow(()=>assertStorageSettings({checkLocalCapacity:true,localVolumeRecycling:{enabled:true},legacyProjectStorageClass:'old'}));
});
test('csi storage refuses node-local settings and needs a storage class',()=>{
 const csi={storage:{mode:'csi'},storageClass:'do-block-storage'};
 assert.doesNotThrow(()=>assertStorageSettings(csi));
 assert.throws(()=>assertStorageSettings({...csi,checkLocalCapacity:true}),/checkLocalCapacity/);
 assert.throws(()=>assertStorageSettings({...csi,localVolumeRecycling:{enabled:true}}),/localVolumeRecycling/);
 assert.throws(()=>assertStorageSettings({...csi,legacyProjectStorageClass:'hmlab-project-local'}),/legacyProjectStorageClass/);
 assert.throws(()=>assertStorageSettings({storage:{mode:'csi'}}),/needs github.provisioning.storageClass/);
 assert.throws(()=>githubRoutes({config:{provisioning:{...csi,checkLocalCapacity:true}},credentials:{}}),/node-local storage settings/);
});
const driver='dobs.csi.digitalocean.com';
function csiWorker(name,{memory='8Gi',cpu='4',slots=15,ready=true,taint=false}={}){
 return {node:{metadata:{name},spec:taint?{taints:[{key:'x',effect:'NoSchedule'}]}:{},status:{allocatable:{cpu,memory,pods:'110'},conditions:[{type:'Ready',status:ready?'True':'False'}]}},
   csiNode:{metadata:{name},spec:{drivers:[{name:driver,allocatable:{count:slots}}]}}};
}
const pod=(node,cpu,memory,phase='Running')=>({metadata:{name:node+cpu+memory},spec:{nodeName:node,containers:[{resources:{requests:{cpu,memory}}}]},status:{phase}});
const attachment=node=>({spec:{nodeName:node,attacher:driver}});
function csiCluster(workers){return {nodes:workers.map(w=>w.node),csiNodes:workers.map(w=>w.csiNode),pods:[],attachments:[],driver};}
test('csi placement reserves memory, CPU, attach slots and distinct workers for database instances',()=>{
 const c=csiCluster([csiWorker('w1'),csiWorker('w2'),csiWorker('w3')]);
 const production=chooseCsiPlacement({...c,demands:csiDemands({databaseInstances:2},true)});
 const db=production.filter(p=>p.id.startsWith('database-')).map(p=>p.node);
 assert.equal(db.length,2);assert.notEqual(db[0],db[1]);
 assert.deepEqual(production.map(p=>p.id).sort(),['build-backups','database-1','database-2','odoo']);
 assert.equal(csiDemands({databaseInstances:2},false).filter(d=>d.id.startsWith('database-')).length,1);
 // Two workers: the second database instance has nowhere distinct to go once one worker is full.
 const full=csiCluster([csiWorker('w1'),csiWorker('w2',{memory:'1Gi'})]);
 assert.throws(()=>chooseCsiPlacement({...full,demands:csiDemands({databaseInstances:2},true)}),/each database instance on its own worker/);
});
test('csi placement counts existing requests, attachments, reserves, taints and unscheduled pods',()=>{
 const c=csiCluster([csiWorker('w1',{memory:'2Gi'})]);
 const staging=csiDemands({},false);
 assert.ok(chooseCsiPlacement({...c,demands:staging}));
 assert.throws(()=>chooseCsiPlacement({...c,pods:[pod('w1','100m','1Gi')],demands:staging}),/enough free memory/);
 assert.ok(chooseCsiPlacement({...c,pods:[pod('w1','100m','1Gi','Succeeded')],demands:staging}));
 assert.throws(()=>chooseCsiPlacement({...c,demands:staging,reserve:{memory:'1536Mi'}}),/enough free memory/);
 assert.throws(()=>chooseCsiPlacement({...c,attachments:Array.from({length:14},()=>attachment('w1')),demands:staging}),/volume slots/);
 assert.throws(()=>chooseCsiPlacement({...c,pods:[{metadata:{name:'p'},spec:{containers:[]},status:{phase:'Pending'}}],demands:staging}),/waiting for a worker/);
 assert.throws(()=>chooseCsiPlacement({...csiCluster([csiWorker('w1',{taint:true}),csiWorker('w2',{ready:false})]),demands:staging}),/No ready worker/);
 assert.throws(()=>chooseCsiPlacement({...c,driver:'other.csi',demands:staging}),/No ready worker reports other.csi/);
});
test('csi admission keeps Staging limits and readiness, checks worker capacity and reads no local volumes or metrics',async()=>{
 const paths=[];
 const ready={type:'Ready',status:'True'};
 let stagingReady=true,memory='8Gi';
 const k=async(path,body)=>{
  assert.equal(body,undefined);paths.push(path);
  const items=x=>({status:200,data:{items:x}});
  if(path.endsWith('/cnpg-controller-manager'))return{status:200,data:{metadata:{generation:1},status:{observedGeneration:1,availableReplicas:1}}};
  if(path.endsWith('/clusters'))return items([{metadata:{name:'p-db'},status:{conditions:[ready]}},{metadata:{name:'a-db'},status:{conditions:stagingReady?[ready]:[]}}]);
  if(path.endsWith('/deployments'))return items([{metadata:{name:'a-odoo',generation:1},status:{availableReplicas:1,observedGeneration:1}}]);
  const workers=['w1','w2'].map(n=>csiWorker(n,{memory}));
  if(path==='/api/v1/nodes')return items(workers.map(w=>w.node));
  if(path==='/api/v1/pods')return items([]);
  if(path.endsWith('/storageclasses'))return items([{metadata:{name:'do-block-storage'},provisioner:driver}]);
  if(path.endsWith('/csinodes'))return items(workers.map(w=>w.csiNode));
  if(path.endsWith('/volumeattachments'))return items([]);
  throw Error('csi admission must not read '+path);
 };
 const metrics=()=>{throw Error('csi admission must not query metrics');};
 const config={provisioning:{namespace:'test',storage:{mode:'csi'},storageClass:'do-block-storage',databaseInstances:2,
   stagingCapacity:{enabled:true,maxPerProject:2,maxTotal:3},projectCapacity:{enabled:true}}};
 const admit=stagingAdmission(k,config,metrics);
 const projects=[{record:{data:{stagingEnvironments:'[{"name":"a"}]'}}}];
 assert.equal(await admit({project:'p',stages:[],projects}),null);
 assert.equal(await admit({project:'q',production:true,projects}),null);
 assert.ok(!paths.some(path=>/persistentvolume/.test(path)));
 memory='1Gi';
 await assert.rejects(admit({project:'q',production:true,projects}),/enough free memory/);
 memory='8Gi';
 await assert.rejects(admit({project:'p',stages:[{},{}],projects}),/project has reached/);
 stagingReady=false;
 await assert.rejects(admit({project:'p',stages:[],projects}),/Another Staging database/);
 const missing=stagingAdmission(async path=>path.endsWith('/storageclasses')?{status:200,data:{items:[]}}:k(path),config,metrics);
 stagingReady=true;
 await assert.rejects(missing({project:'p',stages:[],projects}),/Storage class do-block-storage is missing/);
});
test('HA Production databases replicate synchronously; Staging copies stay single-instance',async()=>{
 for(const [source,instances,expected] of [[undefined,2,2],['production',2,1],[undefined,1,1]]){
  const objects=[];
  await provisionProject(async(path,o)=>{
   if(path.endsWith('/deployments/production-odoo'))return{status:200,data:{spec:{template:{spec:{
    containers:[{name:'odoo',image:'image',args:['--addons-path=/mnt/extra-addons']}],
    volumes:[{name:'module',configMap:{name:'project-shared-state-v2'}}]
   }}}}};
   objects.push(o);return{status:201};
  },{owner:'admin',provisioning:{odooImage:'image',databaseInstances:instances,buildsEnabled:true,stagingCapacity:{enabled:true},projectCapacity:{enabled:true}}},
   {project:'sample',workloadNamespace:'test',workloadDeployment:'sample-odoo',record:{data:{}}},'test',source);
  const db=objects.find(o=>o.kind==='Cluster').spec;
  assert.equal(db.instances,expected);
  assert.deepEqual(db.postgresql?.synchronous,expected>1?{method:'any',number:1,dataDurability:'preferred'}:undefined);
  assert.equal(db.affinity.podAntiAffinityType,'required');
  if(!source)assert.equal(db.postgresql.parameters.shared_buffers,'512MB');
 }
 assert.equal(databaseInstances({databaseInstances:3,stagingCapacity:{databaseInstances:2}},false),2);
 assert.throws(()=>databaseInstances({databaseInstances:0},true),/positive whole number/);
});
test('object-stored build snapshots need no build-backup volume slot',()=>{
 assert.ok(csiDemands({},false).some(d=>d.id==='build-backups'));
 assert.ok(!csiDemands({buildBackups:{target:'objectStore'}},false).some(d=>d.id==='build-backups'));
});
test('csi installs refuse the legacy HMLAB pilot settings',()=>{
 const provisioning={storage:{mode:'csi'},storageClass:'do-block-storage'};
 for(const legacy of [{workloadNamespace:'odoo'},{workloadDeployment:'odoo'},{addonPilot:{workloadNamespace:'odoo'}}])
  assert.throws(()=>githubRoutes({config:{provisioning,...legacy},credentials:{}}),/legacy HMLAB pilot settings/);
});

// HMLAB growable storage: placement by free hmlab-lvm space per worker; no pool volumes needed.
const capacity=(node,size,cls='hmlab-lvm')=>({storageClassName:cls,capacity:size,nodeTopology:{matchLabels:{'kubernetes.io/hostname':node,'openebs.io/nodename':node}}});
function growable(){
 const f=fixture();f.volumes=[];f.settings={...f.settings,storageSize:'2Gi',buildBackupSize:'2Gi',growableStorageClass:'hmlab-lvm',growableNewEnvironments:true};
 f.capacities=[capacity('worker','100Gi')];return f;
}
test('growable environments are placed by free class space and need no pool volume',()=>{
 assert.deepEqual(choosePlacement(growable()),{node:'worker'});
 const tight=growable();tight.capacities=[capacity('worker','3Gi')];
 assert.throws(()=>choosePlacement(tight),/No worker has enough free hmlab-lvm storage for another Staging database and rollback volume/);
 const other=growable();other.capacities=[capacity('worker','100Gi','other-class'),capacity('elsewhere','100Gi')];
 assert.throws(()=>choosePlacement(other),/enough free hmlab-lvm/,'only this class on this worker counts');
 // The database and rollback volume no longer count against the worker root disk.
 const disk=growable();disk.settings={...disk.settings,storageSize:'40Gi'};disk.capacities=[capacity('worker','100Gi')];disk.disk[0].value[1]=quantity('30Gi');disk.sourceBytes=quantity('1Mi');
 assert.deepEqual(choosePlacement(disk),{node:'worker'});
 // Without the switch the pool rules still apply.
 const off=growable();off.settings={...off.settings,growableNewEnvironments:false};
 assert.throws(()=>choosePlacement(off),/No eligible local volumes/);
 assert.equal(growableFree([capacity('worker','5Gi'),capacity('worker','7Gi')],'hmlab-lvm','worker'),quantity('7Gi'));
 assert.equal(growableFree([],'hmlab-lvm','worker'),null);
 assert.equal(withGrowableStorage({storageClass:'pool',growableStorageClass:'hmlab-lvm'}).storageClass,'pool','off unless growableNewEnvironments');
});
test('growable provisioning creates the database and rollback claim on the class without a pool binding',async()=>{
 for(const growableNewEnvironments of [true,false]){
  const objects=[];
  await provisionProject(async (_path,object)=>{objects.push(object);return {status:201};},
   {owner:'admin',provisioning:{odooImage:'odoo:20',databaseInstances:1,buildsEnabled:true,storageClass:'pool',storageSize:'2Gi',buildBackupSize:'2Gi',
     growableStorageClass:'hmlab-lvm',growableNewEnvironments,stagingCapacity:{storageClass:'staging-pool'}}},
   {project:'sample',stateName:'project-sample',workloadNamespace:'test',workloadDeployment:'sample-odoo',record:{data:{odooRelease:'20-community'}}},'key',undefined,{node:'k8s-w01'});
  const cluster=objects.find(o=>o.kind==='Cluster'),claim=objects.find(o=>o.kind==='PersistentVolumeClaim');
  const want=growableNewEnvironments?'hmlab-lvm':'pool';
  assert.equal(cluster.spec.storage.storageClass,want);assert.equal(claim.spec.storageClassName,want);
  assert.equal(claim.spec.volumeName,undefined,'no pool volume is pre-bound');
  assert.deepEqual(cluster.spec.affinity.nodeSelector,{'kubernetes.io/hostname':'k8s-w01'});
  assert.equal(claim.metadata.annotations?.['volume.kubernetes.io/selected-node'],growableNewEnvironments?'k8s-w01':undefined,'the rollback volume is created on the database worker');
  assert.deepEqual(claim.metadata.labels,cluster.metadata.labels,'labels are kept');assert.equal(claim.metadata.name,'sample-build-backups');
 }
});

test('2 GiB Production databases keep the 512 MB WAL cap with growable storage and no legacy class',async()=>{
 for(const [extra,want] of [[{growableStorageClass:'hmlab-lvm',growableNewEnvironments:true},'512MB'],[{legacyProjectStorageClass:'old'},'512MB'],[{},undefined]]){
  const objects=[];
  await provisionProject(async (_path,object)=>{objects.push(object);return {status:201};},
   {owner:'admin',provisioning:{odooImage:'odoo:20',databaseInstances:1,storageClass:'pool',storageSize:'2Gi',projectCapacity:{enabled:true},...extra}},
   {project:'sample',stateName:'project-sample',workloadNamespace:'test',workloadDeployment:'sample-odoo',record:{data:{odooRelease:'20-community'}}},'key',undefined,{node:'k8s-w01'});
  assert.equal(objects.find(o=>o.kind==='Cluster').spec.postgresql?.parameters?.max_wal_size,want,JSON.stringify(extra));
 }
});
test('a paused or idle-stopped Staging does not block new environments; a starting one still does',async()=>{
 const f=fixture();
 const stage=name=>({metadata:{name:'other-project',uid:'u'},data:{name:'other-project',stagingEnvironments:JSON.stringify([{name}])}});
 const cluster=name=>({metadata:{name:name+'-db'},status:{conditions:[{type:'Ready',status:'True'}]}});
 const deployment=(name,annotations,replicas=0)=>({metadata:{name:name+'-odoo',generation:2,annotations},spec:{replicas},status:{observedGeneration:2}});
 let deployments=[];
 const k=async path=>{
  if(path.endsWith('/cnpg-controller-manager'))return{status:200,data:{metadata:{generation:1},status:{observedGeneration:1,availableReplicas:1}}};
  const items=path.endsWith('/nodes')?f.nodes:path.endsWith('/pods')?f.pods:path.endsWith('/persistentvolumes')?f.volumes:
   path.endsWith('/clusters')?[cluster('paused-stg')]:path.endsWith('/deployments')?deployments:[];
  return{status:200,data:{items}};
 };
 const metric=async url=>({ok:true,json:async()=>({status:'success',data:{resultType:'vector',result:url.searchParams.get('query').includes('filesystem')?f.disk:f.memory}})});
 const admit=stagingAdmission(k,{prometheusUrl:'http://metrics',provisioning:{...f.settings,namespace:'test',stagingCapacity:{enabled:true},projectCapacity:{enabled:true}}},metric);
 const projects=[{record:stage('paused-stg')}];
 for(const annotations of [{'hmlab.io/subscription-paused':'true'},{'hmlab.io/staging-idle-stopped':'2026-11-29T00:00:00Z'}]) {
  deployments=[deployment('paused-stg',annotations)];
  assert.equal((await admit({project:'new-project',production:true,projects})).node,'worker');
 }
 deployments=[deployment('paused-stg',{},1)];
 await assert.rejects(admit({project:'new-project',production:true,projects}),/still starting or needs recovery/);
 deployments=[deployment('paused-stg',{})];
 await assert.rejects(admit({project:'new-project',production:true,projects}),/still starting or needs recovery/);
});
test('cpuRequests lowers only the booked CPU per environment type and is validated', async () => {
 const {resourceProfile,productionResources,stagingResources}=await import('../chart/app/staging-capacity.mjs');
 const {saasWorkloadResources,saasSizingDefaults}=await import('../chart/app/saas-sizing.mjs');
 assert.equal(resourceProfile({},true),productionResources);
 assert.equal(resourceProfile(undefined,false),stagingResources);
 const settings={cpuRequests:{production:{odoo:'100m',database:'150m'},staging:{odoo:'50m',database:'50m'}}};
 const prod=resourceProfile(settings,true),stage=resourceProfile(settings,false);
 assert.deepEqual([prod.odoo.requests.cpu,prod.database.requests.cpu,stage.odoo.requests.cpu,stage.database.requests.cpu],['100m','150m','50m','50m']);
 assert.deepEqual(prod.database.limits,productionResources.database.limits);
 assert.deepEqual(prod.odoo.requests.memory,productionResources.odoo.requests.memory);
 assert.equal(productionResources.database.requests.cpu,'500m');
 const saas=saasWorkloadResources(saasSizingDefaults,settings);
 assert.equal(saas.database.requests.cpu,'150m');assert.equal(saas.database.limits.cpu,'2000m');
 assert.equal(saasWorkloadResources(saasSizingDefaults).database.requests.cpu,'500m');
 for(const bad of ['0m','1.5','100','abc','3000m'])
  assert.throws(()=>resourceProfile({cpuRequests:{production:{database:bad}}},true),/millicore/);
});
test('a Staging copy of a large Production gets larger disks; small databases keep the configured sizes',()=>{
 const settings={storageSize:'2Gi',buildBackupSize:'2Gi',buildTestDatabaseSize:'4Gi',growableStorageClass:'hmlab-lvm',growableNewEnvironments:true};
 assert.equal(stagingDisks(settings,quantity('500Mi')),null);
 assert.deepEqual(stagingDisks(settings,quantity('2Gi')),{storageSize:'7Gi',buildBackupSize:'7Gi'});
 assert.deepEqual(stagingDisks({...settings,storageSize:'20Gi'},quantity('2Gi')),{storageSize:'20Gi',buildBackupSize:'7Gi'});
 assert.equal(stagingDisks({...settings,growableNewEnvironments:false},quantity('2Gi')),null,'pool volumes keep the size check');
 assert.equal(stagingDisks(settings,quantity('90Gi')),null,'too large to size: refused as before');
});
test('admission sizes a large Staging copy, except for trials and subscriptions',async()=>{
 const f=growable();f.sourceBytes=quantity('2Gi');
 const k=async path=>{
  if(path.endsWith('/cnpg-controller-manager'))return{status:200,data:{metadata:{generation:1},status:{observedGeneration:1,availableReplicas:1}}};
  const items=path.endsWith('/nodes')?f.nodes:path.endsWith('/pods')?f.pods:path.endsWith('/csistoragecapacities')?f.capacities:
   path.endsWith('/clusters')?[{metadata:{name:'p-db'},status:{conditions:[{type:'Ready',status:'True'}]}}]:[];
  return{status:200,data:{items}};
 };
 const metrics=async url=>{const q=url.searchParams.get('query');
  return{ok:true,json:async()=>({status:'success',data:{resultType:'vector',result:q.includes('filesystem')?f.disk:q.includes('MemAvailable')?f.memory:[{value:[0,f.sourceBytes]}]}})};};
 const admit=stagingAdmission(k,{prometheusUrl:'http://metrics',provisioning:{...f.settings,namespace:'test',stagingCapacity:{enabled:true}}},metrics);
 const project=data=>[{project:'p',record:{data}}];
 assert.deepEqual(await admit({project:'p',stages:[],projects:project({})}),{node:'worker',storageSize:'7Gi',buildBackupSize:'7Gi'});
 await assert.rejects(admit({project:'p',stages:[],projects:project({trial:'true'})}),/too large/);
 f.capacities=[capacity('worker','10Gi')];
 await assert.rejects(admit({project:'p',stages:[],projects:project({})}),/enough free hmlab-lvm/);
});
test('provisioning uses the disk sizes in the Staging plan',async()=>{
 const objects=[];
 await provisionProject(async(path,o)=>{
  if(path.endsWith('/deployments/production-odoo'))return{status:200,data:{spec:{template:{spec:{containers:[{name:'odoo',image:'image',args:['--addons-path=/mnt/extra-addons']}],volumes:[{name:'module',configMap:{name:'m'}}]}}}}};
  objects.push(o);return{status:201};
 },{owner:'admin',provisioning:{odooImage:'image',databaseInstances:1,buildsEnabled:true,storageSize:'2Gi',buildBackupSize:'2Gi',stagingCapacity:{enabled:true}}},
  {project:'sample',workloadNamespace:'test',workloadDeployment:'sample-odoo',record:{data:{}}},'test','production',{node:'worker',storageSize:'7Gi',buildBackupSize:'8Gi'});
 assert.equal(objects.find(o=>o.kind==='Cluster').spec.storage.size,'7Gi');
 assert.equal(objects.find(o=>o.kind==='PersistentVolumeClaim').spec.resources.requests.storage,'8Gi');
});

test('Staging admission reads a shared SaaS client\'s server and accepts Staging copies on a shared Staging server',async()=>{
 const ready={type:'Ready',status:'True'};
 let serverReady=true,stagingServerReady=true;
 const k=async path=>{
  const items=x=>({status:200,data:{items:x}});
  if(path.endsWith('/cnpg-controller-manager'))return{status:200,data:{metadata:{generation:1},status:{observedGeneration:1,availableReplicas:1}}};
  if(path.endsWith('/clusters'))return items([{metadata:{name:'saas-db-1'},status:{conditions:serverReady?[ready]:[]}},
    {metadata:{name:'saas-staging-db-1'},status:{conditions:stagingServerReady?[ready]:[]}}]);
  if(path.endsWith('/deployments'))return items([{metadata:{name:'saas-a-stg-0123456789ab-odoo',generation:1},status:{availableReplicas:1,observedGeneration:1}}]);
  const workers=['w1','w2'].map(n=>csiWorker(n,{memory:'8Gi'}));
  if(path==='/api/v1/nodes')return items(workers.map(w=>w.node));
  if(path==='/api/v1/pods')return items([]);
  if(path.endsWith('/storageclasses'))return items([{metadata:{name:'do-block-storage'},provisioner:driver}]);
  if(path.endsWith('/csinodes'))return items(workers.map(w=>w.csiNode));
  if(path.endsWith('/volumeattachments'))return items([]);
  throw Error('unexpected '+path);
 };
 const config={provisioning:{namespace:'test',storage:{mode:'csi'},storageClass:'do-block-storage',databaseInstances:1,
   stagingCapacity:{enabled:true,maxPerProject:2},projectCapacity:{enabled:true}}};
 const admit=stagingAdmission(k,config,()=>{throw Error('no metrics');});
 // saas-a has a Staging copy on the shared Staging server and no <name>-db cluster of its own; saas-b is new.
 const projects=[{project:'saas-a',record:{data:{sharedDatabase:'saas-db-1',
   stagingEnvironments:JSON.stringify([{name:'saas-a-stg-0123456789ab',sharedDatabase:'saas-staging-db-1'}])}}},
   {project:'saas-b',record:{data:{sharedDatabase:'saas-db-1'}}}];
 assert.equal(await admit({project:'saas-b',stages:[],projects}),null);
 serverReady=false;
 await assert.rejects(admit({project:'saas-b',stages:[],projects}),/Production database is not ready/);
 serverReady=true;stagingServerReady=false;
 await assert.rejects(admit({project:'saas-b',stages:[],projects}),/Another Staging database/);
});
