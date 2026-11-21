import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {parseDesign} from '../src/design.ts';
import {environmentStage,stagingStage,healthCounts,projectHealth,repositoryPath,initial} from '../src/pb/pipeline.ts';
import {previewServer} from '../server.mjs';

const env=(over={})=>({ready:false,expired:false,building:false,provisioning:false,deleting:false,idleStopped:false,...over});
const project=(over={})=>({...env(),staging:[],...over});

test('only an explicit pb, cc or ss build selects a redesign',()=>{
 for(const value of ['pb','cc','ss'])assert.equal(parseDesign(value),value);
 for(const value of [undefined,'','classic','PB','CC','SS','xx'])assert.equal(parseDesign(value),'classic');
});

test('environment stages keep suspension, deletion and idle states ahead of readiness',()=>{
 assert.deepEqual(environmentStage(env({ready:true})),{label:'Ready',tone:'ok',busy:false});
 assert.equal(environmentStage(env({ready:true,building:true})).label,'Updating');
 assert.equal(environmentStage(env({provisioning:true})).label,'Deploying');
 assert.equal(environmentStage(env({ready:true,expired:true})).label,'Suspended');
 assert.equal(environmentStage(env({ready:true,deleting:true})).tone,'bad');
 assert.equal(environmentStage(env({idleStopped:true})).tone,'mute');
 assert.equal(environmentStage(env()).label,'Pending');
});

test('staging summary covers none, building, all ready and partly ready',()=>{
 assert.equal(stagingStage(project()),null);
 assert.equal(stagingStage(project({staging:[env({ready:true}),env({building:true})]})).label,'Building');
 assert.equal(stagingStage(project({staging:[env({ready:true})]})).label,'Ready');
 assert.equal(stagingStage(project({staging:[env({ready:true}),env({ready:true})]})).label,'2 ready');
 assert.equal(stagingStage(project({staging:[env({ready:true}),env()]})).label,'1 of 2 ready');
});

test('health filter counts every project exactly once',()=>{
 const list=[project({ready:true}),project({provisioning:true}),project({expired:true}),project()];
 assert.deepEqual(healthCounts(list),{healthy:1,deploying:1,attention:2});
 assert.equal(projectHealth(list[1]),'deploying');
});

test('card labels tolerate missing or odd repository and project names',()=>{
 assert.equal(repositoryPath('https://github.com/example/enterprise/'),'example/enterprise');
 assert.equal(repositoryPath(null),'');
 assert.equal(repositoryPath('not a url'),'');
 assert.equal(initial('acme-erp'),'A');
 assert.equal(initial('--'),'?');
});

test('a separate preview path serves only its own prefix',async()=>{
 const root=mkdtempSync(join(tmpdir(),'ui-pb-'));writeFileSync(join(root,'index.html.gz'),gzipSync('<main>Pipeline Board</main>'));
 const s=previewServer(root,{base:'/ui-pb/'});await new Promise(r=>s.listen(0,'127.0.0.1',r));
 try{
  const url='http://127.0.0.1:'+s.address().port;
  const page=await fetch(url+'/ui-pb/?project=example');assert.equal(page.status,200);assert.equal(await page.text(),'<main>Pipeline Board</main>');
  const bare=await fetch(url+'/ui-pb',{redirect:'manual'});assert.equal(bare.status,308);assert.equal(bare.headers.get('location'),'/ui-pb/');
  for(const path of ['/ui-preview/','/projects','/api/projects','/ui-pb/../server.mjs'])assert.equal((await fetch(url+path)).status,404);
  assert.equal((await fetch(url+'/ui-pb/',{method:'POST'})).status,405);
 }finally{await new Promise(r=>s.close(r));rmSync(root,{recursive:true,force:true});}
 assert.throws(()=>previewServer(root,{base:'/api/'}),/Invalid UI base path/);
 assert.throws(()=>previewServer(root,{base:'/ui-pb'}),/Invalid UI base path/);
});

test('chart keeps the live release unchanged and refuses live routes on a separate preview',()=>{
 const chart=readFileSync(new URL('../chart/templates/preview.yaml',import.meta.url),'utf8'),values=readFileSync(new URL('../chart/values.yaml',import.meta.url),'utf8');
 assert.match(values,/^basePath: \/ui-preview$/m);
 assert.match(chart,/if ne \$base "\/ui-preview"/,'UI_BASE is only added for separate previews');
 assert.match(chart,/Only the \/ui-preview release may serve live routes/);
 assert.match(chart,/PathPrefix, value: \{\{ \$base \}\}/);
});
