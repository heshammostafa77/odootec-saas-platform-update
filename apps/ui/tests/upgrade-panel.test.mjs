import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseUpgrade,upgradeCommand} from '../src/upgrade-data.ts';
const sha='a'.repeat(40);
test('the upgrade readiness is parsed defensively and the documented command is shown',()=>{
 const p=parseUpgrade({project:'sample',current:{release:'18-enterprise',version:'18.0',edition:'Enterprise'},productionBranch:'PRD',eligible:true,reason:'',
  targets:[{id:'19-enterprise',version:'19.0',branches:[{branch:'next',sha,checksPassed:true},{branch:5}]},{id:'../x',version:'19.0',branches:[]},{id:'a',version:'<b>',branches:[]}],
  backup:{id:'b1',createdAt:'2026-12-01T06:00:00Z',type:'manual',size:5,ageHours:6.4},communityNote:false});
 assert.deepEqual(p.targets,[{id:'19-enterprise',version:'19.0',branches:[{branch:'next',sha,checksPassed:true}]}]);
 assert.equal(p.backup.ageHours,6);
 assert.equal(parseUpgrade({project:'s',current:{version:'18.0'},backup:{id:'x',createdAt:'nope'}}).backup,null);
 assert.throws(()=>parseUpgrade({project:'s',current:{version:'<x>'}}),/not valid/);
 assert.equal(upgradeCommand('test','19.0'),'python <(curl -s https://upgrade.odoo.com/upgrade) test -d <database> -t 19.0');
});
test('the Upgrade section is on the Production Branch Settings of administrators only and changes nothing',()=>{
 const settings=readFileSync(new URL('../src/Settings.tsx',import.meta.url),'utf8'),panel=readFileSync(new URL('../src/UpgradePanel.tsx',import.meta.url),'utf8');
 assert.match(settings,/kind==='Production'&&project\.canChangeProduction&&<Section title="Upgrade Odoo Version"/);
 assert.doesNotMatch(panel,/method:|fetch\(/);
});

import {createUpgradeRehearsal} from '../src/branch-actions.ts';
test('creating the rehearsal Staging posts the Development branch and a valid name',async()=>{
 const calls=[];
 const fetcher=async(url,init)=>{calls.push({url:String(url),method:init.method});return new Response(JSON.stringify({branch:'upgrade-19-0'}),{status:201,headers:{'content-type':'application/json'}});};
 await createUpgradeRehearsal('sample','next','upgrade-19-0',fetcher);
 assert.equal(calls[0].method,'POST');assert.match(calls[0].url,/^\/api\/project-upgrade-rehearsal\?/);assert.match(calls[0].url,/source=next/);assert.match(calls[0].url,/branch=upgrade-19-0/);
 assert.throws(()=>createUpgradeRehearsal('sample','next','bad name'),/up to 48/);
 assert.match(readFileSync(new URL('../src/UpgradePanel.tsx',import.meta.url),'utf8'),/Create rehearsal Staging/);
});

import {sendTestUpgrade} from '../src/branch-actions.ts';
import {parseTransfers} from '../src/upgrade-data.ts';
test('a test upgrade to Odoo needs the typed project name and posts only the version',async()=>{
 const calls=[];
 const fetcher=async(url,init)=>{calls.push({url:String(url),method:init.method,headers:init.headers});return new Response(JSON.stringify({id:'up-abc-1',target:'19.0',backup:'b1'}),{status:202,headers:{'content-type':'application/json'}});};
 await sendTestUpgrade('sample','19.0','sample',fetcher);
 assert.equal(calls[0].method,'POST');assert.match(calls[0].url,/^\/api\/project-upgrade-test\?project=sample&version=19\.0$/);
 assert.equal(new Headers(calls[0].headers).get('X-HMLAB-Confirm-Project'),'sample');
 assert.throws(()=>sendTestUpgrade('sample','19.0','other'),/exact project name/);
 assert.throws(()=>sendTestUpgrade('sample','production','sample'),/Odoo version/);
});
test('test upgrade rows are parsed defensively and the form appears only where allowed',()=>{
 const t=parseTransfers({enabled:true,allowed:true,transfers:[{id:'up-abc-1',status:'succeeded',target:'19.0',backup:'b1',size:5,file:'upgraded.dump',requestId:'secret'},{id:'../x'},{id:'up-z',status:'weird'}]});
 assert.deepEqual(t.transfers.map(x=>[x.id,x.status]),[['up-abc-1','succeeded'],['up-z','running']]);
 assert.equal(t.transfers[0].file,'upgraded.dump');assert.ok(!('requestId' in t.transfers[0]));
 assert.deepEqual(parseTransfers(undefined),{enabled:false,allowed:false,contract:{set:false,setAt:'',setBy:''},unsupported:[],transfers:[],error:'',rehearsal:null});
 const panel=readFileSync(new URL('../src/UpgradePanel.tsx',import.meta.url),'utf8');
 // Only with this project's own Odoo subscription code.
 assert.match(panel,/offered=data\.transfer\.enabled&&data\.transfer\.allowed,ready=offered&&data\.transfer\.contract\.set/);
 assert.match(panel,/\{ready&&!data\.transfer\.unsupported\.includes\(t\.version\)&&<SendTest/);
 assert.match(panel,/:ready\?<ProductionUpgrade/);
});

import {loadUpgradedDatabase} from '../src/branch-actions.ts';
test('a succeeded result loads into the rehearsal Staging named by the portal, which is parsed defensively',async()=>{
 const calls=[];
 const fetcher=async(url,init)=>{calls.push({url:String(url),method:init.method});return new Response(JSON.stringify({id:'import-x',phase:'queued',branch:'upgrade-19-0'}),{status:202,headers:{'content-type':'application/json'}});};
 await loadUpgradedDatabase('sample','up-abc-1','upgrade-19-0',fetcher);
 assert.equal(calls[0].method,'POST');assert.equal(calls[0].url,'/api/project-upgrade-import?project=sample&transfer=up-abc-1&branch=upgrade-19-0');
 assert.throws(()=>loadUpgradedDatabase('sample','../x','upgrade-19-0'),/test upgrade/);
 assert.deepEqual(parseTransfers({rehearsal:{branch:'upgrade-19-0',version:'19.0',ready:true}}).rehearsal,{branch:'upgrade-19-0',version:'19.0',ready:true});
 assert.equal(parseTransfers({rehearsal:{branch:'<b>',version:'19.0'}}).rehearsal,null);
 const panel=readFileSync(new URL('../src/UpgradePanel.tsx',import.meta.url),'utf8');
 assert.match(panel,/Load into rehearsal Staging/);assert.match(panel,/rehearsal\.version!==t\.target/);
});

import {reviewProductionUpgrade,upgradeProduction} from '../src/branch-actions.ts';
import {parseProductionUpgrade} from '../src/upgrade-data.ts';
test('the Production upgrade is reviewed first, then starts only with the typed name and the reviewed commits',async()=>{
 const b='b'.repeat(40),preview={project:'sample',productionBranch:'PRD',productionSha:sha,current:{release:'18-enterprise',version:'18.0'},target:{release:'19-enterprise',version:'19.0'},
  rehearsal:{branch:'upgrade-19-0',sha:b,loadedFrom:'up-abc-12345678',loadedAt:'2026-12-01T10:00:00Z'},mode:'test',backupDays:90};
 const calls=[];
 const fetcher=async(url,init)=>{calls.push({url:String(url),method:init.method,headers:init.headers});
  return new Response(JSON.stringify(init.method==='GET'?preview:{...preview,id:'import-sample-1',phase:'upgrade_quiescing'}),{status:init.method==='GET'?200:202,headers:{'content-type':'application/json'}});};
 const reviewed=await reviewProductionUpgrade('sample',fetcher);
 assert.equal(calls[0].method,'GET');assert.equal(calls[0].url,'/api/project-upgrade-production?project=sample');
 assert.equal(reviewed.mode,'test');
 await upgradeProduction('sample',reviewed,'sample',fetcher);
 assert.equal(calls[1].method,'POST');assert.equal(calls[1].url,'/api/project-upgrade-production?project=sample&productionSha='+sha+'&rehearsalSha='+b);
 assert.equal(new Headers(calls[1].headers).get('X-HMLAB-Confirm-Project'),'sample');
 assert.throws(()=>upgradeProduction('sample',reviewed,'other'),/exact project name/);
 assert.throws(()=>upgradeProduction('other',reviewed,'other'),/current preview/);
 assert.throws(()=>parseProductionUpgrade({...preview,rehearsal:{branch:'x',sha:'nope'}}),/not valid/);
 assert.equal(parseProductionUpgrade({...preview,mode:'weird'}).mode,'test');
 const refusing=async()=>new Response(JSON.stringify({error:'Load a database upgraded by Odoo into upgrade-19-0 first.'}),{status:409,headers:{'content-type':'application/json'}});
 await assert.rejects(reviewProductionUpgrade('sample',refusing),/Load a database upgraded by Odoo/);
 const panel=readFileSync(new URL('../src/UpgradePanel.tsx',import.meta.url),'utf8');
 assert.match(panel,/:ready\?<ProductionUpgrade/);
 assert.match(panel,/Type <code>\{project\.name\}<\/code> to upgrade Production/);
});

import {saveUpgradeCode} from '../src/branch-actions.ts';
import {parseContract} from '../src/upgrade-data.ts';
test('the project\'s Odoo subscription code is sent in the body only and never read back',async()=>{
 const calls=[];
 const fetcher=(answer)=>async(url,init)=>{calls.push({url:String(url),method:init.method,body:init.body,headers:new Headers(init.headers)});return new Response(JSON.stringify(answer),{status:200,headers:{'content-type':'application/json'}});};
 const saved=await saveUpgradeCode('sample',' M2104ABCDEF ',fetcher({contract:{set:true,setAt:'2026-12-02T08:00:00Z',setBy:'owner',code:'M2104ABCDEF'}}));
 assert.deepEqual(saved,{set:true,setAt:'2026-12-02T08:00:00Z',setBy:'owner'});
 assert.equal(calls[0].method,'POST');assert.equal(calls[0].url,'/api/project-upgrade-contract?project=sample');
 assert.doesNotMatch(calls[0].url,/M2104/);assert.equal(calls[0].body,JSON.stringify({code:'M2104ABCDEF'}));
 assert.equal(calls[0].headers.get('X-HMLAB-Project'),'1');
 await saveUpgradeCode('sample',null,fetcher({contract:{set:false}}));
 assert.equal(calls[1].method,'DELETE');assert.equal(calls[1].body,undefined);
 await assert.rejects(()=>saveUpgradeCode('sample','x y',fetcher({})),/6 to 128/);
 await assert.rejects(()=>saveUpgradeCode('sample','M2104ABCDEF',fetcher({contract:{set:false}})),/could not be confirmed/);
 assert.deepEqual(parseContract({set:'yes',code:'x'}),{set:false,setAt:'',setBy:''});
 const panel=readFileSync(new URL('../src/UpgradePanel.tsx',import.meta.url),'utf8');
 assert.match(panel,/type="password"/);
 assert.doesNotMatch(panel,/platform's Odoo contract/);
});

test('a version Odoo does not support yet says so and offers no sending to Odoo for it',()=>{
 assert.deepEqual(parseTransfers({unsupported:['20.0','<x>',5]}).unsupported,['20.0']);
 assert.deepEqual(parseTransfers(undefined).unsupported,[]);
 const panel=readFileSync(new URL('../src/UpgradePanel.tsx',import.meta.url),'utf8');
 assert.match(panel,/Odoo's upgrade service does not support upgrades to Odoo \{t\.version\} yet/);
 assert.match(panel,/\{ready&&!data\.transfer\.unsupported\.includes\(t\.version\)&&<SendTest/);
 assert.match(panel,/data\.transfer\.unsupported\.includes\(t\.version\)\?<> Not available until Odoo supports/);
});
