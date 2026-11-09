import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {shellAdmission,shellCommand,shellQuote} from '../chart/app/project-shell.mjs';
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
