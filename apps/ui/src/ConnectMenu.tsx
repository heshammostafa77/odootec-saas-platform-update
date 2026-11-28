import {useEffect,useRef,useState} from 'react';
import {useRemote} from './useRemote';
import {canConnectAs,connectAsHref,connectUsersUrl,filterConnectUsers,parseConnectUsers} from './connect-as';

// Connect plus a ▾ menu to Connect as another Odoo user (project Admins; the owner on SaaS).
export function ConnectMenu({href,project,branch,allowed,demo,label='Connect ↗',className='connect'}:{href:string;project:string;branch:string;allowed:boolean;demo:boolean;label?:string;className?:string}){
  const [open,setOpen]=useState(false),[query,setQuery]=useState(''),box=useRef<HTMLDivElement>(null);
  const menu=allowed&&canConnectAs(href);
  const users=useRemote(connectUsersUrl(project,branch),parseConnectUsers,0,demo,'',menu&&open,15000);
  useEffect(()=>{if(!open)return;const close=(e:MouseEvent)=>{if(!box.current?.contains(e.target as Node))setOpen(false);};const key=(e:KeyboardEvent)=>{if(e.key==='Escape')setOpen(false);};document.addEventListener('mousedown',close);document.addEventListener('keydown',key);return()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',key);};},[open]);
  if(!menu)return <a className={className} href={href} target="_blank" rel="noopener noreferrer">{label}</a>;
  const list=users.data?filterConnectUsers(users.data.users,query):[];
  return <div className="connect-split" ref={box}>
    <a className={className+' connect-main'} href={href} target="_blank" rel="noopener noreferrer" title="Open Odoo as the administrator">{label}</a>
    <button type="button" className={className+' connect-toggle'} aria-haspopup="menu" aria-expanded={open} aria-label="Connect as another Odoo user" onClick={()=>setOpen(!open)}>▾</button>
    {open&&<div className="connect-menu" role="menu" aria-label="Connect as">
      <p className="connect-menu-title">Connect as…</p>
      {users.loading&&!users.data&&<p className="connect-menu-note" role="status">Loading Odoo users…</p>}
      {users.error&&<p className="connect-menu-note error" role="alert">{users.error}</p>}
      {users.data&&!users.data.supported&&<p className="connect-menu-note">Connect as needs a newer platform module in this environment. Staging gets it with its next build once Production has it; Production gets it with a platform image update.</p>}
      {users.data?.supported&&<>
        <input className="connect-menu-search" type="search" placeholder="Search name or login" aria-label="Search Odoo users" value={query} onChange={e=>setQuery(e.target.value)} autoFocus/>
        <ul>{list.map(u=><li key={u.id}><a role="menuitem" href={connectAsHref(href,u)} target="_blank" rel="noopener noreferrer" onClick={()=>setOpen(false)}>
          <span className="connect-user-name">{u.name}</span><span className="connect-user-login">{u.login}</span>
          <span className={'connect-user-kind'+(u.share?' is-portal':'')}>{u.admin?'Administrator':u.share?'Portal':'Internal'}</span></a></li>)}</ul>
        {!list.length&&<p className="connect-menu-note">No matching active users.</p>}
        {users.data.limited&&<p className="connect-menu-note">Showing the first 500 users; search to narrow.</p>}
        <p className="connect-menu-note">Opens Odoo signed in as that user. Users with two-factor sign-in cannot be opened this way.</p>
      </>}
    </div>}
  </div>;
}
