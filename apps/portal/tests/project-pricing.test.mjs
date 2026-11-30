import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {billingUrl,projectPricingRoutes} from '../chart/app/project-pricing.mjs';

const origin='https://portal.example.com';
const id='0b0c5e1e-7c43-4f39-9d8a-6a2b1f0e5c11';

function setup({owner=true,login='Hesham-Admin',answer}={}){
 const calls=[];
 const fetcher=async(url,options)=>{
  const body=options.body&&JSON.parse(options.body);
  calls.push({path:url.pathname,method:options.method,auth:options.headers.Authorization,body});
  const [status,data]=answer?answer(url.pathname,options.method,body):[200,{products:[]}];
  return new Response(status===204?null:JSON.stringify(data),{status});
 };
 const projects={isOwner:()=>owner,identity:()=>({login})};
 const {route,enabled}=projectPricingRoutes({projects,origin,url:'http://odootec-billing.odootec-billing.svc',token:'portal-token',fetcher});
 const call=async(method,path,body,headers={})=>{
  const req=Readable.from(body===undefined?[]:[JSON.stringify(body)]);
  Object.assign(req,{method,headers:{origin,'x-hmlab-project':'1','content-type':'application/json',...headers}});
  let out=null;const handled=await route(req,new URL('http://portal'+path),(status,b)=>{out={status,body:b};});
  return handled?out:null;
 };
 return {call,calls,enabled};
}

test('the billing URL must be HTTPS or an in-cluster Service',()=>{
 assert.equal(billingUrl(''),null);
 assert.equal(billingUrl('http://odootec-billing.odootec-billing.svc').hostname,'odootec-billing.odootec-billing.svc');
 assert.ok(billingUrl('https://billing.example.com'));
 assert.throws(()=>billingUrl('http://billing.example.com'));
 assert.throws(()=>billingUrl('https://user:pass@billing.example.com'));
});

test('only the owner reads and changes Projects prices, with the owner as the actor',async()=>{
 const {call,calls,enabled}=setup({answer:(path,method,body)=>
  method==='POST'&&body.sar==='3000'&&!body.confirmLargeChange?[409,{error:'This changes the price by more than 25%. Confirm to save it.',needsConfirmation:true,changePercent:900}]:
  method==='POST'?[201,{version:{id,sar:body.sar}}]:method==='DELETE'?[204,null]:[200,{products:[{code:'projects-small'}]}]});
 assert.equal(enabled,true);
 assert.equal(await call('GET','/api/projects'),null,'other paths are not handled');
 assert.equal((await setup({owner:false}).call('GET','/api/admin/pricing')).status,403);

 const listed=await call('GET','/api/admin/pricing');
 assert.equal(listed.status,200);
 assert.deepEqual(calls.at(-1),{path:'/api/catalogs/projects/prices',method:'GET',auth:'Bearer portal-token',body:undefined});
 assert.equal((await call('GET','/api/admin/pricing/projects-small/versions')).status,200);
 assert.equal((await call('GET','/api/admin/pricing/saas-construction/versions')).status,404,'SaaS prices are changed in the Store');

 const change={sar:'320',usd:'85',note:'Real price',actor:'someone-else',termDiscounts:{3:5}};
 assert.equal((await call('POST','/api/admin/pricing/projects-small/versions',change,{origin:'https://evil.invalid'})).status,403);
 assert.equal((await call('POST','/api/admin/pricing/projects-small/versions',change,{'x-hmlab-project':''})).status,403);
 const saved=await call('POST','/api/admin/pricing/projects-small/versions',change);
 assert.equal(saved.status,201);
 assert.deepEqual(calls.at(-1).body,{sar:'320',usd:'85',note:'Real price',actor:'github:hesham-admin'});
 const big=await call('POST','/api/admin/pricing/projects-small/versions',{...change,sar:'3000'});
 assert.equal(big.status,409);
 assert.equal(big.body.needsConfirmation,true);
 assert.equal((await call('POST','/api/admin/pricing/projects-small/versions',{...change,sar:'3000',confirmLargeChange:true})).status,201);
 assert.equal((await call('POST','/api/admin/pricing/projects-small/versions','[1]')).status,400);

 assert.equal((await call('DELETE','/api/admin/pricing/versions/'+id)).status,200);
 assert.deepEqual(calls.at(-1),{path:'/api/catalogs/projects/versions/'+id,method:'DELETE',auth:'Bearer portal-token',body:{actor:'github:hesham-admin'}});
 assert.equal((await call('DELETE','/api/admin/pricing/versions/not-a-uuid')).status,404);
});

test('a billing outage is a 502, and an unconnected portal says so',async()=>{
 const {call}=setup({answer:()=>[500,{error:'The request failed. Try again.'}]});
 assert.deepEqual(await call('GET','/api/admin/pricing'),{status:502,body:{error:'The billing service did not respond. Try again.'}});
 const {route}=projectPricingRoutes({projects:{isOwner:()=>true,identity:()=>({login:'owner'})},origin,url:'',token:''});
 let out;await route({method:'GET',headers:{}},new URL('http://portal/api/admin/pricing'),(status,body)=>{out={status,body};});
 assert.equal(out.status,503);
});
