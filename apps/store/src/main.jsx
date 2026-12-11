import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { activeRollout, rolloutHeading, rolloutSummary, rolloutTargets, showRollout } from './rollout-view.js';
import { createRoot } from 'react-dom/client';
import './style.css';
import './console/console.css';
import logoUrl from './console/odootec-logo.png';
import { MetricCharts, Monitoring } from './monitoring.jsx';
import { api, Icon, useTheme } from './ui.jsx';
import { KitPreview } from './kit-preview.jsx';
import { loadPrices, usePrices } from './prices.js';
import { ProvisioningLog } from './provisioning-log.jsx';
import { splitSubscriptions } from './subscription-groups.js';
import { AuthShell, Home, OdooAddress, RequestWizard, SiteHeader, SolutionPage, kits, planPrice, money, suggestAddress } from './site.jsx';

const products = {
  construction:{ name:'Odoo Construction SaaS Kit', summary:'Manage construction projects in one hosted Odoo workspace.', workflow:'Project planning and cost tracking' },
  property:{ name:'Odoo Property Management Kit', summary:'Organize property operations in one hosted Odoo workspace.', workflow:'Lease and maintenance workflows' },
  fund:{ name:'Odoo Fund Management Kit', summary:'Bring fund operations and reporting into one hosted Odoo workspace.', workflow:'Fund operations and portfolio reporting' }
};
// Finished requests: hidden from the Requests queue by default, still listed under All statuses.
const closedStatuses = ['retired','deleted','declined'];
const statusLabels = { review:'Awaiting review', declined:'Declined', provisioning:'Provisioning', ready:'Ready', failed:'Needs attention', retired:'Retired', deleted:'Deleted', suspended:'Suspended', expired:'Expired' };
const moneylessTerms = [1,3,6,12,24];
const hostname = value => {
  try { return new URL(value).hostname; }
  catch { return ''; }
};
const date = value => value ? new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(value)) : '—';
const shortDate = value => value ? new Intl.DateTimeFormat(undefined,{dateStyle:'medium'}).format(new Date(value)) : '—';
const daysUntil = value => Math.ceil((new Date(value).getTime()-Date.now())/86400000);
const plural = (count,word) => count+' '+word+(count===1?'':'s');
// Licence labels (docs/LICENCE-ENFORCEMENT.md): over the user limit, expiring within 14 days, expired, suspended.
function licenceFlags({seats,activeUsers,expiresAt,violations}) {
  const flags=[], list=violations || [];
  const seatsV=list.find(v=>v.reason==='seats'), expiryV=list.find(v=>v.reason==='expiry');
  if (seatsV?.state==='suspended') flags.push({label:'Suspended: user limit',tone:'bad'});
  else if (seatsV || (activeUsers ?? 0)>seats) flags.push({label:'Over user limit',tone:'bad',
    detail:(activeUsers ?? seatsV?.activeUsers)+' active users for '+seats+' included'+(seatsV?' · suspends '+date(seatsV.deadline):'')});
  if (expiryV?.state==='suspended') flags.push({label:'Suspended: expired',tone:'bad'});
  else if (expiresAt && daysUntil(expiresAt)<=0) flags.push({label:'Expired',tone:'bad',detail:'Expired '+date(expiresAt)+(expiryV?' · suspends '+date(expiryV.deadline):'')});
  else if (expiresAt && daysUntil(expiresAt)<=14) flags.push({label:'Expires in '+plural(daysUntil(expiresAt),'day'),tone:'warn',detail:'Expires '+date(expiresAt)});
  return flags;
}
function LicenceFlags({flags}) {
  return flags.length ? <span className="licence-flags">{flags.map(flag=><span key={flag.label} className="badge" data-tone={flag.tone} title={flag.detail}>{flag.label}</span>)}</span> : null;
}
function UsersCount({activeUsers,seats}) {
  const over=activeUsers!=null && activeUsers>seats;
  return <span className="users-count" data-over={over} title="Active Odoo users / included users">
    {activeUsers ?? '—'}<span className="muted"> / {seats}</span>{over && <span className="visually-hidden"> (over the limit)</span>}</span>;
}

function useData(path, interval=0) {
  const [state,setState] = useState({ data:null,error:'' });
  const [version,reload] = useState(0);
  useEffect(() => {
    if (!path) return;
    let active = true;
    let running = false;
    const refresh = async () => {
      if (running) return;
      running = true;
      try { const data = await api(path); if (active) setState({data,error:'',path}); }
      catch (error) { if (active) setState(previous => ({data:previous.path===path ? previous.data : null,error:error.message,path})); }
      finally { running = false; }
    };
    void refresh();
    const timer = interval ? setInterval(refresh,interval) : null;
    return () => { active=false; clearInterval(timer); };
  },[path,interval,version]);
  return {...state,reload:()=>reload(value=>value+1)};
}

async function signOut() { try { await api('/session',{method:'DELETE'}); location.assign('/'); } catch { alert('Could not sign out. Try again.'); } }
const statusTones = { ready:'ok', provisioning:'info', review:'warn', suspended:'warn', failed:'bad', declined:'mute', retired:'mute', deleted:'mute', expired:'mute' };
function Status({value}) { return <span className={'status '+value} data-tone={statusTones[value] || 'mute'}>{statusLabels[value] || value}</span>; }
function ErrorNotice({message}) { return message && <p className="error" role="alert">{message}</p>; }
function Auth({mode,domain}) {
  const [state,setState] = useState({busy:false,error:'',done:false});
  const signIn = mode==='sign-in', create=mode==='create-account', forgot=mode==='forgot-password';
  const [address,setAddress]=useState('');
  const [edited,setEdited]=useState(false);
  const title=signIn?'Welcome back':create?'Create your account':forgot?'Reset your password':'Choose a new password';
  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setState({busy:true,error:'',done:false});
    try {
      const path=signIn?'/session':create?'/accounts':forgot?'/password/request':'/password/reset';
      const result=await api(path,{method:'POST',body:JSON.stringify({...fields,...(!signIn&&!create&&!forgot && {token:location.hash.slice(1)})})});
      if (create) {
        // Finish on /verify-email, possibly in another tab: remember where the order flow continues.
        const next=location.pathname==='/request' ? location.pathname+location.search : new URLSearchParams(location.search).get('next');
        try { if (next && /^\/request(?:\?|$)/.test(next)) localStorage.setItem('store.signup.next',next); } catch { /* optional */ }
        setState({busy:false,error:'',done:true});
        return;
      }
      if (result?.account) {
        if (signIn && location.pathname==='/account') {
          location.reload();
          return;
        }
        const next=location.pathname==='/request' ? location.pathname+location.search : new URLSearchParams(location.search).get('next');
        location.assign(next && /^\/request(?:\?|$)/.test(next) ? next : result.account.role==='admin'?'/admin':'/account');
      } else if (!forgot) location.assign('/sign-in');
      else setState({busy:false,error:'',done:true});
    } catch (error) { setState({busy:false,error:error.message,done:false}); }
  }
  return <AuthShell title={title} subtitle={signIn?'Sign in to manage your Odoo subscriptions.':create?'One account for all your OdooTec subscriptions.':forgot?'We will email you a link to choose a new password.':'Choose a strong password of at least 12 characters.'}>
    {state.done ? <p role="status">{create ? 'Check your email. A link to finish creating your account will arrive shortly; it is valid for 24 hours.' :
      'If an account uses this email, a reset link will arrive shortly.'}</p> : <form className="form" onSubmit={submit}>
      {create && <label><span>Full name <span className="muted">(optional)</span></span><input name="fullName" dir="auto" autoComplete="name" maxLength="100"/></label>}
      {create && <label>Company name<input name="company" dir="auto" autoComplete="organization" minLength="2" maxLength="100" required
        onChange={e=>{if (!edited) setAddress(suggestAddress(e.target.value));}}/></label>}
      {create && domain && <OdooAddress domain={domain} value={address} onChange={value=>{setEdited(true);setAddress(value);}}/>}
      {(signIn||create||forgot) && <label>Email address<input name="email" type="email" maxLength="254" autoComplete="email" required/></label>}
      {!forgot && <label>Password<input name="password" type="password" autoComplete={signIn?'current-password':'new-password'} minLength={signIn?undefined:12} maxLength="128" required/></label>}
      <ErrorNotice message={state.error}/><button className="button primary" disabled={state.busy}>{state.busy?'Please wait…':signIn?'Sign in':create?'Create account':forgot?'Send reset link':'Set password'}</button>
    </form>}
    <p className="auth-links">{signIn && <a href="/forgot-password">Forgot password?</a>}<a href={signIn?'/create-account'+(location.pathname==='/request'?'?next='+encodeURIComponent(location.pathname+location.search):location.search):'/sign-in'}>{signIn?'New here? Create an account':'Back to sign in'}</a></p>
  </AuthShell>;
}
function VerifyEmail() {
  // The emailed link and the password chosen at sign-up together finish the account (security audit run 5).
  const [token]=useState(()=>decodeURIComponent(location.hash.slice(1)));
  const [state,setState]=useState({busy:false,error:''});
  useEffect(()=>{ history.replaceState(null,'','/verify-email'); },[]);
  async function submit(event) {
    event.preventDefault();
    setState({busy:true,error:''});
    let next=null;
    try { next=localStorage.getItem('store.signup.next'); } catch { /* optional */ }
    try {
      await api('/accounts/verify',{method:'POST',body:JSON.stringify({token,password:new FormData(event.currentTarget).get('password')})});
      try { localStorage.removeItem('store.signup.next'); } catch { /* optional */ }
      location.replace(next && /^\/request(?:\?|$)/.test(next) ? next : '/account');
    } catch (error) { setState({busy:false,error:error.message}); }
  }
  return <AuthShell title="Confirm your email" subtitle="Enter the password you chose when you created the account.">
    <form className="form" onSubmit={submit}>
      <label>Password<input name="password" type="password" autoComplete="current-password" maxLength="128" required autoFocus/></label>
      <ErrorNotice message={state.error}/><button className="button primary" disabled={state.busy}>{state.busy?'Please wait…':'Finish creating account'}</button>
    </form>
    <p className="auth-links"><a href="/create-account">Create account again</a><a href="/sign-in">Sign in</a></p>
  </AuthShell>;
}
const termLabel = months => months + (months === 1 ? ' month' : ' months');

function Facts({items}) {
  return <dl className="dashboard-facts">{items.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

const initials = value => (value || '?').trim().split(/[\s@._-]+/).filter(Boolean).slice(0,2).map(part=>part[0]).join('').toUpperCase() || '?';
const hue = value => [...(value || '')].reduce((sum,char)=>sum+char.charCodeAt(0),0)%4;
function Avatar({name,small=false}) { return <span className={'avatar'+(small?' small':'')} data-hue={hue(name)} aria-hidden="true">{initials(name)}</span>; }


function NavItem({item}) {
  const content=<><Icon name={item.icon}/><span>{item.label}</span>
    {item.count>0 && <span className="console-count" data-tone={item.tone} aria-label={item.count+' '+(item.countLabel || 'waiting')}>{item.count}</span>}</>;
  return item.href ? <a className="console-nav-item" href={item.href} aria-current={item.current?'page':undefined}>{content}</a>
    : <button type="button" className="console-nav-item" aria-current={item.current?'page':undefined} onClick={item.onClick}>{content}</button>;
}

function Workspace({account, nav, crumbs=[], children}) {
  const [menu,setMenu]=useState(false);
  const [dark,toggleTheme]=useTheme();
  const admin=location.pathname.startsWith('/admin');
  const name=account.full_name || account.company || account.email;
  useEffect(()=>{
    if (!menu) return;
    const close=event=>{ if (event.key==='Escape') setMenu(false); };
    window.addEventListener('keydown',close);
    return ()=>window.removeEventListener('keydown',close);
  },[menu]);
  return <div className="console" data-menu={menu?'open':undefined}>
    <aside className="console-sidebar" id="console-sidebar">
      <a href={admin?'/admin':'/account'} className="console-logo"><img src={logoUrl} alt="OdooTec" width="95" height="44"/><span>{admin?'Admin':'Cloud'}</span></a>
      <nav className="console-nav" aria-label="Workspace navigation">
        {nav.map(group=><div className="console-nav-group" key={group.label}>
          <p className="console-nav-label">{group.label}</p>
          {group.items.map(item=><NavItem key={item.label} item={item}/>)}
        </div>)}
      </nav>
      <div className="console-account">
        <Avatar name={name}/>
        <div><strong dir="auto">{name}</strong><small dir="ltr">{account.email}</small></div>
        <button type="button" className="icon-button" onClick={signOut} title="Sign out"><Icon name="logout" label="Sign out"/></button>
      </div>
    </aside>
    <div className="console-scrim" onClick={()=>setMenu(false)}/>
    <div className="console-main">
      <header className="console-topbar">
        <button type="button" className="icon-button console-menu-button" aria-expanded={menu} aria-controls="console-sidebar"
          onClick={()=>setMenu(value=>!value)}><Icon name="menu" label="Menu"/></button>
        <div className="console-crumbs">{crumbs.map((crumb,index)=><React.Fragment key={index}>
          {index>0 && <Icon name="chevronRight"/>}
          {index===crumbs.length-1 ? <strong dir="auto">{crumb.label}</strong> : crumb.href ? <a href={crumb.href}>{crumb.label}</a> : <span>{crumb.label}</span>}
        </React.Fragment>)}</div>
        <div className="console-topbar-actions">
          {account.role==='admin' && <a className="console-link" href={admin?'/account':'/admin'}><Icon name={admin?'layers':'shield'}/><span>{admin?'My subscription':'Administration'}</span></a>}
          <a className="console-link" href="/"><Icon name="bag"/><span>Store</span></a>
          <button type="button" className="icon-button" onClick={toggleTheme} title={dark?'Use light theme':'Use dark theme'}>
            <Icon name={dark?'sun':'moon'} label={dark?'Use light theme':'Use dark theme'}/></button>
        </div>
      </header>
      <main className="console-content">{children}</main>
    </div>
  </div>;
}

function PageHead({eyebrow, title, description, actions, meta}) {
  return <div className="page-head">
    <div>{eyebrow && <p className="page-eyebrow">{eyebrow}</p>}<h1>{title}</h1>
      {description && <p className="page-description">{description}</p>}
      {meta && <div className="page-meta">{meta}</div>}
    </div>
    {actions && <div className="page-actions">{actions}</div>}
  </div>;
}
function WorkspaceHeading({section, title, description, action}) { return <PageHead eyebrow={section} title={title} description={description} actions={action}/>; }

function Empty({icon='inbox', title, children, action}) {
  return <div className="empty-state"><Icon name={icon}/><strong>{title}</strong>{children && <p>{children}</p>}{action}</div>;
}
function Loading({label='Loading…', rows=4}) {
  return <div className="skeleton" role="status" aria-label={label}>{Array.from({length:rows},(_,index)=><i key={index}/>)}</div>;
}
function Pagination({page, hasMore, busy=false, onChange}) {
  if (page<=1 && !hasMore) return null;
  return <nav className="pagination" aria-label="Pages">
    <button type="button" className="button small" disabled={page===1 || busy} onClick={()=>onChange(page-1)}><Icon name="chevronLeft"/>Previous</button>
    <span>Page {page}</span>
    <button type="button" className="button small" disabled={!hasMore || busy} onClick={()=>onChange(page+1)}>Next<Icon name="chevronRight"/></button>
  </nav>;
}

// Styled replacement for window.confirm(): resolves true when the action is confirmed.
function useConfirm() {
  const dialog=useRef(null);
  const resolver=useRef(null);
  const [options,setOptions]=useState(null);
  useEffect(()=>{ if (options && !dialog.current?.open) dialog.current?.showModal(); },[options]);
  const finish=value=>{ dialog.current?.close(); setOptions(null); resolver.current?.(value); resolver.current=null; };
  const ask=next=>new Promise(resolve=>{ resolver.current=resolve; setOptions(next); });
  const element=options && <dialog ref={dialog} className="console-dialog" data-tone={options.tone} aria-labelledby="console-dialog-title"
    onCancel={event=>{ event.preventDefault(); finish(false); }}>
    <form method="dialog" onSubmit={event=>{ event.preventDefault(); finish(true); }}>
      <div className="dialog-icon"><Icon name={options.icon || 'alert'}/></div>
      <h2 id="console-dialog-title">{options.title}</h2>
      <p>{options.message}</p>
      <div className="actions">
        <button type="button" className="button ghost" onClick={()=>finish(false)}>Cancel</button>
        <button className={'button '+(options.tone==='bad'?'danger solid':'primary')} autoFocus>{options.confirm}</button>
      </div>
    </form>
  </dialog>;
  return [element,ask];
}

function Tabs({label, tabs, value, onChange}) {
  const refs=useRef(new Map());
  function key(event,index) {
    const step={ArrowRight:1,ArrowLeft:-1}[event.key];
    if (!step) return;
    event.preventDefault();
    const next=tabs[(index+step+tabs.length)%tabs.length];
    onChange(next.id);
    refs.current.get(next.id)?.focus();
  }
  return <div className="tabs" role="tablist" aria-label={label}>{tabs.map((tab,index)=><button key={tab.id} type="button" role="tab"
    id={'tab-'+tab.id} aria-controls={'panel-'+tab.id} aria-selected={value===tab.id} tabIndex={value===tab.id?0:-1}
    className={tab.danger?'danger-tab':undefined} ref={node=>{ if (node) refs.current.set(tab.id,node); else refs.current.delete(tab.id); }}
    onClick={()=>onChange(tab.id)} onKeyDown={event=>key(event,index)}>{tab.icon && <Icon name={tab.icon}/>}{tab.label}</button>)}</div>;
}

function OdooLink({url}) {
  return url && <a className="button primary" href={url} target="_blank" rel="noreferrer">Open Odoo<Icon name="external"/></a>;
}

function InstanceDetails({id}) {
  const {data,error}=useData('/subscriptions/'+id+'/details',30000);
  const [section,setSection]=useState('Overview');
  const [level,setLevel]=useState('all');
  const details=data?.details;
  const logs=details?.logs || [];
  const visibleLogs=logs.filter(log=>level==='all' || (level==='ERROR' ? ['ERROR','CRITICAL'].includes(log.level) : log.level===level));
  const pending=!data&&!error;
  return <section className="instance-details" aria-label="Instance details">
    <Tabs label="Instance details sections" value={section} onChange={setSection} tabs={[
      {id:'Overview',label:'Overview',icon:'grid'},{id:'Monitoring',label:'Monitoring',icon:'activity'},
      {id:'Backups',label:'Backups',icon:'database'},{id:'Logs',label:'Logs',icon:'file'}]}/>
    <ErrorNotice message={error}/>
    {pending && <div className="panel flush"><Loading label="Loading instance details…"/></div>}
    {data && <div role="tabpanel" id={'panel-'+section} aria-labelledby={'tab-'+section}>
      {['Overview','Monitoring'].includes(section) && <Monitoring monitoring={details?.monitoring} expanded={section==='Monitoring'}/>}
      {['Overview','Backups'].includes(section) && <section className="panel">
        <div className="dashboard-toolbar"><h3>Latest backup</h3>{section==='Overview' && <button className="link-button" onClick={()=>setSection('Backups')}>View backups</button>}</div>
        <p className={details?.backup?.completedAt?'metric':'muted'}>{details?.backup?.completedAt ? date(details.backup.completedAt) : 'No successful backup reported.'}</p>
      </section>}
      {['Overview','Logs'].includes(section) && <section className="panel dashboard-logs">
        <div className="dashboard-toolbar"><h3>Recent Odoo logs</h3>{section==='Overview'
          ? <button className="link-button" onClick={()=>setSection('Logs')}>View all logs</button>
          : <select aria-label="Log severity" value={level} onChange={event=>setLevel(event.target.value)}><option value="all">All levels</option><option value="WARNING">Warnings</option><option value="ERROR">Errors</option></select>}</div>
        {(section==='Overview' ? logs.slice(0,3) : visibleLogs).length
          ? <ul className="log-entries">{(section==='Overview' ? logs.slice(0,3) : visibleLogs).map((log,i)=><li key={i}><strong data-level={log.level}>{log.level}</strong><span>{log.message}</span></li>)}</ul>
          : <p className="muted">{logs.length?'No recent logs match this filter.':'No logs available.'}</p>}
      </section>}
    </div>}
  </section>;
}

function ActivitySteps({steps}) {
  return <ol className="workspace-steps">{steps.map(([label,detail,state])=><li key={label} data-state={state}>
    <strong>{label}</strong>{detail && <span>{detail}</span>}
  </li>)}</ol>;
}

const subscriptionLabel=row=>(row.company_name || products[row.solution]?.name || row.solution)+' · '+date(row.requested_at);

function Account({account}) {
  const {data,error}=useData('/subscriptions',10000);
  const [id,setId]=useState(new URLSearchParams(location.search).get('subscription'));
  const [screen,setScreen]=useState(new URLSearchParams(location.search).get('view')==='health'?'Instance health':'My subscription');
  const all=data?.subscriptions || [];
  // Retired, deleted and declined subscriptions stay reachable but are hidden until asked for.
  const {active,closed}=splitSubscriptions(all);
  const linkedClosed=closed.some(row=>row.id===id);
  const [showClosed,setShowClosed]=useState(false);
  const listClosed=showClosed || linkedClosed || !active.length;
  const rows=listClosed ? [...active,...closed] : active;
  const selected=rows.find(row=>row.id===id) || active[0] || rows[0];
  const lifecyclePath=selected?.status==='ready'?'/subscriptions/'+selected.id+'/lifecycle':null;
  const lifecycle=useData(lifecyclePath,10000);
  const hasLifecycle=Boolean(lifecycle.data && lifecycle.data.subscriptionId===selected?.id && !lifecycle.error);
  const currentLifecycle=hasLifecycle?lifecycle.data.lifecycle:null;
  const status=currentLifecycle?.suspended?'suspended':currentLifecycle?.expired?'expired':selected?.status;
  const ready=status==='ready' && hasLifecycle && (!currentLifecycle || currentLifecycle.ready);
  const url=ready && selected.instance_url;
  const title=products[selected?.solution]?.name || selected?.solution;
  const progressMessage={
    review:'Your subscription request is awaiting manual approval.',
    provisioning:'Your Odoo instance is being prepared.',
    declined:'Your subscription request was declined.',
    retired:'This Odoo instance has been retired.',
    // Customers never see a failed order: the team is alerted and retries it.
    failed:'Preparing your Odoo instance is taking longer than usual. Our team is on it, and we will email you as soon as it is ready. You do not need to do anything.',
    suspended:'Odoo access is suspended. Contact your administrator to restore access.',
    expired:'Your subscription has expired. Contact your administrator to renew access.',
    ready:lifecycle.error || (currentLifecycle && !ready ? 'Odoo is starting or temporarily unavailable.' : null)
  };
  const launch=screen==='Instance health' && <OdooLink url={url}/>;
  const licence=selected?.licence;
  const seatsWarning=licence?.violations.find(v=>v.reason==='seats');
  const expiryWarning=licence?.violations.find(v=>v.reason==='expiry');
  const licenceNotices=licence ? [
    seatsWarning?.state==='open' && ['bad','Your Odoo has '+plural(seatsWarning.activeUsers,'active user')+' but this subscription includes '+plural(seatsWarning.seats,'user')+
      '. Deactivate users in Odoo or contact us to add users before '+date(seatsWarning.deadline)+', or Odoo access will be suspended.'],
    seatsWarning?.state==='suspended' && ['bad','Odoo access is suspended because the subscription had more active users than it includes. Contact us to add users and restore access.'],
    expiryWarning?.state==='open' && ['warn','This subscription '+(daysUntil(expiryWarning.expiresAt)>0?'expires on ':'expired on ')+date(expiryWarning.expiresAt)+
      '. Renew it to keep using Odoo'+(new Date(expiryWarning.deadline)>new Date(expiryWarning.expiresAt)?'; without renewal it is suspended on '+date(expiryWarning.deadline):'')+'.'],
    expiryWarning?.state==='suspended' && ['bad','Odoo access is suspended because the subscription expired. Contact us to renew it.']
  ].filter(Boolean) : [];
  return <Workspace account={account} crumbs={[{label:'OdooTec Cloud'},{label:screen}]} nav={[
    {label:'Subscription',items:[
      {label:'My subscription',icon:'layers',current:screen==='My subscription',onClick:()=>setScreen('My subscription')},
      {label:'Instance health',icon:'activity',current:screen==='Instance health',onClick:()=>setScreen('Instance health')}
    ]},
    {label:'Get more',items:[{label:'New subscription',icon:'plus',href:'/request'},{label:'Browse solutions',icon:'bag',href:'/#solutions'}]},
    customerAccountNav(false)
  ]}>
    <WorkspaceHeading section={screen==='My subscription'?'Subscription':'Instances'} title={screen}
      description={screen==='My subscription'?'Your OdooTec Cloud plan, instance, and requests.':'Monitor availability, backups, and logs for your Odoo instance.'} action={launch}/>
    <ErrorNotice message={error}/>
    {!data&&!error&&<div className="panel flush"><Loading label="Loading subscriptions…"/></div>}
    {data&&!all.length&&<div className="panel"><Empty icon="layers" title="No subscriptions yet" action={<a className="button primary" href="/request">Start a subscription</a>}>
      Choose an Odoo kit, your users and period, and we set up your hosted Odoo.</Empty></div>}
    {selected && <div className="dashboard-stack">
      <label className="workspace-picker">{screen==='My subscription'?'Subscription':'Instance'}
        <select value={selected.id} onChange={event=>setId(event.target.value)}>
          {active.map(row=><option key={row.id} value={row.id}>{subscriptionLabel(row)}</option>)}
          {listClosed && closed.length>0 && <optgroup label="Retired and closed">
            {closed.map(row=><option key={row.id} value={row.id}>{subscriptionLabel(row)} · {statusLabels[row.status] || row.status}</option>)}
          </optgroup>}
        </select>
      </label>
      {closed.length>0 && active.length>0 && !linkedClosed && <label className="workspace-picker-toggle">
        <input type="checkbox" checked={showClosed} onChange={event=>{ setShowClosed(event.target.checked); if (!event.target.checked && closed.some(row=>row.id===selected?.id)) setId(active[0].id); }}/>
        {' '}Show retired subscriptions ({closed.length})
      </label>}
      {screen==='My subscription' ? <>
        <section className="panel plan-card"><div className="instance"><div className="plan-thumb"><KitPreview id={selected.solution}/></div><div><p className="plan-kit">{title}</p><h2 dir="auto">{selected.company_name || title}</h2><p className="muted">{products[selected.solution]?.summary}</p></div><Status value={status==='failed'?'provisioning':status}/></div>
          <Facts items={[
            ['Included users',selected.seats],
            ...(licence?.activeUsers!=null ? [['Active users',<UsersCount activeUsers={licence.activeUsers} seats={selected.seats}/>]] : []),
            ['Subscription term',termLabel(selected.term)],
            ...(licence?.expiresAt ? [['Expires',date(licence.expiresAt)]] : []),
            ...(kits[selected.solution] ? [['Plan price',money(planPrice(selected.solution,selected.seats,selected.term).monthly)+' / month (demo)']] : []),
            ...(selected.ready_at ? [['Ready since',date(selected.ready_at)]] : []),
            ...(selected.restore_monthly_usd_cents ? [['Monthly charge',restoreCharge.format(selected.restore_monthly_usd_cents/100)]] : [])
          ]}/>
          {licenceNotices.map(([tone,text])=><p key={text} className="notice" data-tone={tone} role="status">{text}</p>)}
        </section>
        {ready && <section className="panel"><div className="instance"><div><h3>Your instance</h3><p className="muted">{url ? hostname(url) : 'Managed Odoo instance'}</p></div><OdooLink url={url}/></div></section>}
        {ready && <TenantAccess key={selected.id} order={selected}/>}
        <section className="panel"><h3>Subscription request</h3>
          <ActivitySteps steps={[
            ['Submitted',date(selected.requested_at),'done'],
            ['Approved',selected.reviewed_at && date(selected.reviewed_at),['provisioning','ready','failed'].includes(selected.status)?'done':'pending'],
            ['Ready',selected.ready_at && date(selected.ready_at),ready?'done':['provisioning','failed'].includes(selected.status)?'active':'pending']
          ]}/>
          {progressMessage[status] && <p className="note" role="status">{progressMessage[status]}</p>}
        </section>
      </> : ready ? <><div><Status value={selected.status}/> {url && <span className="muted">{hostname(url)}</span>}</div><InstanceDetails key={selected.id} id={selected.id}/></> :
        <p className="panel muted" role="status">{progressMessage[status] || 'Instance details become available when Odoo is ready.'}</p>}
    </div>}
  </Workspace>;
}
function TenantAccess({order}) {
  const [state,setState]=useState({busy:false,error:'',credentials:null});
  const token=new URLSearchParams(location.hash.slice(1)).get('access');
  if (!token || new URLSearchParams(location.search).get('subscription')!==order.id) return null;
  async function reveal() {
    setState({busy:true,error:'',credentials:null});
    try {
      const credentials=await api('/subscriptions/'+order.id+'/access',{method:'POST',body:JSON.stringify({token})});
      setState({busy:false,error:'',credentials});
    } catch(error) { setState({busy:false,error:error.message,credentials:null}); }
  }
  return <section className="panel"><h2>Odoo access</h2><ErrorNotice message={state.error}/>
    {state.credentials ? <>
      <p>Username <code>{state.credentials.login}</code></p>
      <p>Password <code style={{overflowWrap:'anywhere'}}>{state.credentials.password}</code></p>
      <p>You can change this password in Odoo after you sign in.</p>
      <a className="button primary" href={state.credentials.url} target="_blank" rel="noreferrer">Open Odoo ↗</a>
    </> : <button className="button primary" disabled={state.busy} onClick={reveal}>{state.busy?'Loading…':'Show Odoo sign-in'}</button>}
  </section>;
}
const adminPages = {
  requests:['Requests','inbox','/admin'], customers:['Customers','users','/admin/customers'], resources:['Instances','activity','/admin/resources'],
  databases:['Databases','database','/admin/databases'],
  updates:['Updates','refresh','/admin/updates'], defaults:['Defaults','sliders','/admin/defaults'], pricing:['Pricing','bag','/admin/pricing'], administrators:['Administrators','shield','/admin/administrators'], profile:['Profile','user','/admin/profile']
};
// Admin shell: grouped navigation with live counts of work waiting for an administrator.
function AdminWorkspace({account, page, crumbs=[], children}) {
  const {data}=useData('/admin/requests',30000);
  const rows=data?.requests || [];
  const mail=data?.mail;
  const review=rows.filter(row=>row.status==='review').length;
  const failed=rows.filter(row=>row.status==='failed').length;
  const item=key=>({label:adminPages[key][0],icon:adminPages[key][1],href:adminPages[key][2],current:page===key});
  return <Workspace account={account} crumbs={[{label:'Administration',href:'/admin'},{label:adminPages[page][0],href:crumbs.length?adminPages[page][2]:undefined},...crumbs]} nav={[
    {label:'Operate',items:[{...item('requests'),count:review+failed,tone:failed?'bad':undefined,countLabel:'need attention'},item('customers'),item('resources'),item('databases')]},
    {label:'Change',items:[item('updates')]},
    {label:'Configure',items:[item('defaults'),item('pricing'),item('administrators')]},
    {label:'Account',items:[item('profile')]}
  ]}>{mail?.retrying>0 || mail?.failed>0 ? <p className="notice" data-tone="bad" role="alert">
    <strong>Emails are not being delivered.</strong>{' '}
    {mail.retrying>0 && <>{mail.retrying} {mail.retrying===1?'email is':'emails are'} waiting to be retried. </>}
    {mail.failed>0 && <>{mail.failed} {mail.failed===1?'email was':'emails were'} given up in the last 24 hours and must be sent again (for example Resend). </>}
    Last error: <code>{mail.lastError || 'unknown'}</code>. Check the SMTP relay; see the Store README, “Google Workspace mail”.</p> : null}
    {children}</Workspace>;
}

const memoryPercent = row => Number.isFinite(row.memoryBytes) && Number.isFinite(row.memoryLimitBytes) && row.memoryLimitBytes>0
  ? 100*row.memoryBytes/row.memoryLimitBytes : null;
const formatMemoryPercent = value => Number.isFinite(value) ? value.toFixed(1)+'%' : '—';
const formatCores = value => Number.isFinite(value) ? value.toLocaleString(undefined,{maximumFractionDigits:3}) : '—';
function resourceSize(value,rate=false) {
  if (!Number.isFinite(value)) return '—';
  const scale = value>=2**30 ? [2**30,'GiB'] : value>=2**20 ? [2**20,'MiB'] : value>=2**10 ? [2**10,'KiB'] : [1,'B'];
  return (value/scale[0]).toLocaleString(undefined,{maximumFractionDigits:2})+' '+scale[1]+(rate?'/s':'');
}
const resourceColumns = [
  ['company','Instance',row=>row.company],
  ['memory','RAM used',row=>row.memoryBytes,resourceSize],
  ['memory-request','RAM requested',row=>row.memoryRequestBytes,resourceSize],
  ['limit','RAM limit',row=>row.memoryLimitBytes,resourceSize],
  ['percent','RAM used %',memoryPercent,value=>Number.isFinite(value)?<span className="badge" data-tone={({ok:'ok',warn:'warn',bad:'bad'})[meterLevel(value)]}>{formatMemoryPercent(value)}</span>:'—'],
  ['cpu','CPU used (cores)',row=>row.cpuCores,formatCores],
  ['cpu-request','CPU requested (cores)',row=>row.cpuRequestCores,formatCores],
  ['cpu-limit','CPU limit (cores)',row=>row.cpuLimitCores,formatCores],
  ['database','Database',row=>row.databaseBytes,resourceSize],
  ['disk','Disk used',row=>row.diskUsedBytes,resourceSize],
  ['capacity','Disk capacity',row=>row.diskCapacityBytes,resourceSize],
  ['rx','RX / sec',row=>row.receiveBytesPerSecond,value=>resourceSize(value,true)],
  ['tx','TX / sec',row=>row.transmitBytesPerSecond,value=>resourceSize(value,true)]
];

function sumResource(rows,get) {
  let sum=0, measured=0;
  for (const row of rows) {
    const value=get(row);
    if (!Number.isFinite(value)) continue;
    sum+=value;
    measured++;
  }
  return {value:measured ? sum : null, missing:rows.length-measured};
}

const percentOf = (used,limit) => Number.isFinite(used) && Number.isFinite(limit) && limit>0 ? 100*used/limit : null;
const meterLevel = value => !Number.isFinite(value) ? 'none' : value>=85 ? 'bad' : value>=65 ? 'warn' : 'ok';
// Used vs limit with a tick for the Kubernetes request; the numbers are always shown as text.
function Meter({label, used, limit, request, format, detail}) {
  const percent=percentOf(used,limit);
  const style={'--v':Math.min(100,percent ?? 0)+'%',...(Number.isFinite(request) && limit>0 ? {'--r':Math.min(100,100*request/limit)+'%'} : {})};
  return <div className="meter" data-level={meterLevel(percent)}>
    <div className="meter-text"><b>{format(used)}</b><span>{Number.isFinite(percent) ? Math.round(percent)+'% of '+format(limit) : detail || (Number.isFinite(limit) ? 'of '+format(limit) : 'no limit')}</span></div>
    <div className="meter-track" role="img" aria-label={label+': '+(Number.isFinite(percent)?percent.toFixed(1)+'% of limit':'limit unavailable')}>
      <i style={style}/>{Number.isFinite(request) && limit>0 && <u style={style}/>}
    </div>
  </div>;
}
const compactColumns = [
  ['company','Instance',row=>row.company],
  ['memory','Memory',memoryPercent],
  ['cpu','CPU',row=>percentOf(row.cpuCores,row.cpuLimitCores) ?? row.cpuCores],
  ['disk','Storage',row=>row.diskUsedBytes],
  ['rx','Network',row=>(row.receiveBytesPerSecond ?? 0)+(row.transmitBytesPerSecond ?? 0)]
];

function SortHeader({column, sort, setSort, numeric=false}) {
  const [key,label]=column;
  const active=sort.key===key;
  return <th scope="col" className={numeric?'num':undefined} aria-sort={active?(sort.descending?'descending':'ascending'):undefined}>
    <button type="button" className="sort" onClick={()=>setSort({key,descending:active?!sort.descending:key!=='company'})}>
      {label}{active && <Icon name={sort.descending?'arrowDown':'arrowUp'}/>}
    </button>
  </th>;
}

function AdminResources({account}) {
  const {data,error}=useData('/admin/resources',30000);
  const [search,setSearch]=useState('');
  const [solution,setSolution]=useState('');
  const [hot,setHot]=useState(false);
  const [view,setView]=useState('compact');
  const [sort,setSort]=useState({key:'company',descending:false});
  const columns=view==='compact'?compactColumns:resourceColumns;
  const getValue=(columns.find(([key])=>key===sort.key) || columns[0])[2];
  const query=search.trim().toLocaleLowerCase();
  const all=data?.instances || [];
  const rows=all.filter(row=>(!solution||row.solution===solution) && (!hot || memoryPercent(row)>=65) &&
    [row.company,hostname(row.instance_url)].some(value=>value.toLocaleLowerCase().includes(query))).sort((a,b)=>{
      const left=getValue(a),right=getValue(b);
      if (left==null || right==null) return Number(left==null)-Number(right==null);
      const order=typeof left==='string'?left.localeCompare(right):left-right;
      return (sort.descending?-order:order) || a.company.localeCompare(b.company);
    });
  const totals=new Map(resourceColumns.slice(1).filter(([key])=>key!=='percent')
    .map(([key,_label,get])=>[key,sumResource(rows,get)]));
  const fleet=new Map(resourceColumns.slice(1).filter(([key])=>key!=='percent')
    .map(([key,_label,get])=>[key,sumResource(all,get)]));
  const memory=totals.get('memory'),limit=totals.get('limit');
  const totalPercent=memory.missing || limit.missing ? null :
    memoryPercent({memoryBytes:memory.value,memoryLimitBytes:limit.value});
  const near=all.filter(row=>memoryPercent(row)>=85);
  const warm=all.filter(row=>memoryPercent(row)>=65);
  const counts=Object.fromEntries(Object.keys(products).map(key=>[key,all.filter(row=>row.solution===key).length]));
  const total=key=>fleet.get(key)?.value;
  return <AdminWorkspace account={account} page="resources">
    <PageHead eyebrow="Operate" title="Running instances"
      meta={data ? <><span className="live">{all.length} running</span><span>Sampled {date(data.checkedAt)}</span><span>Refreshes every 30 s</span></> : null}
      actions={<div className="segmented" role="group" aria-label="Table detail">
        <button type="button" aria-pressed={view==='compact'} onClick={()=>{setView('compact');setSort({key:'company',descending:false});}}>Overview</button>
        <button type="button" aria-pressed={view==='detail'} onClick={()=>{setView('detail');setSort({key:'company',descending:false});}}>All metrics</button>
      </div>}/>
    <ErrorNotice message={error}/>
    {data?.partial && <p className="notice" data-tone="warn" role="status">Some metrics are temporarily unavailable.</p>}
    {data && <div className="kpis">
      <div className="kpi" data-tone="ok"><span className="kpi-label">Running instances</span>
        <span className="kpi-value">{all.length}</span><span className="kpi-sub">{Object.entries(counts).filter(([,count])=>count).map(([key,count])=>count+' '+products[key].name.replace('Odoo ','')).join(' · ') || 'No instances'}</span></div>
      <div className="kpi" data-tone="accent"><span className="kpi-label">Memory in use</span>
        <span className="kpi-value">{resourceSize(total('memory'))}</span>
        <Meter label="Fleet memory" used={total('memory')} limit={total('limit')} request={total('memory-request')} format={resourceSize}/></div>
      <div className="kpi" data-tone="info"><span className="kpi-label">CPU in use</span>
        <span className="kpi-value">{formatCores(total('cpu'))}<small>cores</small></span>
        <Meter label="Fleet CPU" used={total('cpu')} limit={total('cpu-limit')} request={total('cpu-request')} format={value=>formatCores(value)+' cores'}/></div>
      <button type="button" className="kpi" data-tone={near.length?'bad':warm.length?'warn':'ok'} data-alert={near.length>0} aria-pressed={hot} onClick={()=>setHot(value=>!value)}>
        <span className="kpi-label">Memory pressure</span>
        <span className="kpi-value">{warm.length}<small>at 65 % or more</small></span>
        <span className="kpi-sub">{near.length ? near.map(row=>row.company).join(', ')+' above 85 %' : warm.length ? 'Nothing above 85 %' : 'All instances have headroom'}</span></button>
    </div>}
    <section className="panel flush" aria-label="Running SaaS instances">
      <div className="data-toolbar">
        <label className="search-field"><Icon name="search"/><span className="visually-hidden">Search instances</span>
          <input type="search" placeholder="Search company or Odoo address" value={search} onChange={e=>setSearch(e.target.value)}/></label>
        <div className="chips" role="group" aria-label="Package">
          <button type="button" className="chip" aria-pressed={!solution} onClick={()=>setSolution('')}>All <b>{all.length}</b></button>
          {Object.entries(products).map(([key,product])=>counts[key]>0 && <button key={key} type="button" className="chip" aria-pressed={solution===key}
            onClick={()=>setSolution(solution===key?'':key)}>{product.name.replace('Odoo ','')} <b>{counts[key]}</b></button>)}
          {hot && <button type="button" className="chip" aria-pressed="true" onClick={()=>setHot(false)}>≥ 65 % memory ✕</button>}
        </div>
        {data && <span className="data-toolbar-meta">{rows.length} of {all.length}</span>}
      </div>
      {!data && !error && <Loading label="Loading resource usage…"/>}
      {data && !rows.length && <Empty icon="activity" title={all.length?'No instances match':'No running instances'}>
        {all.length?'Clear the search or filters to see every instance.':'Instances appear here once a subscription is approved and provisioned.'}</Empty>}
      {rows.length>0 && <div className="table-wrap" tabIndex="0" role="region" aria-label="Instance resource usage">
        {view==='compact' ? <table aria-label="Instance resource usage">
          <thead><tr>{compactColumns.map(column=><SortHeader key={column[0]} column={column} sort={sort} setSort={setSort}/>)}<th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
          <tbody>{rows.map(row=><tr key={row.id}>
            <th scope="row"><div className="cell-person"><Avatar name={row.company} small/><div className="cell-main">
              <a className="row-link" href={'/admin/customers?'+new URLSearchParams({customer:row.account_id,subscription:row.id})}><bdi>{row.company}</bdi></a>
              <small className="mono" dir="ltr">{hostname(row.instance_url)}</small></div></div></th>
            <td><Meter label={row.company+' memory'} used={row.memoryBytes} limit={row.memoryLimitBytes} request={row.memoryRequestBytes} format={resourceSize}/></td>
            <td><Meter label={row.company+' CPU'} used={row.cpuCores} limit={row.cpuLimitCores} request={row.cpuRequestCores} format={value=>formatCores(value)}/></td>
            <td><Meter label={row.company+' storage'} used={row.diskUsedBytes} limit={row.diskCapacityBytes} format={resourceSize}/>
              <span className="cell-sub">Database {resourceSize(row.databaseBytes)}</span></td>
            <td><div className="net"><span><i>↓</i>{resourceSize(row.receiveBytesPerSecond,true)}</span><span><i>↑</i>{resourceSize(row.transmitBytesPerSecond,true)}</span></div></td>
            <td className="cell-actions">{row.instance_url && <a className="icon-button" href={row.instance_url} target="_blank" rel="noreferrer" title={'Open Odoo for '+row.company}><Icon name="external" label={'Open Odoo for '+row.company}/></a>}</td>
          </tr>)}</tbody>
          <tfoot><tr>
            <th scope="row">Total · {rows.length} {rows.length===1?'instance':'instances'}</th>
            <td>{resourceSize(memory.value)} / {resourceSize(limit.value)}{Number.isFinite(totalPercent) && ' · '+totalPercent.toFixed(0)+' %'}</td>
            <td>{formatCores(totals.get('cpu').value)} / {formatCores(totals.get('cpu-limit').value)} cores</td>
            <td>{resourceSize(totals.get('disk').value)} / {resourceSize(totals.get('capacity').value)}</td>
            <td>↓ {resourceSize(totals.get('rx').value,true)}<br/>↑ {resourceSize(totals.get('tx').value,true)}</td><td/>
          </tr></tfoot>
        </table> : <table aria-label="Instance resource usage, all metrics">
          <thead><tr>{resourceColumns.map((column,index)=><SortHeader key={column[0]} column={column} sort={sort} setSort={setSort} numeric={index>0}/>)}</tr></thead>
          <tbody>{rows.map(row=><tr key={row.id}>
            <th scope="row"><div className="cell-main"><a className="row-link" href={'/admin/customers?'+new URLSearchParams({customer:row.account_id,subscription:row.id})}><bdi>{row.company}</bdi></a>
              <small className="mono" dir="ltr">{hostname(row.instance_url)}</small></div></th>
            {resourceColumns.slice(1).map(([key,_label,get,format])=><td className="num" key={key}>{format(get(row))}</td>)}
          </tr>)}</tbody><tfoot><tr>
            <th scope="row">Total · {rows.length}</th>
            {resourceColumns.slice(1).map(([key,_label,_get,format])=>{
              if (key==='percent') return <td className="num" key={key}>{formatMemoryPercent(totalPercent)}</td>;
              const {value,missing}=totals.get(key);
              return <td className="num" key={key}>{format(value)}{value!==null && missing>0 && <small className="cell-sub"> · {missing} missing</small>}</td>;
            })}
          </tr></tfoot></table>}
      </div>}
      {data && <div className="table-foot"><span>Bars show use against the limit; the tick marks the Kubernetes request. CPU and network are five-minute averages; storage covers bound PostgreSQL volumes.</span></div>}
    </section>
  </AdminWorkspace>;
}

// Shared PostgreSQL servers for SaaS clients: each server's places, health and disk, and the client databases on it.
const serverStates = {open:['Open','ok'],full:['Full','warn'],draining:['Draining','warn']};
const kindNames = {production:'Production',staging:'Staging'};
function AdminDatabases({account}) {
  const {data,error}=useData('/admin/shared-databases',30000);
  const servers=data?.servers || [];
  const plans=data?.plans || [];
  const [open,setOpen]=useState({});
  return <AdminWorkspace account={account} page="databases">
    <PageHead eyebrow="Operate" title="Shared database servers"
      description="SaaS clients on Odoo 20 share these PostgreSQL servers; each client has its own login and database. A new server is created automatically when the open ones are nearly full."
      meta={data ? <><span className="live">{servers.length} {servers.length===1?'server':'servers'}</span><span>Checked {date(data.checkedAt)}</span><span>Refreshes every 30 s</span></> : null}/>
    <ErrorNotice message={error}/>
    {data && !data.metrics && servers.length>0 && <p className="notice" data-tone="warn" role="status">Database sizes and connections are temporarily unavailable.</p>}
    {data && <div className="kpis">{plans.map(plan=>{
      const own=servers.filter(server=>server.kind===plan.kind);
      const clients=own.reduce((sum,server)=>sum+server.clients,0);
      const tone=plan.blocked && plan.blocked!=='starting' ? 'bad' : plan.free<=(data.settings?.reserve ?? 3) ? 'warn' : 'ok';
      return <div className="kpi" data-tone={tone} key={plan.kind}><span className="kpi-label">{kindNames[plan.kind] || plan.kind} servers</span>
        <span className="kpi-value">{clients}<small>{clients===1?'client':'clients'} on {own.length}</small></span>
        <span className="kpi-sub">{plan.free} {plan.free===1?'place':'places'} free{plan.starting?.length ? ' · '+plan.starting.join(', ')+' starting' :
          plan.blocked==='maxServers' ? ' · server limit reached' : plan.blocked==='noTemplate' ? ' · no healthy server to copy' : ''}</span></div>;
    })}</div>}
    <section className="panel flush" aria-label="Shared database servers">
      {!data && !error && <Loading label="Loading database servers…"/>}
      {data && !servers.length && <Empty icon="database" title="No shared database servers">Servers appear here once they are created on the cluster.</Empty>}
      {servers.length>0 && <div className="table-wrap" tabIndex="0" role="region" aria-label="Shared database servers">
        <table aria-label="Shared database servers">
          <thead><tr><th scope="col">Server</th><th scope="col">State</th><th scope="col">Instances</th><th scope="col">Clients</th><th scope="col">Disk</th><th scope="col">Memory</th><th scope="col"><span className="visually-hidden">Details</span></th></tr></thead>
          {servers.map(server=>{
            const [label,tone]=serverStates[server.state] || [server.state,'mute'];
            const expanded=Boolean(open[server.name]);
            return <tbody key={server.name}><tr>
              <th scope="row"><div className="cell-main"><span className="mono">{server.name}</span><small>{kindNames[server.kind] || server.kind}</small></div></th>
              <td><span className="badge" data-tone={server.healthy?tone:'bad'}>{server.healthy?label:'Not ready'}</span></td>
              <td>{server.readyInstances} / {server.instances ?? '—'} ready</td>
              <td><Meter label={server.name+' clients'} used={server.clients} limit={server.cap} format={value=>Number.isFinite(value)?String(value):'—'}/></td>
              <td>{Number.isFinite(server.diskRatio) ? <Meter label={server.name+' disk'} used={100*server.diskRatio} limit={100} format={value=>Number.isFinite(value)?value.toFixed(0)+' %':'—'}/> : '—'}</td>
              <td>{server.memoryRequest ? server.memoryRequest+' requested' : '—'}</td>
              <td className="cell-actions">{server.databases?.length>0 && <button type="button" className="button" aria-expanded={expanded}
                onClick={()=>setOpen(value=>({...value,[server.name]:!expanded}))}>{expanded?'Hide clients':'Show clients'}</button>}</td>
            </tr>
            {expanded && server.databases.map(item=><tr key={item.environment} className="subrow">
              <th scope="row"><div className="cell-main">{item.subscriptionId
                ? <a className="row-link" href={'/admin/customers?'+new URLSearchParams({customer:item.accountId,subscription:item.subscriptionId})}><bdi>{item.company}</bdi></a>
                : <span className="muted">Unknown subscription</span>}
                <small className="mono" dir="ltr">{item.database}{item.staging?' · Staging':''}</small></div></th>
              <td colSpan="2">{item.seats ? item.seats+' users included' : ''}</td>
              <td>{Number.isFinite(item.connections) ? item.connections+' / '+(data.settings?.connectionLimit ?? '—')+' connections' : '—'}</td>
              <td>{resourceSize(item.sizeBytes)}</td>
              <td colSpan="2"/>
            </tr>)}</tbody>;
          })}
        </table></div>}
      {data && <div className="table-foot"><span>Cap {data.settings?.cap ?? '—'} clients per Production server, {data.settings?.stagingCap ?? '—'} per Staging server. A server takes no new clients when it is full, its disk is 70 % used, or it is draining.</span></div>}
    </section>
  </AdminWorkspace>;
}

function Retirement({order,onChange}) {
  const path='/admin/subscriptions/'+order.id+'/retirement';
  const {data,error,reload}=useData(path,5000);
  const [confirmation,setConfirmation]=useState('');
  const [busy,setBusy]=useState(false);
  const [failure,setFailure]=useState('');
  const state=data?.retirement;
  const phase=state?.phase;
  useEffect(()=>{onChange(phase || null);},[phase,onChange]);
  const discard=Boolean(data?.discard);
  const canDiscard=discard && !phase;
  const canPrepare=!discard && (!phase || phase==='backup_failed');
  const canDelete=!discard && phase==='verified';
  const legacy=Boolean(data?.legacy);
  const purge=state?.purge;
  const deleted=Boolean(data?.deleted_at) || purge?.phase==='done';
  const canPurge=(legacy || (!discard && phase==='retired' && state?.backup)) && !deleted &&
    (!purge || purge.phase==='failed');
  const messages=discard ? {
    discarding:'Removing what the failed provisioning left behind.',
    retired:'Subscription retired. It never became ready, so there was no data to back up.'
  } : {
    quiescing:'Stopping Odoo before taking the final backup.',
    backing_up:'Creating and verifying the final backup.',
    backup_failed:'The final backup could not be verified. The database is intact. You can retry the backup.',
    verified:'The final backup is verified. Confirm again to permanently delete the subscription database.',
    deleting:'Deleting the subscription. The verified backup is retained.',
    retired:'Subscription deleted. The final backup is retained in private storage.'
  };
  async function submit(event) {
    event.preventDefault();
    const action=canPurge?'purge':canDiscard?'discard':canDelete?'delete':'prepare';
    setBusy(true);
    setFailure('');
    try {
      await api(path,{method:'POST',body:JSON.stringify({action,confirmation})});
      setConfirmation('');
      // Deleting or retiring ends the work on this subscription: go back to the customer list.
      if (action!=='prepare') {
        location.assign('/admin/customers?'+new URLSearchParams({notice:action,host:data.hostname}));
        return;
      }
      reload();
    } catch (e) { setFailure(e.message); }
    finally { setBusy(false); }
  }
  if (!data && !error) return <Loading label="Loading retirement status…" rows={3}/>;
  if (!data?.hostname && !error) return <Empty icon="shield" title="Nothing to delete">This subscription has no Odoo instance to retire.</Empty>;
  return <section className="subscription-retirement" aria-label={discard?'Retire failed subscription':'Delete subscription'}>
    <h3>{discard?'Retire failed subscription':'Delete subscription'}</h3>
    <ErrorNotice message={failure || error}/>
    {messages[phase] && <p role="status">{messages[phase]}</p>}
    {state?.backup && <Facts items={[
      ['Final backup ID',state.backup.id],['Verified',date(state.verifiedAt)],['SHA-256',state.backup.sha256]
    ]}/>}
    {(phase==='retired' || legacy) && !discard && <div className="subscription-retirement-delete">
      <h4>Delete retired subscription</h4>
      {legacy ? <p>This order belongs to the earlier provider and has no stored backups. Deleting it removes it from the customer's view; administrators keep its history.</p> :
        <p>Keeps the final backup and the two newest other backups for 12 months, then deletes them. All older backups are deleted now, the GitHub repository is archived (read-only, reversible) and the subscription disappears from the customer's view. Restore from the final backup stays available until the backups expire.</p>}
      {purge?.phase==='queued' && <p role="status">Verifying the kept backups and deleting the others…</p>}
      {purge?.phase==='failed' && <p className="notice" data-tone="bad" role="alert">{purge.error}</p>}
      {deleted && <p role="status">Deleted{purge?.completedAt?' '+date(purge.completedAt):data?.deleted_at?' '+date(data.deleted_at):''}.</p>}
      {purge?.phase==='done' && <Facts items={[
        ['Kept backups',purge.kept.map(item=>(backupTypes[item.type]||item.type)+' '+date(item.createdAt)).join(', ')],
        ['Removed backups',String(purge.removed)],
        ['Kept until',purge.expired?'Expired '+date(purge.expiredAt):date(purge.expiresAt)],
        ['GitHub repository',purge.repositoryArchived?'Archived':'Not archived (archive it on GitHub)']
      ]}/>}
    </div>}
    {canPurge && data?.hostname && <form className="subscription-retirement-form" onSubmit={submit}>
      <label>Type {data.hostname}<input value={confirmation} onChange={event=>setConfirmation(event.target.value)}
        autoComplete="off" spellCheck={false}/></label>
      <button className="button danger" disabled={busy || Boolean(error) || confirmation!==data.hostname}>Delete retired subscription</button>
    </form>}
    {!canPurge && (canDiscard || canPrepare || canDelete) && data?.hostname && <form className="subscription-retirement-form" onSubmit={submit}>
      <p>{canDiscard?'Provisioning failed, so this subscription never served the customer. Retiring it removes any partial resources and frees its Odoo address. No final backup is taken.':
        canPrepare?'Preparing the final backup suspends Odoo access.':'This permanently removes the Odoo database and runtime.'}</p>
      <label>Type {data.hostname}<input value={confirmation} onChange={event=>setConfirmation(event.target.value)}
        autoComplete="off" spellCheck={false}/></label>
      <button className="button danger" disabled={busy || Boolean(error) || confirmation!==data.hostname}>
        {canDiscard?'Retire failed subscription':canDelete?'Permanently delete subscription':phase==='backup_failed'?'Retry final backup':'Prepare final backup'}
      </button>
    </form>}
  </section>;
}

const backupTypes={automatic:'Scheduled',manual:'Manual',rollback:'Rollback',final:'Final'};
const backupStatuses={completed:'Completed',running:'Running',failed:'Failed',unavailable:'Unavailable'};
const backupSize=new Intl.NumberFormat(undefined,{style:'unit',unit:'megabyte',maximumFractionDigits:2});

const usageRanges=[[1,'Last hour'],[6,'Last 6 hours'],[12,'Last 12 hours'],[24,'Last 24 hours'],
  [48,'Last 2 days'],[168,'Last 7 days']];

function SubscriptionUsage({id}) {
  const [hours,setHours]=useState(24);
  const {data,error}=useData('/admin/subscriptions/'+id+'/usage?hours='+hours,60000);
  const current=data?.hours===hours ? data : null;
  return <div className="dashboard-stack">
    <label className="workspace-picker">Time range <select value={hours} onChange={event=>setHours(Number(event.target.value))}>
      {usageRanges.map(([value,label])=><option key={value} value={value}>{label}</option>)}
    </select></label>
    <ErrorNotice message={error}/>
    {!current && !error && <Loading label="Loading usage…"/>}
    {current && (current.state==='retired' ? <p role="status">Usage graphs are unavailable after retirement.</p> : <>
      {current.state==='stopped' && <p role="status">Odoo is stopped. Graphs show available samples for the selected range.</p>}
      <MetricCharts metrics={current.metrics} usageOnly/>
    </>)}
  </div>;
}

const restoreLabels={
  provisioning:'Preparing a new instance',queued:'Queued',importing:'Verifying and restoring the backup',
  review:'Ready for admin review',activating:'Opening customer access',ready:'Active',activated:'Active',
  failed:'Restore failed',rolled_back:'Restore failed and was rolled back',recovery_required:'Administrator recovery required',
  retired:'Retired'
};
const restoreCharge=new Intl.NumberFormat(undefined,{style:'currency',currency:'USD'});

function RestoreRequest({path,backup,domain,status,onClose,onStarted}) {
  const [subdomain,setSubdomain]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function submit(event){
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(path,{method:'POST',body:JSON.stringify({backupId:backup.id,subdomain})});
      onStarted();
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <form className="panel form" onSubmit={submit}>
    <h3>Restore to new instance</h3>
    <p>{status==='retired' ? 'Restore the retired subscription into a new instance under the same customer account.' :
      'Create a second instance under the same customer account. The current instance continues serving.'}</p>
    <p>The new instance uses hosting resources during review. Record the agreed additional monthly charge before opening customer access.</p>
    <div><strong>{backupTypes[backup.type] || 'Backup'}</strong> · {date(backup.createdAt)}</div>
    <label>New Odoo subdomain<input required minLength={3} maxLength={30} pattern={'[a-z0-9][a-z0-9\\-]{1,28}[a-z0-9]'}
      value={subdomain} onChange={event=>setSubdomain(event.target.value.trim().toLowerCase())}/></label>
    {subdomain && <p className="muted">{subdomain}.{domain}</p>}
    <ErrorNotice message={error}/>
    <div className="actions"><button className="button primary" disabled={busy}>{busy?'Starting…':'Start restore'}</button>
      <button type="button" className="button outline" disabled={busy} onClick={onClose}>Cancel</button></div>
  </form>;
}

function RestoreActivation({path,restore,domain,onActivated}) {
  const [amount,setAmount]=useState(restore.restore_monthly_usd_cents ? (restore.restore_monthly_usd_cents/100).toFixed(2) : '');
  const [confirmation,setConfirmation]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const host=restore.odoo_subdomain+'.'+domain;
  async function submit(event){
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(path+'/'+restore.id+'/activate',{method:'POST',body:JSON.stringify({
        monthlyUsdCents:Math.round(Number(amount)*100),confirmation
      })});
      onActivated();
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }
  return <form className="form" onSubmit={submit}>
    <label>Agreed monthly charge (USD)<input required type="number" min="0.01" max="1000000" step="0.01"
      readOnly={Boolean(restore.restore_monthly_usd_cents)} value={amount} onChange={event=>setAmount(event.target.value)}/></label>
    <label>Type {host}<input required value={confirmation} onChange={event=>setConfirmation(event.target.value)}/></label>
    <p className="muted">The Store records this amount for billing. Collect payment through your usual billing process.</p>
    <ErrorNotice message={error}/>
    <button className="button primary" disabled={busy || confirmation!==host}>{busy?'Activating…':'Activate restored instance'}</button>
  </form>;
}

function SubscriptionBackups({id,status}) {
  const {data,error,reload}=useData('/admin/subscriptions/'+id+'/backups');
  const restorePath='/admin/subscriptions/'+id+'/restores';
  const [selected,setSelected]=useState(null);
  const {data:restoreData,error:restoreError,reload:reloadRestores}=useData(restorePath,10000);
  return <div className="dashboard-stack">
      <div className="actions" style={{justifyContent:'space-between'}}><p className="muted">Scheduled, manual, rollback and final backups for this subscription.</p>
        <button type="button" className="button small" onClick={reload}><Icon name="refresh"/>Refresh</button></div>
      <ErrorNotice message={error}/>
      {!data && !error && <Loading label="Loading backups…" rows={3}/>}
      {data && (data.backups.length ? <div className="table-wrap panel flush">
        <table aria-label="Subscription backups">
          <thead><tr><th scope="col">Backup</th><th scope="col">Created</th><th scope="col">Status</th><th scope="col">Size</th><th scope="col">Action</th></tr></thead>
          <tbody>{data.backups.map(backup=><tr key={backup.id}>
            <td><strong>{backupTypes[backup.type] || 'Backup'}</strong><div className="backup-id">{backup.id}</div>
              {backup.verifiedAt && <details><summary>Verification</summary><div>{date(backup.verifiedAt)}</div><code className="backup-id">{backup.sha256}</code></details>}</td>
            <td>{date(backup.createdAt)}</td><td><span className="badge" data-tone={({completed:'ok',running:'info',failed:'bad'})[backup.status] || 'mute'}>{backupStatuses[backup.status] || 'Unknown'}</span></td>
            <td>{backup.size==null?'—':backup.size<1000000?backup.size.toLocaleString()+' bytes':backupSize.format(backup.size/1000000)}</td>
            <td className="cell-actions">{backup.restorable && restoreData && <button type="button" className="button small"
              aria-pressed={selected?.id===backup.id} onClick={()=>setSelected(backup)}>Restore to new instance</button>}</td>
          </tr>)}</tbody>
        </table>
      </div> : <Empty icon="database" title="No backups yet">The first scheduled backup runs overnight.</Empty>)}
      {selected && restoreData && <RestoreRequest key={selected.id} path={restorePath} backup={selected}
        status={status} domain={restoreData.domain} onClose={()=>setSelected(null)}
        onStarted={()=>{setSelected(null);reloadRestores();}}/>}
      {restoreError && data?.backups.some(backup=>backup.restorable) && <ErrorNotice message={restoreError}/>}
      {restoreData?.restores.map(restore=><section className="panel dashboard-stack" key={restore.id}>
        <h3>{restore.odoo_subdomain}.{restoreData.domain}</h3>
        <p role="status">{restoreLabels[restore.phase] || restoreLabels[restore.status]}</p>
        {restore.report && <Facts items={[
          ['Installed modules',restore.report.moduleCount],['Contacts',restore.report.partnerCount],
          ['Attachments',restore.report.attachmentCount]
        ]}/>}
        {restore.phase==='review' && <RestoreActivation path={restorePath} restore={restore}
          domain={restoreData.domain} onActivated={reloadRestores}/>}
        {restore.phase!=='review' && restore.restore_monthly_usd_cents &&
          <p>{restoreCharge.format(restore.restore_monthly_usd_cents/100)} per month</p>}
        {restore.status==='ready' && <OdooLink url={restore.instance_url}/>}
      </section>)}
  </div>;
}

function SubscriptionLogView({id}) {
  const [paused,setPaused]=useState(false);
  const [interval,setInterval]=useState(60000);
  const {data,error}=useData(paused ? null : '/admin/subscriptions/'+id+'/logs',interval);
  return <div className="dashboard-stack">
    <div className="actions" style={{justifyContent:'space-between'}}>
      <div className="actions">
        <label className="workspace-picker">Refresh <select value={interval} onChange={event=>setInterval(Number(event.target.value))}>
          <option value="5000">5 seconds</option>
          <option value="30000">30 seconds</option>
          <option value="60000">1 minute</option>
        </select></label>
        <button type="button" className="button small" onClick={()=>setPaused(value=>!value)}><Icon name={paused?'play':'pause'}/>{paused?'Resume':'Pause'}</button>
      </div>
      <span className="badge" data-tone={paused?'mute':'ok'} role="status">{paused?'Auto-refresh paused':'Live'}</span>
    </div>
    <ErrorNotice message={error}/>
    {!data && !error && !paused && <Loading label="Loading logs…" rows={5}/>}
    {data && <SubscriptionLogs data={data}/>}
  </div>;
}

function SubscriptionLogs({data}) {
  const [level,setLevel]=useState('all');
  const output=useRef(null);
  const follow=useRef(true);
  // Keep traceback continuation lines with their original Odoo log entry.
  const entries=data.logs ? data.logs.split(/\n(?=\d{4}-\d{2}-\d{2}[ T])/) : [];
  const visible=entries.filter(entry=>level==='all' ||
    /^\d{4}-\d{2}-\d{2}[ T][^\n]*?\s+(?:WARNING|ERROR|CRITICAL)\s/.test(entry)).join('\n');
  useLayoutEffect(()=>{
    const node=output.current;
    if (!node) follow.current=true;
    else if (follow.current) node.scrollTop=node.scrollHeight;
  },[visible,level]);
  if (!data.logs) return <p role="status">{data.state==='retired'?'Odoo logs are unavailable after retirement.':
    data.state==='stopped'?'Odoo is stopped.':'No recent Odoo logs are available.'}</p>;
  return <>
    <label className="workspace-picker">Log level <select value={level} onChange={event=>{follow.current=true;setLevel(event.target.value);}}>
      <option value="all">All levels</option><option value="problems">Errors and warnings</option>
    </select></label>
    <p className="muted">{data.pod} · Up to 500 recent lines</p>
    {visible ? <pre ref={output} className="subscription-log" tabIndex={0} aria-label="Recent Odoo logs"
      onScroll={event=>{
        const node=event.currentTarget;
        follow.current=node.scrollHeight-node.clientHeight-node.scrollTop<30;
      }}>{visible}</pre>
      : <p role="status">No errors or warnings in the returned lines.</p>}
  </>;
}

const sizingFields = [
  ['databaseGiB','PostgreSQL volume (GiB)',2,1024], ['backupGiB','Rollback backup volume (GiB)',2,1024],
  ['odooCpuMillis','Odoo CPU limit (millicores)',250,16000], ['odooMemoryMiB','Odoo RAM limit (MiB)',512,65536],
  ['postgresCpuMillis','PostgreSQL CPU limit (millicores)',500,16000], ['postgresMemoryMiB','PostgreSQL RAM limit (MiB)',1024,65536]
];

const sizingGroups = [
  ['Compute',['odooCpuMillis','odooMemoryMiB','postgresCpuMillis','postgresMemoryMiB']],
  ['Storage',['databaseGiB','backupGiB']]
];
function ResourceSizing({id}) {
  const path = id ? '/admin/subscriptions/'+id+'/sizing' : '/admin/sizing-defaults';
  const {data,error,reload} = useData(path);
  const [edited,setEdited] = useState({});
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('');
  const [failure,setFailure] = useState('');
  async function save(event) {
    event.preventDefault();
    setBusy(true); setFailure(''); setNotice('');
    try {
      await api(path,{method:'POST',body:JSON.stringify({version:data.version,
        values:{...data.values,...Object.fromEntries(Object.entries(edited).map(([key,value])=>[key,Number(value)]))}})});
      setEdited({});
      setNotice(id ? 'Settings saved. Compute changes can restart the affected workload.' : 'Defaults saved for new subscriptions.');
      reload();
    } catch (e) { setFailure(e.message); }
    finally { setBusy(false); }
  }
  const fields=Object.fromEntries(sizingFields.map(field=>[field[0],field]));
  return <div className="dashboard-stack">
    <p className="muted">{id ? 'Volumes can grow while the subscription keeps running, but never shrink. Saving compute limits can restart Odoo or PostgreSQL; a lower Odoo memory limit is refused if the subscription\'s Odoo Workers limits would not fit.' :
      'These settings apply when a new HMLAB subscription is reserved. CPU and memory requests stay at 0.75 vCPU and 1.5 GiB for the standard instance.'}
      {' '}Backups follow the platform policy: daily backups kept 7 daily, 4 weekly and 3 monthly; manual, update and rollback backups kept 7 days; final retirement backups kept separately.</p>
    <ErrorNotice message={failure || error}/>
    {notice && <p className="notice" data-tone="ok" role="status">{notice}</p>}
    {id && data && (data.sharedDatabase
      // A SaaS client on a shared PostgreSQL server (docs/SAAS-SHARED-DATABASE.md): no database volume of its own, and its
      // rollback snapshots are kept in the backup bucket (no rollback volume either).
      ? <p className="hint">PostgreSQL runs on the shared server {data.sharedDatabase}: its disk and compute belong to that server and are shown here as planned. {data.backupCapacityGiB==null ? 'Rollback snapshots are kept in the backup bucket; the rollback size sets the scratch space of each build.' : 'Rollback backups '+data.backupCapacityGiB+' GiB.'}</p>
      : <p className="hint">Bound capacity · PostgreSQL {data.postgresCapacityGiB?.length ? data.postgresCapacityGiB.map(size=>size+' GiB').join(', ') : '—'} · Rollback backups {data.backupCapacityGiB==null?'—':data.backupCapacityGiB+' GiB'}</p>)}
    {!data && !error && <Loading rows={3}/>}
    {data && <form className="form" onSubmit={save}>
      {sizingGroups.map(([group,keys])=><fieldset key={group} className="sizing-group" style={{border:0,margin:0,padding:0}}>
        <legend className="visually-hidden">{group}</legend><h3 aria-hidden="true">{group}</h3>
        <div className="sizing-fields">{keys.map(key=>{
          const [,label,min,max]=fields[key];
          const [,name,unit]=label.match(/^(.*) \((.*)\)$/) || [null,label,''];
          // Bound volumes can only grow: their current size is the minimum.
          const volume = id && ['databaseGiB','backupGiB'].includes(key);
          const floor = volume ? Math.max(min, data.values[key] ?? min) : min;
          // Values the portal marks fixed (a shared server's PostgreSQL disk and compute) cannot change here.
          const fixed = Boolean(data.fixed?.includes(key));
          return <label key={key}>{name}<span className="input-unit"><input type="number" min={fixed ? undefined : floor} max={fixed ? undefined : max} step="1"
            required={!fixed} readOnly={fixed} disabled={fixed}
            value={fixed ? data.values[key] ?? '' : edited[key] ?? data.values[key] ?? ''}
            onChange={event=>setEdited({...edited,[key]:event.target.value})}/><em>{unit}</em></span>
            <span className="hint">{fixed ? 'Set by the shared server '+data.sharedDatabase : volume ? 'Can grow to '+max.toLocaleString()+' '+unit+'; never shrinks' : min.toLocaleString()+'–'+max.toLocaleString()+' '+unit}</span></label>;
        })}</div>
      </fieldset>)}
      <div className="actions"><button className="button primary" disabled={busy || !Object.keys(edited).length}>{busy?'Saving…':'Save '+(id?'settings':'defaults')}</button>
        {Object.keys(edited).length>0 && <button type="button" className="button ghost" disabled={busy} onClick={()=>setEdited({})}>Discard changes</button>}</div>
    </form>}
  </div>;
}

function AdminDefaults({account}) {
  return <AdminWorkspace account={account} page="defaults">
    <PageHead eyebrow="Configure" title="New subscription defaults" description="Compute limits and volume sizes used when a new subscription is provisioned."/>
    <section className="panel"><ResourceSizing/></section>
  </AdminWorkspace>;
}

// Pricing tab (docs/BILLING.md): SaaS kit prices kept by the billing service. A change is a new price
// version from a start date; subscriptions keep the version they were sold at until renewal.
const pricingTerms=[3,6,12,24];
const sar=value=>'SAR '+Number(value).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const usd=value=>'USD '+Number(value).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
function pricingExample(sarPrice,discount) {
  const perUser=Math.round(Number(sarPrice)*100*(100-discount)/100)/100, total=perUser*10*12;
  return Number.isFinite(total) ? sar(total)+' + '+sar(total*.15)+' VAT = '+sar(total*1.15) : '—';
}
function PriceForm({product,onDone}) {
  const current=product.current;
  const [form,setForm]=useState({sar:current?.sar||'',usd:current?.usd||'',start:'now',at:'',note:'',
    discounts:Object.fromEntries(pricingTerms.map(t=>[t,String(current?.termDiscounts?.[t]??0)]))});
  const [state,setState]=useState({busy:false,error:'',confirm:null});
  const set=(key,value)=>setForm(previous=>({...previous,[key]:value}));
  async function save(event,confirmLargeChange=false) {
    event?.preventDefault();
    setState({busy:true,error:'',confirm:null});
    const termDiscounts={1:0,...Object.fromEntries(pricingTerms.map(t=>[t,Number(form.discounts[t])]))};
    const effectiveFrom=form.start==='later' && form.at ? new Date(form.at).toISOString() : undefined;
    try {
      await api('/admin/pricing/'+product.code+'/versions',{method:'POST',body:JSON.stringify({sar:form.sar,usd:form.usd,termDiscounts,effectiveFrom,note:form.note,confirmLargeChange})});
      onDone(effectiveFrom ? 'New price scheduled from '+date(effectiveFrom)+'.' : 'New price saved. New requests use it now.');
    } catch (failure) {
      setState({busy:false,error:failure.needsConfirmation?'':failure.message,confirm:failure.needsConfirmation?failure.message:null});
    }
  }
  return <form className="pricing-form" onSubmit={save}>
    <div className="pricing-grid">
      <label className="field"><span className="field-label">SAR per user / month</span><input inputMode="decimal" required value={form.sar} onChange={e=>set('sar',e.target.value)}/></label>
      <label className="field"><span className="field-label">USD per user / month</span><input inputMode="decimal" required value={form.usd} onChange={e=>set('usd',e.target.value)}/></label>
      {pricingTerms.map(t=><label key={t} className="field"><span className="field-label">{t}-month discount %</span>
        <input type="number" min="0" max="90" step="1" required value={form.discounts[t]} onChange={e=>setForm(previous=>({...previous,discounts:{...previous.discounts,[t]:e.target.value}}))}/></label>)}
    </div>
    <fieldset className="pricing-start"><legend className="field-label">Starts</legend>
      <label><input type="radio" name={'start-'+product.code} checked={form.start==='now'} onChange={()=>set('start','now')}/> Now</label>
      <label><input type="radio" name={'start-'+product.code} checked={form.start==='later'} onChange={()=>set('start','later')}/> On</label>
      {form.start==='later' && <input type="datetime-local" required value={form.at} onChange={e=>set('at',e.target.value)} aria-label="Start date and time"/>}
    </fieldset>
    <label className="field"><span className="field-label">Note (optional)</span><input maxLength="500" value={form.note} onChange={e=>set('note',e.target.value)}/></label>
    <p className="muted">Example, 10 users for 12 months: {pricingExample(form.sar,Number(form.discounts[12])||0)}</p>
    <ErrorNotice message={state.error}/>
    {state.confirm && <p className="notice" data-tone="warn" role="alert">{state.confirm}{' '}
      <button type="button" className="button secondary" disabled={state.busy} onClick={()=>save(null,true)}>Save anyway</button></p>}
    <div className="actions"><button className="button primary" disabled={state.busy}>{state.busy?'Saving…':'Save new price'}</button>
      <button type="button" className="button" onClick={()=>onDone('')}>Cancel</button></div>
  </form>;
}
function PriceHistory({code}) {
  const {data,error}=useData('/admin/pricing/'+code+'/versions');
  if (error) return <ErrorNotice message={error}/>;
  if (!data) return <p role="status">Loading…</p>;
  return <div className="table-wrap" tabIndex="0" role="region" aria-label="Price history"><table>
    <thead><tr><th>Starts</th><th>SAR</th><th>USD</th><th>Changed by</th><th>Note</th></tr></thead>
    <tbody>{data.versions.map(v=><tr key={v.id}><td>{date(v.effectiveFrom)}</td><td>{sar(v.sar)}</td><td>{usd(v.usd)}</td><td>{v.createdBy}</td><td>{v.note||''}</td></tr>)}</tbody>
  </table></div>;
}
function AdminPricing({account}) {
  const {data,error,reload}=useData('/admin/pricing');
  const [open,setOpen]=useState({edit:null,history:null});
  const [notice,setNotice]=useState('');
  const [cancelError,setCancelError]=useState('');
  async function cancel(id) {
    setCancelError('');
    try { await api('/admin/pricing/versions/'+id,{method:'DELETE'}); setNotice('Scheduled price cancelled.'); reload(); }
    catch (failure) { setCancelError(failure.message); }
  }
  return <AdminWorkspace account={account} page="pricing">
    <PageHead eyebrow="Configure" title="Pricing" description="Prices for the SaaS kits, in SAR and USD, before 15% VAT. A change starts a new price; existing subscriptions keep their price until renewal."/>
    {notice && <p className="notice" data-tone="ok" role="status">{notice}</p>}
    <ErrorNotice message={error||cancelError}/>
    {!data && !error && <p role="status">Loading…</p>}
    {data?.products.map(product=><section key={product.code} className="panel pricing-product" aria-label={product.name}>
      <div className="pricing-head"><h2>{product.name}</h2>
        {open.edit!==product.code && <button className="button primary" onClick={()=>{setNotice('');setOpen({...open,edit:product.code});}}>Change price</button>}</div>
      {product.current ? <Facts items={[
        ['Per user / month',sar(product.current.sar)+' · '+usd(product.current.usd)],
        ['Term discounts',pricingTerms.map(t=>t+' mo '+(product.current.termDiscounts?.[t]??0)+'%').join(' · ')],
        ['In force since',date(product.current.effectiveFrom)],
        ['Changed by',product.current.createdBy]
      ]}/> : <p className="muted">No price yet.</p>}
      {product.scheduled.map(v=><p key={v.id} className="notice" data-tone="info">Scheduled from {date(v.effectiveFrom)}: {sar(v.sar)} · {usd(v.usd)}{' '}
        <button className="button secondary" onClick={()=>cancel(v.id)}>Cancel this change</button></p>)}
      {open.edit===product.code && <PriceForm product={product} onDone={message=>{setOpen({...open,edit:null}); if (message) { setNotice(message); reload(); }}}/>}
      <button className="link-button" aria-expanded={open.history===product.code} onClick={()=>setOpen({...open,history:open.history===product.code?null:product.code})}>
        {open.history===product.code?'Hide price history':'Show price history'}</button>
      {open.history===product.code && <PriceHistory code={product.code}/>}
    </section>)}
  </AdminWorkspace>;
}

// Licence state for administrators: users against seats, expiry, open warnings and their deadline.
// Where PostgreSQL runs for a subscription: a shared server (SaaS clients up to 15 users) or its own. Move to own
// database runs in the next nightly window (00:00-02:00 Saudi time); its copy on the shared server is kept 24 hours.
const ownMovePhases={scheduled:'Scheduled',creating:'Creating its database',stopping:'Stopping Odoo',copying:'Copying data',switching:'Switching',
  starting:'Starting Odoo',verifying:'Checking Odoo',failing:'Undoing',failed:'Failed',unavailable:'Moved, Odoo not available',done:'Moved'};
function DatabasePlacement({id}) {
  const path='/admin/subscriptions/'+id+'/database';
  const {data,error,reload}=useData(path,15000);
  const [dialog,confirm]=useConfirm();
  const [state,setState]=useState({busy:false,error:'',notice:''});
  if (error && /no active managed/i.test(error)) return null;
  const move=data?.move;
  const active=move && !['done','failed','unavailable'].includes(move.phase);
  async function moveOwn() {
    if (!await confirm({title:'Move to its own database?',icon:'database',tone:'warn',confirm:'Schedule the move',
      message:'Tonight between 00:00 and 02:00 Saudi time ('+date(data.nextWindow)+' here) Odoo stops for a few minutes while the data is copied to a new PostgreSQL cluster of its own. Its copy on '+data.server+' is kept for 24 hours, then removed.'})) return;
    setState({busy:true,error:'',notice:''});
    try { await api(path,{method:'POST',body:JSON.stringify({action:'move-own'})}); setState({busy:false,error:'',notice:'Move scheduled.'}); reload(); }
    catch (failure) { setState({busy:false,error:failure.message,notice:''}); }
  }
  return <section className="panel" aria-label="Database">
    {dialog}
    <h3>Database</h3>
    <ErrorNotice message={state.error || error}/>
    {state.notice && <p className="notice" data-tone="ok" role="status">{state.notice}</p>}
    {data && <Facts items={[
      ['PostgreSQL',data.shared ? 'Shared server '+data.server : 'Own cluster'],
      ...(move ? [['Move to own database',(ownMovePhases[move.phase] || move.phase)+(move.phase==='scheduled'?' for '+date(move.windowAt):'')+
        (move.reason==='seats'?' · '+move.seats+' users included':'')+(move.phase==='done' && move.movedAt?' '+date(move.movedAt):'')]] : []),
      ...(move?.error ? [['Reason',move.error]] : [])
    ]}/>}
    {data?.shared && !active && <p className="hint">Clients above {data.seatLimit} included users get their own database automatically.{' '}
      <button className="button secondary" disabled={state.busy} onClick={moveOwn}>Move to own database</button></p>}
  </section>;
}

function IncludedUsers({order,reload}) {
  const [seats,setSeats]=useState(String(order.seats));
  const [state,setState]=useState({busy:false,error:'',notice:''});
  async function save(event) {
    event.preventDefault();
    setState({busy:true,error:'',notice:''});
    try {
      const result=await api('/admin/subscriptions/'+order.id+'/seats',{method:'POST',body:JSON.stringify({seats:Number(seats)})});
      setState({busy:false,error:result.moveError || '',notice:'Included users set to '+result.seats+'.'+
        (result.database?.move?.phase==='scheduled'?' The database moves to its own cluster '+date(result.database.move.windowAt)+'.':'')});
      reload?.();
    } catch (failure) { setState({busy:false,error:failure.message,notice:''}); }
  }
  return <form className="licence-extend" onSubmit={save}>
    <label>Included users <input type="number" min="1" max="1000" value={seats} onChange={event=>setSeats(event.target.value)} style={{width:'6em'}}/></label>
    <button className="button secondary" disabled={state.busy || Number(seats)===order.seats}>Save</button>
    <ErrorNotice message={state.error}/>
    {state.notice && <p className="notice" data-tone="ok" role="status">{state.notice}</p>}
  </form>;
}

function LicencePanel({order,reload}) {
  const licence=order.licence;
  const [days,setDays]=useState(7);
  const [state,setState]=useState({busy:false,error:'',notice:''});
  if (!licence) return null;
  const flags=licenceFlags({seats:order.seats,...licence});
  const open=licence.violations.filter(v=>v.state==='open');
  async function extend(event) {
    event.preventDefault();
    setState({busy:true,error:'',notice:''});
    try {
      const result=await api('/admin/subscriptions/'+order.id+'/licence',{method:'POST',body:JSON.stringify({action:'extend',days})});
      setState({busy:false,error:'',notice:'Grace period extended to '+date(result.violations[0]?.deadline)+'.'});
      reload?.();
    } catch (failure) { setState({busy:false,error:failure.message,notice:''}); }
  }
  const reasons={seats:'More active users than included',expiry:'Subscription end date'};
  return <section className="licence-panel" aria-label="Licence">
    <div className="licence-head"><h3>Licence</h3><LicenceFlags flags={flags}/>{!flags.length && <span className="badge" data-tone="ok">Within licence</span>}</div>
    <Facts items={[
      ['Active users',<UsersCount activeUsers={licence.activeUsers} seats={order.seats}/>],
      ['Users checked',date(licence.usersCheckedAt)],
      ['Expires',date(licence.expiresAt)]
    ]}/>
    {licence.violations.map(v=><p key={v.reason} className="notice" data-tone={v.state==='suspended'?'bad':'warn'} role="status">
      <strong>{reasons[v.reason]}</strong>{v.reason==='seats' && ': '+v.activeUsers+' active users for '+v.seats+' included'}.{' '}
      {v.state==='suspended' ? 'Suspended automatically. Resume access to lift the suspension; a persisting breach starts a new warning and grace period.' :
        'First warning '+date(v.openedAt)+'; suspends automatically on '+date(v.deadline)+(v.extendedAt?' (extended '+date(v.extendedAt)+')':'')+'.'}</p>)}
    {open.length>0 && <form className="licence-extend" onSubmit={extend}>
      <label>Extend grace period by <select value={days} onChange={event=>setDays(Number(event.target.value))}>
        {[3,7,14,30].map(value=><option key={value} value={value}>{plural(value,'day')}</option>)}</select></label>
      <button className="button secondary" disabled={state.busy}>Extend</button>
    </form>}
    <IncludedUsers order={order} reload={reload}/>
    <ErrorNotice message={state.error}/>
    {state.notice && <p className="notice" data-tone="ok" role="status">{state.notice}</p>}
  </section>;
}

function AdminSubscription({order,company,reload:reloadOrder}) {
  const path='/admin/subscriptions/'+order.id+'/lifecycle';
  const {data,error,reload}=useData(path,5000);
  const [state,setState]=useState({busy:false,error:'',notice:''});
  const [retirement,setRetirement]=useState(null);
  const [tab,setTab]=useState('overview');
  const [dialog,confirm]=useConfirm();
  const lifecycle=data?.lifecycle;
  const host=hostname(order.instance_url);
  const status=order.deleted_at?'deleted':retirement==='retired'?'retired':retirement==='discarding'?order.status:retirement?'suspended':lifecycle?.suspended?'suspended':lifecycle?.expired?'expired':order.status;
  const runtime=lifecycle?.suspended?(lifecycle.paused?'Odoo access blocked':'Suspending…'):
    lifecycle?.expired?'Subscription expired':lifecycle?.ready?'Operational':'Odoo unavailable or starting';
  async function resetOdooPassword() {
    if (!await confirm({title:'Reset the Odoo password?',icon:'shield',tone:'bad',confirm:'Reset Odoo password',
      message:'The customer\'s Odoo login on '+(host || 'this instance')+' gets a new random password and is signed out of Odoo. The previous password stops working. The customer receives an email with a 24-hour link to view the new password; you will not see it.'})) return;
    setState({busy:true,error:'',notice:''});
    try {
      const result=await api('/admin/subscriptions/'+order.id+'/odoo-password',{method:'POST',body:'{}'});
      setState({busy:false,error:'',notice:'Odoo password reset. The new sign-in link was emailed to '+result.email+'.'});
      reloadOrder?.();
    } catch (failure) { setState({busy:false,error:failure.message,notice:''}); }
  }
  async function change(action) {
    if (action==='suspend' && !await confirm({title:'Suspend Odoo access?',icon:'pause',tone:'bad',confirm:'Suspend access',
      message:'The customer can no longer use '+(host || 'this instance')+'. The database and backups are kept, and you can resume access at any time.'})) return;
    setState({busy:true,error:'',notice:''});
    try {
      await api(path,{method:'POST',body:JSON.stringify({action})});
      setState({busy:false,error:'',notice:action==='suspend'?'Suspension requested.':'Resume requested.'});
      reload();
      reloadOrder?.();
    } catch (failure) { setState({busy:false,error:failure.message,notice:''}); }
  }
  const operations=['ready','retired'].includes(order.status);
  const sizing=lifecycle && !retirement && order.status==='ready';
  const tabs=[{id:'overview',label:'Overview',icon:'grid'},
    ...(operations?[{id:'usage',label:'Usage',icon:'activity'},{id:'backups',label:'Backups',icon:'database'},{id:'logs',label:'Logs',icon:'file'}]:[]),
    ...(sizing?[{id:'resources',label:'Resources',icon:'sliders'}]:[]),
    {id:'danger',label:'Danger zone',icon:'trash',danger:true}];
  const current=tabs.some(item=>item.id===tab)?tab:'overview';
  const panel=id=>({role:'tabpanel',id:'panel-'+id,'aria-labelledby':'tab-'+id,hidden:current!==id});
  const approved=order.reviewed_at || ['provisioning','ready','failed','retired'].includes(order.status);
  return <section className="panel subscription-detail dashboard-stack" aria-label={company+' subscription'}>
    {dialog}
    <div className="detail-head">
      <div><div className="detail-title"><h2 dir="auto">{company}</h2><Status value={status}/></div>
        <div className="detail-sub" dir="ltr"><span>{host || 'No Odoo address yet'}</span>{lifecycle?.project && <span>{lifecycle.project}</span>}
          {lifecycle?.revision && <span>rev {lifecycle.revision.slice(0,8)}</span>}</div></div>
      {!retirement && lifecycle && <div className="actions">
        <button className={'button '+(lifecycle.suspended?'secondary':'danger')} disabled={state.busy || Boolean(error)}
          onClick={()=>change(lifecycle.suspended?'resume':'suspend')}><Icon name={lifecycle.suspended?'play':'pause'}/>{lifecycle.suspended?'Resume access':'Suspend'}</button>
        {order.status==='ready' && <button className="button secondary" disabled={state.busy || Boolean(error)} onClick={resetOdooPassword}>
          <Icon name="shield"/>Reset Odoo password</button>}
        {lifecycle.ready && <OdooLink url={order.instance_url}/>}
      </div>}
    </div>
    <ActivitySteps steps={[
      ['Requested',date(order.requested_at),'done'],
      ['Approved',order.reviewed_at && date(order.reviewed_at),approved?'done':order.status==='declined'?'failed':'pending'],
      [order.status==='failed'?'Provisioning failed':'Provisioned',order.ready_at && date(order.ready_at),
        order.status==='failed'?'failed':['ready','retired'].includes(order.status)?'done':order.status==='provisioning'?'active':'pending'],
      ['Odoo access',lifecycle?runtime:status==='retired'?'Retired':null,status==='retired'?'done':lifecycle?.ready && !lifecycle.suspended?'done':lifecycle?.suspended||lifecycle?.expired?'failed':'pending'],
      ['Expires',lifecycle?date(lifecycle.expiresAt):null,lifecycle?.expired?'failed':'pending']
    ]}/>
    <ErrorNotice message={state.error || (!retirement && error)}/>
    {state.notice && <p className="notice" data-tone="ok" role="status">{state.notice}</p>}
    {retirement && retirement!=='retired' && current!=='danger' && <p className="notice" data-tone="warn" role="status">
      Retirement in progress. <button type="button" className="link-button" onClick={()=>setTab('danger')}>Open the danger zone</button></p>}
    <Tabs label="Subscription sections" tabs={tabs} value={current} onChange={setTab}/>
    <div {...panel('overview')}>
      <Facts items={[
        ['Solution',products[order.solution]?.name || order.solution],['Term',termLabel(order.term)],['Users',order.seats],
        ['Requested',date(order.requested_at)],['Odoo address',host || '—'],
        ...(lifecycle ? [['Odoo access',runtime],['Expires',date(lifecycle.expiresAt)],['Database',lifecycle.databaseReady?'Ready':'Unavailable'],
          ['Project',lifecycle.project],['Deployed revision',lifecycle.revision?.slice(0,12) || '—']] : [])
      ]}/>
      <LicencePanel order={order} reload={reloadOrder}/>
    </div>
    {current==='usage' && <div {...panel('usage')}><SubscriptionUsage id={order.id}/></div>}
    {current==='backups' && <div {...panel('backups')}><SubscriptionBackups id={order.id} status={order.status}/></div>}
    {current==='logs' && <div {...panel('logs')}><SubscriptionLogView id={order.id}/></div>}
    {current==='resources' && sizing && <div {...panel('resources')}><DatabasePlacement key={'db-'+order.id} id={order.id}/><ResourceSizing key={order.id} id={order.id}/></div>}
    <div {...panel('danger')}><Retirement order={order} onChange={setRetirement}/></div>
  </section>;
}

const updateLabels={preparing:'Preparing',promoting:'Promoting',queued:'Queued',checking:'Isolated checks',
  checked:'Checks passed',quiescing:'Stopping Odoo',backing_up:'Taking rollback snapshot',upgrading:'Upgrading database',
  deploying:'Checking Odoo readiness',rollback_stopping:'Stopping failed deployment',restoring:'Restoring snapshot',
  recovering:'Checking restored Odoo',succeeded:'Succeeded',rolled_back:'Rolled back',recovery_required:'Recovery required',
  superseded:'Superseded',failed:'Failed',blocked:'Blocked'};

function Updates({account}) {
  const [solution,setSolution]=useState('construction');
  const [page,setPage]=useState(1);
  const query='/admin/updates?'+new URLSearchParams({solution,page});
  const {data:response,error,reload}=useData(query,8000);
  const data=response?.solution===solution ? response : null;
  const upgradesSupported=data?.upgradesSupported;
  const rolloutPath='/admin/updates/rollout?'+new URLSearchParams({solution});
  const rolloutQuery=useData(rolloutPath,8000);
  const rollout=rolloutQuery.data?.solution===solution ? rolloutQuery.data.rollout : null;
  const [targets,setTargets]=useState([]);
  const [reviewRollout,setReviewRollout]=useState(false);
  const [timing,setTiming]=useState('now');
  const [startAt,setStartAt]=useState('');
  const [selected,setSelected]=useState(null);
  const [confirmation,setConfirmation]=useState('');
  const [busy,setBusy]=useState(false);
  const [failure,setFailure]=useState('');
  const [notice,setNotice]=useState('');
  const rows=data?.subscriptions || [];
  const current=rows.find(row=>row.id===selected);
  const timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const rolloutActive=activeRollout(rollout);
  const release=targets[0]?.release;
  function changeSolution(event) {
    setSolution(event.target.value);
    setPage(1);
    setSelected(null);
    setConfirmation('');
    setTargets([]);
    setReviewRollout(false);
    setTiming('now');
    setStartAt('');
    setFailure('');
    setNotice('');
  }
  function toggleTarget(row) {
    setReviewRollout(false);
    setTargets(items=>items.some(item=>item.id===row.id) ? items.filter(item=>item.id!==row.id) :
      [...items,{id:row.id,company:row.company,host:row.host,serving:row.serving,release:row.release}]);
  }
  async function changeRollout(event,action) {
    event.preventDefault();
    setBusy(true);
    setFailure('');
    setNotice('');
    try {
      const date=timing==='scheduled'?new Date(startAt):null;
      if (action==='start' && date && !(date.getTime()>Date.now())) throw Error('Choose a future start time.');
      const input=action==='cancel'?{action,id:rollout.id}:{action,release,startAt:date?.toISOString() ?? null,
        targets:targets.map(({id,host,serving})=>({id,host,serving}))};
      await api(rolloutPath,{method:'POST',body:JSON.stringify(input)});
      if (action==='start') {
        setTargets([]);
        setReviewRollout(false);
      }
      setNotice(action==='cancel'?'Rollout cancelled.':timing==='scheduled'?'Rollout scheduled.':'Rollout approved.');
      rolloutQuery.reload();
      reload();
    } catch (err) { setFailure(err.message); }
    finally { setBusy(false); }
  }
  async function promote(event) {
    event.preventDefault();
    setBusy(true);
    setFailure('');
    setNotice('');
    try {
      await api('/admin/subscriptions/'+current.id+'/updates',{method:'POST',
        body:JSON.stringify({release:current.release,serving:current.serving,confirmation})});
      setSelected(null);
      setNotice('Update queued for '+current.company+'.');
      reload();
    } catch (err) { setFailure(err.message); }
    finally { setBusy(false); }
  }
  return <AdminWorkspace account={account} page="updates">
    <PageHead eyebrow="Change" title="SaaS Kit updates" description="Roll a pinned Kit release out to customer instances, one at a time, with a rollback snapshot before each upgrade."/>
    <div className="chips" role="group" aria-label="SaaS package">
      {Object.entries(products).map(([key,product])=><button key={key} type="button" className="chip" aria-pressed={solution===key} disabled={busy}
        onClick={()=>changeSolution({target:{value:key}})}>{product.name}</button>)}
    </div>
    <ErrorNotice message={error || failure}/>
    <ErrorNotice message={rolloutQuery.error}/>
    {notice && <p className="notice" data-tone="ok" role="status">{notice}</p>}
    {showRollout(rollout) && <section className="panel dashboard-stack" aria-label="Latest rollout">
      <div className="detail-title"><h2>{rolloutHeading(rollout)} <code>{rollout.release.slice(0,8)}</code></h2><span className="badge" data-tone={({scheduled:'info',running:'info',paused:'warn',succeeded:'ok',cancelled:'mute'})[rollout.phase]}>{({scheduled:'Scheduled',running:'Running',paused:'Paused',succeeded:'Succeeded',cancelled:'Cancelled'})[rollout.phase]}</span></div>
      <p>{({scheduled:'Scheduled',running:'Running',paused:'Paused',succeeded:'Succeeded',cancelled:'Cancelled'})[rollout.phase]}
        {' · '}{new Date(rollout.startAt).toLocaleString()} ({timeZone})</p>
      {rollout.phase==='paused' && <p>Remaining customers are on hold. Review the failed update before cancelling and approving a new rollout for the remaining customers.</p>}
      {(()=>{const list=<ol>{rolloutTargets(rollout).map(target=><li key={target.id}>
        <strong>{target.host}</strong>{' · '}{updateLabels[target.phase] || 'Pending'}
        {target.retired && <>{' '}<span className="badge" data-tone="mute">Retired since</span></>}
        {target.message && <div>{target.message}</div>}
        {target.build && <div className="backup-id">Build {target.build}</div>}
        {target.backup && <div>Rollback snapshot retained</div>}
      </li>)}</ol>;
        return activeRollout(rollout) ? list : <details><summary>{rolloutSummary(rollout)}</summary>{list}</details>;})()}
      {['scheduled','paused'].includes(rollout.phase) && <div className="actions">
        <button type="button" className="button outline" disabled={busy} onClick={event=>changeRollout(event,'cancel')}>Cancel rollout</button>
      </div>}
    </section>}
    {upgradesSupported && targets.length>0 && !rolloutActive && <section className="panel dashboard-stack" aria-label="Rollout selection">
      <p>{targets.length} selected · Release {release.slice(0,8)}</p>
      <div className="actions">
        <button type="button" className="button primary" disabled={busy} onClick={()=>{setSelected(null);setReviewRollout(true);}}>Review rollout</button>
        <button type="button" className="button outline" disabled={busy} onClick={()=>{setTargets([]);setReviewRollout(false);}}>Clear selection</button>
      </div>
      {reviewRollout && <form className="dashboard-stack" onSubmit={event=>changeRollout(event,'start')}>
        <ol>{targets.map(target=><li key={target.id}><strong dir="auto">{target.company}</strong> · {target.host}</li>)}</ol>
        <label>Start <select value={timing} onChange={event=>setTiming(event.target.value)}>
          <option value="now">Upgrade now</option><option value="scheduled">Schedule upgrade</option>
        </select></label>
        {timing==='scheduled' && <label>Start date and time ({timeZone})
          <input type="datetime-local" required value={startAt} onChange={event=>setStartAt(event.target.value)}/>
        </label>}
        <p>Customers upgrade in the order shown. HMLAB pauses the rollout if any update fails.</p>
        <div className="actions"><button className="button primary" disabled={busy || rolloutQuery.data?.solution!==solution}>
          {timing==='scheduled'?'Approve and schedule':'Approve and start'}
        </button></div>
      </form>}
    </section>}
    {!data && !error && <div className="panel flush"><Loading label="Loading subscriptions…"/></div>}
    {data && !upgradesSupported && <p className="notice" data-tone="warn">{data.linkUnavailable ? 'Kit link status is temporarily unavailable.' :
      'Link and pin a Kit in SaaS Packages to enable upgrades for '+products[solution].name+'.'}</p>}
    {data && (rows.length ? <div className="panel table-wrap"><table aria-label={products[solution].name+' subscriptions'}>
      <thead><tr>{upgradesSupported && <th scope="col">Select</th>}<th scope="col">Customer</th>
        {upgradesSupported && <><th scope="col">Serving commit</th><th scope="col">Installed Kit release</th><th scope="col">Pinned Kit release</th><th scope="col">Status</th><th scope="col">Action</th></>}</tr></thead>
      <tbody>{rows.map(row=><tr key={row.id}>
        {upgradesSupported && <td><input type="checkbox" aria-label={'Select '+row.company} checked={targets.some(target=>target.id===row.id)}
          disabled={busy || rolloutActive || (!targets.some(target=>target.id===row.id) &&
            (!row.ready || targets.length>=50 || Boolean(release && release!==row.release)))}
          onChange={()=>toggleTarget(row)}/></td>}
        <td><div className="cell-main"><span dir="auto">{row.company}</span><small className="mono" dir="ltr">{hostname(row.instance_url)}</small></div></td>
        {upgradesSupported && <><td>{row.serving?.slice(0,8) || '—'}</td>
        <td title={row.installedRelease || undefined}>{row.installedRelease?.slice(0,8) || 'Unknown'}</td>
        <td title={row.release || undefined}>{row.release?.slice(0,8) || '—'}</td>
        <td><span className="badge" data-tone={row.ready?'info':row.reason?'warn':row.available?'warn':'ok'}>{row.ready?'Update available':row.reason || (row.available?'Review needed':'Current')}</span>
          {row.update && <details><summary>{updateLabels[row.update.phase] || row.update.phase}</summary>
            {row.update.message && <p>{row.update.message}</p>}
            {row.update.build && <p className="backup-id">Build {row.update.build}</p>}
            {row.update.backup && <p>Rollback snapshot retained</p>}
          </details>}</td>
        <td className="cell-actions">{row.ready && <button className="button small" disabled={busy || ['running','paused'].includes(rollout?.phase)} onClick={()=>{
          setConfirmation('');setFailure('');setSelected(row.id);
        }}>Review update</button>}</td></>}
      </tr>)}</tbody></table></div> : <div className="panel"><Empty icon="refresh" title="No managed subscriptions">{products[solution].name} has no managed subscriptions yet.</Empty></div>)}
    <Pagination page={page} hasMore={data?.hasMore} busy={busy} onChange={next=>{setSelected(null);setPage(next);}}/>
    {current?.ready && <form className="panel dashboard-stack" onSubmit={promote}>
      <h2>Upgrade {current.company}</h2>
      <p>HMLAB runs isolated checks, stops Odoo for the backup and upgrade, and restores the previous database and code if the upgrade fails.</p>
      <label>Type {current.host}<input value={confirmation} onChange={event=>setConfirmation(event.target.value)}
        autoComplete="off" spellCheck={false}/></label>
      <div className="actions"><button className="button primary" disabled={busy || ['running','paused'].includes(rollout?.phase) || confirmation!==current.host}>Upgrade subscription</button>
        <button type="button" className="button outline" disabled={busy} onClick={()=>setSelected(null)}>Cancel</button></div>
    </form>}
  </AdminWorkspace>;
}

function CustomerNameForm({customer,reload}) {
  const [editing,setEditing]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function save(event) {
    event.preventDefault();
    const fullName=new FormData(event.currentTarget).get('fullName');
    setBusy(true);
    setError('');
    try {
      await api('/admin/customers/'+customer.id,{method:'PATCH',body:JSON.stringify({fullName})});
      reload();
      setEditing(false);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return editing ? <form className="customer-name-form" onSubmit={save}>
    <label>Full name<input name="fullName" defaultValue={customer.full_name || ''} dir="auto" maxLength={100} autoComplete="off" /></label>
    <div className="actions"><button className="button primary" disabled={busy}>Save name</button>
      <button type="button" className="button outline" disabled={busy} onClick={()=>{setError('');setEditing(false);}}>Cancel</button></div>
    <ErrorNotice message={error}/>
  </form> : <button type="button" className="button small" onClick={()=>setEditing(true)}>Edit name</button>;
}

function CustomerPasswordReset({customer}) {
  const [confirming,setConfirming]=useState(false);
  const [busy,setBusy]=useState(false);
  const [sent,setSent]=useState('');
  const [error,setError]=useState('');
  async function send() {
    setBusy(true);
    setError('');
    try {
      const result=await api('/admin/customers/'+customer.id+'/password-reset',{method:'POST',body:'{}'});
      setSent(result.email);
      setConfirming(false);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return <div className="customer-password-reset">
    {confirming ? <div className="actions">
      <span>Email a password reset link to <bdi>{customer.email}</bdi>? The link works for 30 minutes; the current password keeps working until the customer sets a new one.</span>
      <button type="button" className="button primary small" disabled={busy} onClick={send}>Send reset link</button>
      <button type="button" className="button outline small" disabled={busy} onClick={()=>{setError('');setConfirming(false);}}>Cancel</button>
    </div> : <button type="button" className="button small" onClick={()=>{setSent('');setConfirming(true);}}>Reset password</button>}
    {sent && <p className="notice" role="status">A password reset link was sent to <bdi>{sent}</bdi>.</p>}
    <ErrorNotice message={error}/>
  </div>;
}

// Block or allow the customer's sign-in. Subscriptions and Odoo instances keep running either way.
function CustomerAccess({customer,reload}) {
  const [confirming,setConfirming]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const blocked=Boolean(customer.blocked_at);
  async function change() {
    setBusy(true);
    setError('');
    try {
      await api('/admin/customers/'+customer.id+'/access',{method:'POST',body:JSON.stringify({blocked:!blocked})});
      setConfirming(false);
      reload();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return <div className="customer-password-reset">
    {confirming ? <div className="actions">
      <span>{blocked
        ? <>Allow <bdi>{customer.email}</bdi> to sign in to the Store again?</>
        : <>Block sign-in for <bdi>{customer.email}</bdi>? They are signed out everywhere and cannot sign in or reset their password. Their subscriptions and Odoo instances keep running.</>}</span>
      <button type="button" className={'button small '+(blocked?'primary':'danger')} disabled={busy} onClick={()=>{void change();}}>{blocked?'Allow sign-in':'Block sign-in'}</button>
      <button type="button" className="button outline small" disabled={busy} onClick={()=>{setError('');setConfirming(false);}}>Cancel</button>
    </div> : <button type="button" className="button small" onClick={()=>setConfirming(true)}>{blocked?'Allow sign-in':'Block sign-in'}</button>}
    <ErrorNotice message={error}/>
  </div>;
}

const retirementNotices={
  delete:host=>host+' is being deleted. The verified final backup is kept in private storage.',
  purge:host=>'Deleting '+host+' from the customer\'s view. The kept backups expire after 12 months.',
  discard:host=>host+' is retired. Its Odoo address is free again.'
};

function Customers({account}) {
  const id=new URLSearchParams(location.search).get('customer');
  const showDeleted=new URLSearchParams(location.search).get('deleted')==='1';
  const [search,setSearch]=useState('');
  const [status,setStatus]=useState('ready');
  const [page,setPage]=useState(1);
  const [selected,setSelected]=useState(()=>new URLSearchParams(location.search).get('subscription'));
  // One-time message after deleting a subscription; dropped from the address so a reload does not repeat it.
  const [notice]=useState(()=>{
    const params=new URLSearchParams(location.search), key=params.get('notice'), message=Object.hasOwn(retirementNotices,key||'') && retirementNotices[key];
    return message ? message(params.get('host') || 'The subscription') : '';
  });
  useEffect(()=>{if (notice) history.replaceState(null,'',location.pathname);},[notice]);
  const path=id?'/admin/customers/'+encodeURIComponent(id)+(showDeleted?'?deleted=1':''):
    '/admin/customers?'+new URLSearchParams({q:search,status,page:String(page)});
  const result=useData(path,id?10000:0);
  const {data,error}=result.path===path ? result : {};
  const subscriptions=data?.subscriptions || [];
  const order=subscriptions.find(item=>item.id===selected) || (subscriptions.length===1 ? subscriptions[0] : null);
  const customer=data?.customer;
  const name=customer && (customer.full_name || customer.email);
  const companyOf=item=>item.company_name?.trim() || customer.company;
  return <AdminWorkspace account={account} page="customers" crumbs={customer?[{label:name}]:[]}>
    {!id && <PageHead eyebrow="Operate" title="Customers" description="Accounts that requested OdooTec Cloud subscriptions and the instances they own."/>}
    {id && <a className="back-link" href="/admin/customers"><Icon name="chevronLeft"/>All customers</a>}
    {notice && !id && <p className="notice" data-tone="ok" role="status">{notice}</p>}
    <ErrorNotice message={error}/>
    {!id && <section className="panel flush" aria-label="Customers">
      <div className="data-toolbar">
        <label className="search-field"><Icon name="search"/><span className="visually-hidden">Search customers</span>
          <input type="search" placeholder="Search by name, email or company" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></label>
        <label className="visually-hidden" htmlFor="customer-status">Subscription status</label>
        <select id="customer-status" value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}>
          <option value="all">All statuses</option>
          {['ready','review','provisioning','failed','declined','retired','deleted'].map(value=>
            <option key={value} value={value}>{statusLabels[value]}</option>)}
          <option value="licence">Licence issues</option>
        </select>
      </div>
      {!data && !error && <Loading label="Loading customers…"/>}
      {data?.customers?.length ? <div className="table-wrap"><table aria-label="Customers" className="customer-table">
        <thead><tr><th scope="col">Customer</th><th scope="col">Instance</th><th scope="col">Status</th><th scope="col" className="num">Users<span className="th-sub">active / included</span></th>
          <th scope="col">Expires</th><th scope="col">Licence</th><th scope="col"><span className="visually-hidden">Open</span></th></tr></thead>
        {data.customers.map(item=>{
          const instances=item.instances || [];
          const customerHref='/admin/customers?customer='+item.id+(status==='deleted'?'&deleted=1':'');
          const flagged=instances.map(instance=>instance.status==='ready' ? licenceFlags({...instance,violations:instance.licence}) : []);
          const issues=flagged.filter(flags=>flags.some(flag=>flag.tone==='bad')).length;
          const person=<th scope="rowgroup" rowSpan={Math.max(1,instances.length)} className="customer-cell"><div className="cell-person"><Avatar name={item.full_name || item.email}/><div className="cell-main">
            <a className="row-link" href={customerHref}><bdi>{item.full_name || item.email}</bdi></a>
            {item.full_name && <small dir="ltr">{item.email}</small>}
            <small>{plural(item.subscriptions,'subscription')}</small>
            {item.blocked_at ? <span className="badge" data-tone="bad">Sign-in blocked</span> : null}
            {issues>0 && <span className="badge" data-tone="bad">{issues===1?'Licence issue':issues+' licence issues'}</span>}</div></div></th>;
          return <tbody key={item.id} className="customer-group" data-attention={issues>0}>
            {instances.length ? instances.map((instance,index)=>{
              const href='/admin/customers?'+new URLSearchParams({customer:item.id,subscription:instance.id,...(instance.status==='deleted'&&{deleted:'1'})});
              const ready=instance.status==='ready';
              return <tr key={instance.id}>
                {index===0 && person}
                <td className="instance-cell"><a className="instance-link" href={href}><bdi>{instance.company}</bdi></a></td>
                <td data-label="Status" className="status-cell"><Status value={instance.licence?.some(v=>v.state==='suspended') ? 'suspended' : instance.status}/></td>
                <td className="num" data-label="Users">{ready ? <UsersCount activeUsers={instance.activeUsers} seats={instance.seats}/> : <span className="muted">{instance.seats}</span>}</td>
                <td data-label="Expires" className={ready && instance.expiresAt && daysUntil(instance.expiresAt)<=14 ? 'expiry-soon' : 'muted'}>{ready ? shortDate(instance.expiresAt) : '—'}</td>
                <td data-label="Licence">{!ready ? <span className="muted">—</span> : flagged[index].length ? <LicenceFlags flags={flagged[index]}/> :
                  instance.activeUsers!=null || instance.expiresAt ? <span className="badge" data-tone="ok">Within licence</span> : <span className="muted">Not checked yet</span>}</td>
                <td className="cell-actions"><a className="icon-button" href={href} aria-label={'Open '+instance.company}><Icon name="chevronRight"/></a></td>
              </tr>;
            }) : <tr>{person}<td colSpan={5} className="muted">No subscriptions</td>
              <td className="cell-actions"><a className="icon-button" href={customerHref} aria-label={'Open '+(item.full_name || item.email)}><Icon name="chevronRight"/></a></td></tr>}
          </tbody>;
        })}</table></div>
        : data && <Empty icon="users" title="No matching customers">{status==='ready' ? 'No customers with Ready instances match. Try “All statuses”.' : status==='licence' ? 'No subscription is over its user limit, expiring within 14 days or suspended for its licence.' : 'Try a different search or status.'}</Empty>}
      <div className="table-foot">{(page>1 || data?.hasMore) && <Pagination page={page} hasMore={data?.hasMore} onChange={setPage}/>}</div>
    </section>}
    {id && !data && !error && <div className="panel flush"><Loading label="Loading customer…"/></div>}
    {customer && <>
      <div className="panel"><div className="detail-head">
        <div className="cell-person"><Avatar name={name}/><div className="cell-main">
          <h1 style={{fontSize:'var(--text-2xl)'}}><bdi>{name}</bdi></h1>
          <small dir="ltr">{customer.email} · {subscriptions.length} {subscriptions.length===1?'subscription':'subscriptions'}</small>
          {customer.blocked_at ? <span className="badge" data-tone="bad">Sign-in blocked since {date(customer.blocked_at)}</span> : null}</div></div>
        <div className="customer-actions">
          <CustomerNameForm key={customer.id} customer={customer} reload={result.reload}/>
          {!customer.blocked_at && <CustomerPasswordReset key={'reset-'+customer.id} customer={customer}/>}
          <CustomerAccess key={'access-'+customer.id} customer={customer} reload={result.reload}/>
        </div>
      </div></div>
      {subscriptions.length ? <div className="sub-list" role="group" aria-label="Customer subscriptions">
        {subscriptions.map(item=><button key={item.id} type="button" className="sub-item" aria-pressed={order?.id===item.id} onClick={()=>setSelected(item.id)}>
          <span className="cell-main"><span dir="auto">{companyOf(item)}</span>
            <small>{products[item.solution]?.name || item.solution} · {termLabel(item.term)} · requested {date(item.requested_at)}</small></span>
          <span className="licence-flags">{item.licence && <LicenceFlags flags={licenceFlags({seats:item.seats,...item.licence})}/>}<Status value={item.deleted_at?'deleted':item.licence?.violations.some(v=>v.state==='suspended')?'suspended':item.status}/></span>
        </button>)}
      </div> : <div className="panel"><Empty icon="layers" title="No subscriptions yet">This customer has an account but has not requested a subscription.</Empty></div>}
      {order && <AdminSubscription key={order.id} order={order} company={companyOf(order)} reload={result.reload}/>}
    </>}
  </AdminWorkspace>;
}

function Admin({account,domain}) {
  const {data,error,reload}=useData('/admin/requests',10000);
  const [selected,setSelected]=useState(null);
  const [search,setSearch]=useState('');
  const [status,setStatus]=useState('active');
  const [state,setState]=useState({busy:false,error:'',id:null});
  const [dialog,confirm]=useConfirm();
  const rows=data?.requests || [];
  const query=search.trim().toLowerCase();
  const filtered=rows.filter(row=>(status==='all'||(status==='active'?!closedStatuses.includes(row.status):row.status===status)) &&
    [row.company,row.email,row.id,products[row.solution]?.name].some(value=>value?.toLowerCase().includes(query)));
  const current=rows.find(row=>row.id===selected);
  const reviewBack=useRef(null);
  const requestButtons=useRef(new Map());
  const previousSelection=useRef(null);
  useEffect(() => {
    if (selected) reviewBack.current?.focus();
    else requestButtons.current.get(previousSelection.current)?.focus();
    previousSelection.current=selected;
  },[selected]);

  async function updateRequest(decision) {
    const {id,company}=current;
    if (decision==='delete' && !await confirm({title:'Delete this request?',icon:'trash',tone:'bad',confirm:'Delete request',
      message:'The subscription request from '+company+' is removed permanently. The customer account stays.'})) return;
    setSelected(id);
    setState({busy:true,error:'',id});
    try {
      const path='/admin/requests/'+id;
      if (decision==='delete') await api(path,{method:'DELETE'});
      else await api(path+'/decision',{method:'POST',body:JSON.stringify({decision})});
      if (decision==='delete') setSelected(null);
      reload();
      setState({busy:false,error:'',id});
    } catch(error) { setState({busy:false,error:error.message,id}); }
  }

  const tiles=[['review','Awaiting review','warn'],['provisioning','Provisioning','info'],['ready','Ready','ok'],['failed','Needs attention','bad']];
  return <AdminWorkspace account={account} page="requests" crumbs={selected?[{label:current?.company || 'Request'}]:[]}>
    {dialog}
    <ErrorNotice message={error}/>
    {!selected ? <>
      <PageHead eyebrow="Operate" title="Subscription requests" description="Review new requests, approve provisioning and follow each instance until it is ready."
        meta={data ? <span className="live">Updated every 10 s</span> : null}/>
      {!data&&!error&&<div className="panel flush"><Loading label="Loading requests…"/></div>}
      {data && <>
        <div className="kpis" role="group" aria-label="Filter by status">
          {tiles.map(([value,label,tone])=><button key={value} type="button" className="kpi" data-tone={tone}
            data-alert={value==='failed' && rows.some(row=>row.status==='failed')} aria-pressed={status===value} onClick={()=>setStatus(status===value?'active':value)}>
            <span className="kpi-label">{label}</span><span className="kpi-value">{rows.filter(row=>row.status===value).length}</span>
            <span className="kpi-sub">{status===value?'Showing only these · click to clear':'Click to filter'}</span>
          </button>)}
        </div>
        <section className="panel flush" aria-label="Requests">
          <div className="data-toolbar">
            <label className="search-field"><Icon name="search"/><span className="visually-hidden">Search requests</span>
              <input type="search" placeholder="Search customer, email, solution or request ID" value={search} onChange={event=>setSearch(event.target.value)}/></label>
            <label className="visually-hidden" htmlFor="request-status">Request status</label>
            <select id="request-status" value={status} onChange={event=>setStatus(event.target.value)}>
              <option value="active">Active requests</option><option value="all">All statuses</option>{Object.entries(statusLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
            </select>
            <span className="data-toolbar-meta">{filtered.length} of {rows.length}</span>
          </div>
          {filtered.length ? <div className="table-wrap"><table aria-label="Subscription requests"><thead><tr><th scope="col">Customer</th><th scope="col">Solution</th><th scope="col">Term</th><th scope="col" className="num">Users</th><th scope="col">Requested</th><th scope="col">Status</th><th scope="col"><span className="visually-hidden">Review</span></th></tr></thead><tbody>{filtered.map(row=><tr key={row.id}>
            <td><div className="cell-person"><Avatar name={row.company} small/><div className="cell-main"><button className="row-link" ref={node=>{
              if (node) requestButtons.current.set(row.id,node);
              else requestButtons.current.delete(row.id);
            }} onClick={()=>setSelected(row.id)} dir="auto">{row.company}</button><small dir="ltr">{row.email}</small></div></div></td>
            <td>{products[row.solution]?.name || row.solution}</td><td className="term-cell">{termLabel(row.term)}</td><td className="num">{row.seats}</td>
            <td className="muted">{date(row.requested_at)}</td><td><Status value={row.status}/></td>
            <td className="cell-actions"><button type="button" className="icon-button" tabIndex={-1} aria-hidden="true" onClick={()=>setSelected(row.id)}><Icon name="chevronRight"/></button></td>
          </tr>)}</tbody></table></div> : <Empty icon="inbox" title={rows.length?'No requests match':'No requests yet'}>
            {rows.length?(status==='active'?'No active requests match. Retired, deleted and declined requests are under “All statuses”.':'Clear the search or status filter to see all requests.'):'New subscription requests from the Store appear here for review.'}</Empty>}
        </section>
      </>}
    </> : <>
      <button ref={reviewBack} type="button" className="back-link" disabled={state.busy} onClick={()=>setSelected(null)}><Icon name="chevronLeft"/>All requests</button>
      {!current && <div className="panel"><Empty icon="inbox" title="Request no longer available">It may have been deleted by another administrator.</Empty></div>}
      {current && <section className="panel request-detail dashboard-stack" aria-label="Selected request">
        <div className="detail-head">
          <div><div className="detail-title"><h2 dir="auto">{current.company}</h2><Status value={current.status}/></div>
            <div className="detail-sub" dir="ltr"><span>{current.email}</span><span>{current.id}</span></div></div>
          <div className="actions">
            {current.status==='ready' && current.instance_url && <a className="button" href={current.instance_url} target="_blank" rel="noreferrer">Open Odoo<Icon name="external"/></a>}
            {(['review','declined'].includes(current.status) || current.status==='failed' && !current.instance_id) && <button className="button danger" disabled={state.busy} onClick={()=>updateRequest('delete')}><Icon name="trash"/>Delete</button>}
            {current.status==='review' && <>
              <button className="button" disabled={state.busy} onClick={()=>updateRequest('decline')}>Decline</button>
              <button className="button primary" disabled={state.busy || !current.approvalAvailable} onClick={()=>updateRequest('approve')}><Icon name="check"/>Approve request</button>
            </>}
          </div>
        </div>
        <Facts items={[
          ['Solution',products[current.solution]?.name || current.solution],['Term',termLabel(current.term)],['Users',current.seats],['Requested',date(current.requested_at)],
          ...(domain && current.odoo_subdomain ? [['Requested Odoo address',current.odoo_subdomain+'.'+domain]] : [])
        ]}/>
        {state.id===current.id && <ErrorNotice message={state.error}/>}
        {current.status==='review' && <p className={current.approvalAvailable?'note':'notice'} data-tone={current.approvalAvailable?undefined:'warn'}>{current.approvalAvailable ? 'Approval queues provisioning for this subscription. The customer receives an access email when Odoo is ready.' : 'Provisioning is unavailable for this request. You can still review or decline it.'}</p>}
        <ProvisioningLog key={current.id} request={current} onChanged={reload}/>
      </section>}
    </>}
  </AdminWorkspace>;
}

// Administrators: everyone listed has full administrator access. Inviting or removing someone
// needs a current sign-in code; the other administrators get an email when someone joins or leaves.
const adminEventText = {
  invited:event=><><bdi>{event.actor_email || 'An administrator'}</bdi> invited <bdi>{event.subject_email}</bdi></>,
  resent:event=><><bdi>{event.actor_email || 'An administrator'}</bdi> resent the invitation to <bdi>{event.subject_email}</bdi></>,
  revoked:event=><><bdi>{event.actor_email || 'An administrator'}</bdi> revoked the invitation to <bdi>{event.subject_email}</bdi></>,
  joined:event=><><bdi>{event.subject_email}</bdi> joined{event.actor_email && <>, invited by <bdi>{event.actor_email}</bdi></>}</>,
  removed:event=><><bdi>{event.actor_email || 'An administrator'}</bdi> removed <bdi>{event.subject_email}</bdi></>
};
function StepUpCode({autoFocus=false}) {
  return <label>Your current 6-digit code<input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus={autoFocus}/></label>;
}
function Administrators({account}) {
  const {data,error,reload}=useData('/admin/administrators');
  const [state,setState]=useState({mode:null,target:null,busy:false,error:'',notice:''});
  const [dialog,confirm]=useConfirm();
  const close=()=>setState(previous=>({...previous,mode:null,target:null,busy:false,error:''}));
  async function act(path,options,notice) {
    setState(previous=>({...previous,busy:true,error:'',notice:''}));
    try { await api(path,options); setState({mode:null,target:null,busy:false,error:'',notice}); reload(); }
    catch (failure) { setState(previous=>({...previous,busy:false,error:failure.message})); }
  }
  const fields=event=>{ event.preventDefault(); const values=Object.fromEntries(new FormData(event.currentTarget)); return {...values,code:String(values.code||'').replace(/\s/g,'')}; };
  const invite=event=>{ const body=fields(event); void act('/admin/invitations',{method:'POST',body:JSON.stringify(body)},'Invitation sent to '+body.email.trim().toLowerCase()+'.'); };
  const remove=event=>{ const body=fields(event); void act('/admin/administrators/'+state.target.id+'/remove',{method:'POST',body:JSON.stringify(body)},'Administrator access removed for '+state.target.email+'.'); };
  async function revoke(item) {
    if (await confirm({title:'Revoke invitation?',message:'The link sent to '+item.email+' stops working.',confirm:'Revoke invitation',tone:'bad',icon:'trash'}))
      void act('/admin/invitations/'+item.id,{method:'DELETE'},'Invitation to '+item.email+' revoked.');
  }
  const admins=data?.administrators || [], invitations=data?.invitations || [], events=data?.events || [];
  return <AdminWorkspace account={account} page="administrators">
    {dialog}
    <PageHead eyebrow="Configure" title="Administrators" description="Everyone listed has full administrator access to the Store. Each administrator must use an authenticator app to sign in."
      actions={state.mode!=='invite' && <button type="button" className="button primary" onClick={()=>setState(previous=>({...previous,mode:'invite',target:null,error:'',notice:''}))}><Icon name="plus"/>Invite administrator</button>}/>
    {state.notice && <p className="notice" data-tone="ok" role="status">{state.notice}</p>}
    <ErrorNotice message={error}/>
    {state.mode==='invite' && <section className="panel" aria-labelledby="invite-title">
      <h3 id="invite-title">Invite an administrator</h3>
      <p className="muted">We email a link that works once, for 72 hours. They choose a password and must set up an authenticator app before they see anything. The other administrators get an email when they join.</p>
      <form className="customer-name-form profile-form" onSubmit={invite}>
        <label>Email address<input name="email" type="email" maxLength={254} autoComplete="off" required autoFocus/></label>
        <label><span>Name <span className="muted">(optional)</span></span><input name="fullName" dir="auto" maxLength={100} autoComplete="off"/></label>
        <StepUpCode/>
        <ErrorNotice message={state.error}/>
        <div className="actions"><button className="button primary" disabled={state.busy}>{state.busy?'Sending…':'Send invitation'}</button>
          <button type="button" className="button outline" disabled={state.busy} onClick={close}>Cancel</button></div>
      </form>
    </section>}
    {state.mode==='remove' && <section className="panel" aria-labelledby="remove-title">
      <h3 id="remove-title">Remove administrator access for <bdi>{state.target.full_name || state.target.email}</bdi>?</h3>
      <p className="muted">They are signed out everywhere and their account becomes a customer account. The other administrators and they get an email.</p>
      <form className="customer-name-form profile-form" onSubmit={remove}>
        <StepUpCode autoFocus/>
        <ErrorNotice message={state.error}/>
        <div className="actions"><button className="button danger" disabled={state.busy}>{state.busy?'Removing…':'Remove access'}</button>
          <button type="button" className="button outline" disabled={state.busy} onClick={close}>Cancel</button></div>
      </form>
    </section>}
    <section className="panel flush" aria-label="Administrators">
      <div className="panel-head"><h3>Administrators</h3><p>{admins.length} {admins.length===1?'person':'people'}</p></div>
      {!data && !error && <Loading label="Loading administrators…"/>}
      {data && <div className="table-wrap"><table aria-label="Administrators">
        <thead><tr><th scope="col">Administrator</th><th scope="col">Sign-in codes</th><th scope="col">Last sign-in</th><th scope="col">Added</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
        <tbody>{admins.map(item=><tr key={item.id}>
          <th scope="row"><div className="cell-person"><Avatar name={item.full_name || item.email}/><div className="cell-main">
            <strong><bdi>{item.full_name || item.email}</bdi>{item.self && <span className="muted"> (you)</span>}</strong>
            {item.full_name && <small dir="ltr">{item.email}</small>}</div></div></th>
          <td><span className="badge" data-tone={item.mfa_enrolled?'ok':'warn'}>{item.mfa_enrolled?'On':'Not set up yet'}</span></td>
          <td>{date(item.last_sign_in_at)}</td>
          <td>{item.created_at?date(item.created_at):'—'}</td>
          <td className="cell-actions">{!item.self && <button type="button" className="button small" disabled={state.busy}
            onClick={()=>setState(previous=>({...previous,mode:'remove',target:item,error:'',notice:''}))}>Remove</button>}</td>
        </tr>)}</tbody></table></div>}
    </section>
    {data && <section className="panel flush" aria-label="Pending invitations">
      <div className="panel-head"><h3>Pending invitations</h3></div>
      {invitations.length ? <div className="table-wrap"><table aria-label="Pending invitations">
        <thead><tr><th scope="col">Invited</th><th scope="col">Invited by</th><th scope="col">Link expires</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
        <tbody>{invitations.map(item=><tr key={item.id}>
          <th scope="row"><div className="cell-main"><strong><bdi>{item.full_name || item.email}</bdi></strong>{item.full_name && <small dir="ltr">{item.email}</small>}</div></th>
          <td><bdi>{item.invited_by || '—'}</bdi></td>
          <td>{item.expired ? <span className="badge" data-tone="warn">Expired</span> : date(item.expires_at)}</td>
          <td className="cell-actions"><div className="actions">
            <button type="button" className="button small" disabled={state.busy}
              onClick={()=>act('/admin/invitations/'+item.id+'/resend',{method:'POST',body:'{}'},'A new invitation link was sent to '+item.email+'.')}>Resend</button>
            <button type="button" className="button small danger" disabled={state.busy} onClick={()=>revoke(item)}>Revoke</button></div></td>
        </tr>)}</tbody></table></div> : <Empty icon="mail" title="No pending invitations">Invite someone to give them full administrator access.</Empty>}
    </section>}
    {events.length>0 && <section className="panel" aria-labelledby="admin-activity">
      <h3 id="admin-activity">Recent changes</h3>
      <ul className="admin-events">{events.map((event,index)=><li key={index}>
        <span>{adminEventText[event.action]?.(event) || event.action}</span><small className="muted">{date(event.at)}</small></li>)}</ul>
    </section>}
  </AdminWorkspace>;
}
// Invitation link: /accept-invitation#<token>. Creates the administrator account, then the
// sign-in code setup screen appears before any admin page.
function AcceptInvitation() {
  const token=decodeURIComponent(location.hash.slice(1));
  const [state,setState]=useState({invitation:null,error:'',busy:false,loading:true});
  useEffect(()=>{
    api('/invitations/lookup',{method:'POST',body:JSON.stringify({token})})
      .then(result=>setState({invitation:result.invitation,error:'',busy:false,loading:false}))
      .catch(failure=>setState({invitation:null,error:failure.message,busy:false,loading:false}));
  },[token]);
  async function submit(event) {
    event.preventDefault();
    const {fullName,password}=Object.fromEntries(new FormData(event.currentTarget));
    setState(previous=>({...previous,busy:true,error:''}));
    try { await api('/invitations/accept',{method:'POST',body:JSON.stringify({token,fullName,password})}); location.replace('/admin'); }
    catch (failure) { setState(previous=>({...previous,busy:false,error:failure.message})); }
  }
  const invitation=state.invitation;
  return <AuthShell title="Join OdooTec Store administration" subtitle={invitation ? (invitation.invitedBy || 'An administrator')+' invited you to become an administrator.' : undefined}>
    {state.loading ? <p role="status">Checking your invitation…</p> : !invitation ? <><ErrorNotice message={state.error}/><a className="auth-alt" href="/sign-in">Sign in</a></> :
      <form className="form" onSubmit={submit}>
        <label>Email address<input value={invitation.email} readOnly dir="ltr"/></label>
        <label>Full name<input name="fullName" defaultValue={invitation.fullName || ''} dir="auto" autoComplete="name" maxLength={100} required/></label>
        <label>Password<input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required/></label>
        <p className="muted">Next, you set up an authenticator app such as Google Authenticator. Administrators need a sign-in code every time.</p>
        <ErrorNotice message={state.error}/>
        <button className="button primary" disabled={state.busy}>{state.busy?'Please wait…':'Create administrator account'}</button>
      </form>}
  </AuthShell>;
}

// Profile: account details for every signed-in person, plus their authenticator-app sign-in codes.
const customerAccountNav = current => ({label:'Account',items:[{label:'Profile',icon:'user',href:'/profile',current}]});
function Profile({account,admin=false}) {
  const {data,error,reload}=useData('/profile');
  const body=<>
    <WorkspaceHeading section="Account" title="Profile" description="Your account details and sign-in security."/>
    <ErrorNotice message={error}/>
    {!data && !error && <div className="panel flush"><Loading label="Loading profile…"/></div>}
    {data && <div className="dashboard-stack">
      <ProfileDetails profile={data.profile}/>
      <TwoFactor mfa={data.mfa} reload={reload}/>
    </div>}
  </>;
  if (admin) return <AdminWorkspace account={account} page="profile">{body}</AdminWorkspace>;
  return <Workspace account={account} crumbs={[{label:'OdooTec Cloud',href:'/account'},{label:'Profile'}]} nav={[
    {label:'Subscription',items:[{label:'My subscription',icon:'layers',href:'/account'},{label:'Instance health',icon:'activity',href:'/account?view=health'}]},
    {label:'Get more',items:[{label:'New subscription',icon:'plus',href:'/request'},{label:'Browse solutions',icon:'bag',href:'/#solutions'}]},
    customerAccountNav(true)
  ]}>{body}</Workspace>;
}
function ProfileDetails({profile}) {
  const [state,setState]=useState({editing:false,busy:false,error:''});
  async function save(event) {
    event.preventDefault();
    const {fullName,company}=Object.fromEntries(new FormData(event.currentTarget));
    setState(previous=>({...previous,busy:true,error:''}));
    // Reload so the sidebar shows the new name too.
    try { await api('/profile',{method:'PATCH',body:JSON.stringify({fullName,company})}); location.reload(); }
    catch (failure) { setState(previous=>({...previous,busy:false,error:failure.message})); }
  }
  return <section className="panel">
    <div className="instance"><div><h3>Account details</h3>
      <p className="muted">You can change your name and company. Your email address and role are fixed; contact OdooTec to change them.</p></div>
      {!state.editing && <button type="button" className="button small" onClick={()=>setState({editing:true,busy:false,error:''})}>Edit details</button>}</div>
    {state.editing ? <form className="customer-name-form profile-form" onSubmit={save}>
      <label><span>Full name <span className="muted">(optional)</span></span>
        <input name="fullName" defaultValue={profile.fullName || ''} dir="auto" maxLength={100} autoComplete="name"/></label>
      <label>Company<input name="company" defaultValue={profile.company} dir="auto" minLength={2} maxLength={100} autoComplete="organization" required/></label>
      <ErrorNotice message={state.error}/>
      <div className="actions"><button className="button primary" disabled={state.busy}>{state.busy?'Saving…':'Save details'}</button>
        <button type="button" className="button outline" disabled={state.busy} onClick={()=>setState({editing:false,busy:false,error:''})}>Cancel</button></div>
    </form> : <Facts items={[
      ['Full name',<span dir="auto">{profile.fullName || '—'}</span>],
      ['Company',<span dir="auto">{profile.company}</span>],
      ['Email',<span dir="ltr">{profile.email}</span>],
      ['Account role',profile.role==='admin'?'Administrator':'Customer'],
      ['Created',profile.createdAt?date(profile.createdAt):'Not recorded'],
      ['Previous sign-in',profile.previousSignInAt?date(profile.previousSignInAt):'None recorded']
    ]}/>}
  </section>;
}
// Turn on (customers), move to a new device (everyone) or turn off (customers only) sign-in codes.
function TwoFactor({mfa,reload}) {
  const blank={mode:null,setup:null,codes:null,busy:false,error:'',recovery:false};
  const [state,setState]=useState(blank);
  const reset=()=>{ setState(blank); reload(); };
  const run=async (path,body,done)=>{
    setState(previous=>({...previous,busy:true,error:''}));
    try { done(await api(path,{method:'POST',body:JSON.stringify(body)})); }
    catch (failure) { setState(previous=>({...previous,busy:false,error:failure.message})); }
  };
  const read=(event,allowRecovery)=>{
    event.preventDefault();
    const value=new FormData(event.currentTarget).get('code').trim();
    return allowRecovery && state.recovery ? {recoveryCode:value} : {code:value.replace(/\s/g,'')};
  };
  const showCodes=result=>setState(previous=>({...previous,busy:false,codes:result.recoveryCodes}));
  const showSetup=setup=>setState(previous=>({...previous,busy:false,recovery:false,setup}));
  const recovery=state.recovery;
  const codeField=(allowRecovery,label)=><label>{allowRecovery && recovery?'Recovery code':label}<input name="code" autoComplete="one-time-code"
    inputMode={allowRecovery && recovery?'text':'numeric'} pattern={allowRecovery && recovery?undefined:'[0-9 ]{6,7}'}
    maxLength={allowRecovery && recovery?13:7} required autoFocus/></label>;
  const toggle=<button type="button" className="row-link" onClick={()=>setState(previous=>({...previous,error:'',recovery:!previous.recovery}))}>
    {recovery?'Use the authenticator app instead':'Use a recovery code'}</button>;
  const cancel=<button type="button" className="button outline" disabled={state.busy} onClick={()=>setState(blank)}>Cancel</button>;
  const submitLabel=text=>state.busy?'Please wait…':text;
  const badge=mfa.required ? <span className="badge" data-tone={mfa.enrolled?'ok':'warn'}>Required</span>
    : <span className="badge" data-tone={mfa.enrolled?'ok':undefined}>{mfa.enrolled?'On':'Off'}</span>;
  const scan=(path,label)=><>
    <p>Scan this QR code with Google Authenticator, Microsoft Authenticator, 1Password or another authenticator app, then enter the 6-digit code it shows.</p>
    <img className="mfa-qr" src={state.setup.qr} alt="QR code for your authenticator app" width="200" height="200"/>
    <p className="muted">Can't scan? Enter this setup key: <code className="setup-key">{state.setup.secret.match(/.{1,4}/g).join(' ')}</code></p>
    <form className="form profile-form" onSubmit={event=>{ const body=read(event,false); void run(path,body,showCodes); }}>
      {codeField(false,'6-digit code')}<ErrorNotice message={state.error}/>
      <div className="actions"><button className="button primary" disabled={state.busy}>{submitLabel(label)}</button>{cancel}</div></form>
  </>;
  const currentCode=(path,label,danger,done)=><form className="form profile-form" onSubmit={event=>{ const body=read(event,true); void run(path,body,done); }}>
    {codeField(true,'Current 6-digit code')}<ErrorNotice message={state.error}/>
    <div className="actions"><button className={'button '+(danger?'danger':'primary')} disabled={state.busy}>{submitLabel(label)}</button>{cancel}</div>
    {toggle}</form>;
  let content;
  if (!mfa.configured) content=<p className="notice" data-tone="warn" role="status">Sign-in codes are not available on this Store yet.</p>;
  else if (state.codes) content=<>
    <p>Save these recovery codes somewhere safe, such as a password manager. Each one works once if you lose your phone. They are shown only now, and any older codes no longer work.</p>
    <ul className="recovery-codes" aria-label="Recovery codes">{state.codes.map(code=><li key={code}><code>{code}</code></li>)}</ul>
    <button type="button" className="button primary" onClick={reset}>I saved my recovery codes</button>
  </>;
  else if (state.mode==='setup' && state.setup) content=scan('/mfa/enable','Turn on sign-in codes');
  else if (state.mode==='replace' && state.setup) content=scan('/mfa/replace/confirm','Use this device');
  else if (state.mode==='replace') content=<><p>Enter a current code from your existing authenticator app, or a recovery code, to set up a new device. Your current device keeps working until the new one is confirmed.</p>
    {currentCode('/mfa/replace','Continue',false,showSetup)}</>;
  else if (state.mode==='disable') content=<><p>Enter a current code from your authenticator app, or a recovery code, to turn off sign-in codes. Your recovery codes stop working too.</p>
    {currentCode('/mfa/disable','Turn off sign-in codes',true,reset)}</>;
  else if (mfa.enrolled) content=<>
    <Facts items={[['Turned on',mfa.enabledAt?date(mfa.enabledAt):'—'],['Recovery codes left',mfa.recoveryCodesRemaining ?? '—']]}/>
    {mfa.required && <p className="muted">Administrator accounts must keep sign-in codes on. You can move them to a new device.</p>}
    <div className="actions">
      <button type="button" className="button" onClick={()=>setState({...blank,mode:'replace'})}>Set up a new device</button>
      {!mfa.required && <button type="button" className="button danger" onClick={()=>setState({...blank,mode:'disable'})}>Turn off</button>}
    </div>
  </>;
  else content=<>
    <p>Sign-in codes are optional. When they are on, every sign-in also asks for a 6-digit code from an authenticator app on your phone.</p>
    <ErrorNotice message={state.error}/>
    <div className="actions"><button type="button" className="button primary" disabled={state.busy}
      onClick={()=>{ setState({...blank,mode:'setup',busy:true}); void run('/mfa/setup',{},showSetup); }}>{submitLabel('Turn on')}</button></div>
  </>;
  return <section className="panel">
    <div className="instance"><div><h3>Two-factor authentication</h3>
      <p className="muted">Authenticator app (TOTP), compatible with Google Authenticator.</p></div>{badge}</div>
    <div className="profile-mfa">{content}</div>
  </section>;
}

// Second sign-in step: administrators set up an authenticator app (TOTP) or verify; customers who
// turned codes on in their profile verify.
function MfaGate({account,mfa}) {
  const [state,setState]=useState({busy:false,error:'',setup:null,codes:null,recovery:false});
  const run = async (path, body, done) => {
    setState(previous=>({...previous,busy:true,error:''}));
    try { const result=await api(path,{method:'POST',body:JSON.stringify(body)}); done(result); }
    catch (error) { setState(previous=>({...previous,busy:false,error:error.message})); }
  };
  const submit = path => event => {
    event.preventDefault();
    const field=new FormData(event.currentTarget).get('code').trim();
    const body=state.recovery ? {recoveryCode:field} : {code:field.replace(/\s/g,'')};
    void run(path, body, result => result?.recoveryCodes ? setState(previous=>({...previous,busy:false,codes:result.recoveryCodes})) : location.reload());
  };
  const codeField = <label>{state.recovery?'Recovery code':'6-digit code'}<input name="code" autoComplete="one-time-code"
    inputMode={state.recovery?'text':'numeric'} pattern={state.recovery?undefined:'[0-9 ]{6,7}'} maxLength={state.recovery?13:7} required autoFocus/></label>;
  let body;
  if (!mfa.configured) body=<p className="error" role="alert">Sign-in codes are not configured on this Store. Ask the platform operator to set STORE_MFA_KEY.</p>;
  else if (state.codes) body=<>
    <p>Save these recovery codes somewhere safe, such as a password manager. Each one works once if you lose your phone. They are shown only now.</p>
    <ul className="recovery-codes" aria-label="Recovery codes">{state.codes.map(code=><li key={code}><code>{code}</code></li>)}</ul>
    <button className="button primary" onClick={()=>location.reload()}>I saved my recovery codes</button>
  </>;
  else if (!mfa.enrolled && !state.setup) body=<>
    <p>Administrator accounts need a second sign-in step. Use Google Authenticator, Microsoft Authenticator, 1Password or any authenticator app.</p>
    <ErrorNotice message={state.error}/>
    <button className="button primary" disabled={state.busy} onClick={()=>run('/mfa/setup',{},setup=>setState(previous=>({...previous,busy:false,setup})))}>
      {state.busy?'Please wait…':'Set up authenticator'}</button>
  </>;
  else if (!mfa.enrolled) body=<>
    <p>Scan this QR code with your authenticator app, then enter the 6-digit code it shows.</p>
    <img className="mfa-qr" src={state.setup.qr} alt="QR code for your authenticator app" width="200" height="200"/>
    <p className="muted">Can't scan? Enter this setup key: <code className="setup-key">{state.setup.secret.match(/.{1,4}/g).join(' ')}</code></p>
    <form className="form" onSubmit={submit('/mfa/enable')}>{codeField}<ErrorNotice message={state.error}/>
      <button className="button primary" disabled={state.busy}>{state.busy?'Please wait…':'Turn on sign-in codes'}</button></form>
  </>;
  else body=<>
    <p>{state.recovery?'Enter one of your unused recovery codes.':'Enter the 6-digit code from your authenticator app.'}</p>
    <form className="form" onSubmit={submit('/mfa/verify')}>{codeField}<ErrorNotice message={state.error}/>
      <button className="button primary" disabled={state.busy}>{state.busy?'Please wait…':'Verify'}</button></form>
    <button className="row-link" onClick={()=>setState(previous=>({...previous,error:'',recovery:!previous.recovery}))}>
      {state.recovery?'Use the authenticator app instead':'Use a recovery code'}</button>
  </>;
  return <AuthShell title={mfa.enrolled?'Verify it’s you':'Secure your admin account'} subtitle={mfa.enrolled?account.email:undefined}>{body}
      <p className="auth-links"><button className="link-button" onClick={signOut}>Sign out</button></p></AuthShell>;
}

function App() {
  usePrices(); // re-render when prices load or the currency changes
  const {data,error}=useData('/session');
  const account=data?.account;
  const preview=data?.preview;
  const acceptingRequests=data?.acceptingRequests;
  const path=location.pathname;
  const solution=path.match(/^\/solutions\/([a-z]+)$/)?.[1];
  const mode=path.slice(1);
  const protectedRoute=['/request','/account','/profile','/admin','/admin/customers','/admin/updates','/admin/resources','/admin/databases','/admin/defaults','/admin/pricing','/admin/profile','/admin/administrators'].includes(path);
  // Administrators always verify a sign-in code; customers only after turning codes on in their profile.
  const mfaPending=Boolean(account && data.mfa?.pending);
  let content;
  if (acceptingRequests === false && ['/request','/create-account','/verify-email','/forgot-password'].includes(path)) content=<main className="shell page"><h1>Subscriptions open soon</h1><p>Explore the solutions while we prepare the first hosted Odoo environments.</p><a href="/#solutions">Browse solutions</a></main>;
  else if (protectedRoute && !data) content=<main className="shell page">{error?<ErrorNotice message={error}/>:<p role="status">Loading…</p>}</main>;
  else if (protectedRoute && !account) content=<Auth mode="sign-in"/>;
  else if (protectedRoute && mfaPending) content=<MfaGate account={account} mfa={data.mfa}/>;
  else if (path==='/profile') content=<Profile account={account}/>;
  else if (path==='/admin/profile') content=account.role==='admin'?<Profile account={account} admin/>:<main className="shell page"><h1>Access denied</h1><a href="/profile">Profile</a></main>;
  else if (path==='/request') content=<RequestWizard account={account} domain={data.odooDomain}/>;
  else if (path==='/account') content=<Account account={account}/>;
  else if (path==='/admin') content=account.role==='admin'?<Admin account={account} domain={data.odooDomain}/>:<main className="shell page"><h1>Access denied</h1><a href="/account">My subscriptions</a></main>;
  else if (path==='/admin/updates') content=account.role==='admin'?<Updates account={account}/>:<main className="shell page"><h1>Access denied</h1><a href="/account">My subscriptions</a></main>;
  else if (path==='/admin/customers') content=account.role==='admin'?<Customers account={account}/>:<main className="shell page"><h1>Access denied</h1><a href="/account">My subscriptions</a></main>;
  else if (path==='/admin/pricing') content=account.role==='admin'?<AdminPricing account={account}/>:<main className="shell page"><h1>Access denied</h1><a href="/account">My subscriptions</a></main>;
  else if (path==='/admin/defaults') content=account.role==='admin'?<AdminDefaults account={account}/>:<main className="shell page"><h1>Access denied</h1><a href="/account">My subscriptions</a></main>;
  else if (path==='/admin/administrators') content=account.role==='admin'?<Administrators account={account}/>:<main className="shell page"><h1>Access denied</h1><a href="/account">My subscriptions</a></main>;
  else if (path==='/admin/databases') content=account.role==='admin'?<AdminDatabases account={account}/>:<main className="shell page"><h1>Access denied</h1><a href="/account">My subscriptions</a></main>;
  else if (path==='/admin/resources') content=account.role==='admin'?<AdminResources account={account}/>:<main className="shell page"><h1>Access denied</h1><a href="/account">My subscriptions</a></main>;
  else if (mode==='verify-email') content=<VerifyEmail/>;
  else if (mode==='accept-invitation') content=<AcceptInvitation/>;
  else if (['sign-in','create-account','forgot-password','reset-password'].includes(mode)) content=<Auth mode={mode} domain={data?.odooDomain}/>;
  else if (Object.hasOwn(kits,solution)) content=<SolutionPage id={solution}/>;
  else if (path==='/') content=<Home/>;
  else content=<main className="shell page"><h1>Page unavailable</h1><a href="/">Back to the store</a></main>;
  const workspace=account && !mfaPending && (path==='/account' || path==='/profile' || (path.startsWith('/admin') && account.role==='admin'));
  if (workspace) return content;
  return <div className="console store-site"><SiteHeader account={account} acceptingRequests={acceptingRequests}/>{preview && <div className="pilot-ribbon" aria-hidden="true"><span>{acceptingRequests ? 'Dev pilot' : 'Preview'}</span></div>}{preview && <div className="preview-banner" role="note"><span className="preview-tag">{acceptingRequests ? 'Developer pilot' : 'Pilot preview'}</span><span>{acceptingRequests ? <>Requests are reviewed by OdooTec. Prices are demo prices; <strong>no payment is collected.</strong></> : 'Subscription requests are not open yet.'}</span></div>}{content}</div>;
}

loadPrices();
createRoot(document.getElementById('root')).render(<App/>);
