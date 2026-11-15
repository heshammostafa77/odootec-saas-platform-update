import {createHash} from 'node:crypto';

const partBytes=16*1024*1024;
const xml=value=>value.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');

export async function uploadImportMultipart(send,source,length,expectedHash) {
  if(!Number.isSafeInteger(length)||length<=0||length>64*1024**3||!(/^[a-f0-9]{64}$/.test(expectedHash)))
    throw Error('Invalid multipart import size or checksum');
  let uploadId;
  try {
    const created=await send('POST',{uploads:''},Buffer.alloc(0));
    uploadId=xml(/<UploadId>([^<]+)<\/UploadId>/.exec(created.body)?.[1]||'');
    if(!uploadId||uploadId.length>1024)throw Error('Storage did not create a multipart upload');
    const digest=createHash('sha256'),parts=[];
    const buffer=Buffer.allocUnsafe(partBytes);
    let size=0,used=0;
    async function flush() {
      const number=parts.length+1;
      const {etag}=await send('PUT',{partNumber:number,uploadId},buffer.subarray(0,used));
      if(!/^"[a-fA-F0-9]{32}"$/.test(etag||''))throw Error('Storage did not confirm the uploaded part');
      parts.push('<Part><PartNumber>'+number+'</PartNumber><ETag>'+etag+'</ETag></Part>');
      used=0;
    }
    for await(const chunk of source) {
      size+=chunk.length;
      if(size>length)throw Error('Uploaded ZIP exceeded the reserved size');
      digest.update(chunk);
      let offset=0;
      while(offset<chunk.length){
        const bytes=Math.min(chunk.length-offset,partBytes-used);
        chunk.copy(buffer,used,offset,offset+bytes);
        used+=bytes;offset+=bytes;
        if(used===partBytes)await flush();
      }
    }
    if(size!==length||digest.digest('hex')!==expectedHash)throw Error('Uploaded ZIP size or checksum differs');
    if(used)await flush();
    const result=await send('POST',{uploadId},Buffer.from('<CompleteMultipartUpload>'+parts.join('')+'</CompleteMultipartUpload>'));
    if(!/<CompleteMultipartUploadResult(?:\s|>)/.test(result.body)||/<Error(?:\s|>)/.test(result.body))
      throw Error('Storage did not confirm completion');
    return {size,sha256:expectedHash};
  } catch(error) {
    source.destroy();
    if(uploadId)await send('DELETE',{uploadId},Buffer.alloc(0)).catch(()=>{});
    throw error;
  }
}
