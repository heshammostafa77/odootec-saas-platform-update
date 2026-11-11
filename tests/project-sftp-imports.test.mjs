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

function fixture() {
  const records=new Map(),leases=new Map(),calls=[];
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
      if(method==='PATCH'){record.data=body.data;record.metadata.resourceVersion=String(Number(record.metadata.resourceVersion)+1);}
      return {status:200,data:record};
    }
    throw Error('Unexpected Kubernetes operation '+path);
  };
  const api=projectImports({kubernetes:k,config:{provisioning:{namespace:'projects',backups:{enabled:true,prefix:'test',importScratchSize:'64Gi',
    sftp:{enabled:true,host:'sftp.internal',allowedEnvironments:['sample-stg'],hostFingerprint,maxUploadBytes:8*1024**3}}}},sftpClient:gateway,
    store:{async uploadMultipart(key,stream,bytes,checksum){assert.match(key,/source\.zip$/);assert.equal(bytes,zip.length);assert.equal(checksum,sha256);for await(const chunk of stream)assert.deepEqual(chunk,zip);return {size:bytes,sha256:checksum};}},
    resolve:async(project,branch)=>({project:project+(branch==='STG'?'-stg':''),workloadDeployment:'sample-odoo',host:'project.example.com',
      parentStateName:branch==='STG'?'parent':undefined,record:{data:{provisioned:'true'}}}),
    hasBuild:async()=>false,backups:{}});
  return {api,leases,records,deployment,calls};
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
