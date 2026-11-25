import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeBranchCode} from '../chart/app/project-merge.mjs';
const base='a'.repeat(40),head='b'.repeat(40);
function fixture({locked=false,conflict=false}={}){
 const calls=[];
 const options={pilot:{project:'sample',workloadDeployment:'sample-odoo',workloadNamespace:'test',record:{data:{name:'sample',branch:'PRD',provisioned:'true',fullName:'owner/sample'}}},source:'STG',stages:[{name:'sample-stg',branch:'STG',configured:true}],expired:()=>false,buildLock:'lock',installationToken:async()=>'token',
 kubernetes:async(path,body)=>{assert.equal(body,undefined,'Promotion must never mutate Kubernetes or databases');return {status:200,data:{metadata:{generation:1,annotations:locked?{lock:'1'}:{}},spec:{replicas:1,template:{metadata:{annotations:{'hmlab.io/git-revision':path.endsWith('sample-odoo')?base:head}}}},status:{observedGeneration:1,availableReplicas:1,updatedReplicas:1}}};},
 apiRequest:async(path,token,method='GET',body)=>{calls.push({path,method,body});if(path.endsWith('/branches/PRD'))return {commit:{sha:base}};if((path.endsWith('/branches/STG') || path.endsWith('/branches/main')))return {commit:{sha:head}};if(path.includes('/compare/'))return {ahead_by:1,behind_by:0,status:'ahead',commits:[],files:[]};if(path.endsWith('/merges')){if(conflict)throw Object.assign(Error(),{status:409});return {sha:'c'.repeat(40)};}throw Error('Unexpected call');}};
 return {options,calls};
}
test('preview is read-only and promotion changes only Git code using the reviewed SHA',async()=>{
 const {options,calls}=fixture();await mergeBranchCode(options);assert.ok(calls.every(c=>c.method==='GET'));
 const result=await mergeBranchCode({...options,confirm:{project:'sample',baseSha:base,headSha:head}});
 assert.equal(result.merged,true);const write=calls.find(c=>c.method==='POST');assert.deepEqual(write.body,{base:'PRD',head,commit_message:'Merge STG into PRD via HMLAB'});
});
test('stale preview, unconfigured sources and active rollouts cannot merge',async()=>{
 for(const override of [{confirm:{project:'sample',baseSha:'stale',headSha:head}},{source:'PRD'}]){
  const {options,calls}=fixture();await assert.rejects(mergeBranchCode({...options,...override}));assert.ok(calls.every(c=>c.method==='GET'));
 }
 const {options}=fixture({locked:true});await assert.rejects(mergeBranchCode(options),/build in progress/);
});
test('merge conflicts stop without forcing a branch update',async()=>{
 const {options,calls}=fixture({conflict:true});await assert.rejects(mergeBranchCode({...options,confirm:{project:'sample',baseSha:base,headSha:head}}),/conflicts/);assert.equal(calls.filter(c=>c.method!=='GET').length,1);
});

test('development uses passed checks for the exact SHA and needs no development deployment',async()=>{
 const {options,calls}=fixture();const reads=[];const k=options.kubernetes;
 options.kubernetes=async path=>{reads.push(path);return k(path);};
 const preview=await mergeBranchCode({...options,source:'main',listBuilds:async()=>[]});
 assert.equal(preview.sourceType,'development');assert.equal(preview.checksPassed,false);
 await assert.rejects(mergeBranchCode({...options,source:'main',listBuilds:async()=>[{sha:'old',branch:'main',phase:'succeeded',development:true}],confirm:{project:'sample',baseSha:base,headSha:head}}),/exact commit/);
 await assert.rejects(mergeBranchCode({...options,source:'main',listBuilds:async()=>[{sha:head,branch:'main',phase:'failed',development:true}],confirm:{project:'sample',baseSha:base,headSha:head}}),/exact commit/);
 assert.ok(calls.every(c=>c.method==='GET'));assert.ok(reads.every(p=>p.endsWith('/sample-odoo')));
 const result=await mergeBranchCode({...options,source:'main',listBuilds:async()=>[{sha:head,branch:'main',phase:'succeeded',development:true}],confirm:{project:'sample',baseSha:base,headSha:head}});
 assert.equal(result.merged,true);
});

test('a blocked merge names the environment, branch and reason',async()=>{
 const {options}=fixture();const k=options.kubernetes;
 const deployedOld=async path=>{const r=await k(path);if(path.endsWith('sample-stg-odoo'))r.data.spec.template.metadata.annotations['hmlab.io/git-revision']='d'.repeat(40);return r;};
 const failed=[{sha:head,branch:'STG',phase:'failed',message:'Checks failed: IndentationError: unexpected indent in e2e_probe/models/probe.py line 8\n  File "/usr/lib/python3.12/ast.py"'}];
 await assert.rejects(mergeBranchCode({...options,kubernetes:deployedOld,listBuilds:async(project,branch)=>{assert.deepEqual([project,branch],['sample','STG']);return failed;}}),
  e=>e.status===409&&e.message==='Staging (STG) is still running ddddddd; its latest commit bbbbbbb failed its build (Checks failed: IndentationError: unexpected indent in e2e_probe/models/probe.py line 8). Fix STG and push again. Close this dialog and review the merge again.');
 await assert.rejects(mergeBranchCode({...options,kubernetes:deployedOld,listBuilds:async()=>[{sha:head,branch:'STG',phase:'checking'}]}),/latest commit bbbbbbb is still building \(checking\)/);
 await assert.rejects(mergeBranchCode({...options,kubernetes:deployedOld,listBuilds:async()=>{throw Error('down');}}),/latest commit bbbbbbb was not deployed\. Push to STG again/);
 const {options:locked}=fixture({locked:true});await assert.rejects(mergeBranchCode(locked),/^Error: Production \(PRD\) has a build in progress/);
 const notReady=async path=>{const r=await k(path);r.data.status.availableReplicas=0;return r;};
 await assert.rejects(mergeBranchCode({...options,kubernetes:notReady}),/Production \(PRD\) is not Ready yet \(0 of 1 replicas available\)/);
 const stopped=async path=>{const r=await k(path);if(path.endsWith('sample-stg-odoo'))r.data.spec.replicas=0;return r;};
 await assert.rejects(mergeBranchCode({...options,kubernetes:stopped}),/Staging \(STG\) is stopped/);
});
test('a portal merge records who clicked Merge as a commit trailer; unsafe logins add nothing',async()=>{
 for(const [login,suffix] of [['mostafaala2','\n\nMerged-by: mostafaala2'],['bad login\nMerged-by: x',''],[undefined,'']]){
  const {options,calls}=fixture();await mergeBranchCode({...options,mergedBy:login,confirm:{project:'sample',baseSha:base,headSha:head}});
  assert.equal(calls.find(c=>c.method==='POST').body.commit_message,'Merge STG into PRD via HMLAB'+suffix);
 }
});
