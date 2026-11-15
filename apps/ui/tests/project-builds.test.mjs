import test from 'node:test';import assert from 'node:assert/strict';
import {parseBuilds,previewHref,selection} from '../src/branch-history.ts';
import {buildEnvironment,buildElapsed,filterBuilds,retryChecks,RetryUncertain} from '../src/project-builds.ts';
import {demoWorkspace} from '../src/demo-workspace.ts';
const builds=parseBuilds(demoWorkspace('/api/project-builds')),failed=builds.find(b=>b.phase==='failed'&&b.branch==='PRD');
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});

test('Builds routing survives refresh and preserves the selected project and branch',()=>{const u=new URL(previewHref('sample','feature/one',1,false,'builds'),'https://local.invalid');assert.deepEqual(selection(u.search),{project:'sample',branch:'feature/one',page:1,tab:'builds'});assert.equal(selection('?tab=other').tab,undefined);});
test('all build environments are searchable without mixing Production, Staging and Development',()=>{assert.deepEqual(new Set(builds.map(b=>buildEnvironment(b,'example-enterprise'))),new Set(['production','staging','development']));assert.equal(filterBuilds(builds,'example-enterprise','production','').length,2);assert.equal(filterBuilds(builds,'example-enterprise','staging','stg-example').length,1);assert.equal(filterBuilds(builds,'example-enterprise','development','MAIN').length,1);assert.ok(filterBuilds(builds,'example-enterprise','all',' invalid field ').length);assert.ok(filterBuilds(builds,'example-enterprise','all','example-developer').length);assert.equal(filterBuilds(builds,'example-enterprise','all','no-match').length,0);});
test('elapsed time stops for terminal outcomes and stays bounded for active or missing timestamps',()=>{const b={...failed,createdAt:'2026-11-10T10:00:00Z',updatedAt:'2026-11-10T10:02:03Z'};assert.equal(buildElapsed(b,Date.parse('2026-11-10T12:00:00Z')),'2m 3s');assert.equal(buildElapsed({...b,phase:'checking'},Date.parse('2026-11-10T10:00:07Z')),'0m 7s');assert.equal(buildElapsed({...b,updatedAt:'bad'}),'—');});
test('retry uses the existing guarded POST contract and does not mutate the original record',async()=>{let calls=0;const original={...failed};const id='build-'+'f'.repeat(32);const next=await retryChecks(failed,async(url,init)=>{calls++;assert.equal(url,'/api/project-builds?retry='+failed.id);assert.equal(init.method,'POST');assert.equal(init.credentials,'same-origin');assert.equal(init.headers['X-HMLAB-Project'],'1');assert.equal(init.body,undefined);return json({build:id},202);});assert.equal(next,id);assert.equal(calls,1);assert.deepEqual(failed,original);});
test('active, recovered and malformed build IDs cannot issue retry requests',async()=>{for(const b of [{...failed,phase:'checking'},{...failed,phase:'rolled_back'},{...failed,phase:'recovery_required'},{...failed,id:'../bad'}]){let calls=0;await assert.rejects(retryChecks(b,async()=>{calls++;return json({});}),/Only failed checks/);assert.equal(calls,0);}});
test('backend retry refusal surfaces once; ambiguous delivery never automatically repeats POST',async()=>{let calls=0;await assert.rejects(retryChecks(failed,async()=>{calls++;return json({error:'Wait for recovery'},409);}),/Wait for recovery/);assert.equal(calls,1);for(const result of [()=>new Response('upstream reset',{status:504}),()=>Promise.reject(Error('offline')),()=>json({})]){calls=0;await assert.rejects(retryChecks(failed,async()=>{calls++;return result();}),RetryUncertain);assert.equal(calls,1);}});

test('skipped Development builds show a fixed duration and can run full checks', async()=>{
 const skipped={...failed,phase:'skipped',development:true,createdAt:'2026-11-13T00:00:00Z',updatedAt:'2026-11-13T00:00:03Z'};
 assert.equal(buildElapsed(skipped),'0m 3s');
 const id='build-'+'f'.repeat(32);
 assert.equal(await retryChecks(skipped,async()=>json({build:id},202)),id);
});
