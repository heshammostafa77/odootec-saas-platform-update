import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../chart/app/projects.html',import.meta.url),'utf8');
const helpers=html.slice(html.indexOf('function historyBuildStatus('),html.indexOf('function renderHistory('));
const {historyBuildStatus:status,historyCommitGroups:groups}=vm.runInNewContext(helpers+';({historyBuildStatus,historyCommitGroups})');
test('failed and rolled-back builds expose error diagnostics without implying they are deployed',()=>{
  for(const phase of ['failed','rolled_back','recovery_required'])assert.equal(status({phase}).failed,true);
  assert.equal(status({phase:'succeeded'}).label,'Checks passed');
});
test('commits group only with their recorded push head and never disappear across pages',()=>{
  const a={id:'a'},b={id:'b'},c={id:'c'};
  const builds=[{sha:'a',commits:[a,b]}];
  assert.equal(groups([a,b,c],builds).length,2);
  assert.equal(groups([a,b,c],builds)[0].commits.length,2);
  assert.equal(groups([b,c],builds).length,2);
});
test('a commit with its own build retains its diagnostic row',()=>{
  const a={id:'a'},b={id:'b'};
  assert.equal(groups([a,b],[{sha:'a',commits:[a,b]},{sha:'b'}]).length,2);
});

test('commit history shows changing text with progress only while a build is active',()=>{
  for(const [phase,label] of [['queued','Build queued…'],['checking','Running checks…'],['backing_up','Taking backup…'],['deploying','Starting instance…']]){
    const result=status({phase});assert.equal(result.active,true);assert.equal(result.label,label);
  }
  for(const phase of ['succeeded','failed','rolled_back','recovery_required','superseded'])assert.equal(status({phase}).active,false);
  assert.equal(status({phase:'queued',message:'Waiting for Staging database readiness before starting checks'}).label,'Creating instance…');
});
