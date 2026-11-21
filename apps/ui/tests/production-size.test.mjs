import test from 'node:test';import assert from 'node:assert/strict';
import {applySize,growDisk,parseSize,sizeUrl} from '../src/settings-data.ts';
const view={size:{preset:'small',cpuMillis:1000,memoryMiB:1024},presets:[{id:'small',label:'Small',cpu:'1',memoryMiB:1024},{id:'medium',label:'Medium',cpu:'2',memoryMiB:2048}],
 node:'k8s-w01',freeMemoryMiB:2048,readOnly:false,disks:[{id:'database',label:'database disk',sizeGiB:3,usedBytes:1000,growable:true,node:'k8s-w01',freeGiB:250},{id:'other',label:'x',sizeGiB:1}]};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
test('the size view is parsed strictly',()=>{
 const v=parseSize(view);assert.equal(v.size.preset,'small');assert.equal(v.presets.length,2);assert.deepEqual(v.disks.map(d=>d.id),['database'],'unknown disks are dropped');
 assert.throws(()=>parseSize({}),/unexpected/);assert.throws(()=>parseSize({size:{},presets:[],disks:[]}),/unexpected Production size/);
 assert.equal(sizeUrl('my shop'),'/api/project-size?project=my+shop');
});
test('size and disk changes are POSTed once as JSON with the project header',async()=>{
 const seen=[];const fetcher=async(url,init)=>{seen.push({url,init});const body=JSON.parse(init.body);return json(body.size?{message:'Saved.'}:{sizeGiB:body.sizeGiB,message:'Growing.'});};
 await applySize('shop','medium',fetcher);await growDisk('shop','database',10,fetcher);
 assert.deepEqual(seen.map(s=>[s.url,s.init.method,s.init.headers['X-HMLAB-Project'],s.init.body]),[
  ['/api/project-size?project=shop','POST','1','{"size":"medium"}'],['/api/project-size?project=shop','POST','1','{"disk":"database","sizeGiB":10}']]);
 assert.throws(()=>growDisk('shop','database',2.5,fetcher),/whole number/);
 await assert.rejects(applySize('shop','large',async()=>json({error:'k8s-w01 has 1024 MiB of memory free'},409)),/1024 MiB/);
});

test('Staging disks use the environment parameter and the same POST',async()=>{
 assert.equal(sizeUrl('shop','shop-stg-abc'),'/api/project-size?project=shop&environment=shop-stg-abc');
 assert.equal(parseSize({...view,staging:true}).staging,true);assert.equal(parseSize(view).staging,false);
 const seen=[];await growDisk('shop','database',4,async(url,init)=>{seen.push([url,init.body]);return json({sizeGiB:4,message:'Growing.'});},'shop-stg-abc');
 assert.deepEqual(seen,[['/api/project-size?project=shop&environment=shop-stg-abc','{"disk":"database","sizeGiB":4}']]);
});

test('network-storage disks are recognised',()=>{
 const v=parseSize({...view,disks:[{id:'database',label:'database disk',sizeGiB:3,usedBytes:null,growable:true,node:null,freeGiB:null,networkStorage:true}]});
 assert.equal(v.disks[0].networkStorage,true);assert.equal(parseSize(view).disks[0].networkStorage,false);
});
