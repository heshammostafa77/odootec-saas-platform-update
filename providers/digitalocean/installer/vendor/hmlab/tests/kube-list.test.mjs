import test from 'node:test';
import assert from 'node:assert/strict';
import {metadataList,removeMetadata} from '../chart/app/kube-list.mjs';
test('cleanup pages metadata only and retains opaque continuation tokens',async()=>{
 const calls=[];
 const k=async(path,body,method,options)=>{
  calls.push({path,body,method,options});const q=new URL(path,'http://kube').searchParams;
  return {status:200,data:q.has('continue')?{metadata:{},items:[{metadata:{name:'b',uid:'2'}}]}:{metadata:{continue:'opaque+/='},items:[{metadata:{name:'a',uid:'1'}}]}};
 };
 const result=await metadataList(k,'/configmaps?labelSelector=project%3Da');
 assert.equal(result.length,2);assert.equal(new URL(calls[1].path,'http://kube').searchParams.get('continue'),'opaque+/=');
 assert.ok(calls.every(c=>c.options.metadataOnly&&c.options.maxResponseBytes===2097152));
});
test('cleanup refuses full source payloads and never deletes after a listing failure',async()=>{
 const k=async()=>({status:200,data:{items:[{metadata:{name:'bundle'},binaryData:{archive:'large'}}]}});
 await assert.rejects(metadataList(k,'/configmaps'),/metadata-only/);
 await assert.rejects(removeMetadata(async()=>({status:410}),'/configmaps','project=a'),/Retry cleanup/);
});
test('cleanup deletion is bounded and uses exact UID preconditions',async()=>{
 let active=0,max=0;const removed=[];
 const k=async(path,body)=>{
  if(!body)return {status:200,data:{items:[1,2,3].map(i=>({metadata:{name:'item'+i,uid:'uid'+i}}))}};
  active++;max=Math.max(max,active);removed.push(body.preconditions.uid);await new Promise(r=>setImmediate(r));active--;return{status:200};
 };
 await removeMetadata(k,'/configmaps','project=a');assert.equal(max,1);assert.deepEqual(removed,['uid1','uid2','uid3']);
});

test('empty metadata collections may omit items and cleanup still completes',async()=>{
 const result=await metadataList(async()=>({status:200,data:{kind:'PartialObjectMetadataList',metadata:{resourceVersion:'1'}}}),'/jobs');assert.deepEqual(result,[]);
});
