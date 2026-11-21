import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,generateKeyPairSync} from 'node:crypto';
import {Readable} from 'node:stream';
import {githubRoutes} from '../chart/app/github.mjs';
import {runtimePlan} from '../chart/app/production-runtime.mjs';
import {memoryLimitMiB,parseWorkerLimits,readWorkerLimits,suggestedWorkerLimits,workerArgs,workerLimitProblem} from '../chart/app/worker-limits.mjs';

const MiB=1024*1024;
const limits={memorySoftMiB:400,memoryHardMiB:512,timeCpu:60,timeReal:120,request:65536};
const query=values=>new URLSearchParams(Object.entries(values).map(([k,v])=>[k,String(v)]));
const params={limitMemorySoft:400,limitMemoryHard:512,limitTimeCpu:60,limitTimeReal:120,limitRequest:65536};

test('worker limits are read only when all five are set, in MiB',()=>{
 const args=workerArgs(['odoo','--proxy-mode','--max-cron-threads=0'],2,limits);
 assert.deepEqual(args.slice(3),['--workers=2','--gevent-port=8072','--limit-memory-soft='+400*MiB,'--limit-memory-hard='+512*MiB,'--limit-time-cpu=60','--limit-time-real=120','--limit-request=65536']);
 assert.deepEqual(readWorkerLimits(args),limits);
 assert.equal(readWorkerLimits(args.filter(a=>!a.startsWith('--limit-request='))),null,'a missing limit means Odoo defaults');
 assert.equal(readWorkerLimits(['--limit-memory-soft=1;rm']),null);
});
test('changing workers keeps limits, new limits replace them, threaded mode removes them',()=>{
 const set=workerArgs(['odoo','--workers=2','--gevent-port=8072'],2,limits);
 const kept=workerArgs(set,3);
 assert.deepEqual(readWorkerLimits(kept),limits);assert.equal(kept.filter(a=>a.startsWith('--workers=')).join(),'--workers=3');
 const replaced=workerArgs(set,2,{...limits,timeCpu:90});
 assert.equal(replaced.filter(a=>a.startsWith('--limit-time-cpu=')).join(),'--limit-time-cpu=90');
 assert.deepEqual(workerArgs(set,0),['odoo'],'threaded mode would restart the whole server on the soft limit');
});
test('limits are validated as one complete set within range',()=>{
 assert.equal(parseWorkerLimits(query({workers:2})),undefined);
 assert.deepEqual(parseWorkerLimits(query(params)),limits);
 assert.throws(()=>parseWorkerLimits(query({limitMemorySoft:400})),/all five/);
 assert.throws(()=>parseWorkerLimits(query({...params,limitTimeCpu:5})),/CPU time limit must be 10 to 3600 seconds/);
 assert.throws(()=>parseWorkerLimits(query({...params,limitRequest:'1e9'})),/Requests per worker/);
});
test('limits must fit the pod memory limit for every HTTP and scheduled-action worker',()=>{
 const pod={workers:2,cronThreads:0,podMemoryMiB:1024};
 assert.equal(workerLimitProblem(limits,pod),null);
 assert.match(workerLimitProblem({...limits,memorySoftMiB:440,memoryHardMiB:600},pod),/2 workers .* 880 MiB|× 440 MiB is more than 864 MiB/,'2 × 440 = 880 MiB leaves less than 160 MiB for the main and live-chat processes');
 assert.match(workerLimitProblem(limits,{...pod,cronThreads:1}),/3 workers \(2 HTTP \+ 1 cron\) × 400 MiB .* Lower the memory soft limit to 288 MiB/);
 assert.match(workerLimitProblem({...limits,memoryHardMiB:2048},pod),/at most 864 MiB \(the pod memory limit of 1024 MiB minus 160 MiB/);
 assert.match(workerLimitProblem({...limits,memoryHardMiB:400},pod),/higher than the soft limit/);
 assert.match(workerLimitProblem({...limits,timeReal:30},pod),/at least the CPU time limit/);
 assert.equal(workerLimitProblem(null,pod),null,'Odoo defaults are not blocked');
 assert.equal(workerLimitProblem(limits,{...pod,podMemoryMiB:null}),null);
});
test('pod memory and suggested limits',()=>{
 assert.equal(memoryLimitMiB({resources:{limits:{memory:'1Gi'}}}),1024);
 assert.equal(memoryLimitMiB({resources:{limits:{memory:'1536Mi'}}}),1536);
 assert.equal(memoryLimitMiB({}),null);
 const s=suggestedWorkerLimits({workers:2,cronThreads:1,podMemoryMiB:1024});
 assert.equal(workerLimitProblem(s,{workers:2,cronThreads:1,podMemoryMiB:1024}),null);
 assert.deepEqual(s,{memorySoftMiB:288,memoryHardMiB:352,timeCpu:60,timeReal:120,request:65536});
});
test('turning on scheduled actions is refused when the worker memory limits would no longer fit',()=>{
 const deployment=cron=>({metadata:{labels:{'hmlab.io/project':'shop'},annotations:{}},spec:{template:{spec:{containers:[{name:'odoo',resources:{limits:{memory:'1Gi'}},
  env:[{name:'HMLAB_ENVIRONMENT',value:'production'}],args:workerArgs(['odoo','--max-cron-threads='+cron],2,{...limits,memorySoftMiB:400,memoryHardMiB:600})}]}}}});
 const facts={policyExists:false,activeOperations:[],database:{queuedMail:0,overdueCrons:0,mailServers:1}};
 const refused=runtimePlan({project:'shop',cronThreads:1},{...facts,deployment:deployment(0)});
 assert.match(refused.refusals.join(),/Lower the memory soft limit to 288 MiB or less in Odoo Workers/);
 assert.deepEqual(runtimePlan({project:'shop',cronThreads:0},{...facts,deployment:deployment(1)}).refusals,[],'turning cron off always fits');
 assert.deepEqual(runtimePlan({project:'shop',cronThreads:1,workerFit:false},{...facts,deployment:deployment(0)}).refusals,[],'the Odoo Workers form checks the fit with its own new values');
});

// The owner-guarded endpoint: PATCH /api/projects?project=&workers=&limit…
const key='synthetic-worker-session',privateKey=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey;
function fixture(facts={overdueCrons:0,mailServers:1,queuedMail:0},smtpEgress=false){
 const record={metadata:{name:'project-shop',resourceVersion:'1',labels:{'hmlab.io/project-record':'true'}},data:{name:'shop',host:'shop.example.com',repository:'https://github.com/owner/shop',fullName:'owner/shop',repositoryId:'1',branch:'main',provisioned:'true'}};
 const deployment={metadata:{name:'shop-odoo',generation:1,resourceVersion:'7',annotations:{},labels:{'hmlab.io/project':'shop'}},spec:{replicas:1,template:{metadata:{annotations:{}},spec:{
  containers:[{name:'odoo',resources:{limits:{memory:'1Gi'}},args:['odoo','--proxy-mode','--max-cron-threads=0']},{name:'gateway'}],volumes:[{name:'gateway',configMap:{name:'project-odoo-gateway'}}]}}},
  status:{availableReplicas:1,observedGeneration:1}};
 const writes=[];
 const k=async(path,body,method=body?'POST':'GET')=>{
  if(body){writes.push({path,body,method});return {status:200,data:body};}
  if(path.includes('project-record'))return {status:200,data:{items:[structuredClone(record)]}};
  if(path.endsWith('/project-shop'))return {status:200,data:structuredClone(record)};
  if(path.includes('/deployments/'))return {status:200,data:structuredClone(deployment)};
  if(path.includes('build-record')||path.includes('/pods?'))return {status:200,data:{items:[]}};
  if(path.includes('/networkpolicies/'))return smtpEgress?{status:200,data:{}}:{status:404};
  if(path.includes('/clusters/shop-db'))return {status:200,data:{status:{currentPrimary:'shop-db-1'}}};
  return {status:404};
 };
 const config={enabled:true,owner:'owner',allowedUsers:['owner'],installationId:'1',origin:'https://portal.example.com',provisioning:{namespace:'test',buildsEnabled:false},prometheusUrl:''};
 const handler=githubRoutes({config,credentials:{clientId:'id',clientSecret:'synthetic',appId:'1',privateKey,webhookSecret:'synthetic',sessionKey:key,projectKey:'synthetic'},kubernetes:k,html:'',runtimeFacts:async()=>facts});
 async function call(path,method='PATCH'){
  const session=Buffer.from(JSON.stringify({login:'owner',id:1,exp:Date.now()+60000})).toString('base64url');
  const req=Readable.from([]);Object.assign(req,{url:path,method,headers:{cookie:'hmlab_session='+session+'.'+createHmac('sha256',key).update('portal-session-v2:'+session).digest('base64url'),origin:config.origin,'x-hmlab-project':'1'}});
  let result;const res={setHeader(){},writeHead(status){result={status};},end(){}};await handler(req,res,(status,body)=>{result={status,body};});return result;
 }
 return {call,writes};
}
const url=extra=>'/api/projects?'+query({project:'shop',...extra});
test('worker settings apply limits that fit and refuse the rest before any write',async()=>{
 const f=fixture();
 const same=await f.call(url({workers:2,cronThreads:0,...params}));assert.equal(same.status,200,'an unchanged cron value needs no runtime review');f.writes.length=0;
 const ok=await f.call(url({workers:2,...params}));
 assert.equal(ok.status,200,JSON.stringify(ok.body));assert.deepEqual(ok.body,{workers:2,cronThreads:0,workerLimits:limits});
 const [patch]=f.writes.filter(w=>w.path.includes('/deployments/'));
 const odoo=patch.body.spec.template.spec.containers.find(c=>c.name==='odoo');
 assert.ok(odoo.args.includes('--limit-memory-soft='+400*MiB));assert.ok(odoo.args.includes('--workers=2'));
 assert.equal(patch.body.metadata.resourceVersion,'7');
 f.writes.length=0;
 for(const [extra,message] of [[{workers:4,...params},/Lower the memory soft limit to 216 MiB/],[{workers:0,...params},/only with 2 to 4 HTTP workers/],
   [{workers:2,limitMemorySoft:400},/all five/],[{workers:2,cronThreads:3,...params},/0 to 2 cron workers/],[{workers:2,...params,limitMemoryHard:300},/higher than the soft limit/]]){
  const r=await f.call(url(extra));assert.equal(r.status,422,JSON.stringify(extra));assert.match(r.body.error,message);
 }
 assert.equal(f.writes.length,0);
});
test('the catalogue shows current limits and a suggestion that fits the pod',async()=>{
 const f=fixture();const r=await f.call('/api/projects','GET');assert.equal(r.status,200);
 const p=r.body.projects.find(p=>p.name==='shop');
 assert.equal(p.httpWorkers,0);assert.equal(p.workerLimits,null);assert.equal(p.podMemoryMiB,1024);assert.equal(p.cronThreads,0);
 assert.deepEqual(p.workerLimitDefaults,{memorySoftMiB:416,memoryHardMiB:512,timeCpu:60,timeReal:120,request:65536});
});

// Regression: the cron review answers { status, body }; reading .result crashed every cron change.
test('changing cron workers with HTTP workers is reviewed, then saved in one patch',async()=>{
 const f=fixture();
 const ok=await f.call(url({workers:2,cronThreads:1,limitMemorySoft:288,limitMemoryHard:352,limitTimeCpu:60,limitTimeReal:120,limitRequest:65536}));
 assert.equal(ok.status,200,JSON.stringify(ok.body));assert.equal(ok.body.cronThreads,1);assert.equal(ok.body.workers,2);
 const patches=f.writes.filter(w=>w.path.includes('/deployments/'));assert.equal(patches.length,1);
 const args=patches[0].body.spec.template.spec.containers.find(c=>c.name==='odoo').args;
 assert.ok(args.includes('--max-cron-threads=1'));assert.ok(args.includes('--workers=2'));assert.ok(args.includes('--limit-memory-soft='+288*MiB));
 const queued=fixture({overdueCrons:0,mailServers:1,queuedMail:4},true);
 const refused=await queued.call(url({workers:2,cronThreads:1,limitMemorySoft:288,limitMemoryHard:352,limitTimeCpu:60,limitTimeReal:120,limitRequest:65536}));
 assert.equal(refused.status,409);assert.match(refused.body.error,/4 queued outgoing e-mails/);assert.equal(queued.writes.length,0);
 const sent=await queued.call(url({workers:2,cronThreads:1,allowQueuedMail:'true',limitMemorySoft:288,limitMemoryHard:352,limitTimeCpu:60,limitTimeReal:120,limitRequest:65536}));
 assert.equal(sent.status,200,JSON.stringify(sent.body));
 const unreadable=fixture(null);const down=await unreadable.call(url({workers:2,cronThreads:1}));
 assert.equal(down.status,503);assert.match(down.body.error,/scheduled actions and mail/);
});
