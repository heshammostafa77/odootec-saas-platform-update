import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,createHash,generateKeyPairSync} from 'node:crypto';
import {Readable} from 'node:stream';
import {githubRoutes} from '../chart/app/github.mjs';
import {projectCreatorRoutes} from '../chart/app/project-creators.mjs';
import {subscriptions} from '../chart/app/subscriptions.mjs';

// Settings → Trials: the owner lists who used a free trial and gives it back once the project is gone.
const key='synthetic-trials-session',projectKey='synthetic-project-key',privateKey=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey;
const trialCode=(id,name)=>'SUB-'+createHmac('sha256',projectKey).update('trial:'+id+':'+name).digest('hex').slice(0,24).toUpperCase();
const digest=code=>'code-'+createHash('sha256').update(code).digest('hex');

function fixture(){
 const goneKey=digest(trialCode('77','gone-trial')),liveKey=digest(trialCode('88','live-trial'));
 const codes={metadata:{name:'subscription-activation-codes',resourceVersion:'5'},data:{
  'trials-77':JSON.stringify(['gone-trial']),[goneKey]:'unused',['terms-'+goneKey]:'{}',
  'trials-88':JSON.stringify(['live-trial']),[liveKey]:'live-trial:9',['project-live-trial']:liveKey,'code-other':'x'}};
 const live={metadata:{name:'project-live-trial',resourceVersion:'2',labels:{'hmlab.io/project-record':'true'}},
  data:{name:'live-trial',createdBy:'runner',createdById:'88',trial:'true',expiresAt:'2999-01-01T00:00:00Z',provisioned:'true',repositoryId:'9',fullName:'owner/live-trial'}};
 const k=async(path,body,method=body?'POST':'GET')=>{
  if(path.endsWith('/subscription-activation-codes')){
   if(method==='PATCH'){if(body.metadata.resourceVersion!==codes.metadata.resourceVersion)return {status:409};
    for(const [k2,v] of Object.entries(body.data)){if(v===null)delete codes.data[k2];else codes.data[k2]=v;}
    codes.metadata.resourceVersion=String(Number(codes.metadata.resourceVersion)+1);return {status:200,data:structuredClone(codes)};}
   return {status:200,data:structuredClone(codes)};
  }
  if(path.includes('project-record'))return {status:200,data:{items:[structuredClone(live)]}};
  return {status:404};
 };
 const config={enabled:true,owner:'owner',allowedUsers:['owner'],installationId:'1',origin:'https://portal.example.com',
  selfService:{enabled:true},provisioning:{namespace:'test',buildsEnabled:false}};
 const projects=githubRoutes({config,credentials:{clientId:'id',clientSecret:'s',appId:'1',privateKey,webhookSecret:'s',sessionKey:key,projectKey},
  kubernetes:k,html:'',projectSubscriptions:subscriptions(config,k)});
 const routes=projectCreatorRoutes({store:null,projects,origin:config.origin});
 async function call(method,user,body){
  const session=Buffer.from(JSON.stringify({...user,exp:Date.now()+60000})).toString('base64url');
  const req=Object.assign(Readable.from(body?[JSON.stringify(body)]:[]),{method,url:'/api/admin/trials',headers:{
   cookie:'__Host-hmlab_session='+session+'.'+createHmac('sha256',key).update('portal-session-v2:'+session).digest('base64url'),
   origin:config.origin,'x-hmlab-project':'1','content-type':'application/json'}});
  let result;await routes.route(req,new URL('https://portal.example.com/api/admin/trials'),(status,data)=>{result={status,body:data};});return result;
 }
 return {codes,goneKey,liveKey,call};
}

test('the owner sees each trial account with its projects; only a trial whose project is gone can be reset',async t=>{
 t.mock.method(globalThis,'fetch',async url=>{
  const {pathname}=new URL(url);
  if(pathname==='/app/installations/1')return Response.json({id:1,account:{login:'owner'}});
  if(pathname==='/app/installations/1/access_tokens')return Response.json({token:'t'});
  if(pathname==='/user/77')return Response.json({login:'gone-user',id:77});
  return Response.json({},{status:404});
 });
 const f=fixture(),owner={login:'owner',id:1};
 assert.equal((await f.call('GET',{login:'runner',id:88})).status,403,'a creator cannot read trials');
 const list=await f.call('GET',owner);
 assert.equal(list.status,200,JSON.stringify(list.body));
 assert.deepEqual(list.body.accounts.map(a=>[a.login,a.id,a.canReset,a.projects.map(p=>p.state)]),
  [['gone-user','77',true,['deleted']],['runner','88',false,['running']]]);
 assert.equal((await f.call('DELETE',owner,{id:'88',projects:['live-trial']})).status,409,'a running trial keeps its record');
 assert.equal(f.codes.data['trials-88'],JSON.stringify(['live-trial']));
 assert.equal((await f.call('DELETE',owner,{id:'77',projects:['other']})).status,409,'a stale view is refused');
 assert.equal((await f.call('DELETE',{login:'runner',id:88},{id:'77',projects:['gone-trial']})).status,403);
 const reset=await f.call('DELETE',owner,{id:'77',projects:['gone-trial']});
 assert.equal(reset.status,200,JSON.stringify(reset.body));
 assert.equal(f.codes.data['trials-77'],undefined);
 assert.equal(f.codes.data[f.goneKey],undefined,'the orphan trial code goes, so the same name can start again');
 assert.equal(f.codes.data[f.liveKey],'live-trial:9','another account\'s live code is untouched');
 assert.equal(f.codes.data['code-other'],'x');
 assert.deepEqual(reset.body.accounts.map(a=>a.id),['88']);
});
