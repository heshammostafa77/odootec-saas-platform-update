import {useMemo,useState} from 'react';
import type {Project} from './projects';
import {useRemote} from './useRemote';
import {filterAudit,pageCount,pageOf,parseAudit,sortAudit,stageText,users,utc,type AuditFilter,type AuditSort} from './audit-data';

const columns:[AuditSort,string][]=[['at','Date (UTC)'],['login','User'],['stage','Stage'],['action','Action'],['result','Result']];
const resultText={done:'Done',refused:'Refused',failed:'Failed'} as const;

// Project → Audit Logs: who did what, when and where (Odoo.sh style). Admins see the whole project;
// Developers see their own actions. The last 30 days on screen; Admins download up to 90 days as CSV.
export function AuditLogs({project,demo}:{project:Project;demo:boolean}){
 const resource=useRemote('/api/project-audit?'+new URLSearchParams({project:project.name}),parseAudit,60000,demo),data=resource.data;
 const [filter,setFilter]=useState<AuditFilter>({text:'',user:'',stage:'',result:''});
 const [sort,setSort]=useState<{by:AuditSort;descending:boolean}>({by:'at',descending:true});
 const [page,setPage]=useState(1);
 const shown=useMemo(()=>data?sortAudit(filterAudit(data.rows,filter),sort.by,sort.descending):[],[data,filter,sort]);
 const pages=pageCount(shown),current=Math.min(page,pages);
 const change=(next:Partial<AuditFilter>)=>{setFilter(old=>({...old,...next}));setPage(1);};
 const order=(by:AuditSort)=>{setSort(old=>({by,descending:old.by===by?!old.descending:by==='at'}));setPage(1);};
 if(!data&&resource.loading)return <section className="audit-page" aria-busy="true"><div className="history-loading" role="status"><span className="history-loading-spinner" aria-hidden="true"/>Loading audit logs…</div></section>;
 return <section className="audit-page" aria-labelledby="audit-title">
  <header className="audit-head"><div><h1 id="audit-title">Audit Logs</h1>
   <p>{data?.own?'Your own actions in this project':'Actions in this project'} during the last {data?.days??30} days: who did what, when and where. Refused attempts are included. Entries are kept for {data?.retentionDays??90} days.</p></div>
   {data&&!data.own&&<a className="audit-export" href={'/api/project-audit/export?'+new URLSearchParams({project:project.name})} download>Download CSV ({data.retentionDays} days)</a>}
  </header>
  {resource.error&&<p className="status error" role="alert">{resource.error} <button className="link" onClick={()=>void resource.refresh()}>Retry</button></p>}
  {data&&<>
   <div className="audit-filters" role="search">
    <input type="search" aria-label="Search audit logs" placeholder="Search user, action or details…" value={filter.text} onChange={e=>change({text:e.target.value})}/>
    {!data.own&&<select aria-label="User" value={filter.user} onChange={e=>change({user:e.target.value})}><option value="">All users</option>{users(data.rows).map(u=><option key={u} value={u}>{u}</option>)}</select>}
    <select aria-label="Stage" value={filter.stage} onChange={e=>change({stage:e.target.value})}><option value="">All stages</option>{['Production','Staging','Development','Project'].map(s=><option key={s}>{s}</option>)}</select>
    <select aria-label="Result" value={filter.result} onChange={e=>change({result:e.target.value as AuditFilter['result']})}><option value="">All results</option><option value="done">Done</option><option value="refused">Refused</option><option value="failed">Failed</option></select>
   </div>
   {shown.length?<div className="audit-table-wrap"><table className="audit-table">
    <thead><tr>{columns.map(([by,label])=><th key={by} scope="col" aria-sort={sort.by===by?(sort.descending?'descending':'ascending'):'none'}><button type="button" onClick={()=>order(by)}>{label}{sort.by===by&&<span aria-hidden="true">{sort.descending?' ↓':' ↑'}</span>}</button></th>)}<th scope="col">Extra information</th></tr></thead>
    <tbody>{pageOf(shown,current).map(r=><tr key={r.id}>
     <td className="audit-time"><time dateTime={r.at}>{utc(r.at)}</time></td><td>{r.login||'—'}</td><td>{stageText(r)}</td><td>{r.action}</td>
     <td><span className={'audit-result audit-result--'+r.result}>{resultText[r.result]}</span></td><td className="audit-detail">{r.detail||'—'}</td></tr>)}</tbody>
   </table></div>:<p className="audit-empty" role="status">{data.rows.length?'No entries match these filters.':'No actions recorded in the last '+data.days+' days.'}</p>}
   {pages>1&&<nav className="audit-pages" aria-label="Audit log pages"><button type="button" disabled={current<=1} onClick={()=>setPage(current-1)}>‹ Previous</button><span>Page {current} of {pages} · {shown.length} entries</span><button type="button" disabled={current>=pages} onClick={()=>setPage(current+1)}>Next ›</button></nav>}
  </>}
 </section>;
}
