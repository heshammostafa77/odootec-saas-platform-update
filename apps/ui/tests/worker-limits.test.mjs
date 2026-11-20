import test from 'node:test';import assert from 'node:assert/strict';
import {parseWorkerLimits,workerLimitProblem,workerLimitParams,workerLimitsEqual} from '../src/worker-limits.ts';
import {setWorkers} from '../src/settings-data.ts';
import {parseCatalog} from '../src/projects.ts';import {demoCatalog} from '../src/demo.ts';
const limits={memorySoftMiB:400,memoryHardMiB:512,timeCpu:60,timeReal:120,request:65536};
const json=data=>new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});
test('catalogue keeps worker limits, suggestions and pod memory; invalid limits become Odoo defaults',()=>{
 const p=parseCatalog(demoCatalog).projects[0];assert.equal(p.workerLimits,null);assert.equal(p.podMemoryMiB,1024);assert.equal(p.workerLimitDefaults.memorySoftMiB,416);
 assert.deepEqual(parseWorkerLimits(limits),limits);assert.equal(parseWorkerLimits({...limits,request:'1'}),null);assert.equal(parseWorkerLimits(null),null);
 assert.ok(workerLimitsEqual(limits,{...limits}));assert.ok(!workerLimitsEqual(limits,null));
});
test('the form checks the same rules as the server before sending',()=>{
 const pod={workers:2,cronThreads:0,podMemoryMiB:1024};
 assert.equal(workerLimitProblem(limits,pod),'');
 assert.match(workerLimitProblem(limits,{...pod,cronThreads:1}),/Lower the memory soft limit to 288 MiB/);
 assert.match(workerLimitProblem({...limits,timeCpu:NaN},pod),/CPU time limit must be 10 to 3600 seconds/);
 assert.match(workerLimitProblem({...limits,memoryHardMiB:300},pod),/higher than the soft limit/);
 assert.match(workerLimitProblem({...limits,memoryHardMiB:2048},pod),/at most 864 MiB/);
});
test('limits are sent with HTTP workers and never with threaded mode',async()=>{
 const seen=[];const fetcher=async url=>{const q=new URL(url,'https://local.invalid').searchParams;seen.push(q);return json({workers:Number(q.get('workers'))});};
 await setWorkers('example',2,limits,fetcher);await setWorkers('example',0,limits,fetcher);
 assert.equal(seen[0].get('limitMemorySoft'),'400');assert.equal(seen[0].get('limitRequest'),'65536');
 assert.equal(seen[1].get('limitMemorySoft'),null);assert.deepEqual(Object.keys(workerLimitParams(limits)).length,5);
});
