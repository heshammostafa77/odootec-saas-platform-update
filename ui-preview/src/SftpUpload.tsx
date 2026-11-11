import {useEffect,useRef,useState} from 'react';
import {object} from './branch-history';
import {useRemote} from './useRemote';
import {metricValue} from './monitor-data';

interface Session {
  id:string; phase:string; bytes:number; size:number; expiresAt:number; resumeUntil:number;
  sealed:boolean; host:string; port:number; hostFingerprint:string; path:string;
}
interface Catalog {maxUploadBytes:number;keys:string[];sessions:Session[]}
const fingerprint=/^SHA256:[A-Za-z0-9+/]{43}$/;

export function parseSftpCatalog(value:unknown):Catalog {
  const data=object(value);
  if(!Number.isSafeInteger(data.maxUploadBytes)||!Array.isArray(data.keys)||!data.keys.every(key=>typeof key==='string'&&fingerprint.test(key))||!Array.isArray(data.sessions))
    throw Error('SSH upload details are unavailable.');
  return {maxUploadBytes:Number(data.maxUploadBytes),keys:data.keys,sessions:data.sessions.map(value=>{
    const s=object(value);
    if(typeof s.id!=='string'||!/^import-[a-z0-9-]{1,55}$/.test(s.id)||typeof s.host!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(s.host)||
      typeof s.hostFingerprint!=='string'||!fingerprint.test(s.hostFingerprint)||s.path!=='/backup.zip'||
      ![s.port,s.bytes,s.size,s.expiresAt,s.resumeUntil].every(n=>Number.isSafeInteger(n)&&Number(n)>=0))throw Error('Invalid SSH upload details.');
    return s as unknown as Session;
  })};
}

export function SftpUpload({project,branch,blocked,onClose,onChanged}:{project:string;branch:string;blocked:boolean;onClose:()=>void;onChanged:()=>void}) {
  const url='/api/project-imports/ssh?'+new URLSearchParams({project,branch});
  const catalog=useRemote(url,parseSftpCatalog,5000,false,'',true,12000);
  const dialog=useRef<HTMLDialogElement>(null),sending=useRef(false);
  const [publicKey,setPublicKey]=useState(''),[key,setKey]=useState(''),[size,setSize]=useState(''),[checksum,setChecksum]=useState('');
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  useEffect(()=>{dialog.current?.showModal();},[]);
  const selected=catalog.data?.keys.includes(key)?key:catalog.data?.keys[0]||'';

  async function send(action:string,fields:Record<string,unknown>={}) {
    if(sending.current)return;
    sending.current=true;
    setBusy(true);
    setMessage('');
    try {
      const response=await fetch(url,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-HMLAB-Project':'1'},
        body:JSON.stringify({action,...fields}),signal:AbortSignal.timeout(20000)});
      const data=object(await response.json());
      if(!response.ok)throw Error(typeof data.error==='string'?data.error:'The upload request failed.');
      if(action==='register'&&typeof data.fingerprint==='string'){setKey(data.fingerprint);setPublicKey('');}
      if(action==='finish')setMessage('Upload sealed. Follow storage transfer and isolated validation in Import history.');
      onChanged();
    } catch(error) {setMessage(error instanceof Error?error.message:'Refresh upload status before retrying.');}
    finally {void catalog.refresh();sending.current=false;setBusy(false);}
  }

  async function copy(command:string) {
    try {await navigator.clipboard.writeText(command);setMessage('Command copied.');}
    catch {setMessage('Clipboard access is unavailable. Select and copy the command.');}
  }
  const data=catalog.data;
  return <dialog ref={dialog} className="backup-dialog" aria-labelledby="sftp-upload-title" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
    <h2 id="sftp-upload-title">Upload via SSH</h2>
    <p>{project} / {branch}</p>
    {catalog.error&&<p role="alert" className="backup-error">{catalog.error}</p>}
    {!data&&!catalog.error&&<p role="status">Loading SSH upload details…</p>}
    {data&&<>
      <details><summary>Register an SSH public key</summary>
        <form onSubmit={e=>{e.preventDefault();void send('register',{publicKey});}}>
          <label>Ed25519 public key<input value={publicKey} onChange={e=>setPublicKey(e.target.value)} placeholder="ssh-ed25519 …" maxLength={200} required/></label>
          <button disabled={busy}>Register key</button>
        </form>
      </details>
      {data.keys.length>0&&<label>Upload key<select value={selected} onChange={e=>setKey(e.target.value)}>
        {data.keys.map(value=><option key={value}>{value}</option>)}
      </select><button type="button" disabled={busy} onClick={()=>void send('remove-key',{fingerprint:selected})}>Remove key</button></label>}
      {!data.sessions.length&&<form onSubmit={e=>{e.preventDefault();void send('start',{fingerprint:selected,size:Number(size),sha256:checksum.trim().toLowerCase()});}}>
        <p>Maximum ZIP size: {metricValue(data.maxUploadBytes,'bytes')}. Get the byte count and SHA-256 from the local ZIP.</p>
        <label>ZIP size in bytes<input type="number" min="1" max={data.maxUploadBytes} value={size} onChange={e=>setSize(e.target.value)} required/></label>
        <label>ZIP SHA-256<input value={checksum} onChange={e=>setChecksum(e.target.value)} pattern="[A-Fa-f0-9]{64}" maxLength={64} required/></label>
        <button disabled={busy||blocked||!selected}>Create upload session</button>
      </form>}
      {data.sessions.map(s=><section key={s.id} className="import-result">
        <strong>{metricValue(s.bytes,'bytes')} of {metricValue(s.size,'bytes')} staged</strong>
        <p>Server fingerprint <code>{s.hostFingerprint}</code></p>
        <p>Connect with the registered private key after verifying the server fingerprint.</p>
        <pre>{'sftp -P '+s.port+' '+s.id+'@'+s.host}</pre>
        <button type="button" onClick={()=>void copy('sftp -P '+s.port+' '+s.id+'@'+s.host)}>Copy connection command</button>
        <p>Run the file command inside SFTP. Replace <code>backup.zip</code> with your local filename.</p>
        <pre>{(s.bytes>0?'reput':'put')+' "backup.zip" '+s.path}</pre>
        <button type="button" onClick={()=>void copy((s.bytes>0?'reput':'put')+' "backup.zip" '+s.path)}>
          {s.bytes>0?'Copy resume command':'Copy upload command'}
        </button>
        <p>SSH lease expires {new Date(s.expiresAt).toLocaleString()}. Partial upload expires {new Date(s.resumeUntil).toLocaleString()}.</p>
        {s.phase==='ssh_transfer'?<p role="status">Copying to private backup storage…</p>:<div className="backup-dialog-actions">
          <button disabled={busy} onClick={()=>void send('cancel',{id:s.id})}>Cancel upload</button>
          <button disabled={busy||s.sealed||s.resumeUntil<=Date.now()} onClick={()=>void send('renew',{id:s.id})}>Renew SSH access</button>
          <button disabled={busy||s.bytes!==s.size||s.resumeUntil<=Date.now()} onClick={()=>void send('finish',{id:s.id})}>Verify and validate</button>
        </div>}
      </section>)}
    </>}
    {message&&<p role="status">{message}</p>}
    <div className="backup-dialog-actions"><button disabled={busy} onClick={onClose}>Close</button></div>
  </dialog>;
}
