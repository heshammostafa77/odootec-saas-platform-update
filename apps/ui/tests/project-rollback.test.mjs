import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseRollback,rollbackCandidate,rollbackProduction} from '../src/project-rollback.ts';
import {BranchUncertain} from '../src/branch-actions.ts';

const a='a'.repeat(40),b='b'.repeat(40),preview={project:'sample',branch:'PRD',buildId:'build-'+'1'.repeat(32),from:b,fromMessage:'Broken',deployedAt:'2026-11-26T09:00:00Z',to:a,toMessage:'Good',files:[{name:'x.py',status:'modified'}],filesMayBeTruncated:false};
const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});

test('the Roll back action sits on the newest successful Production build only',()=>{
 const builds=[{id:'s',branch:'STG',environmentType:'staging',phase:'succeeded',createdAt:'2026-11-26T10:00:00Z'},
  {id:'f',branch:'PRD',environmentType:'production',phase:'failed',createdAt:'2026-11-26T09:30:00Z'},
  {id:'new',branch:'PRD',environmentType:'production',phase:'succeeded',createdAt:'2026-11-26T09:00:00Z'},
  {id:'old',branch:'PRD',environmentType:'production',phase:'succeeded',createdAt:'2026-11-25T09:00:00Z'}];
 assert.equal(rollbackCandidate(builds,'PRD').id,'new');
 assert.equal(rollbackCandidate(builds.filter(x=>x.environmentType!=='production'),'PRD'),undefined);
});
test('preview parsing refuses incomplete answers',()=>{
 assert.equal(parseRollback(preview).to,a);
 assert.throws(()=>parseRollback({...preview,to:b}),/unavailable/);assert.throws(()=>parseRollback({...preview,from:'x'}),/unavailable/);
});
test('confirm posts once with the reviewed revisions and the project confirmation header',async()=>{
 const calls=[];const result=await rollbackProduction(preview,async(url,init)=>{calls.push({url,init});return json(200,{rolledBack:true,sha:'c'.repeat(40),queued:true});});
 assert.deepEqual(result,{sha:'c'.repeat(40),queued:true});
 assert.equal(calls.length,1);assert.match(calls[0].url,/project=sample&from=b{40}&to=a{40}/);
 assert.equal(calls[0].init.method,'POST');assert.equal(calls[0].init.headers['X-HMLAB-Confirm-Project'],'sample');
});
test('a refusal shows the server reason; an unclear result is uncertain and never retried',async()=>{
 await assert.rejects(rollbackProduction(preview,async()=>json(409,{error:'A Production build is in progress.'})),/build is in progress/);
 await assert.rejects(rollbackProduction(preview,async()=>{throw Error('network');}),e=>e instanceof BranchUncertain);
 await assert.rejects(rollbackProduction(preview,async()=>json(200,{rolledBack:false})),e=>e instanceof BranchUncertain);
});
test('Builds offers Roll back to administrators on that build and explains that data is kept',()=>{
 const source=readFileSync(new URL('../src/Builds.tsx',import.meta.url),'utf8');
 assert.match(source,/const rollback=administrator&&builds\?rollbackCandidate\(builds,project\.branch\):undefined;/);
 assert.match(source,/rollback\?\.id===build\.id&&build\.id&&<button/);
 assert.match(source,/<strong>Data is kept<\/strong>/);assert.match(source,/restore its <em>Before update<\/em> backup instead: <strong>Backups<\/strong>, tick <strong>Show system backups<\/strong>, <strong>Restore…<\/strong>/);
});
