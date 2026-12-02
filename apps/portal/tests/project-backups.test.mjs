import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {readFileSync} from 'node:fs';
import {signedS3} from '../chart/app/backup-s3.mjs';
import {projectBackups} from '../chart/app/project-backups.mjs';
const config={provisioning:{namespace:'test',postgresImage:'postgres',backups:{enabled:true,endpoint:'https://s3.example.com',bucket:'backups',prefix:'portal',existingSecret:'backup-key',schedule:'0 1 * * *'}}};
const pilot={project:'sample',workloadDeployment:'sample-odoo',record:{data:{name:'sample',branch:'PRD',provisioned:'true',odooVersion:'20.0'}}};
function fixture(){
 const writes=[];const k=async(path,body,method)=>{
  if(body){writes.push({path,body,method});return {status:method==='PATCH'?200:201,data:body};}
  if(path.includes('/deployments/'))return {status:200,data:{spec:{template:{metadata:{annotations:{'hmlab.io/git-revision':'a'.repeat(40)}}}}}};
  if(path.includes('/clusters/'))return {status:200,data:{status:{image:'postgres18'}}};
  return {status:200,data:{items:[]}};
 };
 const entries=[{id:'backup-owned',project:'sample',key:'portal/sample/backup-owned.zip',size:3,sha256:'abc',createdAt:'2026-11-07T10:00:00Z',type:'manual'}];
 let gets=0;const store={list:async()=>entries,json:async key=>entries.find(entry=>entry.key?.replace(/\.zip$/,'.json')===key) || null,get:async()=>{gets++;const r=Readable.from(['ZIP']);r.statusCode=200;return r;}};
 return {writes,entries,get gets(){return gets;},service:projectBackups({kubernetes:k,config,projects:async()=>[pilot],hasBuild:async()=>false,store})};
}
test('unknown branches (Development, unconfigured Staging) cannot create or download backups',async()=>{
 const f=fixture();
 await assert.rejects(f.service.create('sample','STG'),/Production and configured Staging/);
 await assert.rejects(f.service.download('sample','main','backup-owned',{}),/Production and configured Staging/);
 assert.equal(f.writes.length,0);assert.equal(f.gets,0);
});
test('download rejects arbitrary S3 paths and unknown backup ids before storage access',async()=>{
 const f=fixture();
 await assert.rejects(f.service.download('sample','PRD','../other/private',{}),/identifier/);
 await assert.rejects(f.service.download('sample','PRD','backup-unknown',{}),/not found/);
 assert.equal(f.gets,0);
});
test('manual job contains only the project database credentials and does not change Odoo',async()=>{
 const f=fixture();await f.service.create('sample','PRD','Before changes');
 const [policy,creation]=f.writes;
 const job=creation.body, pod=job.spec.template.spec;
 assert.match(creation.path,/\/jobs$/);
 assert.deepEqual(policy.body.spec.podSelector.matchLabels,{'hmlab.io/job-database':'sample'});
 assert.deepEqual(policy.body.spec.egress[0].to,[{podSelector:{matchLabels:{'cnpg.io/cluster':'sample-db'}}}]);
 assert.equal(job.spec.template.metadata.labels['hmlab.io/job-database'],'sample');
 assert.equal(pod.automountServiceAccountToken,false);
 assert.equal(pod.containers[0].env.find(e=>e.name==='PGHOST').value,'sample-db-rw');
 assert.equal(pod.containers[0].env.find(e=>e.name==='PGPASSWORD').valueFrom.secretKeyRef.name,'sample-db-app');
 assert.ok(f.writes.every(w=>!w.path.includes('/deployments')));
});
test('automatic scheduling includes production projects only and uses Forbid concurrency',async()=>{
 const f=fixture();await f.service.reconcile();
 const cron=f.writes.at(-1).body;
 assert.equal(cron.kind,'CronJob');assert.equal(cron.spec.concurrencyPolicy,'Forbid');assert.equal(cron.spec.timeZone,'Etc/UTC');
 assert.equal(cron.spec.jobTemplate.spec.template.metadata.labels['hmlab.io/job-database'],'sample');
 assert.equal(cron.spec.jobTemplate.spec.template.spec.containers[0].env.find(e=>e.name==='BACKUP_TYPE').value,'automatic');
});
test('S3 signing binds path and query and refuses plaintext endpoints',()=>{
 const settings={endpoint:'https://s3.example.com:9000',bucket:'backups',accessKey:'test',secretKey:'secret'};
 const a=signedS3(settings,'portal/sample/a.zip',{},new Date('2026-11-07T00:00:00Z'));
 assert.equal(a.url.pathname,'/backups/portal/sample/a.zip');assert.match(a.headers.Authorization,/SignedHeaders=host;x-amz-content-sha256;x-amz-date/);
 assert.notEqual(a.headers.Authorization,signedS3(settings,'portal/other/a.zip',{},new Date('2026-11-07T00:00:00Z')).headers.Authorization);
 assert.throws(()=>signedS3({...settings,endpoint:'http://s3.example.com'}),/HTTPS/);
});


test('retired subscription lists verified final backup without querying runtime jobs',async()=>{
 const f=fixture();
 const backup={id:'final-sample-123456789abc',createdAt:'2026-11-09T10:00:00Z',size:3,sha256:'a'.repeat(64)};
 f.entries.push({...backup,type:'final',branch:'PRD',project:'sample',key:'portal/sample/'+backup.id+'.zip'},
   {...backup,id:'foreign',type:'final',branch:'PRD',project:'other'});
 const receipt={phase:'retired',backup,verifiedAt:'2026-11-09T10:01:00Z'};
 const result=await f.service.subscriptionList(pilot,receipt);
 assert.deepEqual(result.backups,[{...backup,type:'final',status:'completed',verifiedAt:receipt.verifiedAt}]);
 assert.equal(f.gets,0);
 f.entries.pop();
 f.entries.pop();
 assert.equal((await f.service.subscriptionList(pilot,receipt)).backups[0].status,'unavailable');
});

test('pre-update backups are listed as restorable like other portal backups',async()=>{
 const f=fixture();
 f.entries.push({id:'update-'+'c'.repeat(32),project:'sample',branch:'PRD',database:'odoo',version:'20.0',format:'odoo-sql-zip',
  revision:'a'.repeat(40),sha256:'b'.repeat(64),key:'portal/sample/update-'+'c'.repeat(32)+'.zip',size:1024,type:'update',createdAt:'2026-11-09T10:00:00Z'});
 const [row]=(await f.service.subscriptionList(pilot,null)).backups;
 assert.equal(row.type,'update');
 assert.equal(row.restorable,true);
});

test('managed restores require the original scoped archive and a matching final receipt',async()=>{
 const f=fixture();
 const entry={id:'backup-test',project:'sample',branch:'PRD',database:'odoo',
  version:'20.0',format:'odoo-sql-zip',revision:'a'.repeat(40),sha256:'b'.repeat(64),
  key:'portal/sample/backup-test.zip',size:1024,type:'automatic',createdAt:'2026-11-09T10:00:00Z'};
 f.entries.push(entry);
 assert.equal((await f.service.subscriptionList(pilot,null)).backups[0].restorable,true);
 assert.deepEqual(await f.service.restoreSource(pilot,null,entry.id),
  {id:entry.id,key:entry.key,sha256:entry.sha256,size:entry.size,revision:entry.revision});
 await assert.rejects(f.service.restoreSource(pilot,null,'backup-other'),{status:422});
 entry.project='other';
 await assert.rejects(f.service.restoreSource(pilot,null,entry.id),{status:422});
 entry.project='sample';
 entry.type='final';
 entry.databaseUid='test-db-uid';
 const retirement={phase:'retired',databaseUid:entry.databaseUid,backup:entry,verifiedAt:'2026-11-09T11:00:00Z'};
 await assert.rejects(f.service.restoreSource(pilot,null,entry.id),{status:422});
 await assert.rejects(f.service.restoreSource(pilot,{...retirement,databaseUid:'other'},entry.id),{status:422});
 assert.equal((await f.service.subscriptionList(pilot,retirement)).backups[0].restorable,true);
 assert.equal((await f.service.restoreSource(pilot,retirement,entry.id)).key,entry.key);
});
test('retired-subscription deletion verifies kept archives and removes every other stored object',async()=>{
 const {createHash}=await import('node:crypto');
 const body='ZIPDATA',sha=createHash('sha256').update(body).digest('hex');
 const removed=[];
 const keys=['portal/sample/final-a.zip','portal/sample/final-a.json','portal/sample/auto-1.zip','portal/sample/auto-1.json','portal/sample/orphan.zip'];
 const store={keys:async prefix=>keys.filter(k=>k.startsWith(prefix)),remove:async key=>removed.push(key),
  get:async()=>{const r=Readable.from([body]);r.statusCode=200;return r;}};
 const service=projectBackups({kubernetes:async()=>({status:200,data:{items:[]}}),config,projects:async()=>[pilot],hasBuild:async()=>false,store});
 const good={id:'final-a',project:'sample',key:'portal/sample/final-a.zip',size:body.length,sha256:sha,type:'final',createdAt:'2026-11-10T00:00:00Z'};
 assert.deepEqual(await service.verifyEntry('sample',good),{id:'final-a',type:'final',createdAt:good.createdAt,size:body.length,sha256:sha});
 await assert.rejects(service.verifyEntry('sample',{...good,sha256:'0'.repeat(64)}),/checksum did not match/);
 await assert.rejects(service.verifyEntry('sample',{...good,key:'portal/other/final-a.zip'}),/metadata is incomplete/);
 assert.equal(await service.removeExcept('sample',['final-a']),2);
 assert.deepEqual(removed,['portal/sample/auto-1.zip','portal/sample/auto-1.json','portal/sample/orphan.zip']);
});

test('a manual backup records the GitHub login of the person who took it; system backups record none',async()=>{
 const f=fixture();await f.service.create('sample','PRD','Before changes','octo-cat');
 const env=f.writes.find(w=>w.body.kind==='Job'||w.path.endsWith('/jobs')).body.spec.template.spec.containers[0].env;
 assert.equal(env.find(e=>e.name==='BACKUP_CREATED_BY').value,'octo-cat');
 assert.equal(env.find(e=>e.name==='BACKUP_TYPE').value,'manual');
 const g=fixture();await g.service.create('sample','PRD','No user');
 const plain=g.writes.find(w=>w.path.endsWith('/jobs')).body.spec.template.spec.containers[0].env;
 assert.equal(plain.some(e=>e.name==='BACKUP_CREATED_BY'),false);
 await assert.rejects(fixture().service.create('sample','PRD','x','bad login!'),/Invalid backup creator/);
});

test('the backup list says when a build or rollout blocks Create Backup',async()=>{
 const store={list:async()=>[],json:async()=>null,get:async()=>{throw Error('unused');}};
 for (const [hasBuild,building] of [[async()=>true,true],[async()=>false,false],[async()=>{throw Error('builds unavailable');},false]]) {
  const service=projectBackups({kubernetes:async()=>({status:200,data:{items:[]}}),config,projects:async()=>[pilot],hasBuild,store});
  const listed=await service.list('sample');
  assert.equal(listed.building,building);
  assert.equal(listed.running,false);
 }
});

function stagingFixture(entries=[]){
 const writes=[],removed=[];const stage={...pilot,project:'sample-stg-abc',parentStateName:'project-sample',workloadDeployment:'sample-stg-abc-odoo',record:{data:{...pilot.record.data,branch:'STG-1'}}};
 const k=async(path,body,method)=>{
  if(body){writes.push({path,body,method});return {status:method==='PATCH'?200:201,data:body};}
  if(path.includes('/deployments/'))return {status:200,data:{spec:{template:{metadata:{annotations:{'hmlab.io/git-revision':'b'.repeat(40)}}}}}};
  if(path.includes('/clusters/'))return {status:200,data:{status:{image:'postgres18'}}};
  return {status:200,data:{items:[]}};
 };
 const listed=[];
 const store={list:async project=>{listed.push(project);return project==='sample-stg-abc'?entries:[];},json:async()=>null,get:async()=>{const r=Readable.from(['ZIP']);r.statusCode=200;return r;},remove:async key=>{removed.push(key);}};
 return {writes,removed,listed,service:projectBackups({kubernetes:k,config,projects:async()=>[pilot],hasBuild:async()=>false,store,stages:async parent=>parent.project==='sample'?[stage]:[],now:()=>Date.parse('2026-11-26T12:00:00Z')})};
}
test('a configured Staging environment gets manual backups of its own database, listed without a daily schedule',async()=>{
 const f=stagingFixture([{id:'backup-sample-stg-abc-x',project:'sample-stg-abc',key:'portal/sample-stg-abc/backup-sample-stg-abc-x.zip',size:3,sha256:'abc',createdAt:'2026-11-26T10:00:00Z',type:'manual'}]);
 const created=await f.service.create('sample','STG-1','before test','owner');
 assert.match(created.id,/^backup-sample-stg-abc-/);
 const job=f.writes.find(w=>w.path.endsWith('/jobs')).body,env=Object.fromEntries(job.spec.template.spec.containers[0].env.filter(e=>e.value!==undefined).map(e=>[e.name,e.value]));
 assert.deepEqual({project:job.metadata.labels['hmlab.io/project'],PGHOST:env.PGHOST,BACKUP_PROJECT:env.BACKUP_PROJECT,BACKUP_BRANCH:env.BACKUP_BRANCH,BACKUP_TYPE:env.BACKUP_TYPE},
  {project:'sample-stg-abc',PGHOST:'sample-stg-abc-db-rw',BACKUP_PROJECT:'sample-stg-abc',BACKUP_BRANCH:'STG-1',BACKUP_TYPE:'manual'});
 const list=await f.service.list('sample','STG-1');
 assert.equal(list.staging,true);assert.equal(list.schedule,'');assert.match(list.retention,/no daily backups/);
 assert.deepEqual(list.backups.map(b=>b.id),['backup-sample-stg-abc-x']);
 assert.ok(f.listed.every(p=>p==='sample-stg-abc'),'never lists Production backups for Staging');
 const headers={};await f.service.download('sample','STG-1','backup-sample-stg-abc-x',{writeHead:(code,h)=>Object.assign(headers,h),on(){},destroy(){},write(){},end(){},once(){},emit(){},removeListener(){}});
 assert.match(headers['Content-Disposition'],/sample-stg-abc-backup-sample-stg-abc-x\.zip/);
});
test('the scheduler prunes Staging backups after 7 days and never creates a daily Staging job',async()=>{
 const old={id:'backup-sample-stg-abc-old',project:'sample-stg-abc',createdAt:'2026-11-18T10:00:00Z',type:'manual'},
  fresh={id:'backup-sample-stg-abc-new',project:'sample-stg-abc',createdAt:'2026-11-25T10:00:00Z',type:'import'},
  final={id:'final-x',project:'sample-stg-abc',createdAt:'2026-01-01T00:00:00Z',type:'final'};
 const f=stagingFixture([old,fresh,final]);
 await f.service.reconcile();
 assert.deepEqual(f.removed,['portal/sample-stg-abc/backup-sample-stg-abc-old.zip','portal/sample-stg-abc/backup-sample-stg-abc-old.json']);
 const crons=f.writes.filter(w=>w.path.endsWith('/cronjobs'));
 assert.deepEqual(crons.map(w=>w.body.metadata.name),['sample-daily']);
});
test('deleting a Staging branch removes its stored backups with the environment',()=>{
 const github=readFileSync(new URL('../chart/app/github.mjs',import.meta.url),'utf8');
 assert.match(github,/cleanup:async pilot=>\{await deleteEnvironment\([^)]*\);if\(backups&&pilot\.parentStateName\)await backups\.removeExcept\(pilot\.project,\[\]\);\}/);
 assert.match(github,/stages:async parent=>stagingEnvironments\(parent\.record\.data\)\.filter\(s=>s\.configured&&!s\.deleting&&!s\.legacy\)\.map\(s=>stagingPilot\(parent,s\)\)/);
});
test('Settings > Delete Staging also removes that Staging\'s stored backups (audit run 6)',()=>{
 const github=readFileSync(new URL('../chart/app/github.mjs',import.meta.url),'utf8');
 const route=github.slice(github.indexOf("path === '/api/staging-environment' && req.method === 'DELETE'"));
 assert.match(route.slice(0,route.indexOf('Staging deleted.')),/const stagePilot=stagingPilot\(parent,stage\);\s*await deleteEnvironment\([^)]*stagePilot\);[\s\S]*?if\(backups\)await backups\.removeExcept\(stagePilot\.project,\[\]\);/);
});
test('backups of a deleted project with the same name are never listed, downloaded or restored (audit run 3)',async()=>{
 const owned={...pilot,record:{...pilot.record,metadata:{uid:'uid-current'}}};
 const base={project:'sample',branch:'PRD',database:'odoo',format:'odoo-sql-zip',version:'20.0',revision:'a'.repeat(40),sha256:'b'.repeat(64),size:3,type:'manual',createdAt:'2026-11-07T10:00:00Z'};
 const entries=[{...base,id:'backup-legacy',key:'portal/sample/backup-legacy.zip'},
  {...base,id:'backup-mine',key:'portal/sample/backup-mine.zip',recordUid:'uid-current'},
  {...base,id:'backup-old-tenant',key:'portal/sample/backup-old-tenant.zip',recordUid:'uid-deleted'}];
 let gets=0;const store={list:async()=>entries,json:async key=>entries.find(e=>e.key.replace(/\.zip$/,'.json')===key)||null,
  get:async()=>{gets++;const r=Readable.from(['ZIP']);r.statusCode=200;return r;}};
 const service=projectBackups({kubernetes:async()=>({status:200,data:{items:[]}}),config,projects:async()=>[owned],hasBuild:async()=>false,store});
 const listed=(await service.list('sample','PRD')).backups.map(b=>b.id).sort();
 assert.deepEqual(listed,['backup-legacy','backup-mine']);
 await assert.rejects(service.download('sample','PRD','backup-old-tenant',{writeHead(){},on(){}}),/not found/);
 assert.equal(gets,0);
 await assert.rejects(service.restoreSource(owned,null,'backup-old-tenant'),/unavailable for restore/);
 assert.equal((await service.restoreSource(owned,null,'backup-mine')).id,'backup-mine');
});
test('a name with stored backups but no record is reported, including its Staging names',async()=>{
 const seen=[];const keys={'portal/kept/':['portal/kept/a.zip'],'portal/staged-stg-':['portal/staged-stg-0123456789ab/a.zip'],'portal/other-stg-':['portal/other-stg-live-project/a.zip']};
 const store={keys:async prefix=>{seen.push(prefix);return keys[prefix]||[];}};
 const service=projectBackups({kubernetes:async()=>({status:200,data:{items:[]}}),config,projects:async()=>[],hasBuild:async()=>false,store});
 assert.equal(await service.nameHasBackups('kept'),true);
 assert.equal(await service.nameHasBackups('staged'),true);
 assert.equal(await service.nameHasBackups('fresh'),false);
 assert.equal(await service.nameHasBackups('other'),false,'a live project named other-stg-live-project does not block other');
 assert.ok(seen.includes('portal/fresh/')&&seen.includes('portal/fresh-stg-'),'checks exact name and Staging prefixes only');
 assert.ok(!seen.some(p=>p==='portal/fresh'),'never a bare prefix that would match other names');
});
test('new backup jobs carry the project record uid',async()=>{
 const writes=[];const k=async(path,body,method)=>{if(body){writes.push(body);return {status:201,data:body};}
  if(path.includes('/deployments/'))return {status:200,data:{spec:{template:{metadata:{annotations:{}}}}}};
  if(path.includes('/clusters/'))return {status:200,data:{status:{image:'postgres18'}}};return {status:200,data:{items:[]}};};
 const owned={...pilot,record:{...pilot.record,metadata:{uid:'uid-current'}}};
 const service=projectBackups({kubernetes:k,config,projects:async()=>[owned],hasBuild:async()=>false,store:{list:async()=>[]}});
 await service.create('sample','PRD');
 const env=writes.find(w=>w.kind==='Job').spec.template.spec.containers[0].env;
 assert.deepEqual(env.find(e=>e.name==='BACKUP_RECORD_UID'),{name:'BACKUP_RECORD_UID',value:'uid-current'});
});

test('after a Production branch change, backups of former Production branches stay restorable; others do not',async()=>{
 const changed={...pilot,record:{data:{...pilot.record.data,branch:'main',formerProductionBranches:'["PRD"]'}}};
 const entry=(id,branch,type)=>({id,project:'sample',branch,database:'odoo',version:'20.0',format:'odoo-sql-zip',revision:'a'.repeat(40),
  sha256:'b'.repeat(64),key:'portal/sample/'+id+'.zip',size:1024,type,createdAt:'2026-12-01T10:00:00Z'});
 const entries=[entry('update-'+'c'.repeat(32),'PRD','branch-change'),entry('backup-main','main','manual'),entry('backup-feature','feature','manual')];
 const store={list:async()=>entries,json:async key=>entries.find(e=>e.key.replace(/\.zip$/,'.json')===key)||null};
 const service=projectBackups({kubernetes:async()=>({status:200,data:{items:[]}}),config,projects:async()=>[changed],hasBuild:async()=>false,store});
 assert.equal((await service.restoreSource(changed,null,'update-'+'c'.repeat(32))).id,'update-'+'c'.repeat(32));
 assert.equal((await service.restoreSource(changed,null,'backup-main')).id,'backup-main');
 await assert.rejects(service.restoreSource(changed,null,'backup-feature'),/unavailable for restore/);
 assert.match((await service.list('sample')).retention,/Before Production branch change and Before upgrade backups 90 days/);
});
