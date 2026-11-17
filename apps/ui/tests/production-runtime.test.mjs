import test from 'node:test';import assert from 'node:assert/strict';
import {parseRuntime,runtimeUrl,applyRuntime} from '../src/settings-data.ts';
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
test('Production runtime view parses safely',()=>{
 const v=parseRuntime({current:{cronThreads:1,smtpEgress:true},target:{cronThreads:'x'},database:{queuedMail:3,mailServers:-1},warnings:['w',5],refusals:null});
 assert.deepEqual(v.current,{cronThreads:1,smtpEgress:true});assert.deepEqual(v.target,{cronThreads:0,smtpEgress:false});
 assert.deepEqual(v.database,{overdueCrons:0,mailServers:0,queuedMail:3});assert.deepEqual(v.warnings,['w']);assert.deepEqual(v.refusals,[]);
});
test('preview URL carries the target and apply posts it with the queued-mail choice',async()=>{
 assert.equal(new URL(runtimeUrl('shop',{cronThreads:1,smtpEgress:true}),'https://x.invalid').search,'?project=shop&cronThreads=1&smtpEgress=on');
 assert.throws(()=>applyRuntime('shop',3,true,false),/0 to 2/);
 await applyRuntime('shop',1,true,true,async(url,init)=>{assert.equal(init.method,'POST');assert.deepEqual(JSON.parse(init.body),{cronThreads:1,smtpEgress:true,allowQueuedMail:true});return json({applied:true,message:'Saved.'});});
 await assert.rejects(applyRuntime('shop',1,true,false,async()=>json({error:'5 queued outgoing e-mails would be sent at once'},409)),/queued outgoing/);
});
