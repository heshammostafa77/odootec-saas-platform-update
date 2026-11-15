import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../chart/app/projects.html',import.meta.url),'utf8');
const helper=html.slice(html.indexOf('function branchIndicator('),html.indexOf('function refreshBranchBuilds('));
const indicator=vm.runInNewContext(helper+';branchIndicator');
const project={name:'sample',odooVersion:'20.0',ready:true};
const build=(phase,extra={})=>({phase,branch:'STG',environment:'sample-stg-1',createdAt:'2026-11-08T12:00:00Z',...extra});
const stage={name:'STG',environmentName:'sample-stg-1',ready:true,odooVersion:'19.0'};
test('production and staging display their version and current readiness',()=>{
 assert.equal(indicator(project,{name:'main'},'Production',{}).tone,'ready');
 const status=indicator(project,stage,'Staging',{});assert.equal(status.version,'19.0');assert.equal(status.label,'Ready');
});
test('creating instances and active builds use the animated pending state',()=>{
 for(const phase of ['queued','checking','checked','backing_up','upgrading','deploying','restoring'])
  assert.equal(indicator(project,stage,'Staging',{builds:[build(phase)]}).tone,'pending');
 assert.equal(indicator({...project,ready:false,provisioning:true},{name:'main'},'Production',{}).label,'Creating instance');
});
test('latest retry supersedes historical failure and does not confuse Development with Staging',()=>{
 const listing={builds:[build('failed'),build('succeeded',{createdAt:'2026-11-08T13:00:00Z'}),build('failed',{development:true,createdAt:'2026-11-08T14:00:00Z'})]};
 assert.equal(indicator(project,stage,'Staging',listing).tone,'ready');
});
test('failed builds explain when the previous deployment remains available',()=>{
 const s=indicator(project,stage,'Staging',{builds:[build('failed')]});
 assert.equal(s.tone,'failed');assert.match(s.label,/previous deployment is ready/);
 assert.equal(indicator(project,{...stage,building:true},'Staging',{builds:[build('recovery_required')]}).tone,'failed');
});
test('Development checks belong to the current commit and never imply a persistent deployment',()=>{
 const item={name:'dev',revision:'current'};
 const listing={buildsAt:1,builds:[build('failed',{branch:'dev',sha:'old',development:true})]};
 assert.equal(indicator(project,item,'Development',listing).tone,'idle');
 listing.builds.push(build('succeeded',{branch:'dev',sha:'current',development:true}));
 const s=indicator(project,item,'Development',listing);assert.equal(s.tone,'ready');assert.match(s.label,/no persistent deployment/);
});
test('suspension and missing build coverage stay neutral; unavailable deployments are red',()=>{
 assert.equal(indicator({...project,expired:true},{name:'main'},'Production',{}).tone,'idle');
 assert.equal(indicator(project,{name:'dev'},'Development',{buildsError:true}).label,'Build status unavailable');
 assert.equal(indicator({...project,ready:false,revision:'old'},{name:'main'},'Production',{}).tone,'failed');
});
