import test from 'node:test';import assert from 'node:assert/strict';
import {parseCatalog,parseActivity,activityText,blockingActivity} from '../src/projects.ts';
import {waitingMessage} from '../src/waiting.ts';
import {demoCatalog} from '../src/demo.ts';
const base=parseCatalog(demoCatalog).projects[0];
const project=activity=>({...base,activity:parseActivity(activity)});

test('running operations are parsed defensively',()=>{
 const parsed=parseActivity([{branch:'PRD',label:'merging STG-1 into PRD',by:'hesham',since:'2026-11-25T13:00:00Z'},{label:''},{label:'x'.repeat(200)},{label:'deleting the project',by:'<b>'},null]);
 assert.deepEqual(parsed,[{branch:'PRD',label:'merging STG-1 into PRD',by:'hesham',since:'2026-11-25T13:00:00Z'},{branch:null,label:'deleting the project',by:null,since:''}]);
 assert.deepEqual(parseActivity('nope'),[]);
 assert.equal(activityText(parsed[0]),'hesham is merging STG-1 into PRD');
 assert.equal(activityText(parsed[1]),'The platform is deleting the project');
 assert.deepEqual(parseCatalog({...demoCatalog,projects:[{...demoCatalog.projects[0],activity:[{label:'renaming the project',by:'sara'}]}]}).projects[0].activity.map(a=>a.by),['sara']);
});
test('an action waits only for work on its own branch or the whole project, not the viewer\'s own',()=>{
 const p=project([{branch:'PRD',label:'merging STG-1 into PRD',by:'hesham'},{branch:'STG-2',label:'deleting Staging STG-2',by:'sara'},{branch:null,label:'renaming the project',by:'omar'}]);
 assert.deepEqual(blockingActivity(p,'STG-2').map(a=>a.by),['sara','omar']);
 assert.deepEqual(blockingActivity(p,'PRD','hesham').map(a=>a.by),['omar']);
 assert.equal(blockingActivity(p,null).length,3);
 assert.deepEqual(blockingActivity(project([]),'PRD'),[]);
});
test('a slow action says what it is waiting for',()=>{
 assert.equal(waitingMessage(false,'sara is deleting Staging STG-2','Applying change…'),'Applying change…');
 assert.equal(waitingMessage(true,'sara is deleting Staging STG-2','Applying change…'),'Waiting for its turn: sara is deleting Staging STG-2…');
 assert.match(waitingMessage(true,'','Applying change…'),/may be waiting for another change/);
});
