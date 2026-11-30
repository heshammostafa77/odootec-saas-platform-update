import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,generateKeyPairSync} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {Readable} from 'node:stream';
import {githubRoutes} from '../chart/app/github.mjs';
import {auditAction,auditCsv,auditResult,auditRetentionDays,auditStore,repeatFilter} from '../chart/app/project-audit.mjs';
import {projectShell} from '../chart/app/project-shell.mjs';

const params=query=>new URLSearchParams(query);

test('audited actions carry only allow-listed details; reads and secrets are never recorded',()=>{
 assert.equal(auditAction('GET','/api/project-builds',params('project=p'),undefined),null);
 assert.equal(auditAction('GET','/api/project-merge',params('source=STG&target=PRD'),undefined),null,'a merge preview is not an action');
 assert.deepEqual(auditAction('POST','/api/project-merge',params('project=p&source=STG-1&target=PRD'),undefined),{action:'Merge',branch:'PRD',detail:'STG-1 into PRD'});
 assert.equal(auditAction('GET','/github/connect',params('project=p&as=7&environment=STG-1')).detail,'Odoo user #7');
 assert.equal(auditAction('GET','/github/connect',params('project=p')).action,'Connect');
 const code=auditAction('POST','/api/project-subscription',params('project=p'),{code:'SUB-SECRET-1234'});
 assert.equal(code.action,'Apply subscription code');assert.doesNotMatch(JSON.stringify(code),/SECRET/);
 const ssh=auditAction('PATCH','/api/project-ssh-access',params('project=p'),{publicKey:'ssh-ed25519 AAAA secret'});
 assert.doesNotMatch(JSON.stringify(ssh),/AAAA/);
 assert.equal(auditAction('DELETE','/api/project-collaborators',params('project=p'),{login:'sara',role:undefined}).detail,'sara');
 assert.equal(auditAction('POST','/api/project-collaborators',params('project=p'),{login:'sara',role:'developer'}).detail,'sara as developer');
 assert.equal(auditAction('POST','/api/project-runtime',params('project=p'),{cronThreads:1,smtpEgress:false}).detail,'scheduled-action threads 1, outgoing mail off');
 assert.equal(auditAction('POST','/api/project-size',params('project=p'),{disk:'database',sizeGiB:20}).detail,'database disk to 20 GiB');
 assert.equal(auditAction('GET','/api/project-logs',params('source=pip')).repeat,true);
 assert.equal(auditAction('POST','/api/project-backups',params('comment=before+go-live')).detail,'before go-live');
 assert.deepEqual(auditAction('POST','/api/staging-environment',params('project=p&branch=STG-1&action=stop')),{action:'Stop Staging',branch:'STG-1',detail:''});
});

test('results: 2xx done, 4xx refused with the reason, 5xx failed; 401 and 405 are not recorded',()=>{
 assert.deepEqual(auditResult(202,{}),{result:'done',reason:''});
 assert.deepEqual(auditResult(403,{error:'Only project administrators can merge branches.'}),{result:'refused',reason:'Only project administrators can merge branches.'});
 assert.equal(auditResult(502,{error:'x'}).result,'failed');
 assert.equal(auditResult(401,{}),null);assert.equal(auditResult(405,{}),null);
});

test('the CSV export opens in Excel with Arabic text and never runs a formula',()=>{
 const csv=auditCsv([{at:'2026-11-26T10:00:00.123Z',login:'sara',environment:'staging',branch:'STG-1',action:'Merge',result:'done',detail:'=HYPERLINK("x"), عقارى'}]);
 assert.ok(csv.startsWith('﻿Date (UTC),User,Stage,Action,Result,Extra information\r\n'));
 assert.match(csv,/2026-11-26 10:00:00,sara,Staging \(STG-1\),Merge,done,"'=HYPERLINK\(""x""\), عقارى"/);
});

test('the store writes bounded rows, prunes after 90 days at most hourly and fails closed without its table',async()=>{
 const calls=[];let time=0;
 const store=auditStore(async(sql,values)=>{calls.push([sql,values]);return {rows:[]};},{now:()=>time});
 time=4000000;assert.equal(await store.append({project:'p',environment:'production',branch:'PRD',githubId:20,login:'sara',action:'Merge',result:'done',detail:'a\nb'.padEnd(400,'x')}),true);
 assert.match(calls[0][0],/^INSERT INTO portal_catalog\.audit_log/);
 assert.equal(calls[0][1][7].length,300);assert.doesNotMatch(calls[0][1][7],/\n/);
 assert.match(calls[1][0],/^DELETE FROM portal_catalog\.audit_log WHERE at < now\(\)/);assert.deepEqual(calls[1][1],[auditRetentionDays]);
 await store.append({project:'p',action:'Merge',result:'done'});assert.equal(calls.length,3,'no second prune within the hour');
 assert.equal(calls[2][1][3],null,'a missing GitHub id is stored as NULL');
 const missing=auditStore(async()=>{throw Object.assign(Error('relation does not exist'),{code:'42P01'});});
 assert.equal(await missing.append({project:'p',action:'Merge',result:'done'}),false);
 assert.deepEqual(await missing.list({project:'p',since:new Date(0)}),{ready:false,rows:[]});
 const down=auditStore(async()=>{throw Error('connection refused');});
 assert.equal(await down.append({project:'p',action:'Merge',result:'done'}),false,'an outage never breaks the action');
 await assert.rejects(down.list({project:'p',since:new Date(0)}));
});

test('repeated log opens are recorded once per 10 minutes',()=>{
 let time=0;const fresh=repeatFilter(600000,()=>time);
 assert.equal(fresh('a'),true);assert.equal(fresh('a'),false);assert.equal(fresh('b'),true);time=600001;assert.equal(fresh('a'),true);
});

test('the table script is append-only for the portal and the chart ships the module',()=>{
 const sql=readFileSync(new URL('../../../scripts/audit-log.psql',import.meta.url),'utf8');
 assert.match(sql,/GRANT SELECT, INSERT, DELETE ON portal_catalog\.audit_log TO portal_catalog_app;/);
 assert.doesNotMatch(sql,/GRANT[^;]*UPDATE/);
 assert.match(readFileSync(new URL('../chart/templates/setup.yaml',import.meta.url),'utf8'),/project-audit\.mjs: \|\n\{\{ \.Files\.Get "app\/project-audit\.mjs"/);
});

// A portal with one project (Admin 30, Developer 20 on STG-one) and an in-memory audit store.
const key='synthetic-audit-session',privateKey=generateKeyPairSync('rsa',{modulusLength:2048}).privateKey;
const stage={name:'sample-stg-one',branch:'STG-one',configured:true,host:'stage.example.com'};
function fixture(){
 const parent={metadata:{name:'project-sample',resourceVersion:'1',labels:{'hmlab.io/project-record':'true'}},data:{name:'sample',host:'production.example.com',repository:'https://github.com/owner/sample',fullName:'owner/sample',repositoryId:'1',branch:'PRD',provisioned:'true',stagingEnvironments:JSON.stringify([stage]),collaborators:JSON.stringify([{id:20,login:'developer',role:'developer'},{id:30,login:'admin',role:'admin'}])}};
 const records=[parent];
 const k=async(path,body,method=body?'POST':'GET')=>{
  if(body){const r=records.find(r=>path.endsWith('/'+r.metadata.name));if(r&&method==='PATCH'){if(body.metadata.resourceVersion!==r.metadata.resourceVersion)return {status:409};Object.assign(r.data,body.data);r.metadata.resourceVersion=String(Number(r.metadata.resourceVersion)+1);return {status:200,data:structuredClone(r)};}return {status:201,data:structuredClone(body)};}
  if(path.includes('project-record'))return {status:200,data:{items:structuredClone(records)}};
  if(path.includes('build-record'))return {status:200,data:{items:[]}};
  const record=records.find(r=>path.endsWith('/'+r.metadata.name));if(record)return {status:200,data:structuredClone(record)};
  return {status:404};
 };
 const rows=[];
 const auditLog={async append(entry){rows.push({...entry,at:new Date().toISOString(),githubId:entry.githubId==null?null:String(entry.githubId)});return true;},
  async list({project,githubId}){return {ready:true,rows:rows.filter(r=>r.project===project&&(githubId==null||r.githubId===String(githubId))).slice().reverse()};}};
 const config={enabled:true,owner:'owner',allowedUsers:['owner'],installationId:'1',origin:'https://portal.example.com',provisioning:{namespace:'test',shellEnabled:true,buildsEnabled:false},prometheusUrl:''};
 const handler=githubRoutes({config,credentials:{clientId:'id',clientSecret:'synthetic',appId:'1',privateKey,webhookSecret:'synthetic',sessionKey:key,projectKey:'synthetic'},kubernetes:k,html:'',auditLog});
 async function call(path,user,method='GET',body,headers={}){
  const session=Buffer.from(JSON.stringify({...user,exp:Date.now()+60000})).toString('base64url');
  const req=Readable.from(body===undefined?[]:[JSON.stringify(body)]);Object.assign(req,{url:path,method,headers:{cookie:'__Host-hmlab_session='+session+'.'+createHmac('sha256',key).update('portal-session-v2:'+session).digest('base64url'),origin:config.origin,'x-hmlab-project':'1',...headers}});
  let result;const out={};const res={statusCode:200,setHeader(k,v){out[k]=v;},writeHead(status,h){res.statusCode=status;result={status,headers:{...out,...h}};},end(b){if(result)result.body=b;}};
  await handler(req,res,(status,b)=>{result={status,body:b};});return result;
 }
 return {rows,call,parent};
}
const admin={login:'admin',id:30},developer={login:'developer',id:20};

test('refusals and done actions are recorded with who, where and why; strangers leave no rows',async()=>{
 const f=fixture();
 assert.equal((await f.call('/api/project-merge?project=sample&source=STG-one&target=PRD',developer,'POST')).status,403);
 assert.equal(f.rows.length,1);
 assert.deepEqual({...f.rows[0],at:undefined},{at:undefined,project:'sample',environment:'production',branch:'PRD',githubId:'20',login:'developer',action:'Merge',result:'refused',
  detail:'STG-one into PRD · Refused: Developer access is limited to Staging. This action is unavailable.'});
 assert.equal((await f.call('/api/project-collaborators?project=sample',admin,'DELETE',{id:20,version:'1'})).status,200);
 assert.deepEqual([f.rows[1].action,f.rows[1].result,f.rows[1].detail,f.rows[1].environment],['Remove collaborator','done','developer','']);
 assert.equal((await f.call('/api/project-merge?project=sample&source=a&target=PRD',{login:'stranger',id:90},'POST')).status,403);
 assert.equal((await f.call('/api/project-merge?project=missing&source=a',admin,'POST')).status,403);
 assert.equal(f.rows.length,2,'no rows for people outside the project or unknown projects');
 assert.equal((await f.call('/api/project-builds?project=sample',admin)).status,200);assert.equal(f.rows.length,2,'reads are not actions');
});

test('Admins see the whole project log and export it; Developers see only their own entries',async()=>{
 const f=fixture();
 await f.call('/api/project-merge?project=sample&source=STG-one&target=PRD',developer,'POST');
 await f.call('/api/staging-environment?project=sample&branch=STG-one',admin,'DELETE');
 await f.call('/api/project-logs?project=sample&branch=STG-one',developer);await f.call('/api/project-logs?project=sample&branch=STG-one',developer);
 const all=await f.call('/api/project-audit?project=sample',admin);
 assert.equal(all.status,200);assert.equal(all.body.own,false);assert.equal(all.body.days,30);
 assert.deepEqual([...new Set(all.body.rows.map(r=>r.login))].sort(),['admin','developer']);
 const own=await f.call('/api/project-audit?project=sample',developer);
 assert.equal(own.status,200);assert.equal(own.body.own,true);
 assert.ok(own.body.rows.length>=1&&own.body.rows.every(r=>r.login==='developer'));
 const csv=await f.call('/api/project-audit/export?project=sample',admin);
 assert.equal(csv.status,200);assert.match(csv.headers['Content-Disposition'],/^attachment; filename="sample-audit-log-\d{4}-\d{2}-\d{2}\.csv"$/);
 assert.match(csv.body,/^﻿Date \(UTC\),User,Stage,Action,Result,Extra information/);
 assert.equal((await f.call('/api/project-audit?project=sample',{login:'stranger',id:90})).status,403);
 assert.equal((await f.call('/api/project-audit?project=sample',admin,'POST')).status,405);
});

test('opening logs is recorded once per 10 minutes, on the right environment',async()=>{
 const f=fixture();
 for(let i=0;i<3;i++)await f.call('/api/project-logs?project=sample&branch=STG-one',developer);
 const logs=f.rows.filter(r=>r.action==='Open logs');
 assert.equal(logs.length,1,'three polls, one row (the fixture has no Odoo pod, so the read failed)');assert.equal(logs[0].result,'failed');
 for(const r of logs)assert.deepEqual([r.environment,r.branch],['staging','STG-one']);
});

test('the shell records refused, opened and failed sessions without breaking when the log is down',async()=>{
 const notes=[];
 const shell=projectShell({config:{origin:'https://portal.example.com',provisioning:{namespace:'test',shellEnabled:true}},kubernetes:async()=>({status:404}),
  isOwner:()=>true,authorize:async()=>false,resolve:async()=>null,audit:async(...args)=>{notes.push(args.slice(1));throw Error('audit down');}});
 let answer='';const socket={destroyed:false,end(text){answer=text;}};
 await shell.upgrade({url:'/api/project-shell/socket?project=sample&branch=PRD',headers:{origin:'https://portal.example.com'}},socket,Buffer.alloc(0));
 await new Promise(r=>setImmediate(r));
 assert.match(answer,/403 Forbidden/);
 assert.deepEqual(notes,[['sample','PRD',null,'Open shell','refused','Refused: no shell access to this environment']]);
 const failing=projectShell({config:{origin:'https://portal.example.com',provisioning:{namespace:'test',shellEnabled:true}},kubernetes:async()=>({status:404}),
  isOwner:()=>true,resolve:async()=>null,audit:async(...args)=>{notes.push(args.slice(1));}});
 await failing.upgrade({url:'/api/project-shell/socket?project=sample&branch=PRD',headers:{origin:'https://portal.example.com'}},{destroyed:false,end(text){answer=text;}},Buffer.alloc(0));
 await new Promise(r=>setImmediate(r));
 assert.match(answer,/503/);assert.deepEqual(notes.at(-1).slice(3),['Open shell','failed','Failed: the shell could not be opened']);
});
test('Delete Project removes the project audit rows, so a later project with the same name sees none (audit run 3)',async()=>{
 const calls=[];const store=auditStore(async(sql,values)=>{calls.push([sql,values]);return {rows:[]};});
 await store.removeProject('sample');
 assert.equal(calls.length,1);
 assert.match(calls[0][0],/^DELETE FROM portal_catalog\.audit_log WHERE project = \$1$/);
 assert.deepEqual(calls[0][1],['sample']);
 const missing=auditStore(async()=>{throw Object.assign(Error('relation does not exist'),{code:'42P01'});});
 await missing.removeProject('sample');
 const broken=auditStore(async()=>{throw Error('connection lost');});
 await assert.rejects(broken.removeProject('sample'),/connection lost/);
});
