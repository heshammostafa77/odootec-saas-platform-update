import {ed25519PublicKey,importGateway} from './import-sftp.mjs';
import {isIPv4} from 'node:net';
import {stagingEnvironments} from './subscriptions.mjs';
import {quantity} from './staging-capacity.mjs';

const fail=(message,status=409)=>{throw Object.assign(Error(message),{status});};
const hour=3600000;

export function projectSftpImports({settings,storage,client,k,catalogRequest=k,maps,environment,reserve,state,save,all,store,assertTarget,now=Date.now}) {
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
  const {allowedEnvironments,allowedProductionEnvironments}=settings;
  for(const list of [allowedEnvironments,allowedProductionEnvironments]){
    if(list!==undefined&&(!Array.isArray(list)||list.length<1||list.length>16||
      !list.every(name=>typeof name==='string'&&/^[a-z0-9][a-z0-9-]{0,62}$/.test(name))))
      throw Error('Configure valid SFTP environment names');
  }
  function eligible(id,production,data) {
    if(allowedEnvironments&&!allowedEnvironments.includes(id))return false;
    if(!production)return true;
    if(settings.allowProduction!==true)return false;
    if(projectAccess&&['true','false'].includes(data?.sftpProductionEligible))
      return data.sftpProductionEligible==='true';
    return !allowedProductionEnvironments||allowedProductionEnvironments.includes(id);
  }
  const projectAccess=settings.projectAccess===true;
  function accessPolicy(pilot) {
    try {
      const {clientIPs,environments}=JSON.parse(pilot.record.data.sftpAccess||'{}');
      if(validIPs(clientIPs)&&Array.isArray(environments))return {clientIPs,environments};
    } catch {}
    return {clientIPs:[],environments:[]};
  }
  function validIPs(ips) {
    return Array.isArray(ips)&&ips.length<=16&&ips.every(ip=>typeof ip==='string'&&isIPv4(ip)&&ip!=='0.0.0.0');
  }
  function allows(pilot){
    if(!eligible(pilot.project,!pilot.parentStateName,pilot.record.data))return false;
    const {clientIPs,environments}=accessPolicy(pilot);
    return !projectAccess||clientIPs.length>0&&environments.includes(pilot.project);
  }
  function accessSettings(pilot) {
    if(!projectAccess||!pilot?.dynamic||pilot.record.data.deleting)fail('SSH project settings are unavailable.',404);
    const branches=[{id:pilot.project,branch:pilot.record.data.branch,production:true},
      ...stagingEnvironments(pilot.record.data).filter(s=>s.configured&&!s.deleting)
        .map(s=>({id:s.name,branch:s.branch,production:false}))].filter(s=>eligible(s.id,s.production,pilot.record.data));
    const policy=accessPolicy(pilot);
    return {branches,clientIPs:policy.clientIPs,environments:policy.environments.filter(id=>branches.some(b=>b.id===id)),
      revision:pilot.record.metadata.resourceVersion};
  }
  async function updateAccess(pilot,input) {
    accessSettings(pilot);
    const lock='project:'+pilot.project;
    if(acting.has(lock))fail('Another SSH upload action is in progress.');
    acting.add(lock);
    try {
      const path=maps+'/'+pilot.stateName,current=await catalogRequest(path);
      if(current.status!==200||current.data.metadata.uid!==pilot.record.metadata.uid)fail('Project changed. Reload settings.');
      const latest=accessSettings({...pilot,record:current.data});
      if(input.revision!==latest.revision)fail('Project changed. Reload settings.');
      const {clientIPs,environments}=input;
      if(!validIPs(clientIPs)||!Array.isArray(environments)||environments.length>16||
          environments.some(id=>!latest.branches.some(branch=>branch.id===id))||environments.length&&!clientIPs.length)
        fail('Enter up to 16 IPv4 addresses and select eligible environments.',422);
      if((await all()).some(r=>{const s=JSON.parse(r.data.state);return s.project===pilot.project&&['ssh_uploading','ssh_transfer'].includes(s.phase);}))
        fail('Cancel or complete active SSH uploads before changing access.');
      const policy={clientIPs:[...new Set(clientIPs)].sort(),environments:[...new Set(environments)].sort()};
      const saved=await catalogRequest(path,{metadata:{resourceVersion:latest.revision},data:{sftpAccess:JSON.stringify(policy)}},'PATCH');
      if(saved.status!==200)fail('Project changed. Reload settings.');
      return accessSettings({...pilot,record:saved.data});
    } finally {acting.delete(lock);}
  }
  function productionSettings(pilot) {
    const {data,metadata}=pilot.record;
    return {
      project:pilot.project, name:data.displayName||pilot.project, branch:data.branch,
      revision:metadata.resourceVersion,
      configurable:projectAccess&&settings.allowProduction===true&&
        (!allowedEnvironments||allowedEnvironments.includes(pilot.project)),
      eligible:eligible(pilot.project,true,data), selected:allows(pilot),
    };
  }

  async function updateProduction(pilot,input) {
    const lock='project:'+pilot.project;
    if(acting.has(lock))fail('Another SSH upload action is in progress.');
    if(typeof input.eligible!=='boolean')fail('Choose whether Production uploads are eligible.',422);
    acting.add(lock);
    try {
      const path=maps+'/'+pilot.stateName;
      const current=await catalogRequest(path);
      if(current.status!==200||current.data.metadata.uid!==pilot.record.metadata.uid||
        current.data.metadata.resourceVersion!==input.revision||
        current.data.data.deleting||!current.data.data.provisioned)fail('Project changed. Reload settings.');
      const latest={...pilot,record:current.data};
      if(!productionSettings(latest).configurable)fail('Production SSH eligibility is disabled for this project.',403);
      if(!input.eligible&&(await all()).some(r=>{
        const s=JSON.parse(r.data.state);
        return s.project===pilot.project&&s.environment===pilot.project&&['ssh_uploading','ssh_transfer'].includes(s.phase);
      }))fail('Cancel or complete the active Production upload before disabling access.');
      const data={sftpProductionEligible:String(input.eligible)};
      if(!input.eligible){
        const policy=accessPolicy(latest);
        if(policy.environments.includes(pilot.project))
          data.sftpAccess=JSON.stringify({...policy,environments:policy.environments.filter(id=>id!==pilot.project)});
      }
      const saved=await catalogRequest(path,{metadata:{resourceVersion:input.revision},data},'PATCH');
      if(saved.status!==200)fail('Project changed. Reload settings.');
      return productionSettings({...pilot,record:saved.data});
    } finally {acting.delete(lock);}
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
    const response=await gateway.grant(s.id,{publicKey:key.publicKey,size:s.sftp.size,expiresAt:s.sftp.expiresAt,resumeUntil:s.sftp.resumeUntil,clientIPs:s.sftp.clientIPs});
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
      const pilot=await scope(project,branch);
      if(input.action==='register'||input.action==='remove-key')return await keyAction(id,input);
      const {keys}=await readKeys(id);
      if(input.action==='start') {
        const key=keys.find(k=>k.fingerprint===input.fingerprint);
        if(!key)fail('Select a registered public key.',422);
        if(!Number.isSafeInteger(input.size)||input.size<=0||input.size>maxUploadBytes||typeof input.sha256!=='string'||!(/^[a-f0-9]{64}$/.test(input.sha256)))
          fail('Enter the ZIP size in bytes and its SHA-256 checksum.',422);
        const time=now();
        const {s}=await reserve(project,branch,{phase:'ssh_uploading',message:'Waiting for the SFTP upload',
          sftp:{ownerId:id,fingerprint:key.fingerprint,size:input.size,sha256:input.sha256,expiresAt:time+2*hour,resumeUntil:time+24*hour,...(projectAccess?{clientIPs:accessPolicy(pilot).clientIPs}:{})}});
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

  async function accountKeys(id) {
    const {keys}=await readKeys(id);
    return keys.map(({fingerprint})=>fingerprint);
  }

  async function registerAccountKey(id,publicKey) {
    const lock='user:'+actor(id);
    if(acting.has(lock))fail('Another SSH upload action is in progress.');
    acting.add(lock);
    try { return await keyAction(id,{action:'register',publicKey}); }
    finally { acting.delete(lock); }
  }

  async function keyAction(id,input) {
    const {keys,record}=await readKeys(id);
    if(input.action==='register'){
      const key=ed25519PublicKey(input.publicKey);
      if(keys.some(k=>k.fingerprint===key.fingerprint))return {fingerprint:key.fingerprint};
      if(keys.length>=8)fail('The SSH key limit is eight. Remove an unused key first.');
      await saveKeys(id,record,[...keys,key]);
      return {fingerprint:key.fingerprint};
    }
    if(input.action==='remove-key'){
      if((await all()).some(r=>{
        const s=JSON.parse(r.data.state);
        return s.sftp?.ownerId===id&&s.sftp.fingerprint===input.fingerprint&&['ssh_uploading','ssh_transfer'].includes(s.phase);
      }))fail('Cancel or complete uploads using this key before removing it.');
      if(record)await saveKeys(id,record,keys.filter(k=>k.fingerprint!==input.fingerprint));
      return {};
    }
    fail('Unknown SSH key action.',400);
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
  return {allows,catalog,action,transfer,accessSettings,updateAccess,productionSettings,updateProduction,accountKeys,registerAccountKey};
}
