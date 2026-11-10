import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useRemote} from './useRemote';
import {filterLogs,parseOdooLogs,type Level} from './odoo-logs';
export function OdooLogs({project,branch,demo}:{project:string;branch:string;demo:boolean}){
 const [search,setSearch]=useState(''),[level,setLevel]=useState<Level>('all'),[paused,setPaused]=useState(false);
 const resource=useRemote('/api/project-logs?'+new URLSearchParams({project,branch}),parseOdooLogs,5000,demo,'',!paused,12000);
 const visible=useMemo(()=>filterLogs(resource.data?.entries||[],level,search),[resource.data,level,search]);
 const output=useRef<HTMLPreElement>(null),atEnd=useRef(true);
 useLayoutEffect(()=>{const node=output.current;if(node&&atEnd.current)node.scrollTop=node.scrollHeight;},[visible]);
 return <section className="odoo-logs" aria-label="Odoo logs">
 <div className="log-tools"><strong>odoo.log</strong><input type="search" aria-label="Search logs" placeholder="Search logs…" value={search} onChange={e=>setSearch(e.target.value)}/><select aria-label="Log severity" value={level} onChange={e=>setLevel(e.target.value as Level)}><option value="all">All levels</option><option value="warning">Warnings</option><option value="error">Errors</option><option value="problems">Warnings and errors</option></select><button onClick={()=>setPaused(value=>!value)}>{paused?'Resume':'Pause'}</button></div>
 <p className="log-status" role="status">{paused?'Auto-refresh paused':resource.data?resource.data.pod?resource.data.pod+' · Updated '+new Date(resource.data.updatedAt).toLocaleTimeString()+' · Latest 500 lines · Refreshes every 5 seconds':'Waiting for an Odoo pod…':resource.error?'Logs unavailable.':'Loading logs…'}{resource.data&&' · '+visible.length+' matching entries'}</p>
 {resource.error&&<p className="log-status log-error-message" role="alert">{resource.error} {resource.data?'Showing the last successful read. ':''}{!paused&&<button className="link" onClick={()=>void resource.refresh()}>Retry</button>}</p>}
 <pre className="log-output" ref={output} tabIndex={0} aria-label="Odoo log output" onScroll={e=>{const node=e.currentTarget;atEnd.current=node.scrollHeight-node.scrollTop-node.clientHeight<30;}}>{!resource.data&&resource.loading&&!paused?<span className="history-loading" role="status"><span className="history-loading-spinner" aria-hidden="true"/>Loading logs…</span>:visible.length?visible.map((entry,index)=><span key={index} className={'log-entry log-'+entry.severity}>{entry.lines.join('\n')+'\n'}</span>):resource.data?.entries.length?'No matching log entries.':paused&&!resource.data?'Auto-refresh paused. Resume to read logs.':'No Odoo logs available.'}</pre>
 </section>;
}
