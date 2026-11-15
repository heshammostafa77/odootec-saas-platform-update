import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {Readable} from 'node:stream';
import {createRequire} from 'node:module';
import {liveIOModule as M} from './helpers/lifecycle-fixture.mjs';
const {WebSocketServer}=createRequire(import.meta.url)('../vendor/hmlab/chart/terminal/ws.cjs');
const sha=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'live-adapter-local-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(dir,'key'),'-out',join(dir,'cert'),'-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
 const ca=readFileSync(join(dir,'cert')),objects=new Map(),requests=[];let serial=0,wrongVersion=false,cluster='cluster-uid';
 const pod={metadata:{name:'pilot-db-1',namespace:'projects',uid:'pod-uid',ownerReferences:[{uid:'database-uid'}]},spec:{containers:[{name:'postgres'}]},status:{podIP:'10.1.0.5'}};
 const send=(res,status,value,headers={})=>{const bytes=Buffer.isBuffer(value)?value:Buffer.from(typeof value==='string'?value:JSON.stringify(value));res.writeHead(status,{'Content-Length':bytes.length,...headers});res.end(bytes);};
 const server=createServer({key:readFileSync(join(dir,'key')),cert:ca},async(req,res)=>{
  const u=new URL(req.url,'https://127.0.0.1');requests.push({method:req.method,path:u.pathname,query:u.searchParams.toString()});
  if(u.pathname==='/api/v1/namespaces/kube-system')return send(res,200,{metadata:{uid:cluster}});
  if(u.pathname==='/api/v1/namespaces/projects/pods/pilot-db-1')return send(res,200,pod);
  if(u.pathname==='/api/v1/namespaces/projects/pods')return send(res,200,{metadata:{resourceVersion:'1'},items:[pod]});
  if(u.pathname.endsWith('/proxy/stats/summary'))return send(res,200,{node:{nodeName:'worker0',memory:{availableBytes:1024**3,time:new Date().toISOString()},fs:{availableBytes:1024**3,time:new Date().toISOString()}}});
  if(u.pathname==='/apis/postgresql.cnpg.io/v1/namespaces/projects/clusters')return send(res,200,{metadata:{resourceVersion:'1'},items:[{metadata:{name:'pilot-db',uid:'database-uid',labels:{'odoo-platform.io/installation':'pilot'}},status:{currentPrimary:'pilot-db-1'}}]});
  if(u.pathname.startsWith('/api/'))return send(res,req.method==='POST'?201:200,{kind:'ConfigMap',metadata:{uid:'created'},data:{ok:'yes'}});
  if(u.pathname==='/private-backups/'&&u.searchParams.has('versioning'))return send(res,200,'<VersioningConfiguration><Status>Enabled</Status></VersioningConfiguration>');
  const key=decodeURIComponent(u.pathname.slice('/private-backups/'.length));
  if(req.method==='PUT'){
   const parts=[];for await(const part of req)parts.push(part);const version='v'+(++serial),body=Buffer.concat(parts);const list=objects.get(key)||[];list.push({version,body});objects.set(key,list);return send(res,200,'',{'x-amz-version-id':version});
  }
  if(u.searchParams.get('list-type')==='2')return send(res,200,'<ListBucketResult><IsTruncated>false</IsTruncated>'+[...objects.keys()].filter(k=>k.startsWith(u.searchParams.get('prefix'))).map(k=>'<Contents><Key>'+k+'</Key></Contents>').join('')+'</ListBucketResult>');
  const list=objects.get(key),entry=u.searchParams.has('versionId')?list?.find(x=>x.version===u.searchParams.get('versionId')):list?.at(-1);
  if(!entry)return send(res,404,'missing');return send(res,200,entry.body,{'x-amz-version-id':wrongVersion?'changed':entry.version});
 });
 const wss=new WebSocketServer({noServer:true});server.on('upgrade',(req,socket,head)=>wss.handleUpgrade(req,socket,head,ws=>{
  const q=new URL(req.url,'https://local').searchParams,result=q.getAll('command').at(-1).includes('pg_database_size')?{bytes:1234}:{address:null,started:'2026-11-10T00:00:00Z',inRecovery:false};
  ws.send(Buffer.concat([Buffer.from([1]),Buffer.from(JSON.stringify(result))]));ws.send(Buffer.concat([Buffer.from([3]),Buffer.from('{"status":"Success"}')]));ws.close();
 }));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{for(const client of wss.clients)client.terminate();wss.close();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});});
 const endpoint='https://127.0.0.1:'+server.address().port;
 const transport=M.kubernetesTransport({server:endpoint,ca:()=>ca,token:()=> 'synthetic-loopback-token',binding:{clusterUID:cluster,context:'do-local-test',projectsNamespace:'projects'}});
 const settings={endpoint,bucket:'private-backups',prefix:'pilot/projects',region:'region-one'};
 const store=M.versionedStore(settings,{accessKey:'synthetic-access',secretKey:'synthetic-secret',ca});
 return {transport,store,settings,requests,objects,ca,endpoint,setWrongVersion:v=>wrongVersion=v,setCluster:v=>cluster=v};
}
test('native HTTPS Kubernetes adapter enforces target identity, namespace and methods before writes',async t=>{
 const f=await fixture(t);assert.equal(M.isLiveKubernetes(f.transport),true);assert.equal(M.isLiveKubernetes({kind:'cloud-live'}),false);
 const r=await f.transport.request('/api/v1/namespaces/projects/configmaps',{kind:'ConfigMap'},'POST');assert.equal(r.status,201);
 await assert.rejects(f.transport.request('/api/v1/namespaces/foreign/configmaps',{},'POST'),/selected projects/);
 await assert.rejects(f.transport.request('https://foreign.invalid/api'),/path refused/);
 await assert.rejects(f.transport.request('/api/v1/persistentvolumes/x',{},'DELETE'),/selected projects/);
 f.setCluster('replaced');const before=f.requests.filter(x=>x.method==='POST').length;await assert.rejects(f.transport.request('/api/v1/namespaces/projects/configmaps',{},'POST'),/identity/);assert.equal(f.requests.filter(x=>x.method==='POST').length,before);
});
test('native versioned S3 upload reads back exact bytes and never deletes versions',async t=>{
 const f=await fixture(t),bytes=Buffer.from('synthetic archive with session and attachment bytes'),key='pilot/projects/pilot-test/source.zip';
 const ref=await f.store.upload(key,Readable.from([bytes]),bytes.length,1000);assert.equal(ref.sha256,sha(bytes));assert.ok(ref.versionId);
 const stream=await f.store.get(key,{versionId:ref.versionId});const parts=[];for await(const p of stream)parts.push(p);assert.deepEqual(Buffer.concat(parts),bytes);
 assert.throws(()=>f.store.get(key),/pin a version/);assert.throws(()=>f.store.remove(key),/separate review/);
 f.setWrongVersion(true);await assert.rejects(f.store.upload(key+'-again',Readable.from([bytes]),bytes.length,1000),/version\/size/);
});
test('native backup inventory pins and re-reads metadata, and wrong CA trust fails locally',async t=>{
 const f=await fixture(t),entry={project:'pilot-test',id:'backup-test',key:'pilot/projects/pilot-test/backup-test.zip',versionId:'archive-v1',size:4,sha256:'a'.repeat(64)};
 f.objects.set('pilot/projects/pilot-test/backup-test.json',[{version:'meta-v1',body:Buffer.from(JSON.stringify(entry))}]);
 const rows=await f.store.list('pilot-test');assert.equal(rows[0].versionId,'archive-v1');assert.ok(f.requests.some(x=>x.query.includes('versionId=meta-v1')));
 assert.throws(()=>M.versionedStore({...f.settings,caSecret:'selected-ca',caSHA256:'0'.repeat(64)},{accessKey:'synthetic',secretKey:'synthetic',ca:f.ca}),/trust digest/);
});
test('native service probes use UID-checked WebSocket exec and fresh node telemetry',async t=>{
 const f=await fixture(t),config={installation:'pilot',platformNamespace:'platform',prometheusUrl:'http://metrics.platform.svc:9090',provisioning:{namespace:'projects'}};
 const services=M.liveServices({descriptor:{config,runtime:{mode:'pilot',clusterUID:'cluster-uid',coordinator:{}}},transport:f.transport,store:f.store,exec:{kind:'cloud-live'},holder:{}});
 assert.equal(M.isLiveServices(services),true);await assert.rejects(services.http.fetch('https://foreign.invalid/'),/origins/);
 const proof=await services.probe({databaseUID:'database-uid',podUID:'pod-uid',address:'10.1.0.5'});assert.equal(proof.inRecovery,false);assert.equal(proof.address,'10.1.0.5');
 const sample=await services.metrics([{name:'worker0',uid:'node-uid'}]);assert.equal(sample.workers[0].nodeUID,'node-uid');assert.equal(sample.databases[0].bytes,1234);
 await assert.rejects(f.transport.openExec({namespace:'projects',pod:'pilot-db-1',podUID:'changed',container:'postgres',query:new URLSearchParams()}),/replaced/);
});
