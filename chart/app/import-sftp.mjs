import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {request} from 'node:https';

export function ed25519PublicKey(value) {
  const match=typeof value==='string' && /^ssh-ed25519 ([A-Za-z0-9+/=]{68})(?: [^\r\n]{0,100})?$/.exec(value.trim());
  if(!match)throw Object.assign(Error('Paste an OpenSSH Ed25519 public key.'),{status:422});
  const blob=Buffer.from(match[1],'base64');
  if(blob.length!==51 || blob.toString('base64')!==match[1] || blob.readUInt32BE(0)!==11 ||
      blob.subarray(4,15).toString()!=='ssh-ed25519' || blob.readUInt32BE(15)!==32)
    throw Object.assign(Error('Invalid Ed25519 public key.'),{status:422});
  return {publicKey:'ssh-ed25519 '+match[1],fingerprint:'SHA256:'+createHash('sha256').update(blob).digest('base64').replace(/=+$/,'')};
}

export function importGateway(settings) {
  const url=new URL(settings.apiUrl);
  if(url.protocol!=='https:'||url.pathname!=='/'||url.username||url.password||url.search||url.hash)
    throw Error('Configure a private HTTPS origin for the SFTP gateway');
  const ca=readFileSync('/sftp-ca/ca.crt');
  const token=process.env.SFTP_GATEWAY_TOKEN;
  if(!/^[A-Za-z0-9_-]{43,128}$/.test(token||''))throw Error('Set the SFTP gateway token Secret');

  async function send(id,method,body,action='',stream=false) {
    if(!/^import-[a-z0-9-]{1,55}$/.test(id))throw Error('Invalid SFTP upload identifier');
    const payload=body===undefined?undefined:JSON.stringify(body);
    const response=await new Promise((resolve,reject)=>{
      const req=request(new URL('/sessions/'+id+action,url),{method,ca,headers:{Authorization:'Bearer '+token,
        ...(payload&&{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload)})}},resolve);
      req.setTimeout(stream?120000:10000,()=>req.destroy(Error('SFTP gateway request timed out')));
      req.on('error',reject);
      req.end(payload);
    });
    if(method==='DELETE'&&response.statusCode===404){response.resume();return;}
    if(response.statusCode!==200){
      response.resume();
      const conflict=[404,409,422].includes(response.statusCode);
      throw Object.assign(Error(conflict?'Upload is incomplete, expired, or staging capacity is unavailable.':'SFTP gateway is unavailable.'),{status:conflict?409:502});
    }
    if(stream)return response;
    let data='';
    for await(const chunk of response){data+=chunk;if(data.length>4096){response.destroy();throw Error('Invalid gateway response');}}
    return JSON.parse(data);
  }

  return {
    grant:(id,body)=>send(id,'PUT',body),
    status:id=>send(id,'GET'),
    seal:id=>send(id,'POST',undefined,'/seal'),
    file:id=>send(id,'GET',undefined,'/file',true),
    remove:id=>send(id,'DELETE')
  };
}

export async function smallJson(req, limit=4096) {
  if(req.headers['content-type']?.split(';')[0]!=='application/json')
    throw Object.assign(Error('Send a JSON upload request.'),{status:415});
  let text='';
  for await(const chunk of req){text+=chunk;if(Buffer.byteLength(text)>limit)throw Object.assign(Error('Upload request is too large.'),{status:413});}
  try {
    const data=JSON.parse(text);
    if(!data || typeof data!=='object' || Array.isArray(data))throw Error();
    return data;
  } catch {throw Object.assign(Error('Invalid upload request.'),{status:400});}
}
