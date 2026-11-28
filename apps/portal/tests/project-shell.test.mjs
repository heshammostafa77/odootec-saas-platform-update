import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {projectShell,shellAdmission,shellCommand,shellQuote} from '../chart/app/project-shell.mjs';
const config={origin:'https://portal.example.com',provisioning:{shellEnabled:true}};
test('shell upgrade requires administrator cookie, exact same origin and enabled feature',()=>{
 const req={headers:{origin:config.origin},url:'/api/project-shell/socket?project=test&branch=PRD'};
 assert.equal(shellAdmission(req,config,()=>true),true);assert.equal(shellAdmission(req,config,()=>false),false);
 assert.equal(shellAdmission({...req,headers:{origin:'https://other.example.com'}},config,()=>true),false);
 assert.equal(shellAdmission(req,{...config,provisioning:{shellEnabled:false}},()=>true),false);
 assert.equal(shellAdmission({...req,url:'/other'},config,()=>true),false);
});
test('branch and project text cannot inject commands through shell quoting',()=>{
 const value="branch'; printf SHOULD_NOT_EXECUTE; echo '$(whoami)";
 assert.equal(execFileSync('bash',['-c','printf %s '+shellQuote(value)],{encoding:'utf8'}),value);
 const command=shellCommand({project:'test',branch:value,production:true,version:'20.0',addons:'/mnt/project-addons'});
 execFileSync('bash',['-n','-c',command[2]]);assert.ok(command[2].includes('timeout --foreground --signal=HUP 3600'));assert.ok(command[2].includes('readonly TMOUT'));assert.ok(command[2].includes('HISTFILE=/dev/null'));
});

test('the Shell helpers carry OdooTec names; the earlier hmlab names still work but are not listed',()=>{
 const script=shellCommand({project:'test',branch:'PRD',production:true,version:'20.0',addons:'/mnt/project-addons'})[2];
 assert.match(script,/odootec-storage\(\)\{/);assert.match(script,/odootec-help\(\)\{/);
 assert.match(script,/hmlab-storage\(\)\{ odootec-storage/);
 const banner=script.slice(script.indexOf('ODOOTEC CLOUD'),script.indexOf('Repository addons'));
 assert.doesNotMatch(banner,/hmlab/i);assert.match(banner,/odootec-storage/);
});
test('Shell session records are deleted after 90 days, only with a uid precondition',async()=>{
 const day=86400000,now=Date.parse('2026-11-28T00:00:00Z'),calls=[];
 const item=(name,days,uid='u-'+name)=>({metadata:{name,uid,creationTimestamp:new Date(now-days*day).toISOString()}});
 const items=[item('shell-'+'a'.repeat(24),91),item('shell-'+'b'.repeat(24),89),item('not-a-shell-record',400)];
 const kubernetes=async(path,body,method='GET')=>{calls.push({path,body,method});return method==='GET'?{status:200,data:{items}}:{status:200,data:null};};
 const shells=projectShell({config:{...config,provisioning:{shellEnabled:false,namespace:'hmlab-projects'}},kubernetes,resolve:async()=>null,isOwner:()=>true});
 assert.equal(await shells.prune(now),1);
 assert.equal(calls[0].path,'/api/v1/namespaces/hmlab-projects/configmaps?labelSelector=hmlab.io%2Fshell-session%3Dtrue');
 assert.deepEqual(calls.slice(1).map(c=>[c.method,c.path,c.body.preconditions.uid]),[['DELETE','/api/v1/namespaces/hmlab-projects/configmaps/shell-'+'a'.repeat(24),'u-shell-'+'a'.repeat(24)]]);
 const failing=projectShell({config:{...config,provisioning:{namespace:'hmlab-projects'}},kubernetes:async()=>{throw Error('down');},resolve:async()=>null,isOwner:()=>true});
 const errors=[];const original=console.error;console.error=(...a)=>errors.push(a.join(' '));try{assert.equal(await failing.prune(now),0);}finally{console.error=original;}
 assert.match(errors[0],/Shell record cleanup: down/);
});
