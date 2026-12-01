import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';
import {parseCatalog,parseDevelopment} from '../src/projects.ts';
import {historyRevision,selection,previewHref,legacyHref,parseBranches,parseHistory,parseBuilds,parseBuildLog,branchIndicator,commitGroups,connectHref,developmentEnvironment,idleDevelopmentEnvironment,developmentExpiryText,cloneCommand,environmentBuilds,historyBadge,historyTest,commitAvatar,relativeTime} from '../src/branch-history.ts';
import {demoCatalog} from '../src/demo.ts';import {demoWorkspace} from '../src/demo-workspace.ts';
const project=parseCatalog(demoCatalog).projects[0],builds=parseBuilds(demoWorkspace('/api/project-builds')),stage=project.staging[0];

test('project, branch and pagination round-trip in preview URLs; legacy tabs preserve slash branches',()=>{
 const href=previewHref('sample','development/with space',2);assert.deepEqual(selection(new URL(href,'https://local.invalid').search),{project:'sample',branch:'development/with space',page:2});assert.equal(selection('?page=-4').page,1);assert.equal(selection('?page=9999').page,1000);
 const q=new URL(legacyHref('sample','feature/one','Backups'),'https://local.invalid').searchParams;assert.equal(q.get('branch'),'feature/one');assert.equal(q.get('tab'),'backups');assert.equal(q.get('project'),'sample');
 assert.equal(previewHref(),'/ui-preview/');assert.match(previewHref('sample','',1,true),/demo=1/);
});
test('Staging is parsed as a separate environment and history builds never cross environment boundaries',()=>{
 assert.equal(stage.name,'example-enterprise-stg-1');assert.equal(stage.branch,'STG-example');assert.equal(stage.building,true);
 assert.equal(environmentBuilds(builds,'PRD','Production',project.name).length,2);assert.equal(environmentBuilds(builds,'main','Development',project.name).length,1);assert.equal(environmentBuilds(builds,'STG-example','Staging',stage.name)[0].phase,'checking');assert.equal(environmentBuilds(builds,'STG-example','Staging',project.name).length,0);
});
test('branch indicators match established failure, rollback, pending and Development semantics',()=>{
 const html=readFileSync(new URL('../../portal/chart/app/projects.html',import.meta.url),'utf8'),helper=html.slice(html.indexOf('function branchIndicator('),html.indexOf('function refreshBranchBuilds(')),old=vm.runInNewContext(helper+';branchIndicator');
 const cases=[['Production',project,{name:'PRD',revision:project.revision}],['Staging',stage,{name:stage.branch,revision:stage.revision}],['Development',{...project,name:'',ready:false,revision:'',building:false,provisioning:false,odooVersion:''},{name:'main',revision:builds[0].sha}]];
 for(const [kind,environment,branch] of cases){const a=branchIndicator(project,environment,branch,kind,builds);const b=old(project,{...environment,...branch,environmentName:environment.name},kind,{builds,buildsAt:1});assert.deepEqual(a,{...b});}
 const failed=branchIndicator(project,project,{name:'PRD',revision:project.revision},'Production',builds);assert.equal(failed.tone,'failed');assert.match(failed.label,/previous deployment is ready/);
 assert.equal(branchIndicator({...project,expired:true},project,{name:'PRD'},'Production',builds).label,'Suspended');
});
test('Connect is available only for ready live environments and preserves the existing new-tab destination contract',()=>{
 assert.equal(connectHref(project,project,'Production'),'/github/connect?project=example-enterprise');assert.equal(connectHref(project,{...stage,ready:true},'Staging'),'/github/connect?project=example-enterprise&environment=STG-example');
 assert.equal(connectHref(project,project,'Development'),null);assert.equal(connectHref(project,{...project,ready:false},'Production'),null);assert.equal(connectHref({...project,expired:true},project,'Production'),null);
});
test('push commits group once under the build head and separate retained build heads remain visible',()=>{
 const {commits}=parseHistory(demoWorkspace('/api/project-commits?branch=PRD'));const groups=commitGroups(commits,builds.filter(b=>b.branch==='PRD'));assert.equal(groups.length,4);assert.equal(groups.find(g=>g.commit.id.endsWith('5')).commits.length,4);assert.equal(groups.filter(g=>g.commit.id.endsWith('6')).length,1);
});
test('untrusted avatars and invalid revisions are rejected; logs remain plain text and unknown phases do not imply success',()=>{
 const c={id:'a'.repeat(40),message:'<img onerror=example>',author:'Example',date:'bad date',avatar:'https://evil.invalid/tracker'};const h=parseHistory({commits:[c]});assert.equal(h.commits[0].avatar,null);assert.equal(h.commits[0].date,'');assert.equal(h.commits[0].message,c.message);assert.throws(()=>parseHistory({commits:[{id:'../bad'}]}));assert.throws(()=>parseBranches({branches:[{name:'x\n',revision:'a'.repeat(40)}]}));
 const logs=parseBuildLog({logs:'<script>example</script>',diagnostics:[{level:'ERROR',message:'ValueError: example'}]});assert.equal(logs.logs,'<script>example</script>');assert.equal(logs.diagnostics[0].level,'ERROR');
 const unknown=branchIndicator(project,project,{name:'PRD'},'Production',[{...builds[0],branch:'PRD',phase:'future_phase',environment:project.name}]);assert.equal(unknown.tone,'pending');
});
test('clone command shell-quotes branch names instead of allowing command interpolation',()=>{assert.equal(cloneCommand('https://github.com/example/addons',"feature/a'b"),"git clone --recurse-submodules --branch 'feature/a'\"'\"'b' git@github.com:example/addons.git");});

test('new push revisions invalidate History while status-only updates do not refetch GitHub commits',()=>{const signature=historyRevision(builds,project.revision);assert.equal(historyRevision(builds.map(b=>({...b,phase:'deploying',updatedAt:'later'})),project.revision),signature);assert.equal(historyRevision([...builds].reverse(),project.revision),signature);assert.equal(historyRevision([...builds,builds[0]],project.revision),signature);assert.notEqual(historyRevision([{...builds[0],sha:'f'.repeat(40)},...builds],project.revision),signature);assert.notEqual(historyRevision(builds,'f'.repeat(40)),signature);});

const c=(n,extra={})=>({id:String(n).padStart(40,'a'),message:'Commit '+n,author:'dev',date:'2026-11-25T13:00:00Z',avatar:null,...extra});
test('a merge card lists the commits it brought in, and those commits get no card of their own',()=>{
 const raw={commits:[{...c(1),author:'odootec-build-platform[bot]',mergedBy:'mostafaala2',parents:[c(3).id,c(2).id],merged:[c(2)],mergedTotal:4},c(2),c(3)],hasMore:false};
 const groups=commitGroups(parseHistory(raw).commits,[]);
 assert.deepEqual(groups.map(g=>g.commit.id),[c(1).id,c(3).id]);
 assert.deepEqual(groups[0].merged.map(m=>m.id),[c(2).id]);assert.equal(groups[0].mergedTotal,4);assert.equal(groups[0].commit.mergedBy,'mostafaala2');
 assert.deepEqual(groups[0].commits.map(m=>m.id),[c(1).id]);
});
test('merged-by, parents and nested merges are validated and never nest twice',()=>{
 const [commit]=parseHistory({commits:[{...c(1),mergedBy:'<img src=x>',parents:['zz',c(2).id],merged:[{...c(2),merged:[c(3)]}],mergedTotal:'9'}]}).commits;
 assert.equal(commit.mergedBy,undefined);assert.deepEqual(commit.parents,[c(2).id]);assert.equal(commit.merged[0].merged,undefined);assert.equal(commit.mergedTotal,1);
});
test('History shows relative times',()=>{
 const now=Date.parse('2026-11-25T13:00:00Z');
 assert.equal(relativeTime('2026-11-25T12:59:50Z',now),'just now');assert.equal(relativeTime('2026-11-25T12:48:00Z',now),'12 minutes ago');
 assert.equal(relativeTime('2026-11-25T10:00:00Z',now),'3 hours ago');assert.equal(relativeTime('2026-11-24T12:00:00Z',now),'yesterday');
 assert.equal(relativeTime('2026-01-22T12:00:00Z',now),'10 months ago');assert.equal(relativeTime('',now),'');
});
test('each History card has one status: running, the build result, or replaced',()=>{
 const b=(phase,extra={})=>({id:'',sha:'',branch:'PRD',phase,message:'',createdAt:'',updatedAt:'',version:'',environment:'',development:false,environmentType:'production',commits:[],commitMessage:'',author:'',...extra});
 assert.equal(historyBadge(b('succeeded'),true,'Production',true).label,'Running');
 assert.equal(historyBadge(b('succeeded',{warnings:['w']}),true,'Production',true).tone,'warning');
 assert.equal(historyBadge(b('succeeded'),false,'Production',true).label,'Replaced');
 assert.equal(historyBadge(b('succeeded'),false,'Development',false).label,'Checks passed');
 assert.equal(historyBadge(b('failed'),false,'Production',true).failed,true);
 assert.equal(historyBadge(b('upgrading'),true,'Production',true).active,true);
 assert.equal(historyBadge(undefined,false,'Production',true).label,'No build');
 assert.equal(historyBadge(undefined,true,'Staging',false).label,'Not running');
});

test('History cards show an Odoo.sh-style test result beside the status',()=>{
 const raw=(phase,history,extra={})=>parseBuilds({builds:[{id:'build-'+'a'.repeat(32),sha:'a'.repeat(40),branch:'PRD',phase,message:'',createdAt:'2026-11-26T13:00:00Z',history:history.map(p=>({phase:p,at:'2026-11-26T13:00:00Z'})),...extra}]})[0];
 assert.equal(historyTest(undefined),null);
 assert.equal(historyTest(raw('checking',['queued','checking'])).label,'Test: Running');
 assert.deepEqual(historyTest(raw('failed',['queued','checking','failed'],{message:'Checks failed: Tests failed (1 failed…)'})),{label:'Test: Failed',tone:'failed',title:'Checks failed: Tests failed (1 failed…)'});
 assert.equal(historyTest(raw('succeeded',['queued','checking','checked','deploying','succeeded'])).label,'Test: Success');
 assert.equal(historyTest(raw('succeeded',['queued','checking','checked','succeeded'],{warnings:['Repository tests do not run on Odoo 10']})).label,'Test: Warning');
 // A deploy problem after the checks passed keeps the checks' result.
 assert.equal(historyTest(raw('rolled_back',['queued','checking','checked','upgrading','rolled_back'])).label,'Test: Success');
 // Development: checking -> succeeded.
 assert.equal(historyTest(raw('succeeded',['queued','checking','succeeded'],{development:true})).label,'Test: Success');
 // Superseded before its checks finished: no result; after them: their result.
 assert.equal(historyTest(raw('superseded',['queued','checking','superseded'])),null);
 assert.equal(historyTest(raw('superseded',['queued','checking','checked','superseded'])).label,'Test: Success');
 assert.equal(historyTest(raw('skipped',['skipped'])),null);
 // Records without history: judged by the message.
 assert.equal(historyTest(raw('failed',[],{history:undefined,message:'Checks failed: SyntaxError'})).label,'Test: Failed');
 assert.equal(historyTest(raw('failed',[],{history:undefined,message:'Odoo did not become ready'})),null);
 assert.equal(historyTest(raw('succeeded',[],{history:undefined})).label,'Test: Success');
});
test('History avatars: the merger\'s GitHub picture on merges, the author\'s otherwise',()=>{
 const c={id:'a'.repeat(40),message:'m',author:'odootec-build-platform[bot]',date:'',avatar:'https://avatars.githubusercontent.com/in/1?v=4'};
 assert.equal(commitAvatar({...c,mergedBy:'octo-cat'}),'https://avatars.githubusercontent.com/octo-cat?s=64');
 assert.equal(commitAvatar(c),'https://avatars.githubusercontent.com/in/1?v=4');
 assert.equal(commitAvatar({...c,avatar:null}),null);
 const source=readFileSync(new URL('../src/Workspace.tsx',import.meta.url),'utf8');
 assert.match(source,/onError=\{\(\)=>setFailed\(src\)\}/);
 assert.match(source,/historyTest\(build\)/);
});


test('a live Development instance is its branch environment: Running, Connect and its own address',()=>{
 const [instance]=project.development;assert.equal(instance.branch,'development/sidebar-example');assert.equal(instance.ready,true);
 const environment=developmentEnvironment(project,instance);
 assert.equal(environment.host,'example-enterprise-dev-0123456789ab.example.invalid');assert.equal(environment.canMonitor,false);
 assert.equal(connectHref(project,environment,'Development'),'/github/connect?project=example-enterprise&environment=development%2Fsidebar-example');
 assert.equal(connectHref(project,{...environment,ready:false},'Development'),null);
 const branch={name:instance.branch,revision:instance.revision};
 assert.deepEqual(branchIndicator(project,environment,branch,'Development',builds),{version:'20.0',tone:'ready',label:'Running'});
 // Without an instance the branch keeps the check-only states.
 assert.notEqual(branchIndicator(project,{...project,name:'',ready:false},branch,'Development',builds).label,'Running');
 assert.equal(historyBadge({phase:'succeeded',development:true},true,'Development',true).label,'Running');
});
test('Development instances from the API are validated',()=>{
 assert.deepEqual(parseDevelopment(null),[]);
 assert.deepEqual(parseDevelopment([{branch:'x',name:'Bad Name',host:'h.example'}]),[]);
 assert.deepEqual(parseDevelopment([{branch:'x',name:'p-dev-0123456789ab',host:'javascript:alert(1)'}]),[]);
 const [d]=parseDevelopment([{branch:'x',name:'p-dev-0123456789ab',host:'p-dev-0123456789ab.example.test',revision:'nope',ready:true,canShell:'yes'}]);
 assert.equal(d.revision,'');assert.equal(d.ready,true);assert.equal(d.canShell,false);
});

test('the branch page says when a Development instance is removed',()=>{
 const now=Date.parse('2026-12-02T10:00:00Z');
 assert.match(developmentExpiryText('2026-12-04T10:00:00Z',now),/^ It is removed on .+ unless a new build starts first\.$/);
 assert.match(developmentExpiryText('2026-12-01T10:00:00Z',now),/due for removal now/);
 assert.equal(developmentExpiryText(null,now),'');
 assert.equal(parseDevelopment([{branch:'b',name:'n',host:'h',expiresAt:'2026-12-04T10:00:00Z'}])[0].expiresAt,'2026-12-04T10:00:00Z');
 assert.equal(parseDevelopment([{branch:'b',name:'n',host:'h',expiresAt:'soon'}])[0].expiresAt,null);
});
test('a Development branch without an instance never shows the Production status, revision, address or Connect',()=>{
 const live={...project,ready:true,revision:'abc1234',host:'prod.example.test',connect:true,canShell:true};
 const idle=idleDevelopmentEnvironment(live);
 assert.equal(idle.name,live.name);assert.equal(idle.ready,false);assert.equal(idle.revision,'');assert.equal(idle.host,'');assert.equal(idle.canShell,false);
 assert.notEqual(branchIndicator(live,idle,{name:'dev-x',revision:'f00d'},'Development',[]).label,'Running');
 assert.equal(connectHref(live,idle,'Development'),null);
 assert.match(readFileSync(new URL('../src/Workspace.tsx',import.meta.url),'utf8'),/kind==='Development'\?idleDevelopmentEnvironment\(project,branch\):project/);
});
