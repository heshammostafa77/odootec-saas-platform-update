import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {githubRoutes} from '../chart/app/github.mjs';
import {managedProjectSlug} from '../chart/app/managed-saas.mjs';

// Store → subscription → Resources (managedSizing): volumes grow on growable storage only, never
// shrink, and a lower Odoo memory limit must still fit the subscription's Odoo Workers limits.
const MiB=1024*1024,id='0f4e1b2c-aaaa-bbbb-cccc-1234567890ab',name=managedProjectSlug(id),privateKey=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey;
const workerArgs=['odoo','--workers=2','--max-cron-threads=1','--limit-memory-soft='+576*MiB,'--limit-memory-hard='+960*MiB,
 '--limit-time-cpu=60','--limit-time-real=120','--limit-request=65536'];
function fixture({dbClass='hmlab-lvm',backupClass='hmlab-lvm',free='50Gi',args=workerArgs,digitalOcean=false,data={},backups}={}){
 const record={metadata:{name:'project-'+name,resourceVersion:'3'},data:{name,host:name+'.example.com',saasOrderId:id,saasPhase:'ready',
  provisioned:'true',saasSizing:JSON.stringify({databaseGiB:2,backupGiB:2,odooCpuMillis:1000,odooMemoryMiB:1024,postgresCpuMillis:2000,postgresMemoryMiB:1024}),...data}};
 const deployment={metadata:{name:name+'-odoo',generation:4,resourceVersion:'11',annotations:{}},spec:{template:{spec:{containers:[
  {name:'odoo',args,resources:{limits:{cpu:'1',memory:'1024Mi'},requests:{cpu:'250m',memory:'512Mi'}}}]}}}};
 const database={metadata:{generation:2,resourceVersion:'21'},spec:{storage:{size:'2Gi'},resources:{limits:{cpu:'2',memory:'1024Mi'}}}};
 const claim=(n,v,size)=>({metadata:{name:n},spec:{volumeName:v,resources:{requests:{storage:size}}},status:{phase:'Bound',capacity:{storage:size}}});
 const pv=(n,cls)=>({metadata:{name:n},spec:{storageClassName:cls,...(cls==='hmlab-lvm'?{csi:{driver:'local.csi.openebs.io'}}:cls==='do-block-storage'?{csi:{driver:'dobs.csi.digitalocean.com'}}:{local:{path:'/x'}}),
  nodeAffinity:{required:{nodeSelectorTerms:[{matchExpressions:[cls==='do-block-storage'?{key:'region',operator:'In',values:['fra1']}:{key:'openebs.io/nodename',operator:'In',values:['w1']}]}]}}}});
 const writes=[];
 const k=async(path,body,method=body?'POST':'GET')=>{
  if(body){writes.push({path,body,method});return {status:200,data:{...body,metadata:{resourceVersion:'99'}}};}
  if(path.endsWith('/project-'+name))return {status:200,data:structuredClone(record)};
  if(path.includes('/deployments/'))return {status:200,data:structuredClone(deployment)};
  // A client on a shared server has no cluster or rollback claim of its own.
  if(data.sharedDatabase&&(path.includes('/clusters/')||path.endsWith('-build-backups')))return {status:404};
  if(path.includes('/clusters/'))return {status:200,data:structuredClone(database)};
  if(path.includes('/persistentvolumeclaims?'))return {status:200,data:{items:[claim(name+'-db-1','pv-db','2Gi')]}};
  if(path.endsWith('/persistentvolumeclaims/'+name+'-build-backups'))return {status:200,data:claim(name+'-build-backups','pv-b','2Gi')};
  if(path.endsWith('/persistentvolumes/pv-db'))return {status:200,data:pv('pv-db',dbClass)};
  if(path.endsWith('/persistentvolumes/pv-b'))return {status:200,data:pv('pv-b',backupClass)};
  if(path.endsWith('/storageclasses'))return {status:200,data:{items:[{metadata:{name:'hmlab-lvm'},allowVolumeExpansion:true},{metadata:{name:'do-block-storage'},allowVolumeExpansion:true},{metadata:{name:'pool'}}]}};
  if(path.endsWith('/csistoragecapacities')&&digitalOcean)return {status:403};
  if(path.endsWith('/csistoragecapacities'))return {status:200,data:{items:[{storageClassName:'hmlab-lvm',capacity:free,nodeTopology:{matchLabels:{'kubernetes.io/hostname':'w1'}}}]}};
  if(path.includes('build-record')||path.includes('import-record')||path.includes('/jobs')||path.includes('/pods'))return {status:200,data:{items:[]}};
  return {status:404};
 };
 const config={enabled:true,owner:'owner',allowedUsers:['owner'],installationId:'1',origin:'https://portal.example.com',
  provisioning:{namespace:'test',buildsEnabled:false,growableStorageClass:'hmlab-lvm',...(backups&&{backups})}};
 const handler=githubRoutes({config,credentials:{clientId:'id',clientSecret:'s',appId:'1',privateKey,webhookSecret:'s',sessionKey:'k',projectKey:'s'},kubernetes:k,html:''});
 return {handler,writes};
}
const save=async(f,values)=>{const read=await f.handler.managedSizing(id);assert.equal(read.status,200,JSON.stringify(read.body));
 return f.handler.managedSizing(id,{version:read.body.version,values:{...read.body.values,...values}});};

test('growing both volumes patches the database and the claim, dry run first, and records the sizes',async()=>{
 const f=fixture();
 const r=await save(f,{databaseGiB:5,backupGiB:4});
 assert.equal(r.status,200,JSON.stringify(r.body));
 const real=f.writes.filter(w=>!w.path.includes('dryRun'));
 assert.ok(f.writes.some(w=>w.path.includes('/clusters/')&&w.path.includes('dryRun=All')),'the database change is dry-run first');
 assert.deepEqual(real.find(w=>w.path.includes('/clusters/')).body.spec.storage,{size:'5Gi'});
 assert.equal(real.find(w=>w.path.includes('/clusters/')).body.metadata.resourceVersion,'21');
 assert.deepEqual(real.find(w=>w.path.endsWith('-build-backups')).body.spec.resources.requests,{storage:'4Gi'});
 const saved=real.find(w=>w.path.endsWith('/project-'+name));
 assert.equal(JSON.parse(saved.body.data.saasSizing).backupGiB,4,'builds see the new rollback size');
});
test('a database resize and a PostgreSQL compute change go out as one patch',async()=>{
 const f=fixture();
 const r=await save(f,{databaseGiB:6,postgresMemoryMiB:2048});
 assert.equal(r.status,200,JSON.stringify(r.body));
 const patches=f.writes.filter(w=>w.path.includes('/clusters/')&&!w.path.includes('dryRun'));
 assert.equal(patches.length,1);assert.deepEqual(patches[0].body.spec.storage,{size:'6Gi'});assert.equal(patches[0].body.spec.resources.limits.memory,'2048Mi');
});
test('volumes never shrink, fixed storage cannot grow, and growth needs free space; nothing is written',async()=>{
 for(const [options,values,status,message] of [
  [{},{databaseGiB:1},422,/(only grow|valid)/],
  [{dbClass:'pool'},{databaseGiB:5},409,/PostgreSQL volume is on fixed storage/],
  [{backupClass:'pool'},{backupGiB:5},409,/rollback backup volume is on fixed storage/],
  [{free:'1Gi'},{databaseGiB:10},409,/1 GiB free/]]){
  const f=fixture(options);const r=await save(f,values);
  assert.equal(r.status,status,JSON.stringify([options,r.body]));assert.match(r.body.error,message);
  assert.equal(f.writes.length,0,JSON.stringify(options));
 }
});
test('a lower Odoo memory limit is refused while the worker limits would not fit it',async()=>{
 const tight=fixture();
 // A 960 MiB hard limit holds about 800 MiB, more than 768 MiB minus the 160 MiB reserve.
 const r=await save(tight,{odooMemoryMiB:768});
 assert.equal(r.status,409);assert.match(r.body.error,/Odoo Workers limits do not fit 768 MiB.*Lower the worker limits in the portal first/);
 assert.equal(tight.writes.length,0);
 const threaded=fixture({args:['odoo']});
 assert.equal((await save(threaded,{odooMemoryMiB:768})).status,200,'threaded mode has no limits to fit');
 const raise=fixture();
 assert.equal((await save(raise,{odooMemoryMiB:2048})).status,200);
});

test('DigitalOcean Block Storage volumes grow from the Store without per-worker capacity data',async()=>{
 const f=fixture({dbClass:'do-block-storage',backupClass:'do-block-storage',digitalOcean:true});
 const r=await save(f,{databaseGiB:20,backupGiB:10});
 assert.equal(r.status,200,JSON.stringify(r.body));
 const real=f.writes.filter(w=>!w.path.includes('dryRun'));
 assert.deepEqual(real.find(w=>w.path.includes('/clusters/')).body.spec.storage,{size:'20Gi'});
 assert.deepEqual(real.find(w=>w.path.endsWith('-build-backups')).body.spec.resources.requests,{storage:'10Gi'});
});

// SaaS shared database (docs/SAAS-SHARED-DATABASE.md): a client on saas-db-N has no PostgreSQL cluster of its own, and
// with the backup bucket configured its rollback snapshots live there (PR 4), so it has no rollback claim either.
const shared={data:{sharedDatabase:'saas-db-1'},backups:{enabled:true,endpoint:'https://10.0.0.54:9000',bucket:'hmlab-postgres',prefix:'portal-project-backups',existingSecret:'hmlab-rustfs'}};
test('a client on a shared server shows its plan for PostgreSQL and the rollback size, from its record',async()=>{
 const f=fixture(shared);
 const read=await f.handler.managedSizing(id);
 assert.equal(read.status,200,JSON.stringify(read.body));
 assert.deepEqual(read.body.values,{databaseGiB:2,backupGiB:2,odooCpuMillis:1000,odooMemoryMiB:1024,postgresCpuMillis:2000,postgresMemoryMiB:1024});
 assert.deepEqual(read.body.postgresCapacityGiB,[],'no PostgreSQL volume of its own');
 assert.equal(read.body.backupCapacityGiB,null);
});
test('raising the rollback size of a shared client saves it for the next build and patches no claim or server',async()=>{
 const f=fixture(shared);
 const r=await save(f,{backupGiB:4});
 assert.equal(r.status,200,JSON.stringify(r.body));
 assert.ok(!f.writes.some(w=>w.path.endsWith('-build-backups')||w.path.includes('/clusters/')),'no claim or cluster is patched');
 assert.equal(JSON.parse(f.writes.find(w=>w.path.endsWith('/project-'+name)).body.data.saasSizing).backupGiB,4);
});
test('a shared client\'s PostgreSQL disk and compute belong to the server and cannot change here',async()=>{
 for(const values of [{databaseGiB:5},{postgresCpuMillis:3000},{postgresMemoryMiB:2048}]){
  const f=fixture(shared);
  const r=await save(f,values);
  assert.equal(r.status,422,JSON.stringify(values));
  assert.match(r.body.error,/shared server/);
  assert.ok(!f.writes.some(w=>w.method==='PATCH'),'nothing is patched');
 }
});
test('Odoo compute of a shared client still changes on its own Deployment',async()=>{
 const f=fixture(shared);
 const r=await save(f,{odooCpuMillis:1500});
 assert.equal(r.status,200,JSON.stringify(r.body));
 const patched=f.writes.filter(w=>!w.path.includes('dryRun')&&w.path.includes('/deployments/'));
 assert.equal(patched.length,1);
 assert.ok(!f.writes.some(w=>w.path.includes('/clusters/')));
});
