import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {request} from 'node:https';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import ssh2 from 'ssh2';
import {gateway} from '../server.mjs';

const {Client,utils}=ssh2;
// ssh2 1.17.0 drops a leading zero byte from about 1 in 256 generated ed25519 keys,
// producing a 31-byte public key that parseKey (and the gateway) rightly reject.
const keyPair=()=>{
  for(;;){
    const pair=utils.generateKeyPairSync('ed25519');
    if(![pair.public,pair.private].some(key=>utils.parseKey(key) instanceof Error))return pair;
  }
};
const call=(sftp,method,...args)=>new Promise((resolve,reject)=>sftp[method](...args,(e,value)=>e?reject(e):resolve(value)));

test('SFTP key isolation, append-only resume, sealing and revocation over the real protocol',{timeout:25000},async()=>{
  const root=mkdtempSync(join(tmpdir(),'hmlab-sftp-test-'));
  const key=join(root,'tls.key'),cert=join(root,'tls.crt');
  execFileSync(process.env.SFTP_TEST_OPENSSL||'openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,
    '-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-days','1'],{stdio:'ignore'});
  const tls={key:readFileSync(key),cert:readFileSync(cert)};
  const host=keyPair(),user=keyPair(),wrong=keyPair();
  let now=Date.now();
  const token='x'.repeat(43);
  const service=gateway({root:join(root,'spool'),hostKey:host.private,tls,token,capacityBytes:1024,requireClientIPs:true,now:()=>now});
  const clients=[];
  try {
    service.ssh.listen(0,'127.0.0.1');service.api.listen(0,'127.0.0.1');
    await Promise.all([once(service.ssh,'listening'),once(service.api,'listening')]);
    const id='import-sftp-test';
    async function api(method,path='',body,authorized=true){
      const payload=body&&JSON.stringify(body);
      return new Promise((resolve,reject)=>{
        const req=request({host:'127.0.0.1',port:service.api.address().port,ca:tls.cert,path:'/sessions/'+id+path,method,
          headers:{...(authorized&&{Authorization:'Bearer '+token}),...(payload&&{'Content-Length':Buffer.byteLength(payload)})}},res=>{
          const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(chunks).toString()}));
        });
        req.on('error',reject);req.end(payload);
      });
    }
    const connect=async privateKey=>{
      const client=new Client();clients.push(client);client.on('error',()=>{});
      const ready=once(client,'ready');
      client.connect({host:'127.0.0.1',port:service.ssh.address().port,username:id,privateKey,readyTimeout:3000,
        hostVerifier:blob=>blob.equals(utils.parseKey(host.public).getPublicSSH())});
      await ready;return client;
    };
    async function close(client){const closed=once(client,'close');client.end();await closed;}

    const lease={publicKey:user.public,size:9,expiresAt:now+10000,resumeUntil:now+60000};
    assert.equal((await api('PUT','',lease,false)).status,403);
    assert.equal((await api('PUT','',lease)).status,422);
    assert.equal((await api('PUT','',{...lease,clientIPs:['192.0.2.15']})).status,200);
    await assert.rejects(connect(user.private));
    assert.equal((await api('PUT','',{...lease,clientIPs:['127.0.0.1']})).status,409);
    assert.equal((await api('DELETE')).status,200);
    lease.clientIPs=['127.0.0.1'];
    assert.equal((await api('PUT','',lease)).status,200);
    await assert.rejects(connect(wrong.private));
    const shell=await connect(user.private);
    await assert.rejects(new Promise((resolve,reject)=>shell.exec('echo disallowed',(error,channel)=>error?reject(error):resolve(channel))));
    await close(shell);
    const finishing=await connect(user.private);
    const channel=await call(finishing,'subsys','sftp');
    const ended=once(channel,'close',{signal:AbortSignal.timeout(3000)});
    channel.resume();
    channel.eof();
    await ended;
    await close(finishing);
    const first=await connect(user.private);
    const a=await call(first,'sftp');
    await assert.rejects(call(a,'open','/another.zip','w'));
    const handle=await call(a,'open','/backup.zip','w');
    const start=Buffer.from('first');
    await assert.rejects(call(a,'write',handle,start,0,start.length,1));
    await call(a,'write',handle,start,0,start.length,0);
    await close(first);
    assert.equal((await api('POST','/seal')).status,409);
    assert.equal((await api('GET','/file')).status,409);
    now=lease.expiresAt+1;
    await assert.rejects(connect(user.private));
    assert.equal((await api('PUT','',{...lease,expiresAt:now+20000})).status,200);
    const second=await connect(user.private),b=await call(second,'sftp');
    assert.equal((await call(b,'stat','/backup.zip')).size,5);
    await assert.rejects(call(b,'open','/backup.zip','w'));
    await assert.rejects(call(b,'open','/backup.zip','r'));
    const resumed=await call(b,'open','/backup.zip','a');
    const end=Buffer.from('last!');
    await assert.rejects(call(b,'write',resumed,end,0,5,5));
    await call(b,'write',resumed,end,0,4,5);
    await call(b,'close',resumed);
    await close(second);
    assert.equal((await api('POST','/seal')).status,200);
    await assert.rejects(connect(user.private));
    assert.deepEqual(await api('GET','/file'),{status:200,body:'firstlast'});
    assert.equal((await api('DELETE')).status,200);
    const revoked=await api('GET','/file');
    assert.ok([404,409].includes(revoked.status));
    if(revoked.status===409)await new Promise(resolve=>setTimeout(resolve,1200));
    assert.equal((await api('GET','/file')).status,404);
  } finally {
    for(const client of clients)client.destroy();
    service.close();
    rmSync(root,{recursive:true,force:true});
  }
});

// Security audit run 7: silent sockets cannot hold the client slots, and a damaged lease cannot crash the sweep.
test('silent connections are destroyed at the login deadline and capped per address',{timeout:15000},async()=>{
  const {connect:tcp}=await import('node:net');
  const {mkdirSync,writeFileSync,existsSync}=await import('node:fs');
  const root=mkdtempSync(join(tmpdir(),'hmlab-sftp-limits-'));
  const host=keyPair();
  const spool=join(root,'spool');
  const service=gateway({root:spool,hostKey:host.private,tls:{},token:'x'.repeat(43),capacityBytes:1024,loginMs:400});
  const sockets=[];
  try {
    service.ssh.listen(0,'127.0.0.1');
    await once(service.ssh,'listening');
    const open=()=>new Promise(resolve=>{
      const socket=tcp(service.ssh.address().port,'127.0.0.1');sockets.push(socket);
      // Read and discard the server banner, so the end of the stream (and 'close') is delivered.
      socket.on('error',()=>{});socket.resume();
      socket.once('connect',()=>resolve(socket));
    });
    const closed=socket=>new Promise(resolve=>{if(socket.destroyed)return resolve();socket.once('close',resolve);});
    // Four silent logins from one address are held; the fifth is refused at once.
    const held=[];for(let i=0;i<4;i++)held.push(await open());
    const fifth=await open();
    await Promise.race([closed(fifth),new Promise((_,reject)=>setTimeout(()=>reject(Error('fifth socket was not refused')),2000))]);
    // The login deadline destroys the silent sockets even though the peer never closes its side.
    await Promise.race([Promise.all(held.map(closed)),new Promise((_,reject)=>setTimeout(()=>reject(Error('silent sockets kept their slots')),3000))]);
    // Their slots are free again.
    const again=await open();
    assert.equal(again.destroyed,false);
    // A damaged lease and an orphan upload folder are swept without crashing the process.
    mkdirSync(join(spool,'import-damaged'));writeFileSync(join(spool,'import-damaged','lease.json'),'{not json');
    writeFileSync(join(spool,'import-damaged','backup.zip'),'x');
    mkdirSync(join(spool,'import-orphan'));writeFileSync(join(spool,'import-orphan','backup.zip'),'x');
    await new Promise(resolve=>setTimeout(resolve,1500));
    assert.equal(existsSync(join(spool,'import-damaged')),false);
    assert.equal(existsSync(join(spool,'import-orphan')),false);
  } finally {
    for(const socket of sockets)socket.destroy();
    service.close();
    rmSync(root,{recursive:true,force:true});
  }
});
