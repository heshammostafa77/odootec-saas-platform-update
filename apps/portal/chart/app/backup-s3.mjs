import {uploadImportMultipart} from './import-multipart.mjs';
import {createHash,createHmac} from 'node:crypto';
import {request} from 'node:https';
import {Transform} from 'node:stream';
import {readFileSync} from 'node:fs';
const sha=value=>createHash('sha256').update(value).digest('hex');
const hmac=(key,value)=>createHmac('sha256',key).update(value).digest();
const encode=value=>encodeURIComponent(value).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
export function signedS3(settings,key='',query={},date=new Date(),method='GET',payloadHash=sha('')) {
  const url=new URL(settings.endpoint);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('Configure an HTTPS S3 endpoint without credentials or query parameters.');
  const path=(url.pathname.replace(/\/$/,'')+'/'+settings.bucket+'/'+key).split('/').map(encode).join('/');
  const search=Object.entries(query).map(([k,v])=>[encode(k),encode(String(v))]).sort(([a],[b])=>a<b?-1:a>b?1:0).map(pair=>pair.join('=')).join('&');
  const time=date.toISOString().replace(/[:-]|\.\d{3}/g,''),day=time.slice(0,8),region=settings.region||'us-east-1';
  const headers={host:url.host,'x-amz-content-sha256':payloadHash,'x-amz-date':time};
  const names=Object.keys(headers).sort(),scope=day+'/'+region+'/s3/aws4_request';
  const canonical=[method,path,search,names.map(n=>n+':'+headers[n]+'\n').join(''),names.join(';'),payloadHash].join('\n');
  const signing=hmac(hmac(hmac(hmac('AWS4'+settings.secretKey,day),region),'s3'),'aws4_request');
  headers.Authorization='AWS4-HMAC-SHA256 Credential='+settings.accessKey+'/'+scope+', SignedHeaders='+names.join(';')+', Signature='+createHmac('sha256',signing).update('AWS4-HMAC-SHA256\n'+time+'\n'+scope+'\n'+sha(canonical)).digest('hex');
  return {url:new URL(path+(search?'?'+search:''),url.origin),headers};
}
// A query-string signed URL (SigV4 presign) for one object and one method: the Odoo upgrade transfer Job
// (upgrade-transfer.mjs) gets only these, never storage keys. expiresSeconds is capped at S3's 7 days.
export function presignS3(settings,key,method='GET',expiresSeconds=900,date=new Date()) {
  const url=new URL(settings.endpoint);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('Configure an HTTPS S3 endpoint without credentials or query parameters.');
  if(!key||!settings.accessKey||!settings.secretKey)throw Error('Backup storage credentials are not configured.');
  const expires=Math.max(1,Math.min(604800,Math.floor(expiresSeconds)));
  const path=(url.pathname.replace(/\/$/,'')+'/'+settings.bucket+'/'+key).split('/').map(encode).join('/');
  const time=date.toISOString().replace(/[:-]|\.\d{3}/g,''),day=time.slice(0,8),region=settings.region||'us-east-1',scope=day+'/'+region+'/s3/aws4_request';
  const query={'X-Amz-Algorithm':'AWS4-HMAC-SHA256','X-Amz-Credential':settings.accessKey+'/'+scope,'X-Amz-Date':time,'X-Amz-Expires':String(expires),'X-Amz-SignedHeaders':'host'};
  const search=Object.entries(query).map(([k,v])=>[encode(k),encode(v)]).sort(([a],[b])=>a<b?-1:a>b?1:0).map(pair=>pair.join('=')).join('&');
  const canonical=[method,path,search,'host:'+url.host+'\n','host','UNSIGNED-PAYLOAD'].join('\n');
  const signing=hmac(hmac(hmac(hmac('AWS4'+settings.secretKey,day),region),'s3'),'aws4_request');
  const signature=createHmac('sha256',signing).update('AWS4-HMAC-SHA256\n'+time+'\n'+scope+'\n'+sha(canonical)).digest('hex');
  return url.origin+path+'?'+search+'&X-Amz-Signature='+signature;
}
// Object-stored build snapshots of one environment (docs/PORTAL-PROVIDERS.md, phase 5).
export const buildSnapshotPrefix=(backups,environment)=>[(backups?.prefix||'').replace(/^\/+|\/+$/g,''),'build-snapshots',environment].filter(Boolean).join('/')+'/';
export function backupStore(settings) {
  const auth={...settings,accessKey:process.env.BACKUP_ACCESS_KEY_ID,secretKey:process.env.BACKUP_ACCESS_SECRET_KEY};
  const ca=settings.caSecret?readFileSync('/backup-ca/ca.crt'):undefined;
  async function get(key='',query={}) {
    const signed=signedS3(auth,key,query);
    return new Promise((resolve,reject)=>{
      const req=request(signed.url,{headers:signed.headers,ca},resolve);
      req.setTimeout(30000,()=>req.destroy(Error('Backup storage request timed out')));req.on('error',reject);req.end();
    });
  }
  async function small(key,query={}) {
    const res=await get(key,query);let size=0;const chunks=[];
    for await(const chunk of res){size+=chunk.length;if(size>2*1024*1024){res.destroy();throw Error('Backup metadata exceeded the size limit');}chunks.push(chunk);}
    if(res.statusCode!==200)throw Object.assign(Error('Backup storage returned HTTP '+res.statusCode),{status:res.statusCode});
    return Buffer.concat(chunks).toString();
  }
  const xml=value=>value.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
  async function list(project) {
    const prefix=settings.prefix.replace(/\/$/,'')+'/'+project+'/';
    let token,keys=[];
    do {
      const body=await small('',{'list-type':2,prefix,'max-keys':1000,...(token?{'continuation-token':token}:{})});
      keys.push(...[...body.matchAll(/<Key>([\s\S]*?)<\/Key>/g)].map(m=>xml(m[1])).filter(k=>k.startsWith(prefix)&&k.endsWith('.json')));
      token=body.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/)?.[1];if(token)token=xml(token);
      if(keys.length>1000)throw Error('Backup catalog needs administrator maintenance');
    }while(token);
    const entries=[];
    // Bound requests and memory; retention normally keeps fewer than 25 records.
    for(const key of keys.sort().slice(-100)){
      const entry=JSON.parse(await small(key));
      if(entry.project===project&&/^[a-z0-9-]{1,63}$/.test(entry.id)&&entry.key===prefix+entry.id+'.zip')entries.push(entry);
    }
    return entries.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  }
  async function upload(key,source,length,maxBytes) {
    if(!Number.isSafeInteger(length)||length<=0||length>maxBytes)throw Error('Import file size is outside the configured limit');
    const signed=signedS3(auth,key,{},new Date(),'PUT','UNSIGNED-PAYLOAD');
    return new Promise((resolve,reject)=>{
      let bytes=0;const digest=createHash('sha256');
      const count=new Transform({transform(chunk,encoding,done){bytes+=chunk.length;if(bytes>length||bytes>maxBytes)return done(Error('Import upload exceeded its size limit'));digest.update(chunk);done(null,chunk);}});
      const req=request(signed.url,{method:'PUT',headers:{...signed.headers,'Content-Length':String(length),'Content-Type':'application/zip'},ca},async res=>{
        res.resume();if(res.statusCode!==200)return reject(Error('Import storage upload failed ('+res.statusCode+')'));
        if(bytes!==length)return reject(Error('Import upload was incomplete'));
        resolve({sha256:digest.digest('hex'),size:bytes});
      });
      const stop=error=>{req.destroy();count.destroy();source.unpipe(count);reject(error);};
      req.setTimeout(120000,()=>stop(Error('Import upload stalled')));req.on('error',reject);count.on('error',stop);source.on('aborted',()=>stop(Error('Import upload interrupted')));source.pipe(count).pipe(req);
    });
  }
  function uploadMultipart(key,source,length,checksum) {
    const send=async(method,query,payload)=>{
      const signed=signedS3(auth,key,query,new Date(),method,sha(payload));
      const res=await new Promise((resolve,reject)=>{
        const req=request(signed.url,{method,ca,headers:{...signed.headers,'Content-Length':payload.length,
          ...(method==='POST'&&{'Content-Type':query.uploads===''?'application/zip':'application/xml'})}},resolve);
        req.setTimeout(120000,()=>req.destroy(Error('Multipart storage request timed out')));
        req.on('error',reject);
        req.end(payload);
      });
      if(![200,204].includes(res.statusCode)){res.resume();throw Error('Multipart storage request failed');}
      let body='';
      for await(const chunk of res){body+=chunk;if(body.length>1024*1024){res.destroy();throw Error('Multipart response is too large');}}
      return {body,etag:res.headers.etag};
    };
    return uploadImportMultipart(send,source,length,checksum);
  }
  async function keys(prefix) {
    let token,found=[];
    do {
      const body=await small('',{'list-type':2,prefix,'max-keys':1000,...(token?{'continuation-token':token}:{})});
      found.push(...[...body.matchAll(/<Key>([\s\S]*?)<\/Key>/g)].map(m=>xml(m[1])).filter(k=>k.startsWith(prefix)));
      token=body.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/)?.[1];if(token)token=xml(token);
      if(found.length>10000)throw Error('Too many stored objects to clean up; administrator maintenance is required');
    }while(token);
    return found;
  }
  async function remove(key) {
    const signed=signedS3(auth,key,{},new Date(),'DELETE');
    await new Promise((resolve,reject)=>{const req=request(signed.url,{method:'DELETE',headers:signed.headers,ca},res=>{res.resume();[200,204,404].includes(res.statusCode)?resolve():reject(Error('Backup storage cleanup failed ('+res.statusCode+')'));});req.on('error',reject);req.end();});
  }
  return {list,keys,get,upload,uploadMultipart,remove,presign:(key,method,seconds)=>presignS3(auth,key,method,seconds),json:async key=>JSON.parse(await small(key))};
}
