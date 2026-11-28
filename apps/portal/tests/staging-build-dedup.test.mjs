import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac, generateKeyPairSync} from 'node:crypto';
import {Readable} from 'node:stream';
import {githubRoutes} from '../chart/app/github.mjs';
import {buildPipeline} from '../chart/app/builds.mjs';
const sha='a'.repeat(40), newer='b'.repeat(40);
const stage={name:'sample-stg-test',branch:'STG-test',source:'PRD',revision:sha,host:'stage.example.com'};
const copy=x=>JSON.parse(JSON.stringify(x));
function fixture(){
 const records=new Map(), writes=[], reads=[];
 const parent={metadata:{name:'project-sample',resourceVersion:'1',labels:{'hmlab.io/project-record':'true'}},
  data:{name:'sample',host:'sample.example.com',fullName:'owner/sample',repositoryId:'123',branch:'PRD',provisioned:'true',stagingEnvironments:JSON.stringify([stage])}};
 const config={enabled:true,owner:'owner',installationId:'1',allowedUsers:['owner'],origin:'https://portal.example.com',
  provisioning:{namespace:'test',buildsEnabled:true,odooImage:'odoo',postgresImage:'postgres',databaseInstances:1,storageSize:'10Gi',baseDomain:'example.com'}};
 const k=async(path,body,method=body?'POST':'GET')=>{
  if(body){
   writes.push({path,body:copy(body),method});
   if(method==='PATCH'&&path.endsWith('/project-sample')){Object.assign(parent.data,body.data);return {status:200,data:copy(parent)};}
   if(body.metadata?.labels?.['hmlab.io/build-record']){
    if(method==='POST'&&records.has(body.metadata.name))return {status:409};
    if(method==='PATCH'){const old=records.get(path.split('/').at(-1));Object.assign(old.data,body.data);return {status:200,data:copy(old)};}
    records.set(body.metadata.name,copy({...body,metadata:{...body.metadata,resourceVersion:'1'}}));
   }else if(method==='PATCH'&&records.has(path.split('/').at(-1))){
    const record=records.get(path.split('/').at(-1));Object.assign(record.data,body.data);return {status:200,data:copy(record)};
   }
   return {status:201,data:copy(body)};
  }
  reads.push(path);
  if(path.includes('labelSelector=hmlab.io%2Fproject-record'))return {status:200,data:{items:[copy(parent)]}};
  if(path.includes('labelSelector=hmlab.io%2Fbuild-record'))return {status:200,data:{items:[...records.values()].map(copy)}};
  if(path.endsWith('/project-sample'))return {status:200,data:copy(parent)};
  if(path.includes('/deployments/'))return {status:200,data:{metadata:{annotations:{}},spec:{template:{metadata:{annotations:{'hmlab.io/git-revision':sha}},spec:{containers:[{name:'odoo',image:'odoo-image',args:['--addons-path=/mnt/extra-addons']}],volumes:[{name:'module',configMap:{name:'project-shared-state-v2'}}]}}},status:{availableReplicas:1}}};
  return {status:404};
 };
 const credentials={appId:'1',clientId:'test-client',clientSecret:'synthetic-test',webhookSecret:'synthetic-test',sessionKey:'synthetic-session',projectKey:'synthetic-project',
  privateKey:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey};
 const handler=githubRoutes({config,credentials,kubernetes:k,html:''});
 const event=(branch='STG-test',after=sha)=>({repository:{id:123,full_name:'owner/sample'},installation:{id:1},ref:'refs/heads/'+branch,after});
 async function webhook(e=event()){
  const raw=Buffer.from(JSON.stringify(e)),req=Readable.from([raw]);
  Object.assign(req,{method:'POST',url:'/github/webhook',headers:{'x-github-event':'push','x-hub-signature-256':'sha256='+createHmac('sha256',credentials.webhookSecret).update(raw).digest('hex')}});
  let result;await handler(req,{},(status,body)=>{result={status,body};});return result;
 }
 async function fork(branch='STG-test'){
  const value=Buffer.from(JSON.stringify({login:'owner',exp:Date.now()+60000})).toString('base64url');
  const cookie=value+'.'+createHmac('sha256',credentials.sessionKey).update('portal-session-v2:'+value).digest('base64url');
  const req={method:'POST',url:'/api/staging-fork?project=sample&source=PRD&branch='+encodeURIComponent(branch),headers:{cookie:'__Host-hmlab_session='+cookie,origin:config.origin,'x-hmlab-project':'1'}};
  let result;await handler(req,{},(status,body)=>{result={status,body};});return result;
 }
 const configure=(extra={})=>parent.data.stagingEnvironments=JSON.stringify([{...stage,configured:true,...extra}]);
 return {records,writes,reads,parent,config,k,event,webhook,fork,configure,handler};
}
test('signed webhook during reservation persists Staging once without reading a missing workload',async()=>{
 const f=fixture();await new Promise(r=>setImmediate(r));
 assert.equal((await f.webhook()).status,202);assert.equal((await f.webhook()).status,202);
 assert.equal(f.records.size,1);const state=JSON.parse([...f.records.values()][0].data.state);
 assert.equal(state.development,false);assert.equal(state.environment,'sample-stg-test');assert.equal(state.environmentType,'staging');
 assert.equal(f.reads.some(p=>p.includes('/deployments/')),false);
 f.configure();await f.webhook();assert.equal(f.records.size,1);
});
test('new pushes during partial provisioning remain separate immutable Staging intents',async()=>{
 const f=fixture();await f.webhook();await f.webhook(f.event('STG-test',newer));
 f.configure();await f.webhook(f.event('STG-test',newer));
 assert.equal(f.records.size,2);assert.deepEqual([...f.records.values()].map(r=>JSON.parse(r.data.state).sha).sort(),[sha,newer]);
 assert.ok([...f.records.values()].every(r=>!JSON.parse(r.data.state).development));
});
test('ordinary Development still queues checks; deleting Staging does not fall through to Dev',async()=>{
 const f=fixture();await f.webhook(f.event('feature'));
 assert.equal(JSON.parse([...f.records.values()][0].data.state).development,true);
 f.configure({deleting:'true'});assert.equal((await f.webhook()).status,200);assert.equal(f.records.size,1);
});
test('fork retry and branch-created webhook use the same immutable record',async()=>{
 const f=fixture();const original=globalThis.fetch;
 globalThis.fetch=async url=>{
  if(url.endsWith('/app/installations/1'))return {ok:true,json:async()=>({account:{login:'owner'}})};
  if(url.includes('/access_tokens'))return {ok:true,json:async()=>({token:'synthetic-installation'})};
  if(url.includes('/git/ref/heads/')){await f.webhook();return {ok:true,json:async()=>({object:{sha}})};}
  if(url.includes('/branches/'))return {ok:true,json:async()=>({commit:{sha,commit:{message:'test commit'}}})};
  throw Error('Unexpected fetch '+url);
 };
 try{assert.equal((await f.fork()).status,201);assert.equal(f.records.size,1);assert.equal((await f.fork()).status,201);assert.equal(f.records.size,1);}
 finally{globalThis.fetch=original;}
});
test('interrupted fork resumes after a newer descendant push, retaining its newest head',async()=>{
 const f=fixture();const original=globalThis.fetch;let interrupted=true;
 globalThis.fetch=async url=>{
  if(url.endsWith('/app/installations/1'))return {ok:true,json:async()=>({account:{login:'owner'}})};
  if(url.includes('/access_tokens'))return {ok:true,json:async()=>({token:'synthetic-installation'})};
  if(url.includes('/git/ref/heads/')){if(interrupted)throw Error('simulated disconnect');return {ok:true,json:async()=>({object:{sha:newer}})};}
  if(url.includes('/compare/'))return {ok:true,json:async()=>({status:'ahead',merge_base_commit:{sha}})};
  if(url.includes('/branches/'))return {ok:true,json:async()=>({commit:{sha:newer}})};
  throw Error('Unexpected fetch '+url);
 };
 try{
  assert.equal((await f.fork()).status,502);assert.equal(f.records.size,1);
  await f.webhook(f.event('STG-test',newer));interrupted=false;
  assert.equal((await f.fork()).status,201);assert.equal(f.records.size,2);
  assert.ok([...f.records.values()].every(r=>!JSON.parse(r.data.state).development));
 }finally{globalThis.fetch=original;}
});
test('worker defers incomplete provisioning without blocking another ready project or cleanup',async()=>{
 const f=fixture();await new Promise(r=>setImmediate(r));await f.webhook();
 let ready=false,headReads=0;
 const resolve=async state=>({stagingPending:state.environment===stage.name&&!ready,record:{data:{}}});
 const pipeline=buildPipeline({config:f.config,kubernetes:f.k,resolveEnvironment:resolve,installationToken:async()=>'synthetic',
  apiRequest:async()=>{headReads++;return {commit:{sha:newer}};}});
 assert.equal(await pipeline.hasActive('sample'),false);
 const other={project:'other',stateName:'project-other',record:{data:{name:'other',fullName:'owner/other',repositoryId:'456'}}};
 await pipeline.enqueue(other,{ref:'refs/heads/PRD',after:sha});
 await pipeline.refresh();assert.equal(headReads,1);
 const states=[...f.records.values()].map(r=>JSON.parse(r.data.state));
 assert.equal(states.find(s=>s.environment===stage.name).phase,'queued');assert.equal(states.find(s=>s.environment==='other').phase,'superseded');
 ready=true;assert.equal(await pipeline.hasActive('sample'),true);
 await pipeline.refresh();assert.equal(headReads,2); // old head superseded before any workload/check mutation
 assert.equal(JSON.parse([...f.records.values()][0].data.state).phase,'superseded');
});
test('pre-fix queued Development record for reserved Staging is superseded before any checks',async()=>{
 const f=fixture();await new Promise(r=>setImmediate(r));await f.webhook(f.event('feature'));
 const r=[...f.records.values()][0];const state=JSON.parse(r.data.state);state.branch=stage.branch;r.data.state=JSON.stringify(state);
 const pipeline=buildPipeline({config:f.config,kubernetes:f.k,resolveEnvironment:async()=>({reservedStaging:true,record:{data:{}}}),
  installationToken:async()=>{throw Error('must not fetch code');},apiRequest:async()=>{throw Error('must not run checks');}});
 await pipeline.step(r);assert.equal(JSON.parse(r.data.state).phase,'superseded');
});

test('new fork reserves and persists Staging before GitHub branch creation emits its webhook',async()=>{
 const f=fixture();f.parent.data.stagingEnvironments='[]';const original=globalThis.fetch;let created=false;
 globalThis.fetch=async(url,options)=>{
  if(url.endsWith('/app/installations/1'))return {ok:true,json:async()=>({account:{login:'owner'}})};
  if(url.includes('/access_tokens'))return {ok:true,json:async()=>({token:'synthetic-installation'})};
  if(url.includes('/git/ref/heads/'))return {ok:false,status:404,json:async()=>({})};
  if(url.endsWith('/git/refs')&&options.method==='POST'){
   created=true;assert.equal(f.records.size,1);
   const pending=JSON.parse([...f.records.values()][0].data.state);assert.equal(pending.development,false);
   await f.webhook();return {ok:true,json:async()=>({object:{sha}})};
  }
  if(url.includes('/branches/'))return {ok:true,json:async()=>({commit:{sha}})};
  throw Error('Unexpected fetch '+url);
 };
 try{assert.equal((await f.fork()).status,201);assert.equal(created,true);assert.equal(f.records.size,1);}
 finally{globalThis.fetch=original;}
});

test('signed GitHub branch deletion queues environment cleanup, while PRD deletion is ignored',async()=>{
 const f=fixture(),original=globalThis.fetch;
 globalThis.fetch=async url=>{
  if(url.endsWith('/app/installations/1'))return {ok:true,json:async()=>({account:{login:'owner'}})};
  if(url.includes('/access_tokens'))return {ok:true,json:async()=>({token:'synthetic-installation'})};
  if(url.includes('/git/ref/heads/'))return {ok:false,status:404,json:async()=>({})};
  if(url.endsWith('/repos/owner/sample'))return {ok:true,json:async()=>({id:123,default_branch:'main'})};
  throw Error('Unexpected fetch '+url);
 };
 try{
  const response=await f.webhook({...f.event('STG-test','0'.repeat(40)),before:sha,deleted:true});assert.equal(response.status,202);
  const records=JSON.parse(f.parent.data.branchDeletions);assert.equal(records.length,1);assert.equal(records[0].phase,'awaiting_cleanup');
  assert.equal(f.records.size,0); // never a new build for a deleted ref
  assert.equal((await f.webhook({...f.event('PRD','0'.repeat(40)),before:sha,deleted:true})).status,200);
  let unauthorized;await f.handler({method:'DELETE',url:'/api/project-branch?project=sample&branch=STG-test',headers:{}},{},status=>{unauthorized=status;});assert.equal(unauthorized,403);
 }finally{globalThis.fetch=original;}
});
test('a push to a new Development branch is refused once the project has its Development limit',async()=>{
 const f=fixture();const original=globalThis.fetch;let branchLists=0;
 f.parent.data.developmentLimit='1';
 globalThis.fetch=async url=>{
  if(url.endsWith('/app/installations/1'))return {ok:true,json:async()=>({account:{login:'owner'}})};
  if(url.includes('/access_tokens'))return {ok:true,json:async()=>({token:'synthetic-installation'})};
  if(url.includes('/branches?')){branchLists++;return {ok:true,json:async()=>[{name:'PRD'},{name:'main'},{name:'STG-test'},{name:'feature'}]};}
  throw Error('Unexpected fetch '+url);
 };
 try{
  assert.equal((await f.webhook(f.event('main'))).status,202);
  assert.equal(branchLists,0,'GitHub is not asked while the project is under its limit');
  const refused=await f.webhook(f.event('feature',newer));
  assert.equal(refused.status,202);assert.equal(refused.body.refused,true);
  assert.match(refused.body.message,/Development branch limit reached \(1\)\. Delete a Development branch on GitHub \(main\)/);
  const state=[...f.records.values()].map(r=>JSON.parse(r.data.state)).find(s=>s.branch==='feature');
  assert.equal(state.phase,'failed');assert.equal(state.refused,true);
  // A branch that is already counted keeps building.
  assert.equal((await f.webhook(f.event('main',newer))).body.refused,undefined);
  // Once the counted branch is gone from GitHub, the new branch builds.
  globalThis.fetch=async url=>url.includes('/branches?')?{ok:true,json:async()=>[{name:'PRD'},{name:'feature'}]}:
   url.includes('/access_tokens')?{ok:true,json:async()=>({token:'synthetic-installation'})}:{ok:true,json:async()=>({account:{login:'owner'}})};
  assert.equal((await f.webhook(f.event('feature','c'.repeat(40)))).body.refused,undefined);
 }finally{globalThis.fetch=original;}
});

test('an existing GitHub branch is refused before any Staging slot is reserved',async()=>{
 const f=fixture();f.parent.data.stagingEnvironments='[]';const original=globalThis.fetch,asked=[];
 globalThis.fetch=async url=>{
  asked.push(url);
  if(url.endsWith('/app/installations/1'))return {ok:true,json:async()=>({account:{login:'owner'}})};
  if(url.includes('/access_tokens'))return {ok:true,json:async()=>({token:'synthetic-installation'})};
  if(url.includes('/git/ref/heads/feature-x'))return {ok:true,status:200,json:async()=>({object:{sha:newer}})};
  throw Error('Unexpected fetch '+url);
 };
 try{
  const result=await f.fork('feature-x');
  assert.deepEqual(result,{status:409,body:{error:'A branch named feature-x already exists. Choose another name.'}});
  assert.equal(f.writes.some(w=>w.path.endsWith('/project-sample')),false,'nothing reserved');
  assert.equal(f.parent.data.stagingEnvironments,'[]');
  assert.ok(!asked.some(u=>u.includes('/git/refs')),'no branch created');
 }finally{globalThis.fetch=original;}
});
test('a Staging name that differs only in letter case is refused',async()=>{
 const f=fixture();f.configure();
 const result=await f.fork('stg-TEST');
 assert.equal(result.status,409);assert.match(result.body.error,/only in upper or lower case/);
 assert.equal(f.writes.some(w=>w.path.endsWith('/project-sample')),false);
});

// Regression tests for the installation webhook (security audit 2026-11-28): the HMAC is checked on the raw
// body before anything is parsed or written, and a push is bound by installation and repository ID.
async function deliver(f,raw,headers){
 const req=Readable.from([Buffer.from(raw)]);Object.assign(req,{method:'POST',url:'/github/webhook',headers:{'x-github-event':'push',...headers}});
 let result;await f.handler(req,{},(status,body)=>{result={status,body};});return result;
}
const sign=(secret,raw)=>'sha256='+createHmac('sha256',secret).update(raw).digest('hex');
test('the installation webhook refuses every malformed or wrong signature before any read or write',async()=>{
 const f=fixture();await new Promise(r=>setImmediate(r));
 const raw=JSON.stringify(f.event()),good=sign('synthetic-test',raw);
 f.writes.length=0;f.reads.length=0;
 for(const signature of [undefined,'',good.toUpperCase(),'sha1='+good.slice(7,47),good.slice(0,-1),good+'0',
   sign('another-secret',raw),sign('synthetic-test',raw+' '),['sha256=',good.slice(7)].join(' ')]){
  const r=await deliver(f,raw,signature===undefined?{}:{'x-hub-signature-256':signature});
  assert.equal(r.status,401,String(signature));
 }
 assert.equal((await deliver(f,raw.replace('STG-test','PRD'),{'x-hub-signature-256':good})).status,401,'a body changed after signing');
 assert.deepEqual(f.writes,[]);assert.deepEqual(f.reads,[]);assert.equal(f.records.size,0);
});
test('a signed webhook is bound to the installation and the repository ID, never to the repository name',async()=>{
 const f=fixture();await new Promise(r=>setImmediate(r));f.writes.length=0;
 const send=(event,headers={})=>{const raw=JSON.stringify(event);return deliver(f,raw,{'x-hub-signature-256':sign('synthetic-test',raw),...headers});};
 assert.match((await send(f.event(),{'x-github-event':'ping'})).body.message,/Event ignored/);
 assert.match((await send({...f.event(),installation:{id:2},repository:{id:123,full_name:'stranger/sample',owner:{login:'stranger'}}})).body.message,/Push ignored/,'another installation');
 assert.match((await send({...f.event(),repository:{id:999,full_name:'owner/sample'}})).body.message,/Push ignored/,'the right name with another repository ID');
 for(const bad of [{ref:'PRD'},{ref:'refs/tags/v1'},{after:'A'.repeat(40)},{after:'a'.repeat(39)}])
  assert.match((await send({...f.event(),...bad})).body.message,/Push ignored/,JSON.stringify(bad));
 assert.equal(f.records.size,0);assert.deepEqual(f.writes,[]);
 assert.equal((await send({...f.event(),repository:{id:123,full_name:'someone/renamed'}})).status,202,'the repository ID decides, not the name');
 assert.equal(f.records.size,1);
});
test('a signed branch deletion never removes Production, and an unlinked repository is ignored',async()=>{
 const f=fixture();await new Promise(r=>setImmediate(r));f.writes.length=0;
 const send=event=>{const raw=JSON.stringify(event);return deliver(f,raw,{'x-hub-signature-256':sign('synthetic-test',raw)});};
 assert.match((await send({...f.event('PRD'),deleted:true})).body.message,/Protected or unlinked/);
 assert.match((await send({...f.event('STG-test'),repository:{id:999,full_name:'owner/sample'},deleted:true})).body.message,/Protected or unlinked/);
 assert.deepEqual(f.writes,[]);assert.equal(f.records.size,0);
});
