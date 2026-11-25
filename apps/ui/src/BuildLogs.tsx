import {useEffect,useMemo,useRef,useState} from 'react';
import {buildStatus,parseBuildLog,type Build} from './branch-history';
import {useRemote} from './useRemote';
import {filterLines,firstError,logCounts,logFileName,logLines,type LogFilter} from './build-log-view';

// Build logs: the full log (default) and the errors and warnings found in it, as two tabs.
export function BuildLogs({build,diagnosticsOnly,demo,onClose}:{build:Build;diagnosticsOnly:boolean;demo:boolean;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),body=useRef<HTMLDivElement>(null);
 const [tab,setTab]=useState<'log'|'problems'|null>(null),[level,setLevel]=useState('all'),[query,setQuery]=useState(''),[filter,setFilter]=useState<LogFilter>('all'),[wrap,setWrap]=useState(true),[copied,setCopied]=useState(false);
 const resource=useRemote('/api/project-builds?'+new URLSearchParams({build:build.id}),parseBuildLog,0,demo);
 useEffect(()=>{dialog.current?.showModal();},[]);
 const lines=useMemo(()=>logLines(resource.data?.logs||''),[resource.data?.logs]);
 const counts=logCounts(lines),diagnostics=resource.data?.diagnostics||[];
 // Opened from an error: show the problems first when there are any; otherwise the full log.
 const current=tab??(diagnosticsOnly&&diagnostics.length?'problems':'log');
 const shown=filterLines(lines,{query,level:filter}),first=firstError(lines);
 const entries=diagnostics.filter(d=>level==='all'||level==='warnings'&&d.level==='WARNING'||level==='errors'&&d.level!=='WARNING');
 const status=buildStatus(build);
 function jump(n:number){setTab('log');setFilter('all');setQuery('');requestAnimationFrame(()=>body.current?.querySelector('[data-line="'+n+'"]')?.scrollIntoView({block:'center'}));}
 function download(){const url=URL.createObjectURL(new Blob([resource.data?.logs||''],{type:'text/plain'}));const a=document.createElement('a');a.href=url;a.download=logFileName(build.branch,build.sha);a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 async function copy(){try{await navigator.clipboard.writeText(resource.data?.logs||'');setCopied(true);setTimeout(()=>setCopied(false),1500);}catch{setCopied(false);}}
 return <dialog className="build-log-dialog" ref={dialog} aria-labelledby="build-log-heading" onCancel={onClose}>
  <header className="build-dialog-header"><div className="build-log-title"><h2 id="build-log-heading">Build logs</h2>
   <p><strong>{build.branch}</strong> · <code>{build.sha.slice(0,12)}</code> · <span className={'build-log-status build-log-status--'+status.tone}>{status.label}</span></p></div>
   <button type="button" className="build-log-close" aria-label="Close build logs" onClick={onClose}>×</button></header>
  <nav className="build-log-tabs" role="tablist" aria-label="Build log views">
   <button type="button" role="tab" aria-selected={current==='log'} onClick={()=>setTab('log')}>Full log{lines.length?<small>{lines.length.toLocaleString()} lines</small>:null}</button>
   <button type="button" role="tab" aria-selected={current==='problems'} onClick={()=>setTab('problems')}>Errors &amp; warnings<small className={diagnostics.some(d=>d.level!=='WARNING')?'is-error':diagnostics.length?'is-warning':''}>{diagnostics.length}</small></button>
  </nav>
  <div className="build-dialog-body" ref={body}>{resource.loading&&!resource.data&&<p role="status" className="build-log-note">Loading build logs…</p>}{resource.error&&<p role="alert" className="status error">{resource.error} <button className="link" onClick={()=>void resource.refresh()}>Retry</button></p>}
  {resource.data&&current==='log'&&<>
   <div className="build-log-toolbar">
    <input type="search" placeholder="Search the log" aria-label="Search the log" value={query} onChange={e=>setQuery(e.target.value)}/>
    <div className="build-log-filter" role="group" aria-label="Show lines">{([['all','All lines'],['problems','Errors and warnings ('+(counts.errors+counts.warnings)+')'],['errors','Errors ('+counts.errors+')']] as [LogFilter,string][]).map(([value,label])=><button key={value} type="button" aria-pressed={filter===value} onClick={()=>setFilter(value)}>{label}</button>)}</div>
    <span className="build-log-actions">{first&&<button type="button" onClick={()=>jump(first)}>First error ↓</button>}<label><input type="checkbox" checked={wrap} onChange={e=>setWrap(e.target.checked)}/> Wrap</label><button type="button" onClick={()=>void copy()}>{copied?'Copied':'Copy'}</button><button type="button" onClick={download}>Download</button></span>
   </div>
   {resource.data.truncated&&<p className="build-log-note">The log is longer than 1 MB; its earliest lines are omitted.</p>}
   <div className={'build-log-view'+(wrap?' is-wrapped':'')} role="log" aria-label="Full build log">{shown.map(line=><div key={line.n} data-line={line.n} className={'build-log-line is-'+line.kind}><span className="build-log-n" aria-hidden="true">{line.n}</span><span className="build-log-text">{line.text||' '}</span></div>)}
    {!shown.length&&<p className="build-log-empty">{lines.length?'No lines match.':'No logs available.'}</p>}</div>
  </>}
  {resource.data&&current==='problems'&&<>
   <div className="build-log-toolbar"><select aria-label="Filter diagnostic level" value={level} onChange={e=>setLevel(e.target.value)}><option value="all">Errors and warnings</option><option value="errors">Errors only</option><option value="warnings">Warnings only</option></select><span className="build-log-actions"><button type="button" onClick={()=>setTab('log')}>Open the full log</button></span></div>
   <table className="build-diagnostics"><thead><tr>{['Date (UTC)','Level','Step','Message'].map(h=><th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{entries.map((entry,index)=><tr key={index}><td>{entry.date||'—'}</td><td><span className={'build-log-level is-'+(entry.level==='WARNING'?'warning':'error')}>{entry.level}</span></td><td>{entry.type}</td><td><pre>{entry.message}</pre></td></tr>)}{!entries.length&&<tr><td colSpan={4} className="build-log-empty">No errors or warnings in this build's log.</td></tr>}</tbody></table>
  </>}
  </div><footer className="build-dialog-footer"><button type="button" onClick={onClose}>Close</button></footer>
 </dialog>;
}
