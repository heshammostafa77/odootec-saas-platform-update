import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BranchUncertain,parseMerge,stagingNameProblem,validStagingName,forkStaging,mergeCode,deleteBranch} from '../src/branch-actions.ts';
const baseSha='a'.repeat(40),headSha='b'.repeat(40),preview={project:'example',source:'STG-test',target:'PRD',sourceType:'staging',baseSha,headSha,ahead:1,behind:0,checksPassed:true,commits:[{id:headSha,message:'Example change'}],files:[],filesMayBeTruncated:false};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
test('merge preview rejects missing checks, malformed revisions and negative comparisons',()=>{assert.equal(parseMerge(preview).headSha,headSha);for(const patch of [{headSha:'bad'},{checksPassed:undefined},{ahead:-1},{source:'PRD'},{commits:[{id:'bad',message:'x'}]}])assert.throws(()=>parseMerge({...preview,...patch}));});
test('staging forks use Production and custom bounded names only',async()=>{assert.equal(validStagingName('STG-1','PRD'),true);for(const name of ['PRD','with/slash','a'.repeat(49),''])assert.equal(validStagingName(name,'PRD'),false);await forkStaging('example','PRD','STG-1',async(url,init)=>{const q=new URL(url,'https://example.invalid');assert.equal(q.pathname,'/api/staging-fork');assert.equal(q.searchParams.get('source'),'PRD');assert.equal(q.searchParams.get('branch'),'STG-1');assert.equal(init.method,'POST');assert.equal(init.credentials,'same-origin');assert.equal(init.headers['X-HMLAB-Project'],'1');return json({branch:'STG-1'},201);});});
test('merge submits exact reviewed refs and owner confirmation without any database request',async()=>{let calls=0;await mergeCode('example','STG-test','PRD',preview,async(url,init)=>{calls++;const q=new URL(url,'https://example.invalid');assert.equal(q.pathname,'/api/project-merge');assert.equal(q.searchParams.get('baseSha'),baseSha);assert.equal(q.searchParams.get('headSha'),headSha);assert.equal(init.headers['X-HMLAB-Confirm-Project'],'example');assert.equal(init.method,'POST');return json({...preview,merged:true,queued:true});});assert.equal(calls,1);for(const patch of [{project:'other'},{source:'other'},{target:'other'},{ahead:0},{checksPassed:false}])assert.throws(()=>mergeCode('example','STG-test','PRD',{...preview,...patch}));});
test('permanent branch deletion requires exact confirmation and never targets Production',async()=>{assert.throws(()=>deleteBranch('example','PRD','PRD','PRD'));assert.throws(()=>deleteBranch('example','STG','PRD','stg'));await deleteBranch('example','STG','PRD','STG',async(url,init)=>{assert.equal(new URL(url,'https://example.invalid').pathname,'/api/project-branch');assert.equal(init.method,'DELETE');assert.equal(init.headers['X-HMLAB-Confirm-Branch'],'STG');return json({deletion:'branch-delete-example',phase:'deleting_ref'},202);});});
test('unknown mutation outcomes never retry; explicit refusals retain server guidance',async()=>{for(const response of [()=>Promise.reject(Error('offline')),()=>new Response('upstream reset',{status:502}),()=>json({}),()=>json({error:'oops'},500)]){let calls=0;await assert.rejects(forkStaging('example','PRD','STG',async()=>{calls++;return response();}),BranchUncertain);assert.equal(calls,1);}await assert.rejects(mergeCode('example','STG-test','PRD',preview,async()=>json({error:'Branches changed since preview'},409)),/Branches changed/);});
import {defaultMergeTarget,mergeTargets,mergeNote,parseMerge as parseMergeAny,mergeCode as mergeCodeAny} from '../src/branch-actions.ts';
test('a Staging or Development branch can be merged into PRD or any other branch; PRD is never a source',()=>{
 const project={branch:'PRD',staging:[{branch:'STG-1'},{branch:'STG-2'}]};
 assert.deepEqual(mergeTargets(project,'STG-1',['main','feature']).map(t=>t.kind+':'+t.name),['Production:PRD','Staging:STG-2','Development:main','Development:feature']);
 assert.deepEqual(mergeTargets(project,'feature',['main','feature','STG-1']).map(t=>t.name),['PRD','STG-1','STG-2','main']);
 assert.deepEqual(mergeTargets(project,'PRD',['main']),[]);
 // Production is never preselected while another target exists (browser test 10.16 defaulted to PRD).
 assert.equal(defaultMergeTarget(mergeTargets(project,'feature',['main','feature']),undefined),'STG-1');
 assert.equal(defaultMergeTarget(mergeTargets(project,'feature',['main','feature']),'PRD'),'PRD');
 assert.equal(defaultMergeTarget([{name:'PRD',kind:'Production'},{name:'main',kind:'Development'}]),'main');
 assert.equal(defaultMergeTarget([{name:'PRD',kind:'Production'}]),'PRD');
 assert.equal(defaultMergeTarget([]),'');
 assert.match(mergeNote('Staging','STG-2'),/keeps its own database/);
 assert.match(mergeNote('Development','main'),/runs its checks again/);
 assert.match(mergeNote('Production','PRD'),/Production keeps its database/);
});
test('merge previews carry the target kind and the merge request names the target',async()=>{
 const sha='a'.repeat(40),head='b'.repeat(40);
 const preview={project:'p',source:'STG-1',target:'STG-2',sourceType:'staging',targetType:'staging',baseSha:sha,headSha:head,ahead:1,behind:0,checksPassed:true,commits:[],files:[],filesMayBeTruncated:false};
 assert.equal(parseMergeAny(preview).targetType,'staging');
 assert.equal(parseMergeAny({...preview,targetType:undefined}).targetType,'production');
 assert.throws(()=>parseMergeAny({...preview,targetType:'other'}),/Invalid merge preview/);
 assert.throws(()=>parseMergeAny({...preview,sourceType:'production'}),/Invalid merge preview/);
 let url='';
 const result=await mergeCodeAny('p','STG-1','STG-2',preview,async u=>{url=u;return new Response(JSON.stringify({project:'p',source:'STG-1',target:'STG-2',merged:true,queued:true}),{headers:{'content-type':'application/json'}});});
 assert.equal(new URL(url,'https://x.invalid').searchParams.get('target'),'STG-2');
 assert.equal(result.merged,true);
});

test('Create Staging explains an unusable name and blocks existing branches in any letter case',()=>{
 const branches=['PRD','STG-1','feature-x'];
 assert.equal(stagingNameProblem('','PRD',branches),'');
 assert.equal(stagingNameProblem('STG-2','PRD',branches),'');
 assert.match(stagingNameProblem('a'.repeat(49),'PRD',branches),/at most 48/);
 assert.match(stagingNameProblem('-stg','PRD',branches),/Start with a letter or number/);
 for(const name of ['my stg','with/slash','dot.name','under_score'])assert.match(stagingNameProblem(name,'PRD',branches),/only letters, numbers and hyphens/);
 assert.match(stagingNameProblem('prd','PRD',branches),/PRD is the Production branch/);
 assert.equal(stagingNameProblem('feature-x','PRD',branches),'A branch named feature-x already exists. Choose another name.');
 assert.match(stagingNameProblem('stg-1','PRD',branches),/STG-1 already exists \(only the letter case differs\)/);
});
test('after a successful create the dialog keeps the success state and the submit lock',()=>{
 const dialog=readFileSync(new URL('../src/BranchActions.tsx',import.meta.url),'utf8');
 assert.match(dialog,/forking&&!finished&&!busy\?stagingNameProblem/);
 assert.doesNotMatch(dialog,/finally\{lock\.current=false/);
 assert.match(dialog,/catch\(e\)\{lock\.current=false;/);
});
test('the Create Staging dialog shows the name problem and gets the branch list',()=>{
 const dialog=readFileSync(new URL('../src/BranchActions.tsx',import.meta.url),'utf8'),workspace=readFileSync(new URL('../src/Workspace.tsx',import.meta.url),'utf8');
 assert.match(dialog,/forking&&!finished&&!busy\?stagingNameProblem\(name\.trim\(\),project\.branch,\[\.\.\.branches,\.\.\.project\.staging\.map\(s=>s\.branch\)\]\)/);
 assert.match(dialog,/!nameProblem&&validStagingName/);
 assert.match(dialog,/role=\{nameProblem\?"alert":undefined\}>\{nameProblem\|\|/);
 assert.match(workspace,/branches=\{\(branches\.data\|\|\[\]\)\.map\(b=>b\.name\)\}/);
});
import {parseProductionChangePreview,changeProductionBranch} from '../src/branch-actions.ts';
import {parseProductionChange,productionChangeText} from '../src/projects.ts';
const change={project:'example',current:'PRD',currentSha:'a'.repeat(40),target:'main',targetSha:'b'.repeat(40),checksPassed:true,ahead:2,behind:0,files:3,filesMayBeTruncated:false,host:'example.test',backupDays:90};
test('a Production branch change needs a valid preview, passed checks and the typed project name',async()=>{
 assert.equal(parseProductionChangePreview(change).target,'main');
 for(const patch of [{targetSha:'bad'},{target:'PRD'},{checksPassed:'yes'},{backupDays:undefined}])assert.throws(()=>parseProductionChangePreview({...change,...patch}),/Invalid preview/);
 assert.throws(()=>changeProductionBranch('example','main',{...change,checksPassed:false},'example'),/eligible preview/);
 assert.throws(()=>changeProductionBranch('example','other',change,'example'),/eligible preview/);
 assert.throws(()=>changeProductionBranch('example','main',change,'exampl'),/exact project name/);
 let calls=0;
 await changeProductionBranch('example','main',change,'example',async(url,init)=>{calls++;const q=new URL(url,'https://example.invalid');
  assert.equal(q.pathname,'/api/project-production-branch');assert.equal(init.method,'POST');assert.equal(init.headers['X-HMLAB-Confirm-Project'],'example');
  assert.deepEqual(Object.fromEntries(q.searchParams),{project:'example',branch:'main',currentSha:'a'.repeat(40),targetSha:'b'.repeat(40)});
  return json({project:'example',target:'main',changing:true},202);});
 assert.equal(calls,1);
 await assert.rejects(changeProductionBranch('example','main',change,'example',async()=>json({project:'example',target:'main'},202)),BranchUncertain);
});
test('the project page explains a running or finished Production branch change',()=>{
 const c=parseProductionChange({id:'chg-1',from:'PRD',to:'main',phase:'building',message:'Checking main against a copy of Production',startedAt:'2026-12-01T10:00:00Z'});
 assert.equal(productionChangeText(c),'Changing the Production branch from PRD to main: Checking main against a copy of Production');
 assert.match(productionChangeText({...c,phase:'completed'}),/^main is now the Production branch \(was PRD\)\. Production kept its data and address\.$/);
 assert.match(productionChangeText({...c,phase:'failed',message:'Production was not changed: x.'}),/did not finish\. Production was not changed/);
 assert.equal(parseProductionChange({...c,phase:'unknown'}),null);assert.equal(parseProductionChange(null),null);
});
test('dropping a branch on Production offers a choice; the toolbar offers Make Production only to Development branches',()=>{
 const workspace=readFileSync(new URL('../src/Workspace.tsx',import.meta.url),'utf8');
 assert.match(workspace,/dropped===project\.branch&&project\.canChangeProduction\?\{type:'ProductionDrop'/);
 assert.match(workspace,/canPromote=\{found&&canManage&&Boolean\(project\.canChangeProduction\)&&kind==='Development'/);
});
