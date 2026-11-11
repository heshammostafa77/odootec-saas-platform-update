import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {projectImports} from '../chart/app/project-imports.mjs';

const owner=81;
const hostFingerprint='SHA256:'+'x'.repeat(43);
const zip=Buffer.from('synthetic import archive');
const sha256=createHash('sha256').update(zip).digest('hex');
function publicKey() {
  const key=generateKeyPairSync('ed25519').publicKey.export({format:'jwk'});
  const blob=Buffer.alloc(51);
  blob.writeUInt32BE(11,0);blob.write('ssh-ed25519',4);blob.writeUInt32BE(32,15);Buffer.from(key.x,'base64url').copy(blob,19);
  return 'ssh-ed25519 '+blob.toString('base64')+' synthetic';
}

function fixture({projectAccess=false,sftpSettings={}}={}) {
  const records=new Map(),leases=new Map(),calls=[];
  const projectRecord={metadata:{name:'project-sample',uid:'project-uid',resourceVersion:'1'},
    data:{branch:'PRD',provisioned:'true',stagingEnvironments:JSON.stringify([
      {name:'sample-stg',branch:'STG',host:'stage.example.com',configured:true},
      {name:'sample-other',branch:'STG-other',host:'other.example.com',configured:true}
    ])}};
  records.set(projectRecord.metadata.name,projectRecord);
  const pilot={project:'sample',stateName:'project-sample',dynamic:true,record:projectRecord};
  const deployment={metadata:{uid:'deployment-original',annotations:{}},spec:{replicas:1,template:{metadata:{annotations:{'hmlab.io/git-revision':'abc'}}}},status:{availableReplicas:1}};
  const gateway={
    async grant(id,lease){leases.set(id,{...lease,bytes:0});return {hostFingerprint,bytes:0};},
    async status(id){return leases.get(id)||{};},
    async seal(id){const lease=leases.get(id);if(lease.bytes!==lease.size)throw Error('Incomplete');lease.sealed=true;return {...lease,hostFingerprint};},
    async file(id){assert.equal(leases.get(id)?.sealed,true);return Readable.from([zip]);},
    async remove(id){leases.delete(id);}
  };
  const k=async(path,body,method)=>{
    calls.push({path,method});
    if(path.includes('/deployments/'))return {status:200,data:deployment};
    if(path.includes('/configmaps?'))return {status:200,data:{items:[...records.values()].filter(r=>r.metadata.labels?.['hmlab.io/import-record']==='true')}};
    if(method==='POST'&&path.endsWith('/configmaps')){
      const saved={...body,metadata:{...body.metadata,resourceVersion:'1'}};records.set(body.metadata.name,saved);return {status:201,data:saved};
    }
    if(path.includes('/configmaps/')){
      const name=path.split('/').at(-1),record=records.get(name);
      if(!record)return {status:404};
      if(method==='PATCH'){record.data={...record.data,...body.data};record.metadata.resourceVersion=String(Number(record.metadata.resourceVersion)+1);}
      return {status:200,data:record};
    }
    throw Error('Unexpected Kubernetes operation '+path);
  };
  const api=projectImports({kubernetes:k,config:{provisioning:{namespace:'projects',backups:{enabled:true,prefix:'test',importScratchSize:'64Gi',
    sftp:{enabled:true,projectAccess,host:'sftp.internal',allowedEnvironments:['sample-stg'],hostFingerprint,maxUploadBytes:8*1024**3,...sftpSettings}}}},sftpClient:gateway,
    store:{async uploadMultipart(key,stream,bytes,checksum){assert.match(key,/source\.zip$/);assert.equal(bytes,zip.length);assert.equal(checksum,sha256);for await(const chunk of stream)assert.deepEqual(chunk,zip);return {size:bytes,sha256:checksum};}},
    resolve:async(project,branch)=>({project:project+(branch==='STG'?'-stg':''),workloadDeployment:'sample-odoo',host:'project.example.com',
      parentStateName:branch==='STG'?'parent':undefined,record:projectRecord}),
    hasBuild:async()=>false,backups:{}});
  return {api,leases,records,deployment,calls,pilot};
}

test('portal authorizes one branch and owner, then verifies the transfer before queuing isolated validation',async()=>{
  const {api,leases,records,deployment,calls}=fixture();
  await assert.rejects(api.sftp.catalog('sample','PRD',owner),/Staging only/);
  await assert.rejects(api.sftp.catalog('other','STG',owner),/not enabled/);
  await assert.rejects(api.sftp.action('sample','STG',owner,{action:'register',publicKey:'not-a-public-key'}),/Ed25519/);
  const {fingerprint}=await api.sftp.action('sample','STG',owner,{action:'register',publicKey:publicKey()});
  const session=await api.sftp.action('sample','STG',owner,{action:'start',fingerprint,size:zip.length,sha256});
  assert.equal(session.hostFingerprint,hostFingerprint);
  assert.equal(session.path,'/backup.zip');
  assert.deepEqual((await api.sftp.catalog('sample','STG',99)).sessions,[]);
  await assert.rejects(api.sftp.action('sample','STG',99,{action:'finish',id:session.id}),/your pending uploads/);
  await assert.rejects(api.sftp.action('sample','STG',owner,{action:'finish',id:session.id}),/Incomplete/);
  deployment.metadata.uid='deployment-replaced';
  await assert.rejects(api.sftp.action('sample','STG',owner,{action:'finish',id:session.id}),/deployment changed/);
  deployment.metadata.uid='deployment-original';
  leases.get(session.id).bytes=zip.length;
  assert.equal((await api.sftp.action('sample','STG',owner,{action:'finish',id:session.id})).phase,'ssh_transfer');
  await api.reconcile();
  const state=JSON.parse(records.get(session.id).data.state);
  assert.equal(state.phase,'queued');
  assert.equal(state.sourceSha256,sha256);
  assert.equal(leases.has(session.id),false);
  assert.ok(calls.every(c=>c.method!=='PATCH'||c.path.includes('/configmaps/')));
});

test('requires per-project SSH policy and preserves the approved IPs for the lifetime of an upload',async()=>{
  const {api,leases,pilot}=fixture({projectAccess:true});
  const initial=api.sftp.accessSettings(pilot);
  assert.deepEqual(initial.branches,[{id:'sample-stg',branch:'STG',production:false}]);
  await assert.rejects(api.sftp.catalog('sample','STG',owner),/not enabled/);
  const access={revision:initial.revision,clientIPs:['198.51.100.22'],environments:['sample-stg']};
  await assert.rejects(api.sftp.updateAccess(pilot,{...access,clientIPs:['0.0.0.0']}),/IPv4/);
  await assert.rejects(api.sftp.updateAccess(pilot,{...access,environments:['sample-other']}),/eligible/);
  const saved=await api.sftp.updateAccess(pilot,access);
  assert.deepEqual(saved.clientIPs,access.clientIPs);
  await assert.rejects(api.sftp.updateAccess(pilot,access),/Reload settings/);
  const {fingerprint}=await api.sftp.action('sample','STG',owner,{action:'register',publicKey:publicKey()});
  const {id}=await api.sftp.action('sample','STG',owner,{action:'start',fingerprint,size:zip.length,sha256});
  assert.deepEqual(leases.get(id).clientIPs,access.clientIPs);
  const revoke={revision:saved.revision,clientIPs:[],environments:[]};
  await assert.rejects(api.sftp.updateAccess(pilot,revoke),/active SSH uploads/);
  await api.sftp.action('sample','STG',owner,{action:'cancel',id});
  await api.sftp.updateAccess(pilot,revoke);
  await assert.rejects(api.sftp.catalog('sample','STG',owner),/not enabled/);
});


test('Production SFTP eligibility is scoped and still requires project opt-in before validation',async()=>{
  const {api,leases,pilot,records,calls}=fixture({projectAccess:true,sftpSettings:{
    allowProduction:true,allowedEnvironments:undefined,allowedProductionEnvironments:['sample']
  }});
  const initial=api.sftp.accessSettings(pilot);
  assert.deepEqual(initial.branches.map(b=>b.id),['sample','sample-stg','sample-other']);
  assert.ok(api.sftp.accessSettings({...pilot,project:'other'}).branches.every(b=>!b.production));
  await assert.rejects(api.sftp.catalog('other','PRD',owner),/not enabled/);
  await assert.rejects(api.sftp.catalog('sample','PRD',owner),/not enabled/);
  await api.sftp.updateAccess(pilot,{revision:initial.revision,clientIPs:['198.51.100.22'],
    environments:['sample','sample-stg']});
  const {fingerprint}=await api.sftp.action('sample','PRD',owner,{action:'register',publicKey:publicKey()});
  const {id}=await api.sftp.action('sample','PRD',owner,{action:'start',fingerprint,size:zip.length,sha256});
  leases.get(id).bytes=zip.length;
  await api.sftp.action('sample','PRD',owner,{action:'finish',id});
  await api.reconcile();
  assert.equal(JSON.parse(records.get(id).data.state).phase,'queued');
  assert.ok(calls.every(call=>call.method!=='PATCH'||call.path.includes('/configmaps/')));
});

test('admin overrides preserve the existing allowlist default, isolate account keys and revoke project opt-in',async()=>{
  const {api,pilot}=fixture({projectAccess:true,sftpSettings:{
    allowProduction:true,allowedEnvironments:undefined,allowedProductionEnvironments:['sample']
  }});
  const initial=api.sftp.productionSettings(pilot);
  assert.equal(initial.eligible,true);
  assert.equal(initial.selected,false);
  assert.equal(api.sftp.productionSettings({...pilot,project:'other'}).eligible,false);
  const key=publicKey();
  const {fingerprint}=await api.sftp.registerAccountKey(owner,key);
  assert.deepEqual(await api.sftp.accountKeys(owner),[fingerprint]);
  assert.deepEqual(await api.sftp.accountKeys(owner+1),[]);
  assert.deepEqual(await api.sftp.registerAccountKey(owner,key),{fingerprint});
  const saved=await api.sftp.updateAccess(pilot,{revision:initial.revision,clientIPs:['198.51.100.22'],
    environments:['sample','sample-stg']});
  await assert.rejects(api.sftp.updateProduction(pilot,{revision:initial.revision,eligible:false}),/Reload settings/);
  const {id}=await api.sftp.action('sample','PRD',owner,{action:'start',fingerprint,size:zip.length,sha256});
  await assert.rejects(api.sftp.updateProduction(pilot,{revision:saved.revision,eligible:false}),/active Production upload/);
  await api.sftp.action('sample','PRD',owner,{action:'cancel',id});
  const disabled=await api.sftp.updateProduction(pilot,{revision:saved.revision,eligible:false});
  assert.equal(disabled.eligible,false);
  await assert.rejects(api.sftp.catalog('sample','PRD',owner),/not enabled/);
  const enabled=await api.sftp.updateProduction(pilot,{revision:disabled.revision,eligible:true});
  assert.equal(enabled.eligible,true);
  assert.equal(enabled.selected,false);
  assert.deepEqual(api.sftp.accessSettings(pilot).environments,['sample-stg']);
  assert.deepEqual((await api.sftp.catalog('sample','STG',owner)).keys,[fingerprint]);
});
