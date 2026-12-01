import {useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useRemote} from './useRemote';
import {filterLogs,parseOdooLogs,type Level} from './odoo-logs';

const sourceLabels = {
  odoo: 'odoo.log',
  pip: 'pip.log',
  import: 'import-database.log'
};
type LogSource = keyof typeof sourceLabels;

// odooOnly: a Development instance has the Odoo log only (no dependency check or import logs).
export function OdooLogs({project,branch,demo,canReadImports,saas=false,odooOnly=false}:{project:string;branch:string;demo:boolean;canReadImports:boolean;saas?:boolean;odooOnly?:boolean}){
  const [source,setSource]=useState<LogSource>('odoo');
  const [search,setSearch]=useState(''),[level,setLevel]=useState<Level>('all'),[paused,setPaused]=useState(false);
  const resource=useRemote((saas?'/api/saas-subscription-logs?':'/api/project-logs?')+new URLSearchParams({project,branch,source}),parseOdooLogs,5000,demo,'',!paused,12000);
  const visible=useMemo(()=>filterLogs(resource.data?.entries||[],level,search),[resource.data,level,search]);
  const output=useRef<HTMLPreElement>(null),atEnd=useRef(true);

  useLayoutEffect(()=>{
    const node=output.current;
    if(node&&atEnd.current)node.scrollTop=node.scrollHeight;
  },[visible]);

  const data=resource.data;
  const refreshed=data&&'Updated '+new Date(data.updatedAt).toLocaleTimeString()+' · Refreshes every 5 seconds';
  const status=paused?'Auto-refresh paused':data
    ? source==='odoo'
      ? data.pod?data.pod+' · Latest 500 lines, health checks hidden · '+refreshed:'Waiting for an Odoo pod…'
      : [data.context,refreshed].filter(Boolean).join(' · ')
    : resource.error?'Logs unavailable.':'Loading logs…';

  return <section className="odoo-logs" aria-label="Branch logs">
    <div className="log-tools">
      <label htmlFor="branch-log-source">Available logs</label>
      <select id="branch-log-source" value={source} onChange={e=>{
        setSource(e.target.value as LogSource);
        setSearch('');
        setLevel('all');
        atEnd.current=true;
      }}>
        <option value="odoo">{sourceLabels.odoo}</option>
        {!saas&&!odooOnly&&<option value="pip">{sourceLabels.pip}</option>}
        {canReadImports&&<option value="import">{sourceLabels.import}</option>}
      </select>
      <input type="search" aria-label="Search logs" placeholder="Search logs…" value={search} onChange={e=>setSearch(e.target.value)}/>
      <select aria-label="Log severity" value={level} onChange={e=>setLevel(e.target.value as Level)}>
        <option value="all">All levels</option>
        <option value="warning">Warnings</option>
        <option value="error">Errors</option>
        <option value="problems">Warnings and errors</option>
      </select>
      <button onClick={()=>setPaused(value=>!value)}>{paused?'Resume':'Pause'}</button>
    </div>
    <p className="log-status" role="status">{status}{data&&' · '+visible.length+' matching entries'}</p>
    {resource.error&&<p className="log-status log-error-message" role="alert">
      {resource.error} {data?'Showing the last successful read. ':''}
      {!paused&&<button className="link" onClick={()=>void resource.refresh()}>Retry</button>}
    </p>}
    <pre className="log-output" ref={output} tabIndex={0} aria-label={sourceLabels[source]} onScroll={e=>{
      const node=e.currentTarget;
      atEnd.current=node.scrollHeight-node.scrollTop-node.clientHeight<30;
    }}>{!data&&resource.loading&&!paused
      ? <span className="history-loading" role="status"><span className="history-loading-spinner" aria-hidden="true"/>Loading logs…</span>
      : visible.length
        ? visible.map((entry,index)=><span key={index} className={'log-entry log-'+entry.severity}>{entry.lines.join('\n')+'\n'}</span>)
        : data?.entries.length?'No matching log entries.'
          : paused&&!data?'Auto-refresh paused. Resume to read logs.'
            : data?.message||'No log entries are available.'}</pre>
  </section>;
}
