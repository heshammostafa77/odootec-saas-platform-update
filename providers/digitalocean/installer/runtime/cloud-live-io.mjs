// Native service adapters. No connection, credential read or process at import.
import {request as httpsRequest} from 'node:https';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {resolve4} from 'node:dns/promises';
import {connect as tlsConnect} from 'node:tls';
import {Transform} from 'node:stream';
import {createRequire} from 'node:module';
import {signedS3} from '../vendor/hmlab/chart/app/backup-s3.mjs';
import {listAll} from './cloud-snapshot.mjs';
const require=createRequire(import.meta.url);
const socketClass=()=>{try{return require('/terminal/ws.cjs').WebSocket;}catch{return require('../terminal/ws.cjs').WebSocket;}};
const transports=new WeakSet(),services=new WeakSet();
const fail=message=>{throw Error(message);};
const safeJSON=value=>{try{return JSON.parse(value.toString());}catch{fail('Service returned invalid JSON; details suppressed');}};
const hash=b=>createHash('sha256').update(b).digest('hex');
export const isLiveKubernetes=o=>transports.has(o);
export const isLiveServices=o=>services.has(o);
const bounded=async(response,maximum)=>{let bytes=0;const parts=[];try{for await(const part of response){bytes+=part.length;if(bytes>maximum)fail('Service response exceeds its limit');parts.push(part);}return Buffer.concat(parts);}finally{response.destroy();}};
const https=(url,options={},body)=>new Promise((resolve,reject)=>{
 const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.hash)return reject(Error('HTTPS service origin required'));
 const req=httpsRequest(u,options,resolve);req.setTimeout(30000,()=>req.destroy(Error('Service deadline exceeded')));req.on('error',()=>reject(Error('TLS service connection failed')));req.end(body);
});
export function kubernetesTransport({server='https://kubernetes.default.svc',ca=()=>readFileSync('/var/run/secrets/kubernetes.io/serviceaccount/ca.crt'),token=()=>readFileSync('/var/run/secrets/kubernetes.io/serviceaccount/token','utf8').trim(),binding}){
 const origin=new URL(server);if(origin.protocol!=='https:'||origin.pathname!=='/'||origin.search||origin.hash||origin.username||origin.password||!binding?.clusterUID)fail('Explicit trusted Kubernetes target required');
 const transport={kind:'cloud-live',context:binding.context,clusterUID:binding.clusterUID,
  async request(path,body,method=body?'POST':'GET',options={}){
   if(!path.startsWith('/api/')&&!path.startsWith('/apis/'))fail('Kubernetes API path refused');
   if(path.includes('..')||/[\\\r\n]/.test(path)||new URL(path,origin).origin!==origin.origin||!['GET','POST','PATCH','DELETE'].includes(method))fail('Kubernetes request escaped its target');
   if(method!=='GET'){
    const proof=await transport.request('/api/v1/namespaces/kube-system');if(proof.status!==200||proof.data.metadata?.uid!==binding.clusterUID)fail('Kubernetes target identity changed');
    const namespace=/\/namespaces\/([^/]+)/.exec(path)?.[1];if(namespace!==binding.projectsNamespace)fail('Runtime writes must stay in the selected projects namespace');
    if(/\/(persistentvolumes|volumeattachments)(\/|\?)/.test(path))fail('Provider volume writes are forbidden');
   }
   const payload=body===undefined?undefined:Buffer.from(JSON.stringify(body));
   const response=await https(new URL(path,origin),{method,ca:ca(),headers:{Authorization:'Bearer '+token(),...(options.metadataOnly?{Accept:'application/json;as=PartialObjectMetadataList;g=meta.k8s.io;v=v1'}:{}),...(payload?{'Content-Type':method==='PATCH'?'application/merge-patch+json':'application/json'}:{})}},payload);
   const bytes=await bounded(response,Math.min(options.maxResponseBytes||16*1024*1024,16*1024*1024));
   return {status:response.statusCode,data:response.statusCode===404?null:options.plainText&&response.statusCode===200?bytes.toString():safeJSON(bytes)};
  },
  async openExec({namespace,pod,podUID,container,query}){
   if(namespace!==binding.projectsNamespace||!podUID||!['odoo','postgres'].includes(container))fail('Exec target escaped the selected environment');
   const current=await transport.request('/api/v1/namespaces/'+namespace+'/pods/'+encodeURIComponent(pod));
   if(current.status!==200||current.data.metadata?.uid!==podUID||current.data.metadata.deletionTimestamp||!current.data.spec.containers.some(c=>c.name===container))fail('Exec Pod was replaced');
   const params=new URLSearchParams(query);params.set('container',container);
   const WebSocket=socketClass();return new WebSocket('wss://'+origin.host+'/api/v1/namespaces/'+namespace+'/pods/'+encodeURIComponent(pod)+'/exec?'+params,['v5.channel.k8s.io','v4.channel.k8s.io'],{ca:ca(),headers:{Authorization:'Bearer '+token()},handshakeTimeout:10000,maxPayload:1024*1024});
  }};
 transports.add(transport);return transport;
}

export function versionedStore(settings,{accessKey,secretKey,ca}={}){
 if(!accessKey||!secretKey)fail('Selected backup credentials are missing');
 const endpoint=new URL(settings.endpoint);if(endpoint.protocol!=='https:'||endpoint.pathname!=='/'||endpoint.search||endpoint.hash||endpoint.username||endpoint.password)fail('Exact backup HTTPS origin required');
 if(settings.caSecret&&(!ca||hash(ca)!==settings.caSHA256))fail('Backup CA bytes differ from the selected trust digest');
 const auth={...settings,accessKey,secretKey};
 async function send(key='',query={},method='GET',payload){
  const signed=signedS3(auth,key,query,new Date(),method,payload===undefined?hash(''):hash(payload));
  if(signed.url.origin!==endpoint.origin)fail('Backup request escaped its origin');
  const response=await https(signed.url,{method,ca,headers:signed.headers},payload);
  if(response.statusCode>=300){response.destroy();fail('Backup service refused the request');}return response;
 }
 const version=x=>typeof x==='string'&&x.length>0&&x!=='null';
 const small=async(key='',query={})=>{const r=await send(key,query),v=r.headers['x-amz-version-id'];return {body:await bounded(r,2*1024*1024),versionId:v};};
 async function enabled(){const {body}=await small('',{versioning:''});if(!/<Status>Enabled<\/Status>/.test(body.toString()))fail('Backup bucket versioning must be enabled');}
 async function verified(key,ref){
  if(!version(ref.versionId)||!Number.isSafeInteger(ref.size)||ref.size<=0||!/^[a-f0-9]{64}$/.test(ref.sha256))fail('Verified object reference missing');
  const response=await send(key,{versionId:ref.versionId});let size=0;const digest=createHash('sha256');
  if(response.headers['x-amz-version-id']!==ref.versionId||Number(response.headers['content-length'])!==ref.size){response.destroy();fail('Backup object version/size differs');}
  try{for await(const chunk of response){size+=chunk.length;if(size>ref.size)fail('Backup stream exceeded its size');digest.update(chunk);}}finally{response.destroy();}
  if(size!==ref.size||digest.digest('hex')!==ref.sha256)fail('Backup readback checksum differs');return ref;
 }
 const xml=text=>text.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&');
 const store={kind:'cloud-live',endpoint:settings.endpoint,bucket:settings.bucket,enabled,
  async json(key){const r=await small(key);if(!version(r.versionId))fail('Backup metadata is not versioned');const pinned=await small(key,{versionId:r.versionId});if(pinned.versionId!==r.versionId||!pinned.body.equals(r.body))fail('Backup metadata readback differs');return safeJSON(pinned.body);},
  async list(project){
   if(!/^[a-z0-9-]{1,63}$/.test(project))fail('Invalid backup project');
   const prefix=settings.prefix+'/'+project+'/',keys=[],tokens=new Set();let token;
   do{const body=(await small('',{'list-type':2,prefix,'max-keys':200,...(token?{'continuation-token':token}:{})})).body.toString();if(/<!DOCTYPE|<!ENTITY/.test(body))fail('Unexpected backup inventory XML');
    keys.push(...[...body.matchAll(/<Key>([\s\S]*?)<\/Key>/g)].map(m=>xml(m[1])).filter(k=>k.startsWith(prefix)&&k.endsWith('.json')));
    if(keys.length>1000)fail('Backup inventory requires retention review');
    token=body.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/)?.[1];if(token){token=xml(token);if(tokens.has(token))fail('Backup inventory continuation repeated');tokens.add(token);}
    if(/<IsTruncated>true<\/IsTruncated>/.test(body)&&!token)fail('Backup inventory is incomplete');
   }while(token);
   const result=[];for(const key of keys){const entry=await store.json(key);if(entry.project!==project||entry.key!==prefix+entry.id+'.zip'||!/^[a-z0-9-]{1,63}$/.test(entry.id)||!version(entry.versionId))fail('Backup metadata escaped the selected project');result.push(entry);}return result;
  },
  get:(key,query={})=>{if(!version(query.versionId))fail('Object downloads must pin a version');return send(key,query);},
  async upload(key,source,length,maximum){
   if(!Number.isSafeInteger(length)||length<=0||length>maximum)fail('Import upload exceeds its bound');await enabled();
   const signed=signedS3(auth,key,{},new Date(),'PUT','UNSIGNED-PAYLOAD');let size=0;const digest=createHash('sha256');
   const result=await new Promise((resolve,reject)=>{
    const counter=new Transform({transform(chunk,_encoding,done){size+=chunk.length;if(size>length)return done(Error('Import upload exceeded its size'));digest.update(chunk);done(null,chunk);}});
    const req=httpsRequest(signed.url,{method:'PUT',ca,headers:{...signed.headers,'Content-Length':String(length),'Content-Type':'application/zip'}},response=>{
     response.resume();if(response.statusCode!==200||size!==length||!version(response.headers['x-amz-version-id']))return reject(Error('Import upload lacks exact version evidence'));
     resolve({versionId:response.headers['x-amz-version-id'],size,sha256:digest.digest('hex')});
    });
    const stop=()=>{req.destroy();counter.destroy();source.unpipe(counter);reject(Error('Import upload interrupted'));};
    req.setTimeout(120000,stop);req.on('error',stop);counter.on('error',stop);source.on('aborted',stop);source.on('error',stop);source.pipe(counter).pipe(req);
   });return verified(key,result);
  },remove:()=>fail('Object-version deletion requires separate review')};return store;
}

async function execJSON(transport,pod,sql){
 const q=new URLSearchParams({container:'postgres',stdout:'true',stderr:'true',stdin:'false',tty:'false'});
 for(const arg of ['psql','-X','--no-psqlrc','-U','postgres','-d','odoo','-Atc',sql])q.append('command',arg);
 const socket=await transport.openExec({namespace:pod.metadata.namespace,pod:pod.metadata.name,podUID:pod.metadata.uid,container:'postgres',query:q});
 return new Promise((resolve,reject)=>{let output='',errors='',status;
  const timer=setTimeout(()=>{socket.terminate();reject(Error('Database probe deadline exceeded'));},10000);timer.unref();
  socket.on('message',bytes=>{if(bytes[0]===1)output+=bytes.subarray(1);if(bytes[0]===2)errors+=bytes.subarray(1);if(bytes[0]===3){try{status=JSON.parse(bytes.subarray(1).toString());}catch{status={status:'Failure'};}}if(output.length+errors.length>8192){socket.terminate();}});
  socket.on('error',()=>{clearTimeout(timer);reject(Error('Database probe transport failed'));});
  socket.on('close',()=>{clearTimeout(timer);try{if(status?.status!=='Success'||errors)fail('Database probe failed');resolve(JSON.parse(output));}catch{reject(Error('Database probe returned invalid evidence'));}});
 });
}
export function liveServices({descriptor,transport,store,exec,holder}){
 if(!isLiveKubernetes(transport)||store.kind!=='cloud-live'||descriptor.runtime?.mode!=='pilot'||descriptor.runtime.clusterUID!==transport.clusterUID)fail('Explicit bound pilot runtime required');
 const config=descriptor.config,ns=config.provisioning.namespace,platform=config.platformNamespace,k=transport.request;
 const fetchImpl=async(input,options={})=>{
  let url=new URL(input);const github=['github.com','api.github.com','codeload.github.com','objects.githubusercontent.com'];
  const metrics=new URL(config.prometheusUrl),internal=url.protocol==='http:'&&(url.origin===metrics.origin||/^[a-z0-9-]+-odoo\./.test(url.hostname)&&url.hostname.endsWith('.'+ns+'.svc'));
  if(!internal&&(url.protocol!=='https:'||!github.includes(url.hostname))||url.username||url.password)fail('Portal HTTP request escaped selected origins');
  let headers={...(options.headers||{})};
  for(let i=0;i<5;i++){
   const response=await fetch(url,{...options,headers,redirect:'manual',signal:AbortSignal.timeout(30000)});
   if(![301,302,303,307,308].includes(response.status))return response;
   const next=new URL(response.headers.get('location'),url);await response.body?.cancel();
   if(next.protocol!=='https:'||!github.includes(next.hostname)||next.username||next.password)fail('Portal redirect escaped trusted GitHub origins');
   if(next.origin!==url.origin){delete headers.Authorization;delete headers.authorization;}url=next;
  }fail('Too many GitHub redirects');
 };
 const http={kind:'cloud-live',fetch:fetchImpl,async dns({host,clusterUID}){
  const gateway=await k('/apis/gateway.networking.k8s.io/v1/namespaces/'+platform+'/gateways/'+config.provisioning.gatewayName);if(gateway.status!==200)fail('Selected Gateway unavailable');
  const expected=gateway.data.status?.addresses?.filter(x=>x.type==='IPAddress'||!x.type).map(x=>x.value)||[],addresses=await resolve4(host);
  if(!addresses.length||addresses.some(x=>!expected.includes(x)))fail('DNS does not match the selected Gateway');
  await new Promise((resolve,reject)=>{const s=tlsConnect({host:addresses[0],port:443,servername:host,rejectUnauthorized:true},()=>{s.end();resolve();});s.setTimeout(10000,()=>s.destroy());s.on('error',()=>reject(Error('Gateway TLS verification failed')));s.on('close',()=>{if(!s.authorized)reject(Error('Gateway TLS verification failed'));});});
  return {host,clusterUID,matchesGateway:true,tlsCovered:true};
 }};
 async function pods(){return listAll(k,'/api/v1/namespaces/'+ns+'/pods');}
 const probe=async({databaseUID,podUID,address})=>{
  const selected=(await pods()).find(p=>p.metadata.uid===podUID&&p.status?.podIP===address&&p.metadata.ownerReferences?.some(r=>r.uid===databaseUID));if(!selected)fail('Database probe identity changed');
  const result=await execJSON(transport,selected,"SELECT row_to_json(t) FROM (SELECT inet_server_addr()::text AS address, pg_postmaster_start_time() AS started, pg_is_in_recovery() AS \"inRecovery\") t");
  const fresh=await k('/api/v1/namespaces/'+ns+'/pods/'+selected.metadata.name);if(fresh.data?.metadata.uid!==podUID||fresh.data?.status?.podIP!==address)fail('Database Pod changed during SQL probe');return {...result,address};
 };
 const metrics=async nodes=>{
  const workers=[];
  for(const node of nodes){const response=await k('/api/v1/nodes/'+node.name+'/proxy/stats/summary');const s=response.data;
   if(response.status!==200||s.node?.nodeName!==node.name||!s.node.memory?.availableBytes||!s.node.fs?.availableBytes)fail('Worker memory/disk telemetry unavailable');
   workers.push({nodeUID:node.uid,timestamp:Math.min(Date.parse(s.node.memory.time),Date.parse(s.node.fs.time))/1000,memoryAvailableBytes:s.node.memory.availableBytes,ephemeralAvailableBytes:s.node.fs.availableBytes});
  }
  const databases=[];const clusters=await listAll(k,'/apis/postgresql.cnpg.io/v1/namespaces/'+ns+'/clusters');
  const allPods=await pods();for(const db of clusters.filter(o=>o.metadata.labels?.['odoo-platform.io/installation']===config.installation)){const pod=allPods.find(p=>p.metadata.name===db.status?.currentPrimary&&p.metadata.ownerReferences?.some(r=>r.uid===db.metadata.uid));if(!pod)continue;
   const result=await execJSON(transport,pod,"SELECT row_to_json(t) FROM (SELECT pg_database_size('odoo')::bigint AS bytes) t");databases.push({databaseUID:db.metadata.uid,timestamp:Date.now()/1000,bytes:result.bytes});}
  return {workers,databases};
 };
 const value={descriptor,transport,http,store,exec,c:descriptor.runtime.coordinator,holder,metrics,probe};services.add(value);return value;
}
