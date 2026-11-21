import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {projectCreatorStore,projectCreatorRoutes,validCreatorLimit,selfServiceSettings,trialRemovalDate} from '../chart/app/project-creators.mjs';

const origin='https://portal.example.com';
function memoryStore(rows=[]){
 return {rows,async get(id){return rows.find(r=>r.id===String(id))||null;},async list(){return rows;},
  async grant(p,max,by){rows.push({id:String(p.id),login:p.login,maxProjects:max,grantedBy:by});},
  async setLimit(id,max){const r=rows.find(r=>r.id===String(id));if(r)r.maxProjects=max;return Boolean(r);},
  async revoke(id){rows.splice(rows.findIndex(r=>r.id===String(id)),1);}};
}
function routes(store,{owner=true}={}){
 const projects={isOwner:()=>owner,identity:()=>({login:'owner',id:1}),isOwnerIdentity:p=>p.id===1,creatorUsage:async()=>2,
  lookupGithubUser:async login=>login==='missing'?null:{id:login==='owner'?1:40,login}};
 const {route}=projectCreatorRoutes({store,projects,origin});
 return async(method,body,headers={})=>{const req=Readable.from(body===undefined?[]:[JSON.stringify(body)]);
  Object.assign(req,{method,headers:{origin,'x-hmlab-project':'1','content-type':'application/json',...headers}});
  let out;await route(req,new URL('http://portal/api/admin/project-creators'),(status,b)=>{out={status,body:b};});return out;};
}

test('the creator store fails closed before scripts/project-creators.psql is applied',async()=>{
 const missing=projectCreatorStore(async()=>{throw Object.assign(Error('relation does not exist'),{code:'42P01'});});
 assert.equal(await missing.get(40),null);assert.deepEqual(await missing.list(),[]);
 const other=projectCreatorStore(async()=>{throw Object.assign(Error('connection refused'),{code:'ECONNREFUSED'});});
 await assert.rejects(other.get(40));
 const queries=[];const store=projectCreatorStore(async(sql,args)=>{queries.push([sql,args]);return {rows:[],rowCount:1};});
 assert.equal(await store.get(0),null);assert.equal(queries.length,0,'invalid IDs never reach the database');
 await store.grant({id:40,login:'sara'},3,'owner');assert.deepEqual(queries[0][1],[40,'sara',3,'owner']);
 assert.ok([1,3,20].every(validCreatorLimit));assert.ok(![0,21,2.5,'3',null].some(validCreatorLimit));
});

test('only the owner manages project creators, with a same-origin request and a valid limit',async()=>{
 const store=memoryStore(),call=routes(store);
 assert.equal((await routes(store,{owner:false})('GET')).status,403);
 assert.equal((await call('POST',{login:'sara'},{origin:'https://evil.invalid'})).status,403);
 assert.equal((await call('POST',{login:'sara',maxProjects:0})).status,422);
 assert.equal((await call('POST',{login:'missing'})).status,404);
 assert.equal((await call('POST',{login:'owner'})).status,409);
 const granted=await call('POST',{login:'sara'});assert.equal(granted.status,200);
 assert.deepEqual(granted.body.creators,[{id:'40',login:'sara',maxProjects:3,grantedBy:'owner',used:2}]);
 assert.equal((await call('PATCH',{id:'40',maxProjects:5})).body.creators[0].maxProjects,5);
 assert.equal((await call('PATCH',{id:'41',maxProjects:5})).status,404);
 assert.equal((await call('PUT',{})).status,405);
 assert.deepEqual((await call('DELETE',{id:'40'})).body.creators,[]);
});
test('notifications are owner only and read-only',async()=>{
 const call=async(owner,method='GET')=>{let out;const {route}=projectCreatorRoutes({store:memoryStore(),origin,projects:{isOwner:()=>owner,creatorNotifications:async()=>[{id:'n'}]}});
  await route({method,headers:{}},new URL('http://portal/api/admin/notifications'),(status,body)=>{out={status,body};});return out;};
 assert.equal((await call(false)).status,403);assert.equal((await call(true,'POST')).status,405);
 assert.deepEqual((await call(true)).body,{notifications:[{id:'n'}]});
});
test('self-service is off unless enabled, and a trial never runs longer than a week',()=>{
 assert.equal(selfServiceSettings(undefined),null);assert.equal(selfServiceSettings({enabled:'true'}),null);
 assert.deepEqual(selfServiceSettings({enabled:true}),{maxProjects:3,trialProjects:1,trialDays:7,trialStaging:1,trialDevelopment:1,maxTrials:10,trialRetentionDays:14,trialCleanup:'list',trialEditions:['Community']});
 assert.equal(selfServiceSettings({enabled:true,trialDays:30}).trialDays,7);assert.equal(selfServiceSettings({enabled:true,trialDays:3}).trialDays,3);
 assert.equal(selfServiceSettings({enabled:true,maxProjects:99}).maxProjects,3);assert.equal(selfServiceSettings({enabled:true,trialProjects:0}).trialProjects,0);
});
test('an expired trial is due for removal after the grace period; cleanup defaults to list only',()=>{
 const settings=selfServiceSettings({enabled:true}),now=Date.parse('2026-12-01T00:00:00Z');
 assert.equal(settings.trialCleanup,'list');assert.equal(selfServiceSettings({enabled:true,trialCleanup:'delete'}).trialCleanup,'delete');
 assert.equal(selfServiceSettings({enabled:true,trialRetentionDays:500}).trialRetentionDays,14);
 assert.equal(trialRemovalDate({trial:'true',expiresAt:'2026-11-28T00:00:00Z'},settings,now),'2026-12-12T00:00:00.000Z');
 assert.equal(trialRemovalDate({trial:'true',expiresAt:'2026-12-05T00:00:00Z'},settings,now),null,'not expired yet');
 assert.equal(trialRemovalDate({expiresAt:'2026-11-28T00:00:00Z'},settings,now),null,'paid projects are never due');
 assert.equal(trialRemovalDate({trial:'true',expiresAt:'2026-11-28T00:00:00Z'},null,now),null,'self-service off');
});
