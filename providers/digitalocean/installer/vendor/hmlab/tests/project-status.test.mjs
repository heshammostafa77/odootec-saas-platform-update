import test from 'node:test';
import assert from 'node:assert/strict';
import {availabilityWindow,projectStatus} from '../chart/app/project-status.mjs';
test('incomplete monitoring history is never advertised as full-window uptime',()=>{assert.equal(availabilityWindow(1,100,30).percent,null);assert.equal(availabilityWindow(null,null,1).percent,null);assert.equal(availabilityWindow(0,289,1).percent,0);});
test('status page distinguishes live availability from missing history and caches collection',async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>({ok:true,json:async()=>({status:'success',data:{result:[]}})});
 try{let reads=0;const status=projectStatus({config:{origin:'https://portal.example.com',prometheusUrl:'http://prometheus',provisioning:{namespace:'projects',backups:{endpoint:'https://storage.example.com'}}},
  kubernetes:async path=>{reads++;return {status:200,data:path.includes('/clusters/')?{spec:{instances:1},status:{readyInstances:1}}:{status:{availableReplicas:1}}};},
  projects:async()=>[{project:'test',host:'test.example.com',workloadDeployment:'test-odoo',record:{data:{branch:'PRD'}}}],backups:{list:async()=>({backups:[{status:'completed',createdAt:'2026-11-07T15:00:00Z'}]})}});
 const data=await status('test');assert.equal(data.operational,true);assert.ok(data.averages.every(w=>w.percent===null));assert.ok(data.services[3].history.every(w=>w.percent===null));assert.equal(reads,3);await status('test');assert.equal(reads,3);
 await assert.rejects(status('unknown'),/Project unavailable/);
 }finally{globalThis.fetch=original;}
});
