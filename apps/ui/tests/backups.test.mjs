import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {acceptedOperation,backupDownload,backupLabel,catalogRows,confirmImport,createBackup,importsActive,OperationUncertain,parseBackups,parseImports,uploadImport,validateUpload} from '../src/backup-data.ts';
import {demoWorkspace} from '../src/demo-workspace.ts';import {previewHref,selection} from '../src/branch-history.ts';
const json=(data,status=202)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
const catalog=parseBackups(demoWorkspace('/api/project-backups')),imports=parseImports(demoWorkspace('/api/project-imports?branch=PRD'));
test('Backups routing retains project and selected environment',()=>{assert.deepEqual(selection(new URL(previewHref('example','STG/one',1,false,'backups'),'https://local.invalid').search),{project:'example',branch:'STG/one',page:1,tab:'backups'});});
test('catalogue and download guards preserve status and completed archives only',()=>{assert.equal(catalog.backups.length,2);assert.match(backupDownload('example','PRD',catalog.backups[0]),/^\/api\/project-backups\/download\?/);assert.equal(backupDownload('example','PRD',catalog.backups[1]),null);assert.equal(backupDownload('example','PRD',{...catalog.backups[0],id:'../unsafe'}),null);assert.throws(()=>parseBackups({backups:[]}),/unavailable/);assert.equal(importsActive(imports.imports),false);assert.equal(importsActive([{phase:'validating'}]),true);});
test('manual backup (Production or Staging) uses the existing guarded contract once',async()=>{let calls=0;assert.throws(()=>createBackup('example','PRD','x'.repeat(201)),/200/);const id=await createBackup('example','PRD','before update',async(url,init)=>{calls++;assert.equal(new URL(url,'https://local.invalid').searchParams.get('comment'),'before update');assert.equal(init.method,'POST');assert.equal(init.credentials,'same-origin');assert.equal(init.headers['X-HMLAB-Project'],'1');return json({id:'backup-example-3',status:'running'});});assert.equal(id,'backup-example-3');assert.equal(calls,1);});
test('database replacement requires a ready validated record and exact environment confirmation',async()=>{const item=imports.imports[0];assert.throws(()=>confirmImport('example','PRD',item,'wrong'),/exact/);assert.throws(()=>confirmImport('example','PRD',{...item,phase:'validating'},item.environment),/validated/);let calls=0;await confirmImport('example','PRD',item,item.environment,async(url,init)=>{calls++;const q=new URL(url,'https://local.invalid').searchParams;assert.equal(q.get('id'),item.id);assert.equal(q.get('confirmation'),item.environment);assert.equal(q.get('branch'),'PRD');assert.equal(init.headers['X-HMLAB-Project'],'1');return json({id:item.id,phase:'quiescing'});});assert.equal(calls,1);});
test('ambiguous mutation responses never automatically retry; backend refusals surface',async()=>{for(const result of [()=>Promise.reject(Error('offline')),()=>new Response('upstream timeout',{status:504}),()=>json(null),()=>json({})]){let calls=0;await assert.rejects(createBackup('example','PRD','',async()=>{calls++;return result();}),OperationUncertain);assert.equal(calls,1);}assert.throws(()=>acceptedOperation(409,{error:'Wait for build'},'backup'),/Wait for build/);});
test('ZIP selection enforces the server limit and upload uses the binary contract and progress',async()=>{assert.throws(()=>validateUpload({name:'source.sql',size:1},10),/ZIP/);assert.throws(()=>validateUpload({name:'source.zip',size:11},10),/limit/);assert.throws(()=>validateUpload({name:'source.zip',size:0},10),/non-empty/);const headers={},file=new File(['zip'],'sample.zip'),progress=[];let sent=0;const id=await uploadImport('example','STG',file,10,n=>progress.push(n),new AbortController().signal,()=>({upload:{},open(method,url){assert.equal(method,'POST');assert.equal(new URL(url,'https://local.invalid').searchParams.get('branch'),'STG');},setRequestHeader(k,v){headers[k]=v;},send(body){sent++;assert.equal(body,file);this.upload.onprogress({lengthComputable:true,loaded:3,total:3});this.status=202;this.responseText=JSON.stringify({id:'import-example-1',phase:'queued'});queueMicrotask(()=>this.onload());}}));assert.equal(id,'import-example-1');assert.equal(sent,1);assert.deepEqual(progress,[100]);assert.equal(headers['Content-Type'],'application/zip');assert.equal(headers['X-HMLAB-Project'],'1');});

test('the backup list records completed and rolled-back imports for every Odoo version, newest first',()=>{
 const parsed=parseImports({maxUploadBytes:10,imports:[
  {id:'import-odoo10-done',phase:'completed',environment:'legacy',message:'Database imported successfully. Odoo is Ready.',createdAt:'2026-11-25T14:28:31Z',updatedAt:'2026-11-25T14:35:01Z',version:'10.0',revision:'43113f814b01',size:4366621,report:{attachmentCount:295}},
  {id:'import-odoo20-back',phase:'rolled_back',environment:'current',message:'Original database restored',createdAt:'2026-11-24T09:00:00Z',updatedAt:'2026-11-24T09:05:00Z',version:'20.0',revision:'not-a-revision',size:-1},
  {id:'import-odoo18-fail',phase:'failed',environment:'current',message:'Validation failed',createdAt:'2026-11-25T15:00:00Z',version:'18.0'},
  {id:'import-odoo19-ready',phase:'ready',environment:'current',message:'Validation passed',createdAt:'2026-11-25T16:00:00Z',version:'19.0'}]});
 assert.equal(parsed.imports[0].updatedAt,'2026-11-25T14:35:01Z');assert.equal(parsed.imports[0].version,'10.0');assert.equal(parsed.imports[0].size,4366621);
 assert.equal(parsed.imports[1].revision,'');assert.equal(parsed.imports[1].size,null);
 const backups=[{id:'backup-safety',createdAt:'2026-11-25T14:32:11Z'},{id:'backup-old',createdAt:'2026-11-23T01:00:00Z'}];
 const rows=catalogRows(backups,parsed.imports);
 assert.deepEqual(rows.map(r=>r.kind+':'+(r.kind==='import'?r.item.id:r.backup.id)),
  ['import:import-odoo10-done','backup:backup-safety','import:import-odoo20-back','backup:backup-old']);
 assert.equal(rows[0].at,'2026-11-25T14:35:01Z');
 assert.equal(catalogRows([],[{...parsed.imports[0],updatedAt:''}])[0].at,'2026-11-25T14:28:31Z');
});

test('user actions are told apart from system backups, older pre-import safety backups included',()=>{
 const parsed=parseBackups({schedule:'0 1 * * *',retention:'',running:false,backups:[
  {id:'b-user',createdAt:'2026-11-25T13:41:03Z',type:'manual',comment:'HM',createdBy:'octo-cat'},
  {id:'b-legacy-safety',createdAt:'2026-11-25T14:32:11Z',type:'manual',comment:'Before import import-odoo10-test-mww7y475-67b74f'},
  {id:'b-safety',createdAt:'2026-11-26T10:00:00Z',type:'import',comment:'Before import import-x'},
  {id:'b-update',createdAt:'2026-11-24T10:00:00Z',type:'update',comment:'Before update to abc'},
  {id:'b-daily',createdAt:'2026-11-24T01:00:00Z',type:'automatic',comment:'Automatic daily backup',createdBy:'not valid!'}]});
 assert.equal(parsed.backups[0].createdBy,'octo-cat');assert.equal(parsed.backups[4].createdBy,'');
 assert.deepEqual(parsed.backups.map(backupLabel),['Manual','Before import','Before import','Before update','Automatic daily']);
 const imported={id:'import-done',phase:'completed',environment:'e',message:'',createdAt:'2026-11-25T14:28:31Z',updatedAt:'2026-11-25T14:35:01Z',version:'10.0',revision:'',size:null,safetyBackupId:'',report:null};
 const rows=catalogRows(parsed.backups,[imported]);
 assert.deepEqual(rows.filter(r=>r.user).map(r=>r.kind==='import'?r.item.id:r.backup.id),['import-done','b-user']);
 assert.equal(rows.filter(r=>!r.user).length,4);
});
test('pre-update backups are system backups: hidden until Show system backups is ticked',()=>{
 const b=t=>({id:'b-'+t,createdAt:'2026-11-25T10:00:00Z',database:'odoo',branch:'PRD',version:'20.0',comment:'',type:t,createdBy:'',revision:'',size:null,status:'completed'});
 const rows=catalogRows([b('update'),b('daily'),{...b('manual'),createdBy:'sara'}],[]);
 assert.deepEqual(rows.filter(r=>r.user).map(r=>r.backup.type),['manual'],'the default view shows people\'s backups only');
 assert.equal(rows.find(r=>r.backup.type==='update').user,false);
});
import {backupBlockedReason} from '../src/backup-data.ts';
test('a blocked Create Backup always says why and what to do',()=>{
 const backups={schedule:'0 1 * * *',retention:'',running:false,backups:[]},imports={maxUploadBytes:1,imports:[]};
 const base={backups,backupsError:'',imports,importsError:'',pending:false};
 assert.equal(backupBlockedReason(base),'');
 assert.match(backupBlockedReason({...base,backups:{...backups,running:true}}),/A backup is running/);
 assert.match(backupBlockedReason({...base,backups:{...backups,building:true}}),/build or rollout is running.*see Builds/);
 assert.match(backupBlockedReason({...base,imports:{...imports,imports:[{id:'i',phase:'recovery_required'}]}}),/import needs recovery/);
 assert.match(backupBlockedReason({...base,importsError:'down'}),/unavailable right now.*Refresh/);
 assert.match(backupBlockedReason({...base,backups:undefined}),/Loading/);
 assert.match(backupBlockedReason({...base,pending:true}),/accepted/);
 assert.match(backupBlockedReason({...base,backups:undefined}),/Loading/,'Staging also waits for its backup list');
 assert.equal(parseBackups({schedule:'',retention:'',running:false,building:true,backups:[]}).building,true);
});

test('Restore posts once for a completed Production backup and expects a queued import',async()=>{
 const {restoreBackup}=await import('../src/backup-data.ts');
 const backup={id:'test-daily-1',createdAt:'2026-11-26T01:00:00Z',database:'odoo',branch:'PRD',version:'20.0',comment:'',type:'automatic',createdBy:'',revision:'',size:10,status:'completed'};
 const calls=[];const ok=async(url,init)=>{calls.push({url,init});return new Response(JSON.stringify({id:'import-test-abc',phase:'queued'}),{status:202,headers:{'content-type':'application/json'}});};
 assert.equal(await restoreBackup('sample','PRD',backup,ok),'import-test-abc');
 assert.equal(calls.length,1);assert.match(calls[0].url,/^\/api\/project-imports\/restore\?project=sample&branch=PRD&backup=test-daily-1$/);assert.equal(calls[0].init.method,'POST');
 assert.throws(()=>restoreBackup('sample','PRD',{...backup,status:'running'},ok),/completed Production backup/);
 await assert.rejects(restoreBackup('sample','PRD',backup,async()=>new Response(JSON.stringify({error:'This backup is unavailable for restore.'}),{status:422,headers:{'content-type':'application/json'}})),/unavailable for restore/);
});
test('Backups offers Restore on completed rows and the dialog warns about lost data and a different revision',()=>{
 const backups=readFileSync(new URL('../src/Backups.tsx',import.meta.url),'utf8'),dialog=readFileSync(new URL('../src/BackupDialog.tsx',import.meta.url),'utf8');
 assert.match(backups,/production&&entry\.status==='completed'&&backupDownload\(project\.name,branch,entry\)&&<button[^>]*disabled=\{blocked\}[^>]*onClick=\{\(\)=>setAction\(\{restore:entry\}\)\}>Restore…<\/button>/);
 assert.match(backups,/item\.restoredFrom\?\(production\?'Database restored from backup ':'Production backup loaded: '\)\+item\.restoredFrom/);
 assert.match(dialog,/Replacing the database loses everything written after/);
 assert.match(dialog,/This backup was taken while Production ran/);
 assert.match(dialog,/\(step==='restore'\|\|step==='fromProduction'\)\?'Check backup'/);
});

test('a Staging environment can load a Production backup: neutralized, its data replaced only after Review and import',async()=>{
 const {restoreBackup}=await import('../src/backup-data.ts');
 const backup={id:'test-daily-1',createdAt:'2026-11-26T01:00:00Z',database:'odoo',branch:'PRD',version:'20.0',comment:'',type:'automatic',createdBy:'',revision:'',size:10,status:'completed'};
 const calls=[];await restoreBackup('sample','STG-1',backup,async url=>{calls.push(url);return new Response(JSON.stringify({id:'import-test-abc',phase:'queued'}),{status:202,headers:{'content-type':'application/json'}});});
 assert.match(calls[0],/^\/api\/project-imports\/restore\?project=sample&branch=STG-1&backup=test-daily-1$/);
 const backups=readFileSync(new URL('../src/Backups.tsx',import.meta.url),'utf8'),dialog=readFileSync(new URL('../src/BackupDialog.tsx',import.meta.url),'utf8');
 assert.match(backups,/\{!production&&<button[^>]*onClick=\{\(\)=>setAction\('fromProduction'\)\}>Load a Production backup…<\/button>\}/);
 assert.match(dialog,/new URLSearchParams\(\{project:project\.name,branch:project\.branch\}\),parseBackups,0,demo,'',action==='fromProduction'/);
 assert.match(dialog,/neutralized like a fresh copy of Production/);assert.match(dialog,/The backup holds Production data/);
});

test('Staging Backups list their own backups with Create Backup and no daily schedule',async()=>{
 const {createBackup}=await import('../src/backup-data.ts');
 const calls=[];await createBackup('example','STG-1','before test',async(url,init)=>{calls.push(url);return new Response(JSON.stringify({id:'backup-example-stg-x',status:'running'}),{status:202,headers:{'content-type':'application/json'}});});
 assert.equal(new URL(calls[0],'https://local.invalid').searchParams.get('branch'),'STG-1');
 const source=readFileSync(new URL('../src/Backups.tsx',import.meta.url),'utf8');
 assert.match(source,/useRemote\('\/api\/project-backups\?'\+query,parseBackups,5000,demo,'',true,15000\)/);
 assert.match(source,/<button disabled=\{blocked\} title=\{blockedReason\|\|undefined\} onClick=\{\(\)=>setAction\('create'\)\}>Create Backup<\/button>/);
 assert.match(source,/\(production\?'Daily: '/);assert.match(source,/removed when this Staging branch is deleted/);
});

import {parseImports as parseUpgradeImports} from '../src/backup-data.ts';
test('a Production upgrade in the import history shows its versions and keeps a GitHub warning',()=>{
 const parsed=parseUpgradeImports({maxUploadBytes:10,imports:[{id:'import-sample-1',phase:'completed',productionUpgrade:{from:'18.0',to:'19.0',stage:'upgrade-19-0',mode:'test',commit:'d'.repeat(40),gitWarning:''}},
  {id:'import-sample-2',phase:'failed',productionUpgrade:{from:'<x>',to:'19.0'}}]});
 assert.deepEqual(parsed.imports[0].productionUpgrade,{from:'18.0',to:'19.0',stage:'upgrade-19-0',mode:'test',commit:'d'.repeat(40),gitWarning:''});
 assert.equal(parsed.imports[1].productionUpgrade,undefined);
});
