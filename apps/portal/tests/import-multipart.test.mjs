import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {uploadImportMultipart} from '../chart/app/import-multipart.mjs';

function storage() {
  const calls=[];
  const send=async(method,query,payload)=>{
    calls.push({method,query,size:payload.length});
    if(query.uploads==='')return {body:'<UploadId>upload&amp;id</UploadId>'};
    if(method==='PUT')return {etag:'"'+'a'.repeat(32)+'"'};
    if(method==='POST')return {body:'<CompleteMultipartUploadResult/>' .replace('/>','></CompleteMultipartUploadResult>')};
    return {};
  };
  return {calls,send};
}

test('SFTP archive streams bounded parts and commits only after SHA-256 matches',async()=>{
  const archive=Buffer.alloc(17*1024*1024,7);
  const sha256=createHash('sha256').update(archive).digest('hex');
  const {calls,send}=storage();
  assert.deepEqual(await uploadImportMultipart(send,Readable.from([archive]),archive.length,sha256),{sha256,size:archive.length});
  assert.deepEqual(calls.filter(c=>c.method==='PUT').map(c=>c.size),[16*1024*1024,1024*1024]);
  assert.equal(calls.at(-1).query.uploadId,'upload&id');
  assert.equal(calls.at(-1).method,'POST');
});

test('incorrect checksum aborts the multipart operation before object completion',async()=>{
  const {calls,send}=storage();
  await assert.rejects(uploadImportMultipart(send,Readable.from([Buffer.from('zip')]),3,'0'.repeat(64)),/checksum/);
  assert.deepEqual(calls.map(c=>c.method),['POST','DELETE']);
});
