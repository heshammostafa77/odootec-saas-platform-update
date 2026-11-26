import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {filterAudit,pageCount,pageOf,pageSize,parseAudit,sortAudit,stageText,users,utc} from '../src/audit-data.ts';
import {selection,previewHref} from '../src/branch-history.ts';
import {demoWorkspace} from '../src/demo-workspace.ts';
const sample=()=>structuredClone(demoWorkspace('/api/project-audit?project=example-enterprise'));
const none={text:'',user:'',stage:'',result:''};

test('Audit Logs deep link survives a reload',()=>{
 assert.deepEqual(selection(new URL(previewHref('example','main',1,false,'audit'),'https://local.invalid').search),{project:'example',branch:'main',page:1,tab:'audit'});
});

test('rows are validated: unknown stages and results never look like something else',()=>{
 const raw=sample();raw.rows.push({id:'x',at:'not a date',action:'Merge'},{id:'y',at:'2026-11-26T10:00:00Z',action:''},
  {id:'z',at:'2026-11-26T10:00:00Z',action:'Merge',environment:'prod',result:'ok',login:'a'.repeat(90)});
 const data=parseAudit(raw);
 assert.equal(data.rows.length,7);
 const odd=data.rows.find(r=>r.id==='z');assert.deepEqual([odd.environment,odd.result,odd.login.length],['','done',64]);
 assert.throws(()=>parseAudit({}),/unavailable/);
 assert.deepEqual([data.days,data.retentionDays,data.own],[30,90,false]);
});

test('search, user, stage and result filters combine; sorting is by column and stable on time',()=>{
 const {rows}=parseAudit(sample());
 assert.deepEqual(filterAudit(rows,{...none,result:'refused'}).map(r=>r.login),['sara-dev']);
 assert.equal(filterAudit(rows,{...none,user:'owner',stage:'Production'}).length,3);
 assert.equal(filterAudit(rows,{...none,text:'GO-LIVE'})[0].action,'Create backup');
 assert.equal(filterAudit(rows,{...none,stage:'Project'})[0].action,'Add collaborator');
 assert.deepEqual(users(rows),['owner','sara-dev']);
 const oldest=sortAudit(rows,'at',false);assert.equal(oldest[0].id,'1');
 assert.deepEqual(sortAudit(rows,'login',false).map(r=>r.login).slice(0,4),['owner','owner','owner','owner']);
 assert.equal(stageText(rows.find(r=>r.environment==='staging')),'Staging · staging');
 assert.equal(utc('2026-11-26T10:04:12.345Z'),'2026-11-26 10:04:12');
});

test('pages hold 50 entries',()=>{
 const many=Array.from({length:120},(_,i)=>i);
 assert.equal(pageCount(many),3);assert.equal(pageOf(many,3).length,120-2*pageSize);assert.equal(pageCount([]),1);
});

test('the menu opens Audit Logs in both layouts and Developers keep it',()=>{
 const workspace=readFileSync(new URL('../src/Workspace.tsx',import.meta.url),'utf8');
 assert.match(workspace,/\['Audit Logs','audit'\],\.\.\.\(project\.role==='developer'\?\[\]/);
 assert.doesNotMatch(workspace,/\['Audit Logs','Documentation','FAQ'\]\.includes/);
 const page=readFileSync(new URL('../src/AuditLogs.tsx',import.meta.url),'utf8');
 assert.match(page,/data&&!data\.own&&<a className="audit-export"/,'only Admins get the download');
});
