import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,generateKeyPairSync} from 'node:crypto';
import {Readable} from 'node:stream';
import {githubRoutes} from '../chart/app/github.mjs';
import {grants,projectRole,developerCatalog,developerRequest} from '../chart/app/project-access.mjs';
import {stagingEnvironments} from '../chart/app/subscriptions.mjs';
const key='synthetic-collaborator-session',privateKey=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey;
const stage={name:'sample-stg-one',branch:'STG-one',configured:true,host:'stage.example.com'};
const clone=structuredClone;
function fixture(extra={},creators=null,services={}){
 const parent={metadata:{name:'project-sample',resourceVersion:'1',labels:{'hmlab.io/project-record':'true'}},data:{name:'sample',host:'production.example.com',repository:'https://github.com/owner/sample',fullName:'owner/sample',repositoryId:'1',branch:'PRD',provisioned:'true',stagingEnvironments:JSON.stringify([stage]),collaborators:JSON.stringify([{id:20,login:'developer',role:'developer'},{id:30,login:'admin',role:'admin'}])}};
 const other={...clone(parent),metadata:{...parent.metadata,name:'project-other'},data:{...parent.data,name:'other',collaborators:'[]'}};
 const records=[parent,other],writes=[],reads=[];
 const build=(id,branch,environment,project='sample',development=false)=>({metadata:{name:'build-'+id.repeat(32),labels:{'hmlab.io/build-record':'true'}},data:{state:JSON.stringify({id:'build-'+id.repeat(32),project,branch,environment,phase:'failed',createdAt:'2026-11-10T00:00:00Z',...(development&&{development:true})})}});
 const builds=[build('a','PRD','sample'),build('b','STG-one',stage.name),build('c','STG-other','other-stg','other'),build('d','dev-one','sample','sample',true),build('e','dev-one','other','other',true)];
 const k=async(path,body,method=body?'POST':'GET')=>{
  reads.push(path);
  if(body){writes.push({path,body,method});const r=records.find(r=>path.endsWith('/'+r.metadata.name));if(r&&method==='PATCH'){if(body.metadata.resourceVersion!==r.metadata.resourceVersion)return {status:409};Object.assign(r.data,body.data);r.metadata.resourceVersion=String(Number(r.metadata.resourceVersion)+1);return {status:200,data:clone(r)};}return {status:201,data:clone(body)};}
  if(path.includes('project-record'))return {status:200,data:{items:clone(records)}};
  if(path.includes('build-record'))return {status:200,data:{items:clone(builds)}};
  const record=[...records,...builds].find(r=>path.endsWith('/'+r.metadata.name));if(record)return {status:200,data:clone(record)};
  if(path.includes('/deployments/'))return {status:200,data:{metadata:{generation:1,annotations:{}},spec:{replicas:1,template:{metadata:{annotations:{'hmlab.io/git-revision':'PRODUCTION-SECRET'}},spec:{containers:[]}}},status:{availableReplicas:1,updatedReplicas:1,observedGeneration:1}}};
  if(path.includes('/pods?'))return {status:200,data:{items:[]}};
  const tenant=/\/secrets\/(.+)-connect$/.exec(path);
  if(tenant)return {status:200,data:{metadata:{labels:{'hmlab.io/project':tenant[1]}},data:{'signing-key':Buffer.from('stored-key-'+tenant[1]).toString('base64')}}};
  return {status:404};
 };
 const config={enabled:true,owner:'owner',allowedUsers:['owner'],installationId:'1',origin:'https://portal.example.com',provisioning:{namespace:'test',shellEnabled:true,buildsEnabled:false},prometheusUrl:'',...extra};
 const handler=githubRoutes({config,credentials:{clientId:'id',clientSecret:'synthetic',appId:'1',privateKey,webhookSecret:'synthetic',sessionKey:key,projectKey:'synthetic'},kubernetes:k,html:'',projectCreators:creators,...services});
 async function call(path,user={login:'developer',id:20},method='GET',body,headers={}){
  const session=Buffer.from(JSON.stringify({...user,exp:Date.now()+60000})).toString('base64url');
  const req=Readable.from(body===undefined?[]:[JSON.stringify(body)]);Object.assign(req,{url:path,method,headers:{cookie:'__Host-hmlab_session='+session+'.'+createHmac('sha256',key).update('portal-session-v2:'+session).digest('base64url'),origin:config.origin,'x-hmlab-project':'1',...headers}});
  let result;const headersOut={};const res={setHeader(k,v){headersOut[k]=v;},writeHead(status,h){result={status,headers:{...headersOut,...h}};},end(body){if(result)result.body=body;}};await handler(req,res,(status,body)=>{result={status,body};});return result;
 }
 return {parent,other,writes,reads,call,handler,config};
}
test('grant identity is immutable, roles are explicit, corrupt grants fail closed',()=>{
 const d={collaborators:JSON.stringify([{id:20,login:'old-name',role:'developer'}])};assert.equal(projectRole({id:20,login:'renamed'},'owner',d),'developer');assert.equal(projectRole({id:99,login:'old-name'},'owner',d),null);assert.equal(projectRole({login:'old-name'},'owner',d),null);assert.throws(()=>grants({collaborators:'[{"id":20,"login":"x","role":"owner"}]'}));
 const result=developerCatalog({name:'p',displayName:'p',repository:'repo',host:'secret',backup:'secret',revision:'secret'},[]);assert.equal(result.host,'');assert.equal(result.backup,undefined);assert.equal(result.revision,'');
});
test('Developer catalogue includes assigned Staging only, never Production fields or unassigned projects',async()=>{
 const f=fixture(),r=await f.call('/api/projects');assert.equal(r.status,200);assert.equal(r.body.administrator,false);assert.equal(r.body.createEnabled,false);assert.equal(r.body.projects.length,1);assert.equal(r.body.projects[0].branch,'STG-one');assert.equal(r.body.projects[0].canDelete,false);assert.equal(r.body.projects[0].canDeleteBranches,false);assert.equal(r.body.projects[0].staging[0].canShell,true);const root={...r.body.projects[0],staging:[]};assert.doesNotMatch(JSON.stringify(root),/production.example|PRODUCTION-SECRET|PRD/);
});
test('Developer direct URLs reject every Production read and administrative mutation before any write',async()=>{
 const f=fixture();await new Promise(r=>setImmediate(r));f.writes.length=0;
 const paths=['/api/project-commits','/api/project-monitor','/api/project-logs','/api/project-status','/api/project-storage','/api/project-backups','/api/project-backups/download','/api/project-imports','/api/project-imports/ssh','/api/project-collaborators','/api/github-users','/api/project-merge','/api/project-rollback','/api/project-mails'];
 for(const path of paths)assert.equal((await f.call(path+'?project=sample&branch=PRD')).status,403,path);
 for(const path of ['/api/projects','/api/project-branch','/api/staging-environment','/api/project-collaborators'])for(const method of ['DELETE','PATCH'])assert.equal((await f.call(path+'?project=sample&branch=STG-one',undefined,method)).status,403,path+method);
 for(const path of ['/api/project-merge','/api/project-rollback','/api/staging-fork','/api/development-branch','/api/project-builds','/api/project-backups','/api/project-imports/confirm','/api/project-imports/ssh'])assert.equal((await f.call(path+'?project=sample&branch=STG-one',undefined,'POST')).status,403,path);
 assert.equal((await f.call('/github/connect?project=sample')).status,403);assert.deepEqual(f.writes,[]);
});
test('cross-project access, recycled login, revoked ID and branch omission fail closed',async()=>{
 const f=fixture();for(const user of [{login:'developer',id:99},{login:'developer'}, {login:'stranger',id:90}])assert.equal((await f.call('/api/project-branches?project=sample',user)).status,403);
 assert.equal((await f.call('/api/project-branches?project=other')).status,403);
 assert.equal((await f.call('/api/project-logs?project=sample')).status,403);
 assert.equal((await f.call('/api/project-branches?project=sample')).status,200);
 f.parent.data.collaborators='[]';assert.equal((await f.call('/api/project-branches?project=sample')).status,403);assert.equal((await f.call('/api/projects')).body.projects.length,0);
});
test('Staging builds are filtered and guessed Production/cross-project build IDs cannot open logs',async()=>{
 const f=fixture(),r=await f.call('/api/project-builds?project=sample');assert.equal(r.status,200);assert.deepEqual(r.body.builds.map(b=>b.branch),['STG-one']);
 assert.equal((await f.call('/api/project-builds?build=build-'+'a'.repeat(32))).status,403);
 assert.equal((await f.call('/api/project-builds?build=build-'+'c'.repeat(32))).status,403);
 assert.equal((await f.call('/api/project-builds?project=other&build=build-'+'b'.repeat(32))).status,403);
 assert.equal((await f.call('/api/project-builds?build=build-'+'b'.repeat(32))).status,200);
});
test('project Admin can manage only their project; version conflicts and CSRF cannot change grants',async()=>{
 const f=fixture(),admin={login:'admin',id:30};assert.equal((await f.call('/api/project-collaborators?project=sample',admin)).status,200);assert.equal((await f.call('/api/project-collaborators?project=other',admin)).status,403);
 assert.equal((await f.call('/api/project-collaborators?project=sample',admin,'DELETE',{id:20,version:'stale'})).status,409);
 assert.equal((await f.call('/api/project-collaborators?project=sample',admin,'DELETE',{id:20,version:'1'},{origin:'https://evil.invalid'})).status,403);
 const removed=await f.call('/api/project-collaborators?project=sample',admin,'DELETE',{id:20,version:'1'});assert.equal(removed.status,200);assert.equal((await f.call('/api/project-branches?project=sample')).status,403);
 assert.equal((await f.call('/api/project-repositories',admin)).status,403);assert.equal((await f.call('/api/projects',admin,'POST')).status,403);
});
test('search and grant creation verify GitHub account ID, role changes remain project scoped',async t=>{
 const f=fixture(),admin={login:'admin',id:30};let searches=0;
 t.mock.method(globalThis,'fetch',async url=>{const u=String(url);const value=u.includes('/app/installations/')?{account:{login:'owner'}}:u.includes('/access_tokens')?{token:'synthetic'}:u.includes('/search/users')?(searches++,{items:[{id:40,login:'new-user',type:'User'}]}):{id:40,login:'new-user',type:'User',name:'New User'};return new Response(JSON.stringify(value),{status:200});});
 assert.equal((await f.call('/api/github-users?project=sample&q=ne',admin)).body.users.length,0);
 assert.equal((await f.call('/api/github-users?project=sample&q=new',admin)).body.users[0].id,40);await f.call('/api/github-users?project=sample&q=new',admin);assert.equal(searches,1);
 const body={id:40,login:'new-user',role:'developer',version:'1'};assert.equal((await f.call('/api/project-collaborators?project=sample',admin,'POST',{...body,id:41})).status,409);
 assert.equal((await f.call('/api/project-collaborators?project=sample',admin,'POST',body)).status,200);
 const added={id:40,login:'renamed-user'};assert.equal((await f.call('/api/project-branches?project=sample',added)).status,200);assert.equal((await f.call('/api/project-branches?project=other',added)).status,403);
 assert.equal((await f.call('/api/project-collaborators?project=sample',admin,'PATCH',{...body,version:'2',role:'admin'})).status,200);assert.equal((await f.call('/api/project-collaborators?project=sample',added)).status,200);
});
test('Developer Shell rejects Production and foreign projects before resolving any Pod',async()=>{
 const f=fixture(),s=Buffer.from(JSON.stringify({login:'developer',id:20,exp:Date.now()+60000})).toString('base64url'),cookie='__Host-hmlab_session='+s+'.'+createHmac('sha256',key).update('portal-session-v2:'+s).digest('base64url');
 for(const [project,branch] of [['sample','PRD'],['other','STG-one']]){let response='';const socket={destroyed:false,end(v){response=v;}};const before=f.reads.filter(p=>p.includes('/pods')).length;await f.handler.upgrade({url:'/api/project-shell/socket?'+new URLSearchParams({project,branch}),headers:{origin:f.config.origin,cookie}},socket,Buffer.alloc(0));assert.match(response,/403/);assert.equal(f.reads.filter(p=>p.includes('/pods')).length,before);}
});

test('OAuth accepts only owner or a granted immutable GitHub ID and includes ID in the signed session',async t=>{
 const f=fixture();let user={id:20,login:'new-developer-name'};
 t.mock.method(globalThis,'fetch',async url=>new Response(JSON.stringify(String(url).includes('/login/oauth/access_token')?{access_token:'synthetic'}:user),{status:200}));
 const raw=Buffer.from(JSON.stringify({state:'synthetic-state',verifier:'synthetic-verifier',exp:Date.now()+60000})).toString('base64url');
 const cookie='__Host-hmlab_oauth='+raw+'.'+createHmac('sha256',key).update('portal-session-v2:'+raw).digest('base64url');
 const r=await f.call('/github/callback?code=synthetic&state=synthetic-state',undefined,'GET',undefined,{cookie});assert.equal(r.status,303);assert.equal(r.headers.Location,'/projects');
 const session=r.headers['Set-Cookie'].find(c=>c.startsWith('__Host-hmlab_session=')).split('=')[1].split('.')[0];assert.equal(JSON.parse(Buffer.from(session,'base64url')).id,20);
 user={id:99,login:'developer'};assert.equal((await f.call('/github/callback?code=synthetic&state=synthetic-state',undefined,'GET',undefined,{cookie})).status,403);
});
test('Developer Status reads only Staging readiness; does not query Production or backups',async()=>{
 const f=fixture();await new Promise(r=>setImmediate(r));f.reads.length=0;
 const r=await f.call('/api/project-status?project=sample&branch=STG-one');assert.equal(r.status,200);assert.deepEqual(r.body.services.map(s=>s.group),['Staging']);assert.equal(r.body.services[0].name,'stage.example.com');assert.ok(!f.reads.some(p=>p.endsWith('/deployments/sample-odoo')||p.includes('/clusters/sample-db')));
});
test('removing another admin and invalid role updates use compare-and-swap; owner grant is protected',async t=>{
 const f=fixture(),admin={id:30,login:'admin'};
 t.mock.method(globalThis,'fetch',async url=>new Response(JSON.stringify(String(url).includes('/app/installations/')?{account:{login:'owner'}}:String(url).includes('/access_tokens')?{token:'synthetic'}:{id:1,login:'owner',type:'User'}),{status:200}));
 const url='/api/project-collaborators?project=sample';assert.equal((await f.call(url,admin,'POST',{id:1,login:'owner',role:'admin',version:'1'})).status,403);assert.equal((await f.call(url,admin,'POST',{id:40,login:'new-user',role:'superadmin',version:'1'})).status,400);
 const r=await f.call(url,admin,'DELETE',{id:30,version:'1'});assert.equal(r.status,200);assert.equal((await f.call(url,admin)).status,403);
});

test('authorized Staging Connect asserts the portal actor and a purpose/database without a password',async()=>{
 const f=fixture(),r=await f.call('/github/connect?project=sample&environment=STG-one');assert.equal(r.status,200);
 const encoded=/name="ticket" value="([A-Za-z0-9_.-]+)"/.exec(r.body)[1].split('.')[0];
 const [payload,mac]=/name="ticket" value="([A-Za-z0-9_.-]+)"/.exec(r.body)[1].split('.');
 const stage=/\/secrets\/(.+)-connect$/.exec(f.reads.find(p=>p.includes('/secrets/')))[1];
 assert.notEqual(stage,'sample');
 assert.equal(mac,createHmac('sha256','stored-key-'+stage).update(payload).digest('base64url'));
 const c=JSON.parse(Buffer.from(encoded,'base64url'));assert.equal(c.purpose,'odoo-connect-v2');assert.equal(c.db,'odoo');assert.equal(c.sub,'developer');assert.equal(c.aud,'stage.example.com');assert.equal(c.password,undefined);
});

test('branch log source selection preserves Staging access and restricts import logs to admins',async()=>{
 const f=fixture(),base='/api/project-logs?project=sample&branch=';
 const dependency=await f.call(base+'STG-one&source=pip');
 assert.equal(dependency.status,200);
 assert.equal(dependency.body.context,'Build build-'+'b'.repeat(32));
 assert.equal((await f.call(base+'PRD&source=pip')).status,403);
 assert.equal((await f.call(base+'STG-one&source=import')).status,403);
 assert.equal((await f.call(base+'STG-one&source=import',{login:'admin',id:30})).status,200);
 assert.equal((await f.call(base+'STG-one&source=unrecognized')).status,400);
 // A Development branch: the pip log of its own builds, with or without a running instance; never another project's.
 const admin={login:'admin',id:30};
 assert.equal((await f.call(base+'dev-one&source=pip')).status,403);
 const development=await f.call(base+'dev-one&source=pip',admin);
 assert.equal(development.status,200);
 assert.equal(development.body.context,'Build build-'+'d'.repeat(32));
 const none=await f.call(base+'dev-none&source=pip',admin);
 assert.equal(none.status,200);
 assert.match(none.body.message,/No dependency checks/);
 assert.equal((await f.call(base+'dev-one&source=import',admin)).status,404);
 assert.equal(f.writes.length,0);
});

test('Production SFTP administration rejects anonymous users and project collaborators',async()=>{
  const f=fixture();
  const path='/api/admin/production-sftp';
  for(const user of [{}, {login:'developer',id:20}, {login:'admin',id:30}]){
    for(const method of ['GET','PATCH','POST'])
      assert.equal((await f.call(path,user,method)).status,403);
  }
  assert.equal((await f.call(path,{login:'owner',id:1})).status,404);
});

test('project owners cannot delete a managed subscription or its linked workspace',async()=>{
 for(const key of ['saasOrderId','saasWorkspaceOrderId']){
  const f=fixture(),owner={login:'owner',id:1};
  f.parent.data[key]='2f1db241-4a04-4689-93a1-d17b94ac2360';
  const list=await f.call('/api/projects',owner);
  assert.equal(list.body.projects.find(project=>project.name==='sample')?.canDelete ?? false,false);
  // Their Staging and Development branches stay deletable (Production is refused by the cleanup itself).
  assert.equal(list.body.projects.find(project=>project.name==='sample')?.canDeleteBranches,true);
  const response=await f.call('/api/projects?project=sample',owner,'DELETE',undefined,{'x-hmlab-confirm-project':'sample'});
  assert.equal(response.status,409);
  assert.match(response.body.error,/protected from project deletion/);
  assert.deepEqual(f.writes,[]);
 }
});

test('owner is matched by GitHub account id when ownerId is set, so a re-registered login gains nothing',async()=>{
 const f=fixture({ownerId:1001});
 const listing=async user=>(await f.call('/api/projects',user)).body;
 // Someone who registers the owner's old login after a rename: same login, different id.
 const impostor=await listing({login:'owner',id:999});
 assert.equal(impostor.administrator,false);
 assert.equal((await f.call('/api/projects',{login:'owner',id:999},'POST')).status,403);
 // The real owner keeps access after renaming the account.
 assert.equal((await listing({login:'owner-renamed',id:1001})).administrator,true);
 // Project roles follow the same rule.
 const isOwner=s=>s.id===1001,data={collaborators:'[]'};
 assert.equal(projectRole({login:'owner',id:999},isOwner,data),null);
 assert.equal(projectRole({login:'anything',id:1001},isOwner,data),'admin');
 // Without ownerId the legacy login match still applies, and a malformed id is refused at startup.
 assert.equal((await fixture().call('/api/projects',{login:'owner',id:999})).body.administrator,true);
 assert.throws(()=>fixture({ownerId:'heshammostafa77'}),/numeric GitHub account id/);
 assert.throws(()=>fixture({ownerId:-5}),/numeric GitHub account id/);
});

test('sessions signed the pre-M4 way (no purpose prefix) are rejected',async()=>{
 const f=fixture(),session=Buffer.from(JSON.stringify({login:'owner',id:1,exp:Date.now()+60000})).toString('base64url');
 const legacy='__Host-hmlab_session='+session+'.'+createHmac('sha256',key).update(session).digest('base64url');
 const path='/github/connect?project=sample&environment=STG-one';
 assert.equal((await f.call(path,{login:'owner',id:1})).status,200);
 assert.notEqual((await f.call(path,{login:'owner',id:1},'GET',undefined,{cookie:legacy})).status,200);
});
test('Sign out clears the session cookie for same-origin POST only',async()=>{
 const f=fixture();
 const out=await f.call('/github/logout',undefined,'POST');
 assert.equal(out.status,303);assert.equal(out.headers.Location,'/projects');assert.equal(out.headers['Cache-Control'],'no-store');
 const cookies=out.headers['Set-Cookie'];assert.ok(cookies.some(c=>/^__Host-hmlab_session=; .*Max-Age=0$/.test(c)));assert.ok(cookies.some(c=>c.startsWith('__Host-hmlab_oauth=;')));
 const foreign=await f.call('/github/logout',undefined,'POST',undefined,{origin:'https://attacker.example'});
 assert.equal(foreign.status,403);
 assert.notEqual((await f.call('/github/logout',undefined,'GET'))?.status,303);
});

const creatorStore=(rows=[{id:'50',login:'creator',maxProjects:1}])=>({get:async id=>rows.find(r=>r.id===String(id))||null});
test('a project creator signs in, sees an allowance and may create new repositories only, within the limit',async t=>{
 const f=fixture({provisioning:{namespace:'test',shellEnabled:true,buildsEnabled:false,baseDomain:'example.com'}},creatorStore()),creator={login:'creator',id:50};
 const catalog=(await f.call('/api/projects',creator)).body;
 assert.deepEqual(catalog.creator,{maxProjects:1,used:0});assert.equal(catalog.createEnabled,false);assert.equal(catalog.administrator,false);assert.equal(catalog.projects.length,0);
 assert.equal((await f.call('/api/projects')).body.creator,null,'collaborators without a grant are not creators');
 const repositories=await f.call('/api/project-repositories',creator);assert.equal(repositories.status,200);
 assert.deepEqual(repositories.body.repositories,[]);assert.equal(repositories.body.installationUrl,null);
 assert.equal((await f.call('/api/project-repositories')).status,403);
 const code={code:'SUB-'+'A'.repeat(24)};
 const existing=await f.call('/api/projects?repository=1&name=owner/sample',creator,'POST',code);
 assert.equal(existing.status,403);assert.match(existing.body.error,/new repositories only/);
 assert.match((await f.call('/api/projects?newRepository=mine',undefined,'POST',code)).body.error,/Only the platform owner/);
 f.other.data.createdById='50';
 const full=await f.call('/api/projects?newRepository=mine',creator,'POST',code);
 assert.equal(full.status,409);assert.match(full.body.error,/limit of 1 projects/);
 assert.deepEqual(f.writes,[],'refused requests change nothing');
 f.other.data.deleting='true';assert.equal((await f.call('/api/projects',creator)).body.creator.used,0,'a deleted project frees its place');
});
test('OAuth accepts a project creator without any project grant',async t=>{
 const f=fixture({},creatorStore());let user={id:50,login:'creator'};
 t.mock.method(globalThis,'fetch',async url=>new Response(JSON.stringify(String(url).includes('/login/oauth/access_token')?{access_token:'synthetic'}:user),{status:200}));
 const raw=Buffer.from(JSON.stringify({state:'synthetic-state',verifier:'synthetic-verifier',exp:Date.now()+60000})).toString('base64url');
 const cookie='__Host-hmlab_oauth='+raw+'.'+createHmac('sha256',key).update('portal-session-v2:'+raw).digest('base64url');
 const r=await f.call('/github/callback?code=synthetic&state=synthetic-state',undefined,'GET',undefined,{cookie});assert.equal(r.status,303);assert.equal(r.headers.Location,'/projects');
 user={id:51,login:'creator'};assert.equal((await f.call('/github/callback?code=synthetic&state=synthetic-state',undefined,'GET',undefined,{cookie})).status,403,'the grant binds the GitHub ID, not the login');
});
test('owner notifications name the creator, project and repository, and whether GitHub access is granted',async t=>{
 const f=fixture();Object.assign(f.other.data,{createdBy:'creator',createdById:'50',createdAt:'2026-11-20T10:00:00Z',fullName:'owner/other',repository:'https://github.com/owner/other'});
 let collaborator=404;const asked=[];
 t.mock.method(globalThis,'fetch',async url=>{const u=String(url);asked.push(u);
  if(u.includes('/collaborators/'))return new Response(collaborator===204?null:'{}',{status:collaborator});
  return new Response(JSON.stringify(u.includes('/access_tokens')?{token:'synthetic'}:{account:{login:'owner'}}),{status:200});});
 let [notice,...rest]=await f.handler.creatorNotifications();assert.equal(rest.length,0,'projects without a creator are not listed');
 assert.deepEqual(notice,{id:'project-created:other:2026-11-20T10:00:00Z',type:'project-created',creator:'creator',project:'other',repository:'owner/other',
  repositoryUrl:'https://github.com/owner/other',accessUrl:'https://github.com/owner/other/settings/access',createdAt:'2026-11-20T10:00:00Z',deleting:false,githubAccess:'missing'});
 assert.ok(asked.some(u=>u.endsWith('/repos/owner/other/collaborators/creator')));
 collaborator=204;assert.equal((await f.handler.creatorNotifications())[0].githubAccess,'missing','a negative answer is cached for a minute');
});
test('a creator sees whether they can reach their own repository; others never get the waiting banner',async t=>{
 const f=fixture(),creator={login:'creator',id:50};
 Object.assign(f.other.data,{createdBy:'creator',createdById:'50',createdAt:'2026-11-20T10:00:00Z',fullName:'owner/other',
  collaborators:JSON.stringify([{id:50,login:'creator',role:'admin'}])});
 let collaborator=404;
 t.mock.method(globalThis,'fetch',async url=>{const u=String(url);
  if(u.includes('/collaborators/'))return new Response(collaborator===204?null:'{}',{status:collaborator});
  return new Response(JSON.stringify(u.includes('/access_tokens')?{token:'synthetic'}:{account:{login:'owner'}}),{status:200});});
 const waiting=await f.call('/api/project-github-access?project=other',creator);
 assert.equal(waiting.status,200);assert.equal(waiting.body.required,true);assert.equal(waiting.body.repository,'owner/other');assert.equal(waiting.body.githubAccess,'missing');
 collaborator=204;assert.equal((await f.call('/api/project-github-access?project=other&refresh=1',creator)).body.githubAccess,'missing','re-asked at most every 10 seconds');
 assert.deepEqual((await f.call('/api/project-github-access?project=sample',{login:'owner'})).body,{required:false},'the owner and other Admins never wait');
 assert.equal((await f.call('/api/project-github-access?project=other')).status,403,'no access to another project');
 assert.equal((await f.call('/api/project-github-access?project=other',creator,'POST')).status,405);
});

test('self-service: any GitHub account signs in and gets a creator allowance with a one-week Community trial',async t=>{
 const releases={odooReleases:[{id:'20-enterprise',version:'20.0',edition:'Enterprise',image:'x',addonsPath:'/a',sharedStateConfigMap:'s'}]};
 const f=fixture({selfService:{enabled:true,trialDays:30},provisioning:{namespace:'test',shellEnabled:true,buildsEnabled:false,baseDomain:'example.com',odooImage:'odoo:20',...releases}}),stranger={login:'stranger',id:77};
 const catalog=(await f.call('/api/projects',stranger)).body;
 assert.deepEqual(catalog.creator,{maxProjects:3,used:0,trial:{days:7,maxProjects:1,used:0,releases:['20-community']}},'trials are capped at seven days');
 assert.equal(catalog.createEnabled,false);assert.equal(catalog.projects.length,0,'a new user sees no other project');
 const enterprise=await f.call('/api/projects?newRepository=mine',stranger,'POST',{releaseId:'20-enterprise'});
 assert.equal(enterprise.status,400);assert.match(enterprise.body.error,/Community editions only/);
 assert.equal((await f.call('/api/projects?repository=1&name=owner/sample',stranger,'POST',{})).status,403,'existing repositories stay owner-only');
 Object.assign(f.other.data,{createdById:'77',trial:'true'});
 const second=await f.call('/api/projects?newRepository=mine',stranger,'POST',{});
 assert.equal(second.status,409);assert.match(second.body.error,/free trial is already in use/);
 assert.equal((await f.call('/api/projects',stranger)).body.creator.trial.used,1);
 assert.deepEqual(f.writes,[],'refused requests change nothing');
 const off=fixture();assert.equal((await off.call('/api/projects',stranger)).body.creator,null,'off unless enabled');
});
test('self-service: a used trial and a full platform are refused before anything is created',async()=>{
 const reserved=[];const projectSubscriptions={reserveTrial:async(...args)=>{reserved.push(args);return false;}};
 const f=fixture({selfService:{enabled:true,maxTrials:1},provisioning:{namespace:'test',shellEnabled:true,buildsEnabled:false,baseDomain:'example.com',odooImage:'odoo:20'}},null,{projectSubscriptions}),stranger={login:'stranger',id:77};
 const used=await f.call('/api/projects?newRepository=mine',stranger,'POST',{});
 assert.equal(used.status,409);assert.match(used.body.error,/used your free trial/);
 const [code,name,id,limit,terms]=reserved[0];assert.match(code,/^SUB-[A-F0-9]{24}$/);assert.deepEqual([name,id,limit,terms],['mine',77,1,{days:7,staging:1,development:1}]);
 await f.call('/api/projects?newRepository=mine',stranger,'POST',{});assert.equal(reserved[1][0],code,'a retry derives the same trial code');
 f.other.data.trial='true';
 const full=await f.call('/api/projects?newRepository=mine',stranger,'POST',{});
 assert.equal(full.status,409);assert.match(full.body.error,/Free trials are full/);assert.equal(reserved.length,2);
 assert.deepEqual(f.writes,[]);
});
test('OAuth accepts any GitHub account when self-service is on',async t=>{
 const f=fixture({selfService:{enabled:true}});const user={id:77,login:'stranger'};
 t.mock.method(globalThis,'fetch',async url=>new Response(JSON.stringify(String(url).includes('/login/oauth/access_token')?{access_token:'synthetic'}:user),{status:200}));
 const raw=Buffer.from(JSON.stringify({state:'synthetic-state',verifier:'synthetic-verifier',exp:Date.now()+60000})).toString('base64url');
 const cookie='__Host-hmlab_oauth='+raw+'.'+createHmac('sha256',key).update('portal-session-v2:'+raw).digest('base64url');
 const r=await f.call('/github/callback?code=synthetic&state=synthetic-state',undefined,'GET',undefined,{cookie});assert.equal(r.status,303);assert.equal(r.headers.Location,'/projects');
});

const accountStore=(rows={})=>({rows,get:async id=>rows[id]||null,save:async(p,sealed,scopes)=>{rows[p.id]={id:String(p.id),login:p.login,sealedToken:sealed,scopes:scopes.join(',')};},remove:async id=>{delete rows[id];}});
const customerConfig={selfService:{enabled:true},customerRepositories:{enabled:true},provisioning:{namespace:'test',shellEnabled:true,buildsEnabled:false,baseDomain:'example.com',odooImage:'odoo:20'}};
const oauthCookie=extra=>{const raw=Buffer.from(JSON.stringify({state:'synthetic-state',verifier:'synthetic-verifier',exp:Date.now()+60000,...extra})).toString('base64url');return '__Host-hmlab_oauth='+raw+'.'+createHmac('sha256',key).update('portal-session-v2:'+raw).digest('base64url');};
const signedCookie=(name,value)=>{const raw=Buffer.from(JSON.stringify(value)).toString('base64url');return name+'='+raw+'.'+createHmac('sha256',key).update('portal-session-v2:'+raw).digest('base64url');};
test('customer repositories: a creator connects their own GitHub with repo and webhook scopes, bound to their session',async t=>{
 const accounts=accountStore(),f=fixture(customerConfig,null,{githubAccounts:accounts}),stranger={login:'cust',id:77};
 assert.deepEqual((await f.call('/api/projects',stranger)).body.creator.github,{connected:false});
 const start=await f.call('/github/connect-repositories',stranger);assert.equal(start.status,303);
 const target=new URL(start.headers.Location);assert.equal(target.searchParams.get('scope'),'repo admin:repo_hook read:org');assert.equal(target.searchParams.get('code_challenge_method'),'S256');
 assert.equal((await f.call('/github/connect-repositories',{login:'owner',id:1})).status,403,'the owner keeps the App installation');
 let scope='repo,admin:repo_hook,read:org',user=stranger;
 t.mock.method(globalThis,'fetch',async url=>new Response(JSON.stringify(String(url).includes('/login/oauth/access_token')?{access_token:'gho_customer',scope}:user),{status:200}));
 const session=signedCookie('__Host-hmlab_session',{...stranger,exp:Date.now()+60000});
 const callback=extra=>f.call('/github/callback?code=synthetic&state=synthetic-state',undefined,'GET',undefined,{cookie:oauthCookie({purpose:'repositories',uid:77,...extra})+'; '+session});
 user={login:'someone-else',id:78};assert.equal((await callback()).status,403,'a different GitHub account cannot attach its token');assert.equal(accounts.rows[78],undefined);
 user=stranger;scope='repo';assert.equal((await callback()).status,403,'missing webhook scope');
 scope='repo,admin:repo_hook';assert.equal((await callback({uid:99})).status,403,'the flow is bound to the user who started it');
 const done=await callback();assert.equal(done.status,303);assert.equal(done.headers.Location,'/projects?github=connected');
 assert.match(accounts.rows[77].sealedToken,/^v1\./);assert.doesNotMatch(JSON.stringify(accounts.rows),/gho_customer/);
 assert.deepEqual((await f.call('/api/projects',stranger)).body.creator.github,{connected:true});
});
test('customer repositories: project calls use only the linking creator\'s token, and creating needs a connection',async t=>{
 const {sealToken}=await import('../chart/app/customer-github.mjs');
 const accounts=accountStore({77:{id:'77',login:'cust',sealedToken:sealToken('synthetic','77','gho_customer')}});
 const f=fixture(customerConfig,null,{githubAccounts:accounts});
 Object.assign(f.other.data,{githubAccount:'user',githubUserId:'77',fullName:'cust/other',repositoryId:'9'});
 const seen=[];t.mock.method(globalThis,'fetch',async(url,options)=>{seen.push([String(url),options.headers.Authorization]);return new Response('[]',{status:200});});
 assert.equal((await f.call('/api/project-branches?project=other',{login:'owner',id:1})).status,200);
 assert.deepEqual(seen,[['https://api.github.com/repos/cust/other/branches?per_page=100&page=1','Bearer gho_customer']]);
 delete accounts.rows[77];
 const revoked=await f.call('/api/project-branches?project=other',{login:'owner',id:1});assert.equal(revoked.status,409);assert.match(revoked.body.error,/reconnect GitHub/);
 const create=await f.call('/api/projects?newRepository=mine&account=cust',{login:'cust',id:77},'POST',{});
 assert.equal(create.status,409);assert.match(create.body.error,/Connect your GitHub account first/);
});
test('customer repositories: the repository webhook verifies a per-repository secret and finds the project by repository ID',async()=>{
 const {repositoryHookSecret}=await import('../chart/app/customer-github.mjs');
 const f=fixture(customerConfig,null,{githubAccounts:accountStore()});
 Object.assign(f.other.data,{githubAccount:'user',githubUserId:'77',fullName:'cust/other',repositoryId:'9'});
 const deliver=(event,secretFor=event.repository.id,headers={})=>{const raw=JSON.stringify(event);const sig='sha256='+createHmac('sha256',repositoryHookSecret('synthetic',String(secretFor))).update(raw).digest('hex');
  const req=Readable.from([Buffer.from(raw)]);Object.assign(req,{url:'/github/repo-webhook',method:'POST',headers:{'x-hub-signature-256':sig,'x-github-event':'push',...headers}});
  let out;const res={setHeader(){},writeHead(status){out={status};},end(){}};return f.handler(req,res,(status,body)=>{out={status,body};}).then(()=>out);};
 const push={repository:{id:9,full_name:'owner/sample'},ref:'refs/heads/PRD',after:'a'.repeat(40),deleted:true};
 assert.equal((await deliver(push,10)).status,401,'another repository\'s secret is rejected');
 const removed=await deliver(push);assert.equal(removed.status,200);assert.match(removed.body.message,/Protected/,'matched the customer project by ID, not the forged name');
 assert.match((await deliver({...push,repository:{id:12345}})).body.message,/Push ignored/);
 assert.match((await deliver(push,9,{'x-github-event':'ping'})).body.message,/Event ignored/);
 assert.equal((await fixture({})).config.customerRepositories,undefined);
});
test('a trial project Admin applies a subscription code; others, non-trials and bad codes are refused',async()=>{
 let accept=true;const calls=[];
 const projectSubscriptions={upgradeTrial:async(...a)=>{calls.push(a);return accept;},terms:async()=>({months:12,staging:2,development:3})};
 const f=fixture({provisioning:{namespace:'test',shellEnabled:true,buildsEnabled:false,baseDomain:'example.com'}},null,{projectSubscriptions});
 Object.assign(f.other.data,{trial:'true',subscriptionCode:'SUB-'+'E'.repeat(24),expiresAt:new Date(Date.now()+3*86400000).toISOString(),stagingLimit:'1',developmentLimit:'1',
  collaborators:JSON.stringify([{id:77,login:'cust',role:'admin'},{id:78,login:'dev',role:'developer'}])});
 const code={code:' sub-'+'a'.repeat(24)+' '};
 assert.equal((await f.call('/api/project-subscription?project=other',{login:'dev',id:78},'POST',code,{'content-type':'application/json'})).status,403,'a Developer cannot');
 assert.equal((await f.call('/api/project-subscription?project=other',{login:'cust',id:77},'POST',code,{origin:'https://evil.invalid','content-type':'application/json'})).status,403);
 assert.equal((await f.call('/api/project-subscription?project=other',{login:'cust',id:77},'GET')).status,405);
 assert.equal((await f.call('/api/project-subscription?project=other',{login:'cust',id:77},'POST',{code:'nope'},{'content-type':'application/json'})).status,400);
 accept=false;assert.match((await f.call('/api/project-subscription?project=other',{login:'cust',id:77},'POST',code,{'content-type':'application/json'})).body.error,/invalid, already used/);
 accept=true;const done=await f.call('/api/project-subscription?project=other',{login:'cust',id:77},'POST',code,{'content-type':'application/json'});
 assert.equal(done.status,200);assert.deepEqual(calls.at(-1),['other','SUB-'+'E'.repeat(24),'SUB-'+'A'.repeat(24),'1']);
 assert.equal(f.other.data.trial,null);assert.equal(f.other.data.subscriptionCode,'SUB-'+'A'.repeat(24));
 assert.deepEqual([f.other.data.stagingLimit,f.other.data.developmentLimit],['2','3']);
 assert.ok(Date.parse(f.other.data.expiresAt)>Date.now()+300*86400000,'twelve months from the current expiry');
 assert.equal((await f.call('/api/projects',{login:'cust',id:77})).body.projects[0].trial,false);
 assert.equal((await f.call('/api/project-subscription?project=other',{login:'cust',id:77},'POST',code,{'content-type':'application/json'})).status,409,'no longer a trial');
});
test('customer repositories: a rename is confirmed with GitHub by ID and recorded; a forged name is ignored; old names still get the token',async t=>{
 const {sealToken,repositoryHookSecret}=await import('../chart/app/customer-github.mjs');
 const accounts=accountStore({77:{id:'77',login:'cust',sealedToken:sealToken('synthetic','77','gho_customer')}});
 const f=fixture(customerConfig,null,{githubAccounts:accounts});
 Object.assign(f.other.data,{githubAccount:'user',githubUserId:'77',fullName:'cust/other',repositoryId:'9',repository:'https://github.com/cust/other'});
 let current={id:9,full_name:'cust/other',html_url:'https://github.com/cust/other'};const seen=[];
 t.mock.method(globalThis,'fetch',async(url,options)=>{seen.push([String(url),options.headers.Authorization]);return new Response(JSON.stringify(String(url).endsWith('/repositories/9')?current:[]),{status:200});});
 const deliver=event=>{const raw=JSON.stringify(event);const sig='sha256='+createHmac('sha256',repositoryHookSecret('synthetic','9')).update(raw).digest('hex');
  const req=Readable.from([Buffer.from(raw)]);Object.assign(req,{url:'/github/repo-webhook',method:'POST',headers:{'x-hub-signature-256':sig,'x-github-event':'push'}});
  const res={setHeader(){},writeHead(){},end(){}};return f.handler(req,res,()=>{});};
 const push=name=>({repository:{id:9,full_name:name},ref:'refs/heads/main',after:'b'.repeat(40)});
 await deliver(push('attacker/elsewhere'));
 assert.equal(f.other.data.fullName,'cust/other','a forged name in the payload changes nothing when GitHub disagrees');
 current={id:9,full_name:'cust-org/shop',html_url:'https://github.com/cust-org/shop'};
 await deliver(push('cust-org/shop'));
 assert.deepEqual([f.other.data.fullName,f.other.data.repository,f.other.data.previousFullName],['cust-org/shop','https://github.com/cust-org/shop','cust/other']);
 assert.ok(seen.some(([u,a])=>u==='https://api.github.com/repositories/9'&&a==='Bearer gho_customer'),'confirmed with the creator token by ID');
 seen.length=0;assert.equal((await f.call('/api/project-branches?project=other',{login:'owner',id:1})).status,200);
 assert.equal(seen[0][0],'https://api.github.com/repos/cust-org/shop/branches?per_page=100&page=1','calls use the new name');
});
test('first sign-in: a new creator goes straight on to Connect GitHub; collaborators, connected and postponed users do not; Cancel lands on Projects',async t=>{
 const {sealToken}=await import('../chart/app/customer-github.mjs');
 const accounts=accountStore(),f=fixture(customerConfig,null,{githubAccounts:accounts});let user={id:77,login:'cust'};
 t.mock.method(globalThis,'fetch',async url=>new Response(JSON.stringify(String(url).includes('/login/oauth/access_token')?{access_token:'synthetic'}:user),{status:200}));
 const signIn=(extra='')=>f.call('/github/callback?code=synthetic&state=synthetic-state',undefined,'GET',undefined,{cookie:oauthCookie({})+extra});
 assert.equal((await signIn()).headers.Location,'/github/connect-repositories','a brand-new user');
 assert.equal((await signIn('; hmlab_connect_later=1')).headers.Location,'/projects','postponed after Cancel');
 accounts.rows[77]={id:'77',login:'cust',sealedToken:sealToken('synthetic','77','gho_x')};
 assert.equal((await signIn()).headers.Location,'/projects','already connected');
 user={id:20,login:'developer'};assert.equal((await signIn()).headers.Location,'/projects','a collaborator is never prompted');
 user={id:77,login:'cust'};delete accounts.rows[77];
 const off=fixture({...customerConfig,customerRepositories:{enabled:false}},null,{githubAccounts:accounts});
 assert.equal((await off.call('/github/callback?code=synthetic&state=synthetic-state',undefined,'GET',undefined,{cookie:oauthCookie({})})).headers.Location,'/projects','off unless customer repositories are on');
 const cancel=await f.call('/github/callback?error=access_denied&state=synthetic-state',undefined,'GET',undefined,{cookie:oauthCookie({purpose:'repositories',uid:77})});
 assert.equal(cancel.status,303);assert.equal(cancel.headers.Location,'/projects');assert.match(String(cancel.headers['Set-Cookie']),/hmlab_connect_later=1/);
 assert.equal((await f.call('/github/callback?error=access_denied&state=other',undefined,'GET',undefined,{cookie:oauthCookie({purpose:'repositories',uid:77})})).status,400,'a mismatched state is still refused');
});
test('expired trials no longer fill the platform; list mode never deletes; delete mode removes only due trials',async()=>{
 const reserved=[];const projectSubscriptions={reserveTrial:async(...a)=>{reserved.push(a);return false;},retire:async()=>{}};
 const base={namespace:'test',shellEnabled:true,buildsEnabled:false,baseDomain:'example.com',odooImage:'odoo:20'};
 const f=fixture({selfService:{enabled:true,maxTrials:1},provisioning:base},null,{projectSubscriptions}),stranger={login:'stranger',id:77};
 Object.assign(f.other.data,{trial:'true',createdById:'50',expiresAt:new Date(Date.now()-86400000).toISOString()});
 const attempt=await f.call('/api/projects?newRepository=mine',stranger,'POST',{});
 assert.doesNotMatch(attempt.body.error,/Free trials are full/,'an expired trial no longer holds a place');assert.equal(reserved.length,1);
 const item=(await f.call('/api/projects',{login:'owner',id:1})).body.projects.find(p=>p.name==='other');
 assert.equal(item.trial,true);assert.equal(Date.parse(item.trialRemovesAt),Date.parse(f.other.data.expiresAt)+14*86400000);
 assert.deepEqual(await f.handler.removeDueTrials(Date.now()+30*86400000),[],'list mode (the default) removes nothing');
 assert.ok(!f.writes.some(w=>w.body?.data?.deleting),'and starts no deletion');
 const g=fixture({selfService:{enabled:true,trialCleanup:'delete'},provisioning:base},null,{projectSubscriptions});
 Object.assign(g.other.data,{trial:'true',createdById:'50',expiresAt:new Date(Date.now()-86400000).toISOString()});
 await g.handler.removeDueTrials();assert.ok(!g.writes.some(w=>w.body?.data?.deleting),'still within the grace period');
 await g.handler.removeDueTrials(Date.now()+30*86400000);
 assert.ok(g.writes.some(w=>w.path.endsWith('/project-other')&&w.body?.data?.deleting==='true'),'a due trial goes through Delete Project');
 assert.ok(!g.writes.some(w=>w.path.endsWith('/project-sample')&&w.body?.data?.deleting),'paid projects are never touched');
});
test('Delete Project returns at once and runs in the background; a second click says it is already deleting; only Delete Project marks are resumed',async()=>{
 const f=fixture({provisioning:{namespace:'test',shellEnabled:true,buildsEnabled:false,baseDomain:'example.com'}},null,{projectSubscriptions:{retire:async()=>{}}});
 const owner={login:'owner',id:1},del=(name,confirm=name)=>f.call('/api/projects?project='+name,owner,'DELETE',undefined,{'x-hmlab-confirm-project':confirm});
 assert.equal((await del('other','wrong')).status,400);
 const first=await del('other');
 assert.equal(first.status,202);assert.equal(first.body.deleting,'other');assert.match(first.body.message,/Deletion started/);
 const marks=f.writes.filter(w=>w.path.endsWith('/project-other')&&w.method==='PATCH');
 assert.deepEqual(marks.map(w=>w.body.data),[{deleting:'true',projectDeletion:'requested'}]);
 const again=await del('other');
 assert.equal(again.status,202);assert.match(again.body.message,/already being deleted/);
 assert.equal(f.writes.filter(w=>w.path.endsWith('/project-other')&&w.method==='PATCH').length,1,'no second mark');
 Object.assign(f.parent.data,{deleting:'true'});
 assert.deepEqual(await f.handler.resumeDeletions(),['other'],'a deletion marked elsewhere (SaaS retirement, demos) is never resumed here');
 Object.assign(f.parent.data,{projectDeletion:'requested',saasOrderId:'7'});
 assert.deepEqual(await f.handler.resumeDeletions(),['other'],'SaaS projects are never resumed here');
});
test('the owner sees which GitHub user created a project; no one else receives createdBy',async()=>{
 const f=fixture(),owner={login:'owner',id:1};
 Object.assign(f.parent.data,{createdBy:'creator',createdById:'50',collaborators:JSON.stringify([{id:50,login:'creator',role:'admin'},{id:20,login:'developer',role:'developer'}])});
 f.other.data.createdBy='Owner';
 const own=(await f.call('/api/projects',owner)).body.projects;
 assert.equal(own.find(p=>p.name==='sample').createdBy,'creator');
 assert.equal(own.find(p=>p.name==='other').createdBy,undefined,'a project the owner created is the owner\'s');
 for(const user of [{login:'creator',id:50},{login:'developer',id:20}])
  assert.doesNotMatch(JSON.stringify((await f.call('/api/projects',user)).body.projects),/createdBy/,user.login);
 f.parent.data.createdBy='not a login';
 assert.equal((await f.call('/api/projects',owner)).body.projects.find(p=>p.name==='sample').createdBy,undefined);
});

// Pentest findings CR1 and CR2 (2026-11-23): server-side sign-out and __Host- cookie names.
const memoryRevocations=()=>{const rows=new Map(),calls=[];return {rows,calls,load:async since=>[...rows].filter(([,at])=>at>since).map(([subject,at])=>({subject,at:String(at)})),revoke:async(subject,at)=>{calls.push(subject);rows.set(subject,Math.max(rows.get(subject)||0,at));},prune:async before=>{for(const [s,at] of rows)if(at<=before)rows.delete(s);}};};
const tick=()=>new Promise(r=>setImmediate(r));
test('Sign out revokes a copied session cookie on the server, for that person only (CR1)',async()=>{
 const store=memoryRevocations(),f=fixture({},null,{sessionRevocations:store});await tick();
 const path='/github/connect?project=sample&environment=STG-one',owner={login:'owner',id:1,iat:Date.now()-5000};
 assert.equal((await f.call(path,owner)).status,200);
 assert.equal((await f.call('/github/logout',owner,'POST')).status,303);
 assert.deepEqual(store.calls,['id:1']);
 assert.notEqual((await f.call(path,owner)).status,200,'the copied cookie is refused after sign-out');
 assert.notEqual((await f.call(path,{login:'owner',id:1})).status,200,'a session without iat counts as older');
 assert.equal((await f.call(path,{login:'owner',id:1,iat:Date.now()+1})).status,200,'a new sign-in works');
 assert.equal((await f.call(path,{login:'developer',id:20,iat:Date.now()-5000})).status,200,'other people stay signed in');
 const restarted=fixture({},null,{sessionRevocations:store});await tick();
 assert.notEqual((await restarted.call(path,owner)).status,200,'a restarted portal still refuses it');
});
test('Sign out without a session store still revokes in memory, and clears old cookie names',async()=>{
 const f=fixture(),path='/github/connect?project=sample&environment=STG-one',owner={login:'owner',id:1,iat:Date.now()-5000};
 const out=await f.call('/github/logout',owner,'POST');
 for(const name of ['__Host-hmlab_session','__Host-hmlab_oauth','hmlab_session','hmlab_oauth'])assert.ok(out.headers['Set-Cookie'].some(c=>c.startsWith(name+'=;')&&/Max-Age=0$/.test(c)),name);
 assert.notEqual((await f.call(path,owner)).status,200);
});
test('Session cookies use the __Host- prefix and the old names are ignored (CR2)',async t=>{
 const f=fixture(),path='/github/connect?project=sample&environment=STG-one';
 const value=Buffer.from(JSON.stringify({login:'owner',id:1,iat:Date.now(),exp:Date.now()+60000})).toString('base64url');
 const signed=value+'.'+createHmac('sha256',key).update('portal-session-v2:'+value).digest('base64url');
 assert.notEqual((await f.call(path,undefined,'GET',undefined,{cookie:'hmlab_session='+signed})).status,200,'old cookie name refused');
 assert.equal((await f.call(path,undefined,'GET',undefined,{cookie:'__Host-hmlab_session='+signed})).status,200);
 const login=await f.call('/github/login',undefined,'GET');
 assert.match(String(login.headers['Set-Cookie']),/^__Host-hmlab_oauth=[^;]+; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=600$/);
 t.mock.method(globalThis,'fetch',async url=>new Response(JSON.stringify(String(url).includes('/login/oauth/access_token')?{access_token:'synthetic'}:{id:20,login:'developer'}),{status:200}));
 const before=Date.now(),r=await f.call('/github/callback?code=synthetic&state=synthetic-state',undefined,'GET',undefined,{cookie:oauthCookie()});
 const issued=r.headers['Set-Cookie'].find(c=>c.startsWith('__Host-hmlab_session='));
 assert.doesNotMatch(issued,/Domain=/i);assert.match(issued,/; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=28800$/);
 const data=JSON.parse(Buffer.from(issued.split('=')[1].split('.')[0],'base64url'));assert.ok(data.iat>=before&&data.iat<=Date.now());assert.equal(data.exp-data.iat,28800000);
});

// Security audit 2026-11-28 (access.build-retry-rebuild-cross-project-id): the build id that is
// authorized is the build id that is acted on.
test('build retry and rebuild cannot pair an own build id with another project\'s build id',async()=>{
 const f=fixture(),admin={login:'admin',id:30},own='build-'+'a'.repeat(32),foreign='build-'+'c'.repeat(32);
 for(const action of ['retry','rebuild']){
  const before=f.writes.length;
  const mixed=await f.call('/api/project-builds?project=sample&build='+own+'&'+action+'='+foreign,admin,'POST');
  assert.equal(mixed.status,400,action);assert.match(mixed.body.error,/one build identifier/);
  assert.equal(f.writes.length,before,action+': nothing written');
  assert.equal((await f.call('/api/project-builds?project=sample&'+action+'='+foreign,admin,'POST')).status,403,action+': foreign id alone is refused');
  assert.equal((await f.call('/api/project-builds?'+action+'='+foreign,admin,'POST')).status,403,action+': without project, the build\'s own project decides');
 }
 assert.equal((await f.call('/api/project-builds?project=sample&build='+own+'&build='+own,admin)).status,200,'a repeated build parameter is one identifier');
});
test('Connect as needs the v3 module; a v1 verifier would ignore the user, so it is refused',async()=>{
 const owner={login:'owner',id:1},path='/github/connect?project=sample&environment=STG-one&as=7';
 let supported=false;const probed=[];
 const f=fixture({},null,{connectProbe:async host=>{probed.push(host);return supported;}});
 const refused=await f.call(path,owner);
 assert.equal(refused.status,409);assert.match(refused.body.error,/without Connect as/);assert.deepEqual(probed,['stage.example.com']);
 assert.equal((await f.call(path.replace('&as=7',''),owner)).status,200,'plain Connect does not need the probe');
 assert.equal(probed.length,1);
 supported=true;
 const opened=await f.call(path,owner);assert.equal(opened.status,200);
 const payload=JSON.parse(Buffer.from(/name="ticket" value="([A-Za-z0-9_-]+)\./.exec(opened.body)[1],'base64url'));
 assert.equal(payload.purpose,'odoo-connect-v3');assert.equal(payload.user,7);
});
test('backups of a managed SaaS subscription are the platform owner\'s only, even for a project Admin grant',async()=>{
 const f=fixture({},null,{});const admin={login:'admin',id:30};
 assert.notEqual((await f.call('/api/project-backups?project=sample&branch=PRD',admin)).body?.error,'Only the platform owner can access subscription backups.');
 f.parent.data.saasOrderId='00000000-0000-4000-8000-000000000001';
 for(const [path,method] of [['/api/project-backups','GET'],['/api/project-backups/download','GET'],['/api/project-backups','POST']]){
  const r=await f.call(path+'?project=sample&branch=PRD&id=backup-x',admin,method);
  assert.equal(r.status,403,path+method);assert.match(r.body.error,/platform owner/);
 }
 assert.notEqual((await f.call('/api/project-backups?project=sample&branch=PRD',{login:'owner',id:1})).body?.error,'Only the platform owner can access subscription backups.');
});
test('a name that belonged to a deleted project (backups kept, record gone) cannot be claimed again (audit run 3)',async()=>{
 const seen=[];const backupObjectStore={keys:async prefix=>{seen.push(prefix);return prefix==='portal/taken/'?['portal/taken/backup-x.zip']:[];},list:async()=>[]};
 const provisioning={namespace:'test',shellEnabled:true,buildsEnabled:false,baseDomain:'example.com',odooImage:'odoo:20',
  backups:{enabled:true,endpoint:'https://s3.example.com',bucket:'backups',prefix:'portal',existingSecret:'backup-key'}};
 const f=fixture({selfService:{enabled:true},provisioning},null,{backupObjectStore}),stranger={login:'stranger',id:77};
 const refused=await f.call('/api/projects?newRepository=taken',stranger,'POST',{});
 assert.equal(refused.status,409);assert.match(refused.body.error,/belonged to a deleted project/);
 assert.ok(seen.includes('portal/taken/'));
 assert.deepEqual(f.writes,[],'nothing is created for a deleted name');
 const fresh=await f.call('/api/projects?newRepository=fresh',stranger,'POST',{});
 assert.doesNotMatch(String(fresh.body?.error),/belonged to a deleted project/,'an unused name is not affected');
});
test('on a managed SaaS subscription, imports, SSH access, size and runtime are the platform owner\'s only (audit run 3)',async()=>{
 const f=fixture();const admin={login:'admin',id:30};
 f.parent.data.saasOrderId='00000000-0000-4000-8000-000000000001';
 for(const [path,method] of [['/api/project-imports','GET'],['/api/project-imports/confirm','POST'],['/api/project-imports/restore','POST'],['/api/project-imports/ssh','POST'],['/api/project-ssh-access','GET'],['/api/project-size','GET'],['/api/project-runtime','GET']]){
  const r=await f.call(path+'?project=sample&branch=PRD',admin,method);
  assert.equal(r.status,403,path+method);assert.match(r.body.error,/platform owner/,path);
 }
 assert.notEqual((await f.call('/api/project-size?project=sample&branch=PRD',{login:'owner',id:1})).body?.error,'Only the platform owner can manage a subscription.');
 delete f.parent.data.saasOrderId;
 assert.notEqual((await f.call('/api/project-size?project=sample&branch=PRD',admin)).body?.error,'Only the platform owner can manage a subscription.','ordinary projects are unchanged');
});
test('on a managed SaaS subscription, a non-owner grant cannot change it, grant access or Connect (audit run 6)',async()=>{
 const f=fixture();const admin={login:'admin',id:30};
 f.parent.data.saasOrderId='00000000-0000-4000-8000-000000000001';
 for(const [path,method] of [['/github/connect','GET'],['/api/project-collaborators','POST'],['/api/project-collaborators','PATCH'],['/api/project-collaborators','DELETE'],
   ['/api/projects','PATCH'],['/api/project-rollback','POST'],['/api/project-merge','POST'],['/api/staging-fork','POST'],['/api/development-branch','POST'],['/api/staging-environment','DELETE'],
   ['/api/project-branch','DELETE'],['/api/project-builds','POST']]){
  const r=await f.call(path+'?project=sample&branch=PRD',admin,method,method==='GET'?undefined:{});
  assert.equal(r.status,403,path+' '+method);assert.match(r.body.error,/platform owner/,path+' '+method);
 }
 assert.deepEqual(f.writes,[],'nothing is written');
 for(const path of ['/api/project-status','/api/project-logs','/api/project-collaborators'])
  assert.notEqual((await f.call(path+'?project=sample&branch=PRD',admin)).body?.error,'Only the platform owner can manage a subscription.',path+' stays readable');
 assert.notEqual((await f.call('/github/connect?project=sample',{login:'owner',id:1})).body?.error,'Only the platform owner can manage a subscription.','the owner keeps Connect');
 delete f.parent.data.saasOrderId;
 assert.notEqual((await f.call('/github/connect?project=sample',admin)).body?.error,'Only the platform owner can manage a subscription.','ordinary projects are unchanged');
});
test('a free trial keeps the default size: its Admin cannot grow disks (audit run 3)',async()=>{
 const f=fixture();const admin={login:'admin',id:30};f.parent.data.trial='true';
 const r=await f.call('/api/project-size?project=sample',admin,'POST',{preset:'large'},{'content-type':'application/json'});
 assert.equal(r.status,409);assert.match(r.body.error,/Free trials keep the default size/);
 assert.deepEqual(f.writes,[]);
});
