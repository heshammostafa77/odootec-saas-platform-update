import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,generateKeyPairSync} from 'node:crypto';
import {Readable} from 'node:stream';
import {githubRoutes} from '../chart/app/github.mjs';
import {currentSize,diskProblem,sizePresets,sizeProblem,withSize} from '../chart/app/production-size.mjs';

const MiB=1024*1024,GiB=1024*MiB;
const preset=id=>sizePresets.find(p=>p.id===id);
const container=(cpu,memory,args=['odoo'])=>({name:'odoo',args,resources:{limits:{cpu,memory},requests:{cpu:'250m',memory:'512Mi'}}});
const limitArgs=(workers,cron,soft,hard)=>['odoo','--workers='+workers,'--max-cron-threads='+cron,'--limit-memory-soft='+soft*MiB,
  '--limit-memory-hard='+hard*MiB,'--limit-time-cpu=60','--limit-time-real=120','--limit-request=65536'];

test('sizes are recognised as presets or custom, and a preset sets limits and requests',()=>{
 assert.equal(currentSize(container('1','1Gi')).preset,'small');
 assert.equal(currentSize(container('2000m','2048Mi')).preset,'medium');
 assert.equal(currentSize(container('3','3Gi')).preset,'custom');
 const sized=withSize({...container('1','1Gi'),resources:{limits:{cpu:'1',memory:'1Gi','ephemeral-storage':'1Gi'},requests:{cpu:'250m',memory:'512Mi'}}},preset('large'));
 assert.deepEqual(sized.resources,{limits:{cpu:'4',memory:'4096Mi','ephemeral-storage':'1Gi'},requests:{cpu:'1',memory:'2Gi'}});
});

test('a size is refused when the worker limits would not fit or the worker lacks memory',()=>{
 // 4 HTTP + 2 cron fit Medium (2 GiB) but not Small (1 GiB): six idle workers need about 900 MiB.
 const args=limitArgs(4,2,512,896);
 assert.equal(sizeProblem(preset('medium'),{args,freeMemoryBytes:8*GiB}),null);
 assert.match(sizeProblem(preset('small'),{args,freeMemoryBytes:8*GiB}),/do not fit Small.*Change Odoo Workers first/);
 assert.equal(sizeProblem(preset('small'),{args:['odoo'],freeMemoryBytes:8*GiB}),null,'threaded mode has no limits to fit');
 assert.match(sizeProblem(preset('large'),{args:['odoo'],freeMemoryBytes:1*GiB,node:'k8s-w01'}),/k8s-w01 has 1024 MiB of memory free to reserve; Large reserves 2048 MiB/);
 assert.match(sizeProblem(undefined,{args:[]}),/Choose Small, Medium or Large/);
});

test('disks only grow, on growable storage, within the worker free space',()=>{
 const disk={growable:true,currentBytes:3*GiB,freeBytes:100*GiB,label:'database disk'};
 assert.equal(diskProblem({...disk,targetGiB:5}),null);
 assert.match(diskProblem({...disk,targetGiB:3}),/only grow/);
 assert.match(diskProblem({...disk,targetGiB:2.5}),/whole number/);
 assert.match(diskProblem({...disk,targetGiB:500}),/up to 200/);
 assert.match(diskProblem({...disk,growable:false,targetGiB:5}),/fixed storage/);
 assert.match(diskProblem({...disk,freeBytes:1*GiB,targetGiB:10}),/1 GiB free.*needs 7 GiB/);
});

// The owner-guarded endpoint against a fake cluster.
const key='synthetic-size-session',privateKey=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey;
function fixture({saas=false,args=['odoo'],allocatable='16Gi',otherRequest='1Gi',environment='',digitalOcean=false}={}){
 const record={metadata:{name:'project-shop',resourceVersion:'1',labels:{'hmlab.io/project-record':'true'}},data:{name:'shop',host:'shop.example.com',
  repository:'https://github.com/owner/shop',fullName:'owner/shop',repositoryId:'1',branch:'main',provisioned:'true',...(saas&&{saasOrderId:'order-1'}),stagingEnvironments:JSON.stringify([{name:'shop-stg-abc',branch:'STG-1',host:'shop-stg-abc.example.com',configured:true}])}};
 const deployment={metadata:{name:'shop-odoo',generation:1,resourceVersion:'7',annotations:{},labels:{'hmlab.io/project':'shop'}},spec:{replicas:1,strategy:{type:'Recreate'},template:{metadata:{annotations:{}},spec:{
  nodeSelector:{'kubernetes.io/hostname':'w1'},containers:[container('1','1Gi',args),{name:'gateway'}]}}},status:{availableReplicas:1,observedGeneration:1}};
 const pv=(name,cls,driver)=>({metadata:{name},spec:{storageClassName:cls,...(driver?{csi:{driver}}:{local:{path:'/x'}}),
  nodeAffinity:{required:{nodeSelectorTerms:[{matchExpressions:[digitalOcean&&driver?{key:'region',operator:'In',values:['fra1']}:{key:'openebs.io/nodename',operator:'In',values:['w1']}]}]}}}});
 const pvc=(name,volume,size)=>({metadata:{name},spec:{volumeName:volume,resources:{requests:{storage:size}}},status:{capacity:{storage:size}}});
 const objects={'/persistentvolumeclaims/shop-db-2':pvc('shop-db-2','pv-db','3Gi'),'/persistentvolumeclaims/shop-build-backups':pvc('shop-build-backups','pv-b','2Gi'),
  '/persistentvolumes/pv-db':digitalOcean?pv('pv-db','do-block-storage','dobs.csi.digitalocean.com'):pv('pv-db','hmlab-lvm','local.csi.openebs.io'),
  '/persistentvolumes/pv-b':pv('pv-b','pool',null)};
 const writes=[];
 const k=async(path,body,method=body?'POST':'GET')=>{
  if(body){writes.push({path,body,method});return {status:200,data:body};}
  if(path.includes('project-record'))return {status:200,data:{items:[structuredClone(record)]}};
  if(path.endsWith('/project-shop'))return {status:200,data:structuredClone(record)};
  if(path.includes('/deployments/'))return {status:200,data:structuredClone(deployment)};
  if(path==='/api/v1/nodes/w1')return {status:200,data:{status:{allocatable:{memory:allocatable}}}};
  if(path.startsWith('/api/v1/pods?'))return {status:200,data:{items:[{metadata:{labels:{}},spec:{containers:[{name:'x',resources:{requests:{memory:otherRequest}}}]},status:{phase:'Running'}},
   {metadata:{labels:{'hmlab.io/project':'shop'}},spec:{containers:[{name:'odoo',resources:{requests:{memory:'512Mi'}}}]},status:{phase:'Running'}}]}};
  if(path.endsWith('/storageclasses'))return {status:200,data:{items:[{metadata:{name:'hmlab-lvm'},allowVolumeExpansion:true},
   {metadata:{name:'do-block-storage'},allowVolumeExpansion:true},{metadata:{name:'pool'}}]}};
  if(path.endsWith('/csistoragecapacities')&&digitalOcean)return {status:403};
  if(path.endsWith('/csistoragecapacities'))return {status:200,data:{items:[{storageClassName:'hmlab-lvm',capacity:'50Gi',nodeTopology:{matchLabels:{'kubernetes.io/hostname':'w1'}}}]}};
  if(path.endsWith('/clusters/shop-db'))return {status:200,data:{metadata:{resourceVersion:'9'},status:{currentPrimary:'shop-db-2'}}};
  if(path.endsWith('/clusters/shop-stg-abc-db'))return {status:200,data:{metadata:{resourceVersion:'12'},status:{currentPrimary:'shop-stg-abc-db-1'}}};
  if(path.endsWith('/persistentvolumeclaims/shop-stg-abc-db-1'))return {status:200,data:pvc('shop-stg-abc-db-1','pv-db','2Gi')};
  for(const [suffix,value] of Object.entries(objects)) if(path.endsWith(suffix))return {status:200,data:structuredClone(value)};
  if(path.includes('build-record')||path.includes('/pods?')||path.includes('/jobs'))return {status:200,data:{items:[]}};
  return {status:404};
 };
 const config={enabled:true,owner:'owner',allowedUsers:['owner'],installationId:'1',origin:'https://portal.example.com',prometheusUrl:'',
  provisioning:{namespace:'test',buildsEnabled:false,growableStorageClass:'hmlab-lvm'}};
 const handler=githubRoutes({config,credentials:{clientId:'id',clientSecret:'synthetic',appId:'1',privateKey,webhookSecret:'synthetic',sessionKey:key,projectKey:'synthetic'},kubernetes:k,html:''});
 async function call(method,input){
  const session=Buffer.from(JSON.stringify({login:'owner',id:1,exp:Date.now()+60000})).toString('base64url');
  const req=Readable.from(input?[Buffer.from(JSON.stringify(input))]:[]);
  Object.assign(req,{url:'/api/project-size?project=shop'+(environment?'&environment='+environment:''),method,headers:{cookie:'__Host-hmlab_session='+session+'.'+createHmac('sha256',key).update('portal-session-v2:'+session).digest('base64url'),
   origin:config.origin,'x-hmlab-project':'1','content-type':'application/json'}});
  let result;const res={setHeader(){},writeHead(status){result={status};},end(){}};await handler(req,res,(status,body)=>{result={status,body};});return result;
 }
 return {call,writes};
}

test('the endpoint shows the size and disks, applies a preset and grows a growable disk',async()=>{
 const f=fixture();
 const view=await f.call('GET');
 assert.equal(view.status,200,JSON.stringify(view.body));
 assert.equal(view.body.size.preset,'small');assert.equal(view.body.readOnly,false);assert.equal(view.body.node,'w1');
 assert.equal(view.body.freeMemoryMiB,15*1024,'the project pod\'s own request is counted as free (Recreate)');
 assert.deepEqual(view.body.disks.map(d=>[d.id,d.sizeGiB,d.growable,d.freeGiB]),[['database',3,true,50],['rollback',2,false,null]]);
 const sized=await f.call('POST',{size:'medium'});
 assert.equal(sized.status,200,JSON.stringify(sized.body));
 const patch=f.writes.find(w=>w.path.includes('/deployments/'));
 assert.equal(patch.body.metadata.resourceVersion,'7');
 assert.deepEqual(patch.body.spec.template.spec.containers.find(c=>c.name==='odoo').resources.limits,{cpu:'2',memory:'2048Mi'});
 assert.equal(patch.body.spec.template.spec.containers.length,2,'other containers are kept');
 f.writes.length=0;
 const grown=await f.call('POST',{disk:'database',sizeGiB:10});
 assert.equal(grown.status,200,JSON.stringify(grown.body));
 assert.deepEqual(f.writes.map(w=>[w.path.split('/').slice(-2).join('/'),w.body.spec.storage?.size,w.body.metadata?.resourceVersion]),[['clusters/shop-db','10Gi','9']]);
 f.writes.length=0;
 const fixed=await f.call('POST',{disk:'rollback',sizeGiB:5});
 assert.equal(fixed.status,409);assert.match(fixed.body.error,/fixed storage/);
 assert.equal(f.writes.length,0);
});

test('the endpoint refuses sizes that do not fit, bad input and SaaS subscriptions, writing nothing',async()=>{
 const tight=fixture({allocatable:'2Gi',otherRequest:'1Gi'});
 const big=await tight.call('POST',{size:'large'});assert.equal(big.status,409);assert.match(big.body.error,/w1 has 1024 MiB/);
 const workers=fixture({args:limitArgs(3,1,464,576)});
 const small=await workers.call('POST',{size:'small'});assert.equal(small.status,409);assert.match(small.body.error,/Change Odoo Workers first/);
 const bad=await workers.call('POST',{size:'huge'});assert.equal(bad.status,422);
 const none=await workers.call('POST',{disk:'other',sizeGiB:5});assert.equal(none.status,422);
 const shrink=await workers.call('POST',{disk:'database',sizeGiB:2});assert.equal(shrink.status,409);assert.match(shrink.body.error,/only grow/);
 const saas=fixture({saas:true});
 const view=await saas.call('GET');assert.equal(view.body.readOnly,true);
 const refused=await saas.call('POST',{size:'medium'});assert.equal(refused.status,409);assert.match(refused.body.error,/Change it in the Store/);
 for(const f of [tight,workers,saas])assert.equal(f.writes.length,0);
});

test('a Staging environment shows and grows its disks but keeps its fixed size',async()=>{
 const f=fixture({environment:'shop-stg-abc'});
 const view=await f.call('GET');
 assert.equal(view.status,200,JSON.stringify(view.body));assert.equal(view.body.staging,true);
 assert.deepEqual(view.body.disks.map(d=>[d.id,d.sizeGiB,d.growable]),[['database',2,true]],'the Staging database disk (no rollback claim in this fixture)');
 const grown=await f.call('POST',{disk:'database',sizeGiB:4});
 assert.equal(grown.status,200,JSON.stringify(grown.body));
 assert.ok(f.writes.some(w=>w.path.endsWith('/clusters/shop-stg-abc-db')&&w.body.spec.storage.size==='4Gi'&&w.body.metadata.resourceVersion==='12'),'the Staging cluster is patched, not Production');
 f.writes.length=0;
 const size=await f.call('POST',{size:'medium'});
 assert.equal(size.status,409);assert.match(size.body.error,/Staging keeps its fixed size/);assert.equal(f.writes.length,0);
 const unknown=await fixture({environment:'shop-stg-nope'}).call('GET');
 assert.equal(unknown.status,404);
});

test('network block storage (DigitalOcean) grows without a per-worker free-space limit',async()=>{
 const f=fixture({digitalOcean:true});
 const view=await f.call('GET');
 assert.equal(view.status,200,JSON.stringify(view.body));
 const db=view.body.disks.find(d=>d.id==='database');
 assert.deepEqual([db.growable,db.networkStorage,db.freeGiB,db.node],[true,true,null,null]);
 const grown=await f.call('POST',{disk:'database',sizeGiB:50});
 assert.equal(grown.status,200,JSON.stringify(grown.body));
 assert.ok(f.writes.some(w=>w.path.endsWith('/clusters/shop-db')&&w.body.spec.storage.size==='50Gi'));
});
