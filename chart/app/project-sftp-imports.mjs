import {ed25519PublicKey,importGateway} from './import-sftp.mjs';
import {quantity} from './staging-capacity.mjs';

const fail=(message,status=409)=>{throw Object.assign(Error(message),{status});};
const hour=3600000;

export function projectSftpImports({settings,storage,client,k,maps,environment,reserve,state,save,all,store,assertTarget,now=Date.now}) {
  if(settings?.enabled!==true)return null;
  const gateway=client||importGateway(settings);
  const {host,port=2222,hostFingerprint,maxUploadBytes}=settings;
  if(!/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/.test(host||'') || !Number.isInteger(port) || port<1 || port>65535 ||
      !/^SHA256:[A-Za-z0-9+/]{43}$/.test(hostFingerprint||'') || !Number.isSafeInteger(maxUploadBytes) ||
      maxUploadBytes<=0 || maxUploadBytes>64*1024**3 ||
      quantity(storage.importScratchSize||'10Gi')<maxUploadBytes+4*(storage.importMaxExpandedBytes||10737418240))
    throw Error('Configure a valid SFTP endpoint, host fingerprint and enough import scratch for the ZIP and expanded restore');
  const actor=id=>{if(!Number.isSafeInteger(id)||id<=0)fail('Sign in again to manage SSH uploads.',403);return id;};
  const keyPath=id=>maps+'/sftp-keys-'+actor(id);
  const readKeys=async id=>{
    const result=await k(keyPath(id));
    if(result.status===404)return {keys:[]};
    if(result.status!==200)fail('SSH key registration is unavailable.',503);
    return {keys:JSON.parse(result.data.data.keys),record:result.data};
  };
  const allowed=settings.allowedEnvironments;
  if(allowed!==undefined&&(!Array.isArray(allowed)||allowed.length<1||allowed.length>16||
    !allowed.every(name=>typeof name==='string'&&/^[a-z0-9][a-z0-9-]{0,62}$/.test(name))))
    throw Error('Configure valid SFTP pilot environment names');
  function allows(pilot){
    return Boolean((pilot.parentStateName||settings.allowProduction===true)&&(!allowed||allowed.includes(pilot.project)));
  }
  const scope=async(project,branch)=>{
    const pilot=await environment(project,branch);
    if(!pilot.parentStateName&&settings.allowProduction!==true)fail('SSH uploads are enabled for Staging only.',403);
    if(!allows(pilot))fail('SSH uploads are not enabled for this environment.',403);
    return pilot;
  };
  const descriptor=(s,info={})=>({id:s.id,phase:s.phase,bytes:info.bytes??0,size:s.sftp.size,expiresAt:s.sftp.expiresAt,
    resumeUntil:s.sftp.resumeUntil,sealed:info.sealed===true,host,port,hostFingerprint,path:'/backup.zip'});
  async function grant(s,key) {
    const response=await gateway.grant(s.id,{publicKey:key.publicKey,size:s.sftp.size,expiresAt:s.sftp.expiresAt,resumeUntil:s.sftp.resumeUntil});
    if(response.hostFingerprint!==hostFingerprint){await gateway.remove(s.id).catch(()=>{});fail('SFTP server fingerprint differs from portal settings.',502);}
    return descriptor(s,response);
  }
  async function catalog(project,branch,id) {
    actor(id);
    const pilot=await scope(project,branch);
    const {keys}=await readKeys(id);
    const records=(await all()).map(record=>JSON.parse(record.data.state)).filter(s=>s.project===project&&s.branch===branch&&
      s.environment===pilot.project&&s.sftp?.ownerId===id&&['ssh_uploading','ssh_transfer'].includes(s.phase));
    const sessions=await Promise.all(records.slice(0,16).map(async s=>descriptor(s,await gateway.status(s.id).catch(()=>({})))));
    return {maxUploadBytes,keys:keys.map(({fingerprint})=>fingerprint),sessions};
  }
  const acting=new Set();
  async function action(project,branch,id,input) {
    actor(id);
    const pilot=await scope(project,branch);
    const locks=['project:'+project,'user:'+id];
    if(locks.some(lock=>acting.has(lock)))fail('Another upload action is in progress.');
    locks.forEach(lock=>acting.add(lock));
    try {
      const {keys,record}=await readKeys(id);
      if(input.action==='register') {
        const key=ed25519PublicKey(input.publicKey);
        if(keys.some(k=>k.fingerprint===key.fingerprint))return {fingerprint:key.fingerprint};
        if(keys.length>=8)fail('The SSH key limit is eight. Remove an unused key first.');
        await saveKeys(id,record,[...keys,key]);
        return {fingerprint:key.fingerprint};
      }
      if(input.action==='remove-key') {
        if((await all()).some(r=>{const s=JSON.parse(r.data.state);return s.sftp?.ownerId===id&&s.sftp.fingerprint===input.fingerprint&&['ssh_uploading','ssh_transfer'].includes(s.phase);}))
          fail('Cancel or complete uploads using this key before removing it.');
        if(record)await saveKeys(id,record,keys.filter(k=>k.fingerprint!==input.fingerprint));
        return {};
      }
      if(input.action==='start') {
        const key=keys.find(k=>k.fingerprint===input.fingerprint);
        if(!key)fail('Select a registered public key.',422);
        if(!Number.isSafeInteger(input.size)||input.size<=0||input.size>maxUploadBytes||typeof input.sha256!=='string'||!(/^[a-f0-9]{64}$/.test(input.sha256)))
          fail('Enter the ZIP size in bytes and its SHA-256 checksum.',422);
        const time=now();
        const {s}=await reserve(project,branch,{phase:'ssh_uploading',message:'Waiting for the SFTP upload',
          sftp:{ownerId:id,fingerprint:key.fingerprint,size:input.size,sha256:input.sha256,expiresAt:time+2*hour,resumeUntil:time+24*hour}});
        return grant(s,key);
      }
      if(!['renew','finish','cancel'].includes(input.action))fail('Unknown SSH upload action.',400);
      const upload=await state(input.id),s=JSON.parse(upload.data.state);
      if(s.project!==project||s.branch!==branch||s.environment!==pilot.project||s.sftp?.ownerId!==id||s.phase!=='ssh_uploading')
        fail('Choose one of your pending uploads for this branch.',404);
      if(input.action==='cancel') {
        await gateway.remove(s.id);
        await save(upload,s,'failed','SSH upload cancelled.');
        return {id:s.id,phase:'failed'};
      }
      if(s.sftp.resumeUntil<=now())fail('This upload has expired. Start a new session.');
      await assertTarget(s,pilot);
      if(input.action==='finish') {
        const sealed=await gateway.seal(s.id);
        if(sealed.bytes!==s.sftp.size||sealed.hostFingerprint!==hostFingerprint)fail('The uploaded file could not be verified.');
        await save(upload,s,'ssh_transfer','Upload sealed. Copying to private backup storage.');
        return {id:s.id,phase:'ssh_transfer'};
      }
      const key=keys.find(k=>k.fingerprint===s.sftp.fingerprint);
      if(!key)fail('This upload key is no longer registered.');
      s.sftp.expiresAt=Math.min(now()+2*hour,s.sftp.resumeUntil);
      const info=await grant(s,key);
      await save(upload,s,s.phase,'SFTP access renewed. Resume the same file.');
      return info;
    } finally {locks.forEach(lock=>acting.delete(lock));}
  }

  async function saveKeys(id,record,keys) {
    const data={keys:JSON.stringify(keys)};
    const result=record?await k(keyPath(id),{metadata:{resourceVersion:record.metadata.resourceVersion},data},'PATCH'):
      await k(maps,{apiVersion:'v1',kind:'ConfigMap',metadata:{name:'sftp-keys-'+id},data},'POST');
    if(![200,201].includes(result.status))fail('SSH key registration changed. Refresh and retry.');
  }

  async function transfer(record,s) {
    try {
      const source=await gateway.file(s.id);
      const receipt=await store.uploadMultipart(s.sourceKey,source,s.sftp.size,s.sftp.sha256);
      s.sourceSha256=receipt.sha256;
      s.size=receipt.size;
    } catch {
      return save(record,s,'ssh_uploading','Storage copy or checksum verification failed. Review the file and retry validation or cancel.');
    }
    await save(record,s,'queued','SFTP upload verified; isolated validation queued.');
    await gateway.remove(s.id).catch(()=>{});
  }
  return {allows,catalog,action,transfer};
}
