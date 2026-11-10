import {useEffect,useRef,useState} from 'react';
import {parseBuildLog,type Build} from './branch-history';
import {useRemote} from './useRemote';
export function BuildLogs({build,diagnosticsOnly,demo,onClose}:{build:Build;diagnosticsOnly:boolean;demo:boolean;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),[level,setLevel]=useState('all');
 const resource=useRemote('/api/project-builds?'+new URLSearchParams({build:build.id}),parseBuildLog,0,demo);
 useEffect(()=>{dialog.current?.showModal();},[]);
 const entries=resource.data?.diagnostics.filter(d=>level==='all'||level==='warnings'&&d.level==='WARNING'||level==='errors'&&d.level!=='WARNING')||[];
 return <dialog className="build-log-dialog" ref={dialog} aria-labelledby="build-log-heading" onCancel={onClose}>
  <header className="build-dialog-header"><h2 id="build-log-heading">{diagnosticsOnly?'Errors and warnings':'Build logs'} · {build.branch} · {build.sha.slice(0,12)}</h2><button type="button" aria-label="Close build logs" onClick={onClose}>×</button></header>
  <div className="build-dialog-body">{resource.loading&&<p role="status">Loading build logs…</p>}{resource.error&&<p role="alert" className="status error">{resource.error} <button className="link" onClick={()=>void resource.refresh()}>Retry</button></p>}
  {resource.data&&<><select aria-label="Filter diagnostic level" value={level} onChange={e=>setLevel(e.target.value)}><option value="all">Errors and warnings</option><option value="errors">Errors only</option><option value="warnings">Warnings only</option></select>
  <table className="build-diagnostics"><thead><tr>{['Date (UTC)','Level','Type','Message'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{entries.map((entry,index)=><tr key={index}><td>{entry.date||'—'}</td><td>{entry.level}</td><td>{entry.type}</td><td><pre>{entry.message}</pre></td></tr>)}{!entries.length&&<tr><td colSpan={4}>No errors or warnings in the retained log tail. Open full logs below for more context.</td></tr>}</tbody></table>
  <details key={build.id+':'+diagnosticsOnly} open={!diagnosticsOnly}><summary>Full build logs</summary><pre className="build-full-log">{resource.data.logs||'No logs available'}</pre></details></>}
  </div><footer className="build-dialog-footer"><button type="button" onClick={onClose}>Close</button></footer>
 </dialog>;
}
