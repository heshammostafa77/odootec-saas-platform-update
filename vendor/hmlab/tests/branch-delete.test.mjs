import test from 'node:test';
import assert from 'node:assert/strict';
import {branchDeletion,branchDeletions,branchDeleted} from '../chart/app/branch-delete.mjs';
const sha='a'.repeat(40);
function fixture({stage=true,defaultBranch='main',audit=false}={}){
 let data={name:'sample',fullName:'owner/sample',repositoryId:'123',branch:'PRD',provisioned:'true',stagingEnvironments:stage?'[{"name":"sample-stg-1","branch":"STG","configured":true,"revision":"initial"}]':'[]'};
 const record=()=>({metadata:{name:'project-sample',uid:'parent-uid',resourceVersion:'1'},data:structuredClone(data)});
 const pilot=()=>({dynamic:true,project:'sample',stateName:'project-sample',workloadNamespace:'test',record:record()});
 const mutations=[];let head={object:{sha}},active=false,cleanupFails=false,versionConflicts=0,cleanupHook;
 const projects=async()=>[pilot()];
 const k=async(path,body,method)=>{
  if(body){mutations.push({path,body,method});if(versionConflicts-->0)return{status:409};Object.assign(data,body.data);return{status:200,data:record()};}
  if(path.endsWith('/project-sample'))return{status:200,data:record()};
  return{status:200,data:{items:[]}};
 };
 const makeController=()=>branchDeletion({kubernetes:k,config:{provisioning:{namespace:'test',branchDeletion:{reconcileMissing:audit}}},projects,
  installationToken:async()=>'synthetic',apiRequest:async(path,token,method)=>{
   if(method==='DELETE'){mutations.push({gitDelete:path});head=null;return null;}
   if(path.includes('/branches?'))return head?[{name:'STG'},{name:'main'},{name:'PRD'}]:[{name:'main'},{name:'PRD'}];
   if(path.includes('/git/ref/')){if(head)return head;throw Object.assign(Error('not found'),{status:404});}
   return{id:123,default_branch:defaultBranch};
  },builds:{hasActive:async()=>active,developmentBranches:async()=>[]},imports:null,stagingPilot:(p,s)=>({...p,project:s.name}),
  cleanup:async p=>{mutations.push({cleanup:p.project});if(cleanupHook)cleanupHook(data);if(cleanupFails)throw Error('simulated interrupted cleanup');},provisionOne:async fn=>fn()});
 return {controller:makeController(),restart:makeController,pilot,mutations,set cleanupHook(x){cleanupHook=x;},get data(){return data;},set head(x){head=x;},set active(x){active=x;},set cleanupFails(x){cleanupFails=x;},set conflicts(x){versionConflicts=x;}};
}
test('Production/default branches cannot be queued or cleaned',async()=>{
 const f=fixture();await assert.rejects(f.controller.request(f.pilot(),'PRD'),/Production/);await assert.rejects(f.controller.request(f.pilot(),'main'),/default branch/);assert.deepEqual(f.mutations,[]);
});
test('portal deletion persists intent, waits for active work, removes Git ref then its environment',async()=>{
 const f=fixture();await f.controller.request(f.pilot(),'STG');f.active=true;await f.controller.reconcile();assert.equal(f.mutations.some(m=>m.gitDelete),false);
 f.active=false;await f.controller.reconcile();assert.equal(branchDeleted(f.data,'STG'),true);
 await f.controller.reconcile();assert.equal(branchDeletions(f.data)[0].phase,'completed');assert.ok(f.mutations.some(m=>m.cleanup==='sample-stg-1'));assert.equal(JSON.parse(f.data.stagingEnvironments).length,0);
 assert.ok(!f.mutations.some(m=>m.cleanup==='sample'));assert.equal(f.data.branch,'PRD');
});
test('GitHub deletion survives interruption/retry, duplicate delivery and process restart',async()=>{
 const f=fixture();f.head=null;f.conflicts=1;
 await f.controller.request(f.pilot(),'STG',{source:'github',delivery:'delivery1'});
 await f.controller.request(f.pilot(),'STG',{source:'github',delivery:'delivery1'});assert.equal(branchDeletions(f.data).length,1);
 f.cleanupFails=true;await f.controller.reconcile();assert.equal(branchDeletions(f.data)[0].phase,'cleaning');
 f.cleanupFails=false;await f.restart().reconcile();assert.equal(branchDeletions(f.data)[0].phase,'completed');
 assert.equal(f.mutations.some(m=>m.gitDelete),false);
});
test('recreated branch cancels stale external deletion without touching data',async()=>{
 const f=fixture();assert.equal((await f.controller.request(f.pilot(),'STG',{source:'github'})).ignored,true);
 f.head=null;await f.controller.request(f.pilot(),'STG',{source:'github'});f.head={object:{sha}};
 await f.controller.reconcile();assert.equal(branchDeletions(f.data)[0].phase,'cancelled');assert.equal(f.mutations.some(m=>m.cleanup),false);
});
test('changed branch after portal confirmation is never force-deleted',async()=>{
 const f=fixture();await f.controller.request(f.pilot(),'STG');f.head={object:{sha:'b'.repeat(40)}};await f.controller.reconcile();
 assert.equal(branchDeletions(f.data)[0].phase,'cancelled');assert.equal(f.mutations.some(m=>m.gitDelete),false);
});
test('Development branch cleanup never calls persistent parent environment deletion',async()=>{
 const f=fixture({stage:false});f.head=null;await f.controller.request(f.pilot(),'feature',{source:'github'});await f.controller.reconcile();
 assert.equal(branchDeletions(f.data)[0].phase,'completed');assert.equal(f.mutations.some(m=>m.cleanup),false);
});

test('a missed webhook is recovered by a complete GitHub branch inventory audit',async()=>{
 const f=fixture({audit:true});f.head=null;await f.controller.reconcile();
 assert.equal(branchDeletions(f.data)[0].phase,'completed');assert.ok(branchDeletions(f.data)[0].delivery.startsWith('audit:'));
 assert.ok(f.mutations.some(m=>m.cleanup==='sample-stg-1'));
});
test('stale cleanup errors cannot reopen or relabel a completed deletion',async()=>{
 const f=fixture();f.head=null;await f.controller.request(f.pilot(),'STG',{source:'github'});
 f.cleanupHook=data=>{const r=JSON.parse(data.branchDeletions);r[0].phase='completed';r[0].message='Completed by the active worker';data.branchDeletions=JSON.stringify(r);data.stagingEnvironments='[]';};
 f.cleanupFails=true;await f.controller.reconcile();assert.equal(branchDeletions(f.data)[0].message,'Completed by the active worker');assert.equal(f.data.stagingEnvironments,'[]');
});
