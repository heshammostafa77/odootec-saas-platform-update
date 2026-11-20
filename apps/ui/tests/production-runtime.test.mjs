import test from 'node:test';import assert from 'node:assert/strict';
import {parseRuntime,runtimeUrl,applyMail,setWorkers} from '../src/settings-data.ts';
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
test('Production runtime view parses safely',()=>{
 const v=parseRuntime({current:{cronThreads:1,smtpEgress:true},target:{cronThreads:'x'},database:{queuedMail:3,mailServers:-1},warnings:['w',5],refusals:null});
 assert.deepEqual(v.current,{cronThreads:1,smtpEgress:true});assert.deepEqual(v.target,{cronThreads:0,smtpEgress:false});
 assert.deepEqual(v.database,{overdueCrons:0,mailServers:0,queuedMail:3});assert.deepEqual(v.warnings,['w']);assert.deepEqual(v.refusals,[]);
});
test('preview URL carries only the changed setting; mail apply never sends a cron value',async()=>{
 assert.equal(new URL(runtimeUrl('shop',{cronThreads:1,smtpEgress:true}),'https://x.invalid').search,'?project=shop&cronThreads=1&smtpEgress=on');
 assert.equal(new URL(runtimeUrl('shop',{smtpEgress:false}),'https://x.invalid').search,'?project=shop&smtpEgress=off');
 await applyMail('shop',true,true,async(url,init)=>{assert.equal(init.method,'POST');assert.deepEqual(JSON.parse(init.body),{smtpEgress:true,allowQueuedMail:true});return json({applied:true,message:'Saved.'});});
 await assert.rejects(applyMail('shop',true,false,async()=>json({error:'5 queued outgoing e-mails would be sent at once'},409)),/queued outgoing/);
});
test('cron workers are saved with the HTTP workers in one request',async()=>{
 assert.throws(()=>setWorkers('shop',2,null,fetch,3),/0 to 2 cron workers/);
 await setWorkers('shop',2,null,async url=>{const q=new URL(url,'https://x.invalid').searchParams;assert.equal(q.get('cronThreads'),'1');assert.equal(q.get('allowQueuedMail'),'true');return json({workers:2,cronThreads:1});},1,true);
 await assert.rejects(setWorkers('shop',2,null,async()=>json({workers:2,cronThreads:0}),1),/confirm/);
});
