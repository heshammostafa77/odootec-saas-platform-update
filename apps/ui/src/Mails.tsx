import {useCallback,useMemo,useState} from 'react';
import {useRemote} from './useRemote';
import {mailStateLabel,mailText,parseMailBody,parseMails,type Mail} from './staging-mails';

// Staging only: the messages the neutralized database would have sent (it cannot send mail).
export function Mails({project,branch,demo}:{project:string;branch:string;demo:boolean}){
 const query=new URLSearchParams({project,branch});
 const list=useRemote('/api/project-mails?'+query,parseMails,15000,demo,'',true,20000);
 const [open,setOpen]=useState<number|null>(null);
 const data=list.data;
 return <section className="staging-mails" aria-label="Staging mails">
  <div className="mails-toolbar"><h2>Mails</h2><button type="button" className="link" onClick={()=>void list.refresh()}>Refresh</button></div>
  <p className="history-context">Staging cannot send mail. Messages it would have sent are kept in its database and shown here, newest first, until its data is replaced (Rebuild with fresh data, Load a Production backup or Import Database).</p>
  {list.error&&<p className="status error" role="alert">{list.error} <button className="link" onClick={()=>void list.refresh()}>Retry</button></p>}
  {!data&&list.loading&&<p role="status">Loading mails…</p>}
  {data&&!data.installed&&<p className="project-data">The Mail app (Discuss) is not installed in this Staging database, so there is no mail queue.</p>}
  {data&&data.installed&&!data.mails.length&&<p className="project-data">No mail yet. Actions in this Staging environment that send mail (invitations, password resets, quotations) appear here.</p>}
  {data&&data.mails.length>0&&<>{data.total>data.mails.length&&<p className="mails-note">Showing the newest {data.mails.length} of {data.total} messages.</p>}
   <ul className="mail-list">{data.mails.map(mail=><MailRow key={mail.id} mail={mail} project={project} branch={branch} demo={demo} open={open===mail.id} onToggle={()=>setOpen(open===mail.id?null:mail.id)}/>)}</ul></>}
 </section>;
}

function MailRow({mail,project,branch,demo,open,onToggle}:{mail:Mail;project:string;branch:string;demo:boolean;open:boolean;onToggle:()=>void}){
 const parseBody=useCallback((value:unknown)=>parseMailBody(value,mail.id),[mail.id]);
 const body=useRemote('/api/project-mails?'+new URLSearchParams({project,branch,id:String(mail.id)}),parseBody,0,demo,'',open,20000);
 const content=useMemo(()=>body.data!==undefined?mailText(body.data):null,[body.data]);
 const when=Number.isFinite(Date.parse(mail.date+'Z'))?new Date(mail.date+'Z').toLocaleString():mail.date;
 return <li className={'mail-item'+(open?' is-open':'')}>
  <button type="button" className="mail-summary" aria-expanded={open} onClick={onToggle}>
   <span className="mail-subject">{mail.subject||'(no subject)'}</span><span className="mail-to">To: {mail.to||'(no recipient)'}</span>
   <span className="mail-meta"><time>{when}</time> · <span className={'mail-state mail-state--'+(mail.state||'unknown')}>{mailStateLabel(mail.state)}</span>{mail.attachments.length>0&&<> · {mail.attachments.length} attachment{mail.attachments.length===1?'':'s'}</>}</span>
  </button>
  {open&&<div className="mail-detail">
   <dl><dt>From</dt><dd>{mail.from||'—'}</dd><dt>To</dt><dd>{mail.to||'(no recipient: the message has no address)'}</dd>{mail.cc&&<><dt>Cc</dt><dd>{mail.cc}</dd></>}{mail.model&&<><dt>Record</dt><dd>{mail.model}{mail.resId?' #'+mail.resId:''}</dd></>}{mail.attachments.length>0&&<><dt>Attachments</dt><dd>{mail.attachments.join(', ')}</dd></>}</dl>
   {body.error&&<p role="alert" className="status error">{body.error}</p>}
   {!content&&!body.error&&<p role="status">Loading message…</p>}
   {content&&<><pre className="mail-body">{content.text||'(empty message)'}</pre>
    {content.links.length>0&&<details open><summary>Links in this message ({content.links.length})</summary><ul className="mail-links">{content.links.map(l=><li key={l.href}><a href={l.href} target="_blank" rel="noopener noreferrer">{l.text}</a>{l.text!==l.href&&<small> {l.href}</small>}</li>)}</ul></details>}</>}
  </div>}
 </li>;
}
