import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {parseCatalog,visibleProjects,projectHref,projectStatus,githubRepository} from '../src/projects.ts';
import {demoCatalog} from '../src/demo.ts';
test('catalog filtering and lifecycle statuses match the current portal',()=>{const c=parseCatalog(demoCatalog);assert.equal(visibleProjects(c,' ENTERPRISE ').length,1);assert.deepEqual(c.projects.map(projectStatus),['Ready','Pending','Ready','Suspended']);assert.equal(projectHref('a-b'),'/projects?project=a-b');assert.throws(()=>parseCatalog({projects:'invalid'}));});
test('untrusted repository URLs and malformed project names cannot become action links',()=>{for(const url of ['javascript:alert(1)','https://github.com.evil.invalid/a/b','https://github.com/a/b?redirect=bad'])assert.equal(githubRepository(url),null);assert.throws(()=>parseCatalog({projects:[{name:'../other'}]}));assert.equal(parseCatalog({projects:[],user:null}).user,null);});
test('palette and card geometry remain the original Projects styles',()=>{const old=readFileSync(new URL('../../portal/chart/app/projects.html',import.meta.url),'utf8'),css=readFileSync(new URL('../src/styles.css',import.meta.url),'utf8');for(const token of ['--plum:#5d4657','--teal:#00868c','--line:#dce0e4','--bg:#f5f6f7','minmax(242px,1fr)','min-height:204px']){assert.ok(old.includes(token));assert.ok(css.includes(token));}});
test('the owner\'s Projects page groups projects by who created them and searches the creator',async()=>{
 const {projectGroups}=await import('../src/projects.ts');
 const c=parseCatalog({...demoCatalog,projects:[...demoCatalog.projects,{name:'bad',displayName:'bad',repository:'https://github.com/x/bad',createdBy:'not a login'}]});
 assert.equal(c.projects.find(p=>p.name==='bad').createdBy,null,'an invalid login is dropped');
 const groups=projectGroups(visibleProjects(c,''));
 assert.deepEqual(groups.users.map(p=>[p.name,p.createdBy,p.trial]),[['example-community','example-user',true]]);
 assert.ok(!groups.own.some(p=>p.createdBy));
 assert.deepEqual(visibleProjects(c,'EXAMPLE-USER').map(p=>p.name),['example-community']);
});
import {parseCatalog as parseCatalogForGithub} from '../src/projects.ts';
import {demoCatalog as demoForGithub} from '../src/demo.ts';
test('a creator project whose GitHub token is gone is marked disconnected; anything else is not',()=>{
 const projects=parseCatalogForGithub({...demoForGithub,projects:[{...demoForGithub.projects[0],githubDisconnected:true},{...demoForGithub.projects[0],name:'other',githubDisconnected:'yes'}]}).projects;
 assert.equal(projects[0].githubDisconnected,true);
 assert.equal(projects[1].githubDisconnected,false);
});
test('the Reconnect GitHub button is offered only on a disconnected project the server marks as the viewer\'s own',()=>{
 const base=demoForGithub.projects[0];
 const projects=parseCatalogForGithub({...demoForGithub,projects:[{...base,githubDisconnected:true,githubReconnect:true},{...base,name:'b',githubDisconnected:false,githubReconnect:true},{...base,name:'c',githubDisconnected:true,githubReconnect:'yes'}]}).projects;
 assert.deepEqual(projects.map(p=>p.githubReconnect),[true,false,false]);
});
