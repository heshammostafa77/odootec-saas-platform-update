import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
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
test('staging and development cannot create or download production backups',async()=>{
 const f=fixture();
 await assert.rejects(f.service.create('sample','STG'),/Production only/);
 await assert.rejects(f.service.download('sample','main','backup-owned',{}),/Production only/);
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
