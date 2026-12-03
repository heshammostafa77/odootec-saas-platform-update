import test from 'node:test';
import assert from 'node:assert/strict';
import {projectNameFromRepository,uniqueProjectName,customerRepositoryProblem,customerRepositorySettings,ensureRepositoryHook,githubAccountStore,grantedScopes,repositoryHookSecret,sealToken,unsealToken} from '../chart/app/customer-github.mjs';

const slug=/^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/;
test('customer tokens are sealed, bound to the GitHub ID and the project key, and never stored in plain text',()=>{
 const sealed=sealToken('synthetic-key','77','gho_synthetic');
 assert.match(sealed,/^v1\./);assert.doesNotMatch(sealed,/gho_synthetic/);
 assert.equal(unsealToken('synthetic-key','77',sealed),'gho_synthetic');
 assert.equal(unsealToken('synthetic-key','78',sealed),null,'another account cannot use the token');
 assert.equal(unsealToken('other-key-xx','77',sealed),null);
 // Flip a bit in the decoded ciphertext. Editing the base64url text itself can be a no-op: the
 // last character's spare bits are ignored, so the 'tampered' token was sometimes unchanged.
 const parts=sealed.split('.'),body=Buffer.from(parts[3],'base64url');body[body.length-1]^=1;
 const tampered=[...parts.slice(0,3),body.toString('base64url')].join('.');
 assert.notEqual(tampered,sealed);
 assert.equal(unsealToken('synthetic-key','77',tampered),null,'tampering fails closed');
 assert.equal(unsealToken('synthetic-key','77','plain'),null);
 assert.notEqual(sealToken('synthetic-key','77','gho_synthetic'),sealed,'a fresh IV each time');
});
test('repo and admin:repo_hook scopes are required; settings are off unless enabled',()=>{
 assert.deepEqual(grantedScopes('repo,admin:repo_hook,read:org'),['admin:repo_hook','read:org','repo']);
 assert.equal(grantedScopes('repo'),null);assert.equal(grantedScopes(''),null);assert.equal(grantedScopes('public_repo,admin:repo_hook'),null);
 assert.equal(customerRepositorySettings({enabled:'true'}),null);assert.deepEqual(customerRepositorySettings({enabled:true}),{});
 assert.notEqual(repositoryHookSecret('k','1'),repositoryHookSecret('k','2'),'each repository has its own webhook secret');
});
test('only active, administered, non-fork repositories with a usable name qualify',()=>{
 const ok={name:'erp',default_branch:'main',permissions:{admin:true}};
 assert.equal(customerRepositoryProblem(ok,slug),'');
 assert.match(customerRepositoryProblem({...ok,permissions:{push:true}},slug),/admin rights/);
 assert.match(customerRepositoryProblem({...ok,archived:true},slug),/active/);
 assert.match(customerRepositoryProblem({...ok,fork:true},slug),/Forks/);
 assert.equal(customerRepositoryProblem({...ok,name:'Angular_2026_assignment'},slug),'','underscores and capitals are fine: the project name is derived');
 assert.match(customerRepositoryProblem({...ok,name:'bad name'},slug),/cannot be used/);
});
test('a project name is derived from any GitHub repository name and kept unique',()=>{
 for(const repo of ['alfares_custom_addons_test','marketing_landing_page','Angular_2026_assignment','a'.repeat(60),'__x__','My.Repo_Name','___'])assert.match(projectNameFromRepository(repo),slug,repo);
 assert.equal(projectNameFromRepository('alfares_custom_addons_test'),'alfares-custom-addons-test');
 assert.equal(projectNameFromRepository('Angular_2026_assignment'),'angular-2026-assignment');
 assert.equal(projectNameFromRepository('___'),'project');
 const long='a'.repeat(30),taken=new Set([long,long.slice(0,28)+'-2']);
 const next=uniqueProjectName('a'.repeat(40),name=>taken.has(name));
 assert.match(next,slug);assert.equal(next,long.slice(0,28)+'-3');
 assert.equal(uniqueProjectName('erp_one',name=>name==='erp-one'),'erp-one-2');
});
test('the webhook is created once and repaired in place on retry',async()=>{
 const calls=[];let hooks=[];
 const apiRequest=async(path,token,method='GET',body)=>{calls.push([method,path,token]);if(method==='GET')return hooks;if(method==='POST'){hooks=[{id:5,config:{url:body.config.url}}];return {id:5};}return {id:Number(path.split('/').pop())};};
 const input={apiRequest,token:'t',fullName:'cust/erp',url:'https://portal.example.com/github/repo-webhook',secret:'s'};
 assert.equal(await ensureRepositoryHook(input),5);assert.equal(await ensureRepositoryHook(input),5);
 assert.deepEqual(calls.map(c=>c[0]),['GET','POST','GET','PATCH']);assert.ok(calls.every(c=>c[2]==='t'));
});
test('the account store keeps only the sealed token',async()=>{
 const queries=[];const store=githubAccountStore(async(sql,args)=>{queries.push([sql,args]);return {rows:[]};});
 assert.equal(await store.get(0),null);assert.equal(queries.length,0);
 await store.save({id:77,login:'cust'},'v1.x.y.z',['repo','admin:repo_hook']);assert.deepEqual(queries[0][1],[77,'cust','v1.x.y.z','repo,admin:repo_hook']);
});

test('project-scoped modules always name the repository when asking for a GitHub token',async()=>{
 // A customer-owned repository is reachable only with its creator's token; a token without a repository
 // is the owner installation, which cannot see it (the PRD rollout of a customer project stalled on a 404).
 const {readFile}=await import('node:fs/promises');
 for(const file of ['builds.mjs','branch-delete.mjs','project-merge.mjs']){
  const source=await readFile(new URL('../chart/app/'+file,import.meta.url),'utf8');
  assert.doesNotMatch(source,/installationToken\(\)/,file+' asks for a token without the repository');
 }
});

test('a repository is found by its permanent ID, and only the portal webhook is removed from it',async()=>{
 const {repositoryById,removeRepositoryHook}=await import('../chart/app/customer-github.mjs');
 const calls=[];const url='https://portal.example.com/github/repo-webhook';
 const apiRequest=async(path,token,method='GET')=>{calls.push([method,path,token]);
  if(path==='/repositories/9')return {id:9,full_name:'cust/renamed'};
  if(path==='/repositories/10')throw Object.assign(Error('gone'),{status:404});
  if(path.startsWith('/repos/cust/renamed/hooks?'))return [{id:1,config:{url}},{id:2,config:{url:'https://ci.example.com/hook'}}];
  return null;};
 assert.equal(await repositoryById({apiRequest,token:'t',repositoryId:'10'}),null);
 assert.equal(await repositoryById({apiRequest,token:'t',repositoryId:'../x'}),null);
 assert.equal(await removeRepositoryHook({apiRequest,token:'t',repositoryId:'9',url}),1);
 assert.deepEqual(calls.filter(c=>c[0]==='DELETE'),[['DELETE','/repos/cust/renamed/hooks/1','t']],'other webhooks are untouched');
 assert.equal(await removeRepositoryHook({apiRequest,token:'t',repositoryId:'10',url}),0);
});

test('a customer repository starts from main, else its default branch, else it is empty and gets a first commit',async()=>{
 const {customerSource,initializeRepository}=await import('../chart/app/customer-github.mjs');
 const repo=(branches,{emptyStatus=409}={})=>{const calls=[];const apiRequest=async(path,token,method='GET',body)=>{calls.push([method,path,body]);
  const m=/\/git\/ref\/heads\/(.+)$/.exec(path);
  if(method==='GET'&&m){if(!branches.length)throw Object.assign(Error('empty'),{status:emptyStatus});if(branches.includes(decodeURIComponent(m[1])))return {object:{sha:decodeURIComponent(m[1]).padEnd(40,'0')}};throw Object.assign(Error('missing'),{status:404});}
  if(method==='PUT'){branches.push('main');return {commit:{sha:'c'.repeat(40)}};}
  throw Object.assign(Error('unexpected'),{status:500});};return {apiRequest,calls};};
 let r=repo(['main','master']);assert.equal((await customerSource({...r,token:'t',fullName:'cust/erp',defaultBranch:'master'})).ref.object.sha.slice(0,4),'main');
 r=repo(['master']);assert.equal((await customerSource({...r,token:'t',fullName:'cust/erp',defaultBranch:'master'})).ref.object.sha.slice(0,6),'master','main is created from the default branch');
 r=repo([]);assert.deepEqual(await customerSource({...r,token:'t',fullName:'cust/erp',defaultBranch:'main'}),{empty:true},'409: empty repository');
 r=repo([],{emptyStatus:404});assert.deepEqual(await customerSource({...r,token:'t',fullName:'cust/erp',defaultBranch:null}),{empty:true},'no default branch at all');
 assert.ok(!r.calls.some(c=>c[0]!=='GET'),'deciding never writes to the repository');
 const ref=await initializeRepository({...r,token:'t',fullName:'cust/erp',project:'erp'});
 const put=r.calls.find(c=>c[0]==='PUT');assert.equal(put[1],'/repos/cust/erp/contents/README.md');assert.equal(put[2].branch,'main');
 assert.match(Buffer.from(put[2].content,'base64').toString(),/^# erp\n\nOdoo project hosted by OdooTec/);assert.ok(ref.object.sha);
 const failing=async()=>{throw Object.assign(Error('down'),{status:502});};
 await assert.rejects(customerSource({apiRequest:failing,token:'t',fullName:'cust/erp',defaultBranch:'main'}),/down/,'other GitHub errors are not mistaken for an empty repository');
});
test('an empty repository (no default branch yet) is accepted; an archived one is not',async()=>{
 const {customerRepositoryProblem}=await import('../chart/app/customer-github.mjs');
 assert.equal(customerRepositoryProblem({name:'erp',default_branch:null,size:0,permissions:{admin:true}},slug),'');
 assert.match(customerRepositoryProblem({name:'erp',default_branch:null,size:12,permissions:{admin:true}},slug),/default branch/);
 assert.match(customerRepositoryProblem({name:'erp',default_branch:null,size:0,archived:true,permissions:{admin:true}},slug),/active/);
});
