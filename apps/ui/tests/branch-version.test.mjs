import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setBranchRelease} from '../src/settings-data.ts';
import {createDevelopmentBranch} from '../src/branch-actions.ts';
import {parseBranchReleases,parseReleaseChoices} from '../src/projects.ts';
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const source=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8');

test('a Development branch saves its Odoo version or returns to Production\'s',async()=>{
 const calls=[];
 const fetcher=async(url,init)=>{calls.push({url:String(url),method:init.method});return json({branch:'feature',odooRelease:'19-enterprise',inherit:false});};
 await setBranchRelease('sample','feature','19-enterprise',fetcher);
 assert.equal(calls[0].method,'PATCH');
 assert.match(calls[0].url,/branchRelease=19-enterprise/);assert.match(calls[0].url,/branch=feature/);
 assert.throws(()=>setBranchRelease('sample','feature','../x'),/Choose an Odoo version/);
 await assert.rejects(setBranchRelease('sample','feature','inherit',async()=>json({branch:'feature',inherit:false})));
 await setBranchRelease('sample','feature','inherit',async()=>json({branch:'feature',inherit:true}));
});

test('the + dialog sends the chosen version only when it differs from Production',async()=>{
 const urls=[];
 const fetcher=async url=>{urls.push(String(url));return json({branch:'feature'});};
 await createDevelopmentBranch('sample','PRD','feature','inherit',fetcher);
 await createDevelopmentBranch('sample','PRD','feature','19-enterprise',fetcher);
 assert.doesNotMatch(urls[0],/release=/);assert.match(urls[1],/release=19-enterprise/);
});

test('the portal\'s versions are parsed defensively',()=>{
 assert.deepEqual(parseReleaseChoices([{id:'19-enterprise',version:'19.0'},{id:'../x',version:'19.0'},{id:'a',version:'<b>'},null]),[{id:'19-enterprise',version:'19.0'}]);
 assert.deepEqual(parseBranchReleases({feature:{id:'18-enterprise',version:'18.0'},bad:{id:'x',version:'z'}}),{feature:{id:'18-enterprise',version:'18.0'}});
 assert.deepEqual(parseBranchReleases([1,2]),{});
});

test('Branch Settings offers the version only to administrators of a Development branch, and a branch on another version is marked',()=>{
 const settings=source('Settings.tsx');
 assert.match(settings,/kind==='Development'&&canManage&&<BranchVersion/);
 assert.match(settings,/Same as Production \(\{project\.odooVersion\}\)/);
 assert.match(source('Workspace.tsx'),/branch-version--other/);
 assert.match(source('BranchActions.tsx'),/action\.type==='DevFork'&&\(project\.releaseChoices\|\|\[\]\)\.some/);
});
