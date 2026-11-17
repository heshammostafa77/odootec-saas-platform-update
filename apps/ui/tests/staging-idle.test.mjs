import test from 'node:test';import assert from 'node:assert/strict';
import {parseCatalog,idleStopsLabel,idleStoppedLabel} from '../src/projects.ts';import {demoCatalog} from '../src/demo.ts';
import {branchIndicator} from '../src/branch-history.ts';import {resumeStaging} from '../src/settings-data.ts';
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
const catalog=staging=>{const c=structuredClone(demoCatalog);Object.assign(c.projects[0].staging[0],{building:false,ready:true,...staging});return parseCatalog(c).projects[0];};

test('Staging idle stop uses the agreed wording',()=>{
 const running=catalog({idleStopsAt:'2027-02-15T12:00:00Z',idleDays:90}).staging[0];
 assert.equal(idleStopsLabel(running),'Stops on 15 Feb 2027 if there are no new builds');
 const stopped=catalog({idleStopped:true,idleStoppedAt:'2027-02-15T12:00:00Z',idleDays:90,ready:false}).staging[0];
 assert.equal(idleStoppedLabel(stopped),'Stopped: no builds for 90 days (since 15 Feb 2027). Data is kept.');
});

test('the Staging branch status shows stopped and starting, never for Production',()=>{
 const project=catalog({idleStopped:true,idleStoppedAt:'2027-02-15T12:00:00Z',ready:false});const stage=project.staging[0];
 const stopped=branchIndicator(project,stage,{name:stage.branch,revision:stage.revision},'Staging',[]);
 assert.equal(stopped.tone,'idle');assert.match(stopped.label,/^Stopped: no builds for 90 days/);
 const starting=branchIndicator(project,{...stage,idleStopped:false,idleResuming:true},{name:stage.branch,revision:stage.revision},'Staging',[]);
 assert.deepEqual([starting.tone,starting.label],['pending','Starting Staging…']);
 const production=branchIndicator(project,{...project,idleStopped:true,ready:true},{name:'PRD',revision:project.revision},'Production',[]);
 assert.equal(production.label,'Ready');
 assert.equal(catalog({}).staging[0].idleStopped,false);
});

test('Resume posts to the Staging environment API',async()=>{
 await resumeStaging('example','STG-example',async(url,init)=>{const u=new URL(url,'https://local.invalid');assert.equal(init.method,'POST');assert.equal(u.pathname,'/api/staging-environment');assert.equal(u.searchParams.get('action'),'resume');assert.equal(u.searchParams.get('branch'),'STG-example');return json({message:'Starting Staging…'});});
});
