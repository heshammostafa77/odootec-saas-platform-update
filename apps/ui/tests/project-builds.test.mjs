import test from 'node:test';import assert from 'node:assert/strict';
import {parseBuilds,previewHref,selection} from '../src/branch-history.ts';
import {buildEnvironment,buildElapsed,cancelBuild,cancellable,filterBuilds,rebuildable,rebuildBuild,retryChecks,RetryUncertain} from '../src/project-builds.ts';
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

test('Rebuild is offered only for the newest finished Development or Staging build of a branch',async()=>{
 const id=n=>'build-'+String(n).repeat(32);
 const base={sha:'a'.repeat(40),message:'',commitMessage:'',author:'',updatedAt:'2026-11-17T01:00:00Z'};
 const stg={...base,id:id(1),environment:'p-stg-1',branch:'STG',phase:'succeeded',environmentType:'staging',createdAt:'2026-11-17T01:00:00Z'};
 const older={...stg,id:id(2),createdAt:'2026-11-16T01:00:00Z'};
 const dev={...base,id:id(3),environment:'p',branch:'feature',phase:'succeeded',development:true,environmentType:'development',createdAt:'2026-11-17T01:00:00Z'};
 const prd={...base,id:id(4),environment:'p',branch:'PRD',phase:'succeeded',environmentType:'production',createdAt:'2026-11-17T01:00:00Z'};
 const all=[stg,older,dev,prd];
 assert.equal(rebuildable(stg,all,'p'),true);assert.equal(rebuildable(dev,all,'p'),true);
 assert.equal(rebuildable(older,all,'p'),false);assert.equal(rebuildable(prd,all,'p'),false);
 assert.equal(rebuildable(stg,[...all,{...stg,id:id(5),phase:'checking',createdAt:'2026-11-17T00:00:00Z'}],'p'),false);
 let calls=0;const next=await rebuildBuild(stg,async(url,init)=>{calls++;assert.equal(url,'/api/project-builds?rebuild='+stg.id);assert.equal(init.method,'POST');assert.equal(init.headers['X-HMLAB-Project'],'1');return json({build:id(6),freshData:true},202);});
 assert.equal(next,id(6));assert.equal(calls,1);
 await assert.rejects(rebuildBuild(stg,async()=>json({error:'A build for this branch is still running.'},409)),/still running/);
 await assert.rejects(rebuildBuild(stg,async()=>json({})),RetryUncertain);
});

test('a passed build with install warnings is shown yellow with its warning lines', async()=>{
  const {parseBuilds,buildStatus}=await import('../src/branch-history.ts');
  const [build]=parseBuilds({builds:[{id:'build-'+'a'.repeat(32),sha:'a'.repeat(40),branch:'PRD',phase:'succeeded',message:'Checks passed',createdAt:'2026-11-17T10:00:00Z',
    warnings:["Cannot install e2e_extra: KeyError: 'ir.model.access' while loading e2e_extra/security/ir.model.access.csv",42]}]});
  assert.deepEqual(build.warnings,["Cannot install e2e_extra: KeyError: 'ir.model.access' while loading e2e_extra/security/ir.model.access.csv"]);
  assert.equal(buildStatus(build).tone,'warning');
  assert.equal(buildStatus({...build,warnings:[]}).tone,'passed');
});
test('a build note is read and does not turn a passed build yellow', async()=>{
  const {parseBuilds,buildStatus}=await import('../src/branch-history.ts');
  const [build]=parseBuilds({builds:[{id:'build-'+'a'.repeat(32),sha:'a'.repeat(40),branch:'PRD',phase:'succeeded',createdAt:'2026-11-17T10:00:00Z',warnings:[],notes:['171 files were left out',7]}]});
  assert.deepEqual(build.notes,['171 files were left out']);
  assert.equal(buildStatus(build).tone,'passed');
});
import {freshDataWarning} from '../src/project-builds.ts';import {readFileSync} from 'node:fs';
test('Rebuild with fresh data asks first and says what is replaced and what is kept',()=>{
 const w=freshDataWarning('STG-1','PRD');
 assert.equal(w.title,'Rebuild STG-1 with fresh data?');
 assert.match(w.body,/replaces the current database of Staging STG-1 with a fresh, neutralized copy of Production \(PRD\)/);
 assert.match(w.body,/since its last copy are lost/);assert.match(w.body,/rollback snapshot .* is kept, and Production is not changed/);
 assert.equal(w.confirm,'Replace STG-1 data and rebuild');
 const source=readFileSync(new URL('../src/Builds.tsx',import.meta.url),'utf8');
 assert.match(source,/onClick=\{\(\)=>type==='staging'\?setConfirmFresh\(build\):void retry\(build,true\)\}/,'only Staging asks; Development rebuilds use a new database anyway');
});
test('Cancel is offered only before a build changes its environment and posts one guarded request',async()=>{
 const id='build-'+'c'.repeat(32),b={...failed,id,phase:'checking'};
 assert.deepEqual(['queued','copying','checking','upgrading','deploying','failed','succeeded'].map(phase=>cancellable({...b,phase})),[true,true,true,false,false,false,false]);
 assert.equal(cancellable({...b,id:'../bad'}),false);
 let calls=0;await cancelBuild(b,async(url,init)=>{calls++;assert.equal(url,'/api/project-builds?cancel='+id);assert.equal(init.method,'POST');assert.equal(init.headers['X-HMLAB-Project'],'1');return json({build:id,phase:'failed'});});assert.equal(calls,1);
 await assert.rejects(cancelBuild(b,async()=>json({error:'This build is changing its environment now and cannot be cancelled. Wait for it to finish.'},409)),/cannot be cancelled/);
 await assert.rejects(cancelBuild(b,async()=>json({build:'build-'+'d'.repeat(32)})),RetryUncertain);
 await assert.rejects(cancelBuild({...b,phase:'upgrading'},async()=>{throw Error('no request');}),/no longer be cancelled/);
});
