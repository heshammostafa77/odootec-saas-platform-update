import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';
import {createReadStream, existsSync, mkdirSync, openSync, closeSync, fstatSync, fsyncSync, readFileSync,
  readdirSync, renameSync, rmSync, rmdirSync, statSync, statfsSync, writeFileSync, writeSync} from 'node:fs';
import {createServer} from 'node:https';
import {createServer as createTcpServer, isIPv4} from 'node:net';
import {join, resolve} from 'node:path';
import ssh2 from 'ssh2';

const {Server, utils}=ssh2;
const {STATUS_CODE:status, OPEN_MODE:mode}=utils.sftp;
const validId=id=>/^import-[a-z0-9-]{1,55}$/.test(id);
const fixedFile='/backup.zip';
// Connection limits (security audit run 7): a socket that has not authenticated within the login deadline is
// destroyed, not half-closed, so a silent peer cannot keep a slot; one address may hold only a few logins at once.
const MAX_CLIENTS=32, MAX_LOGINS_PER_ADDRESS=4, LOGIN_MS=10000, CLOSE_GRACE_MS=5000;
const fingerprint=key=>'SHA256:'+createHash('sha256').update(key.getPublicSSH()).digest('base64').replace(/=+$/,'');

async function jsonBody(req) {
  let content='';
  for await(const chunk of req) {
    content+=chunk;
    if(Buffer.byteLength(content)>4096)throw Error('Request is too large');
  }
  return JSON.parse(content);
}

export function gateway({root,hostKey,tls,token,capacityBytes,requireClientIPs=false,now=Date.now,loginMs=LOGIN_MS}) {
  if(!/^[A-Za-z0-9_-]{43,128}$/.test(token||'') || !Number.isSafeInteger(capacityBytes) || capacityBytes<=0)
    throw Error('Set a random gateway token and a positive staging capacity');
  root=resolve(root);
  mkdirSync(root,{recursive:true,mode:0o700});
  const parsedHost=utils.parseKey(hostKey);
  if(parsedHost instanceof Error || parsedHost.type!=='ssh-ed25519' || !parsedHost.isPrivateKey())throw Error('An Ed25519 host private key is required');
  const hostFingerprint=fingerprint(parsedHost);
  const connections=new Map();
  const clients=new Set();
  const readers=new Set();
  const metadata=id=>join(root,id,'lease.json');
  const file=id=>join(root,id,'backup.zip');
  // A lease that cannot be read (for example damaged on disk) counts as no lease: refused and swept, never a crash.
  const get=id=>{try{return existsSync(metadata(id))?JSON.parse(readFileSync(metadata(id),'utf8')):null;}catch{return null;}};
  const bytes=id=>existsSync(file(id))?statSync(file(id)).size:0;
  function save(lease) {
    mkdirSync(join(root,lease.id),{mode:0o700,recursive:true});
    const temporary=metadata(lease.id)+'.tmp';
    writeFileSync(temporary,JSON.stringify(lease),{mode:0o600,flush:true});
    renameSync(temporary,metadata(lease.id));
  }
  function disconnect(id) { connections.get(id)?.disconnect(); }
  function remove(id) {
    disconnect(id);
    if(connections.has(id)||readers.has(id))return false;
    for(const name of ['backup.zip','lease.json','lease.json.tmp'])rmSync(join(root,id,name),{force:true});
    if(existsSync(join(root,id)))rmdirSync(join(root,id));
    return true;
  }
  function leases() { return readdirSync(root).filter(validId).map(get).filter(Boolean); }
  // Upload folders without a readable lease (an interrupted remove, a damaged lease.json) are removed too.
  const orphans=()=>readdirSync(root).filter(id=>validId(id)&&!get(id));
  const sweep=setInterval(()=>{
    try {
      for(const lease of leases()) {
        try {
          if(lease.cancelled||lease.resumeUntil<=now())remove(lease.id);
          else if(lease.expiresAt<=now())disconnect(lease.id);
        } catch {}
      }
      for(const id of orphans()) { try{remove(id);}catch{} }
    } catch {}
  },1000);
  sweep.unref();

  // Raw TCP sockets by peer address and port, so the SSH layer can mark its socket authenticated or destroy it.
  const sockets=new Map(), logins=new Map();
  const ssh=new Server({hostKeys:[hostKey],ident:'HMLAB-SFTP'},(client,{ip,port})=>{
    const sourceIP=ip?.replace(/^::ffff:/i,'');
    const entry=sockets.get(ip+'|'+port);
    if(!entry){client.end();return;}
    clients.add(client);
    let id,fd,handle,allowed=false,sftpOpen=false;
    const timer=setTimeout(()=>client.end(),10000);
    const closeFile=()=>{if(fd!==undefined){try{fsyncSync(fd);}finally{closeSync(fd);fd=undefined;handle=undefined;}}};
    // end() is only a half-close in ssh2; destroy the socket if the peer does not close it promptly.
    // Once per connection: the sweep calls this every second while an expired lease's client is still connected.
    let closing=false;
    const disconnect=()=>{allowed=false;try{closeFile();}catch{}if(closing)return;closing=true;client.end();setTimeout(()=>entry.socket.destroy(),CLOSE_GRACE_MS).unref();};
    client.on('error',()=>{});
    client.on('close',()=>{
      clearTimeout(timer);
      clients.delete(client);
      try{closeFile();}catch{}
      if(connections.get(id)?.client===client)connections.delete(id);
    });
    client.on('authentication',ctx=>{
      if(ctx.method!=='publickey'||!validId(ctx.username))return ctx.reject(['publickey']);
      const lease=get(ctx.username);
      if(!lease || lease.sealed || lease.expiresAt<=now() || connections.has(ctx.username))return ctx.reject(['publickey']);
      if((requireClientIPs||lease.clientIPs) && !lease.clientIPs?.includes(sourceIP))
        return ctx.reject(['publickey']);
      const key=utils.parseKey(lease.publicKey);
      if(key instanceof Error || key.type!==ctx.key.algo || !key.getPublicSSH().equals(ctx.key.data))return ctx.reject(['publickey']);
      if(!ctx.signature)return ctx.accept();
      if(key.verify(ctx.blob,ctx.signature,ctx.hashAlgo)!==true)return ctx.reject(['publickey']);
      id=lease.id;
      allowed=true;
      connections.set(id,{client,disconnect});
      clearTimeout(timer);
      entry.authenticated();
      ctx.accept();
    });
    client.on('tcpip',(accept,reject)=>reject());
    client.on('request',(accept,reject)=>reject?.());
    client.on('session',(accept,reject)=>{
      if(!allowed || sftpOpen)return reject();
      sftpOpen=true;
      const session=accept();
      for(const kind of ['pty','env','shell','exec','x11','auth-agent','subsystem'])session.on(kind,(accept,reject)=>reject?.());
      session.on('sftp',acceptSftp=>{
        const sftp=acceptSftp();
        session.once('end',()=>{
          // OpenSSH sends EOF and waits for the server to close the SFTP channel.
          try{closeFile();}catch{return client.end();}
          sftp.end();
        });
        const check=(rid,fn)=>{
          const lease=get(id);
          if(!allowed || !lease || lease.sealed || lease.expiresAt<=now())return sftp.status(rid,status.PERMISSION_DENIED);
          try{fn(lease);}catch{sftp.status(rid,status.FAILURE);}
        };
        const attrs=path=>({mode:path==='/'?0o40700:0o100600,size:path==='/'?0:bytes(id)});
        const matches=value=>handle&&Buffer.isBuffer(value)&&handle.equals(value);
        sftp.on('REALPATH',(rid,path)=>check(rid,()=>{
          const absolute=path==='.'||path==='/'?'/':path==='backup.zip'||path===fixedFile?fixedFile:null;
          if(!absolute)return sftp.status(rid,status.NO_SUCH_FILE);
          sftp.name(rid,[{filename:absolute,longname:absolute,attrs:attrs(absolute)}]);
        }));
        for(const type of ['STAT','LSTAT'])sftp.on(type,(rid,path)=>check(rid,()=>{
          if(path==='/'||path==='.')return sftp.attrs(rid,attrs('/'));
          if(path===fixedFile&&existsSync(file(id)))return sftp.attrs(rid,attrs(path));
          sftp.status(rid,status.NO_SUCH_FILE);
        }));
        sftp.on('OPEN',(rid,path,flags)=>check(rid,()=>{
          if(path!==fixedFile || fd!==undefined || !(flags&mode.WRITE) || flags&mode.READ ||
              ((flags&mode.TRUNC) && bytes(id)>0))return sftp.status(rid,status.PERMISSION_DENIED);
          fd=openSync(file(id),'a',0o600);
          handle=randomBytes(16);
          sftp.handle(rid,handle);
        }));
        sftp.on('FSTAT',(rid,key)=>check(rid,()=>matches(key)?sftp.attrs(rid,attrs(fixedFile)):sftp.status(rid,status.FAILURE)));
        sftp.on('WRITE',(rid,key,offset,data)=>check(rid,lease=>{
          if(!matches(key)||!Number.isSafeInteger(offset)||offset!==fstatSync(fd).size||offset+data.length>lease.size)
            return sftp.status(rid,status.PERMISSION_DENIED);
          let written=0;
          while(written<data.length)written+=writeSync(fd,data,written,data.length-written);
          sftp.status(rid,status.OK);
        }));
        sftp.on('CLOSE',(rid,key)=>check(rid,()=>{
          if(!matches(key))return sftp.status(rid,status.FAILURE);
          closeFile();
          sftp.status(rid,status.OK);
        }));
        // The protocol supports only one upload path and append-at-end writes.
        for(const command of ['READ','OPENDIR','READDIR','REMOVE','MKDIR','RMDIR','RENAME','SETSTAT','FSETSTAT','READLINK','SYMLINK','EXTENDED'])
          sftp.on(command,rid=>sftp.status(rid,status.PERMISSION_DENIED));
      });
    });
  });

  const listener=createTcpServer(socket=>{
    const address=(socket.remoteAddress||'').replace(/^::ffff:/i,'');
    if(sockets.size>=MAX_CLIENTS||(logins.get(address)||0)>=MAX_LOGINS_PER_ADDRESS){socket.destroy();return;}
    const key=socket.remoteAddress+'|'+socket.remotePort;
    let waiting=true;
    const settle=()=>{
      if(!waiting)return;
      waiting=false;
      const left=(logins.get(address)||1)-1;
      if(left)logins.set(address,left);else logins.delete(address);
    };
    const deadline=setTimeout(()=>socket.destroy(),loginMs);
    sockets.set(key,{socket,authenticated(){settle();clearTimeout(deadline);}});
    logins.set(address,(logins.get(address)||0)+1);
    socket.on('error',()=>{});
    socket.once('close',()=>{settle();clearTimeout(deadline);sockets.delete(key);});
    ssh.injectSocket(socket);
  });

  function reply(res,code,data) {res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(data));}
  const api=createServer(tls,async(req,res)=>{
    if(req.method==='GET'&&req.url==='/healthz')return reply(res,200,{ready:true});
    const supplied=Buffer.from(req.headers.authorization||''),expected=Buffer.from('Bearer '+token);
    if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))return reply(res,403,{error:'Access denied.'});
    const route=/^\/sessions\/(import-[a-z0-9-]{1,55})(\/seal|\/file)?$/.exec(req.url||'');
    if(!route)return reply(res,404,{error:'Unknown upload.'});
    const [,id,action]=route;
    try {
      if(req.method==='PUT'&&!action) {
        const input=await jsonBody(req);
        const key=typeof input.publicKey==='string'&&utils.parseKey(input.publicKey);
        if(!key||key instanceof Error||key.isPrivateKey()||key.type!=='ssh-ed25519'||
          !Number.isSafeInteger(input.size)||input.size<=0||input.size>capacityBytes||
          !Number.isSafeInteger(input.expiresAt)||!Number.isSafeInteger(input.resumeUntil)||
          input.expiresAt<=now()||input.expiresAt>now()+14400000||input.resumeUntil<input.expiresAt||input.resumeUntil>now()+86460000)
          return reply(res,422,{error:'Invalid upload lease.'});
        const {clientIPs}=input;
        if((requireClientIPs||clientIPs!==undefined) && (!Array.isArray(clientIPs) || !clientIPs.length ||
            clientIPs.length>16 || clientIPs.some(ip=>typeof ip!=='string'||!isIPv4(ip)||ip==='0.0.0.0')))
          return reply(res,422,{error:'Set approved IPv4 addresses for this upload.'});
        const old=get(id);
        if(old && (old.sealed||old.publicKey!==input.publicKey||old.size!==input.size||JSON.stringify(old.clientIPs)!==JSON.stringify(clientIPs)||old.resumeUntil!==input.resumeUntil||old.resumeUntil<=now()))
          return reply(res,409,{error:'Upload lease cannot be changed.'});
        if(!old) {
          const existing=leases(), disk=statfsSync(root);
          if(existing.length>=16||existing.reduce((sum,s)=>sum+s.size,0)+input.size>capacityBytes||
            existing.reduce((sum,s)=>sum+Math.max(0,s.size-bytes(s.id)),0)+input.size+64*1024*1024>disk.bavail*disk.bsize)
            return reply(res,409,{error:'SFTP staging has insufficient capacity.'});
        }
        save({id,publicKey:input.publicKey,clientIPs,size:input.size,expiresAt:input.expiresAt,resumeUntil:input.resumeUntil,sealed:false});
        return reply(res,200,{hostFingerprint,bytes:bytes(id)});
      }
      const lease=get(id);
      if(!lease)return reply(res,404,{error:'Unknown upload.'});
      if(req.method==='DELETE'&&!action) {
        save({...lease,sealed:true,cancelled:true,expiresAt:0});
        remove(id);
        return reply(res,200,{bytes:0});
      }
      if(lease.cancelled||lease.resumeUntil<=now())return reply(res,409,{error:'Upload expired.'});
      if(req.method==='GET'&&!action)return reply(res,200,{bytes:bytes(id),sealed:lease.sealed,hostFingerprint});
      if(req.method==='POST'&&action==='/seal') {
        if(bytes(id)!==lease.size)return reply(res,409,{error:'Upload is incomplete.'});
        save({...lease,sealed:true});
        disconnect(id);
        return reply(res,200,{bytes:lease.size,sealed:true,hostFingerprint});
      }
      if(req.method==='GET'&&action==='/file'&&lease.sealed&&bytes(id)===lease.size&&!readers.has(id)) {
        readers.add(id);
        const source=createReadStream(file(id));
        source.on('error',()=>res.destroy());
        source.on('close',()=>readers.delete(id));
        res.on('close',()=>source.destroy());
        res.writeHead(200,{'Content-Type':'application/zip','Content-Length':lease.size,'Cache-Control':'no-store'});
        source.pipe(res);
        return;
      }
      return reply(res,409,{error:'Upload is unavailable for this action.'});
    } catch {
      if(!res.headersSent)reply(res,500,{error:'The staging service could not complete the request.'});
      else res.destroy();
    }
  });
  api.requestTimeout=20000;
  api.headersTimeout=10000;
  return {ssh:listener,api,close(){clearInterval(sweep);for(const client of clients)client.end();for(const {socket} of sockets.values())socket.destroy();listener.close();api.close();}};
}
