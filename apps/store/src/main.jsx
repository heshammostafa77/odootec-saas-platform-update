import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { MetricCharts, Monitoring } from './monitoring.jsx';

const products = {
  construction:{ name:'Odoo Construction', summary:'Manage construction projects in one hosted Odoo workspace.', workflow:'Project planning and cost tracking' },
  property:{ name:'Odoo Property Management', summary:'Organize property operations in one hosted Odoo workspace.', workflow:'Lease and maintenance workflows' },
  fund:{ name:'Odoo Fund Management', summary:'Bring fund operations and reporting into one hosted Odoo workspace.', workflow:'Fund operations and portfolio reporting' }
};
const statusLabels = { review:'Awaiting review', declined:'Declined', provisioning:'Provisioning', ready:'Ready', failed:'Needs attention', retired:'Retired', suspended:'Suspended', expired:'Expired' };
const moneylessTerms = [1,3,6,12,24];
const hostname = value => {
  try { return new URL(value).hostname; }
  catch { return ''; }
};
const date = value => value ? new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(value)) : '—';

async function api(path, options = {}) {
  const response = await fetch('/api'+path,{...options,headers:{'X-Store-Request':'1',...(options.body && {'Content-Type':'application/json'}),...options.headers}});
  if (response.status === 204 || response.status === 202) return null;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request unavailable.');
  return data;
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

function Brand() { return <a href="/" className="brand"><span className="mark" aria-hidden="true"><i/><i/></span><strong>OdooTec</strong> Store</a>; }
async function signOut() { try { await api('/session',{method:'DELETE'}); location.assign('/'); } catch { alert('Could not sign out. Try again.'); } }
function Header({account,acceptingRequests}) {
  return <header className="header"><div className="header-inner"><Brand/><nav aria-label="Store navigation"><a href="/#solutions">Solutions</a>{account && <a href="/account">My subscriptions</a>}{account?.role==='admin' && <a href="/admin">Admin</a>}</nav>
    {account ? <button className="button outline" onClick={signOut}>Sign out</button> : acceptingRequests !== false && <a className="button outline" href="/sign-in">Sign in</a>}</div></header>;
}
function Status({value}) { return <span className={'status '+value}>{statusLabels[value] || value}</span>; }
function ErrorNotice({message}) { return message && <p className="error" role="alert">{message}</p>; }
function Footer() { return <footer><div className="shell"><strong>OdooTec SaaS Platform</strong><a href="/#solutions">Solutions</a></div></footer>; }
function Storefront() {
  return <><section className="hero"><div className="hero-inner shell"><div><h1>OdooTec SaaS<br/>Platform</h1><p>Hosted Odoo for construction, property and fund management.</p><a className="button primary" href="#solutions">Explore solutions <span aria-hidden="true">→</span></a></div><img className="hero-image" src="/images/hero.webp" alt="Illustration of an Odoo workspace with dashboards, project schedules and cloud monitoring"/></div></section>
    <section className="solutions shell" id="solutions"><h2>Find your Odoo solution</h2><div className="product-grid">{Object.entries(products).map(([key,product])=><article className="product" key={key}><img src={'/images/'+key+'.webp'} alt="" loading="lazy"/><div><h3>{product.name}</h3><p>{product.workflow}</p><a className="button secondary" href={'/solutions/'+key}>View solution <span aria-hidden="true">→</span></a></div></article>)}</div></section><Footer/></>;
}
function Solution({id}) {
  const p = products[id];
  return <><section className="hero"><div className="hero-inner shell"><div><p className="context">OdooTec SaaS Platform</p><h1>{p.name}</h1><p>{p.summary}</p><a className="button primary" href={'/request?solution='+id}>Request subscription →</a></div><img className="hero-image solution-image" src={'/images/'+id+'.webp'} alt={'Illustrative '+p.workflow.toLowerCase()+' workspace'}/></div></section>
    <section className="shell solutions"><h2>What’s included</h2><ul className="includes"><li>Hosted Odoo instance</li><li>Instance monitoring</li><li>Backup status</li></ul></section><Footer/></>;
}
function OdooAddress({domain,value,onChange}) {
  const [check,setCheck]=useState(null);
  async function checkAddress() {
    const name=value;
    setCheck({name,busy:true});
    try {
      const {available}=await api('/odoo-address?'+new URLSearchParams({name}));
      setCheck({name,message:available?'Available now. The address is reserved at approval.':'Unavailable. Try a different address.'});
    } catch(error) { setCheck({name,message:error.message}); }
  }
  const result=check?.name===value?check:null;
  return <div className="odoo-address">
    <label htmlFor="odoo-subdomain">Odoo login address</label>
    <div className="odoo-address-row">
      <input id="odoo-subdomain" name="odooSubdomain" dir="ltr" value={value} onChange={e=>onChange(e.target.value.toLowerCase())}
        pattern="[a-z0-9][a-z0-9\x2d]{1,28}[a-z0-9]" minLength="3" maxLength="30"
        autoCapitalize="none" spellCheck={false} placeholder="your-company" required/>
      <button type="button" className="button secondary" onClick={checkAddress}
        disabled={Boolean(result?.busy)||!(/^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/).test(value)}>Check availability</button>
    </div>
    <small dir="ltr">https://{value || 'your-company'}.{domain}</small>
    <small>Use 3–30 lowercase letters, digits, or hyphens. You can enter your company name in Arabic and choose a Latin spelling here.</small>
    <small role="status">{result?.busy?'Checking…':result?.message}</small>
  </div>;
}
function suggestAddress(company) {
  return company.normalize('NFKD').replace(/\p{Mark}/gu,'').toLowerCase()
    .replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,30).replace(/-+$/,'');
}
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
  return <div className="auth-layout"><div className="auth-image"><img src="/images/hero.webp" alt="OdooTec SaaS software workspace"/></div><section className="auth-panel"><h1>{title}</h1>
    {signIn && <p>Sign in to OdooTec Store.</p>}
    {state.done ? <p role="status">{create ? 'Check your email. A link to finish creating your account will arrive shortly; it is valid for 24 hours.' :
      'If an account uses this email, a reset link will arrive shortly.'}</p> : <form className="form" onSubmit={submit}>
      {create && <label><span>Full name <span className="muted">(optional)</span></span><input name="fullName" dir="auto" autoComplete="name" maxLength="100"/></label>}
      {create && <label>Company name<input name="company" dir="auto" autoComplete="organization" minLength="2" maxLength="100" required
        onChange={e=>{if (!edited) setAddress(suggestAddress(e.target.value));}}/></label>}
      {create && domain && <OdooAddress domain={domain} value={address} onChange={value=>{setEdited(true);setAddress(value);}}/>}
      {(signIn||create||forgot) && <label>Email address<input name="email" type="email" maxLength="254" autoComplete="email" required/></label>}
      {!forgot && <label>Password<input name="password" type="password" autoComplete={signIn?'current-password':'new-password'} minLength={signIn?undefined:12} maxLength="128" required/></label>}
      {signIn && <a href="/forgot-password">Forgot password?</a>}
      <ErrorNotice message={state.error}/><button className="button primary" disabled={state.busy}>{state.busy?'Please wait…':signIn?'Sign in':create?'Create account':forgot?'Send reset link':'Set password'}</button>
    </form>}
    <a className="auth-alt" href={signIn?'/create-account'+(location.pathname==='/request'?'?next='+encodeURIComponent(location.pathname+location.search):location.search):'/sign-in'}>{signIn?'Create account':'Back to sign in'}</a>
  </section></div>;
}
function VerifyEmail() {
  const [state,setState]=useState({error:''});
  useEffect(()=>{
    let next=null;
    try { next=localStorage.getItem('store.signup.next'); } catch { /* optional */ }
    api('/accounts/verify',{method:'POST',body:JSON.stringify({token:decodeURIComponent(location.hash.slice(1))})}).then(()=>{
      try { localStorage.removeItem('store.signup.next'); } catch { /* optional */ }
      location.replace(next && /^\/request(?:\?|$)/.test(next) ? next : '/account');
    }).catch(error=>setState({error:error.message}));
  },[]);
  return <div className="auth-layout"><div className="auth-image"><img src="/images/hero.webp" alt="OdooTec SaaS software workspace"/></div><section className="auth-panel"><h1>Confirm your email</h1>
    {state.error ? <><ErrorNotice message={state.error}/><a className="auth-alt" href="/create-account">Create account</a><a className="auth-alt" href="/sign-in">Sign in</a></> :
      <p role="status">Finishing your account…</p>}
  </section></div>;
}
function RequestForm({account,domain}) {
  const initial=new URLSearchParams(location.search).get('solution');
  const [solution,setSolution]=useState(Object.hasOwn(products,initial)?initial:'construction');
  const [term,setTerm]=useState(12);
  const [seats,setSeats]=useState('20');
  const [companyName,setCompanyName]=useState(account.company || '');
  const [address,setAddress]=useState(account.odoo_subdomain || suggestAddress(account.company || ''));
  const [state,setState]=useState({busy:false,error:''});
  async function submit(event) {
    event.preventDefault(); setState({busy:true,error:''});
    try {
      const {subscription}=await api('/subscriptions',{method:'POST',body:JSON.stringify({solution,term,seats:Number(seats),...(domain&&{odooSubdomain:address,companyName})})});
      location.assign('/account?subscription='+subscription.id);
    } catch(error) { setState({busy:false,error:error.message}); }
  }
  return <main className="shell page"><h1>Configure your subscription</h1><div className="split">
    <form className="panel form" onSubmit={submit}>
      <label>Odoo solution<select value={solution} onChange={e=>setSolution(e.target.value)}>{Object.entries(products).map(([id,p])=><option value={id} key={id}>{p.name}</option>)}</select></label>
      <label>Subscription term<select value={term} onChange={e=>setTerm(Number(e.target.value))}>{moneylessTerms.map(m=><option value={m} key={m}>{m} {m===1?'month':'months'}</option>)}</select></label>
      <label>Number of users<input type="number" min="1" max="1000" step="1" required value={seats} onChange={e=>setSeats(e.target.value)}/></label>
      {domain && <><label>Company name<input dir="auto" value={companyName} onChange={e=>setCompanyName(e.target.value)} minLength="2" maxLength="100" required/></label>
        <OdooAddress domain={domain} value={address} onChange={setAddress}/></>}
      <p className="muted">Your request will be reviewed before your instance is provisioned.</p><ErrorNotice message={state.error}/>
      <button className="button primary" disabled={state.busy}>{state.busy?'Submitting…':'Submit request'}</button>
    </form>
    <section className="panel summary"><h2>Request summary</h2><dl><div><dt>Odoo solution</dt><dd>{products[solution].name}</dd></div><div><dt>Subscription term</dt><dd>{term} {term===1?'month':'months'}</dd></div><div><dt>Number of users</dt><dd>{seats || '—'}</dd></div></dl></section>
  </div></main>;
}
const termLabel = months => months + (months === 1 ? ' month' : ' months');

function Facts({items}) {
  return <dl className="dashboard-facts">{items.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

function Workspace({account, navigation, children}) {
  return <div className="store-workspace">
    <aside className="workspace-sidebar">
      <a href="/" className="workspace-brand">OdooTec <span>Cloud</span></a>
      <nav aria-label="Workspace navigation">{navigation}</nav>
    </aside>
    <div className="workspace-body">
      <header className="workspace-bar"><a href="/">Store</a>
        {account.role==='admin' && <a href={location.pathname==='/admin'?'/account':'/admin'}>{location.pathname==='/admin'?'My subscription':'Admin'}</a>}
        <span>{account.company || account.email}</span><button className="row-link" onClick={signOut}>Sign out</button>
      </header>
      <main className="workspace-content dashboard">{children}</main>
    </div>
  </div>;
}

function WorkspaceHeading({section, title, description, action}) {
  return <div className="workspace-heading">
    <div><p className="muted">{section}</p><h1>{title}</h1><p className="muted">{description}</p></div>
    {action}
  </div>;
}

function OdooLink({url}) {
  return url && <a className="button primary" href={url} target="_blank" rel="noreferrer">Open Odoo ↗</a>;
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
    <nav className="workspace-tabs" aria-label="Instance details sections">
      {['Overview','Monitoring','Backups','Logs'].map(tab=><button key={tab} aria-pressed={tab===section} onClick={()=>setSection(tab)}>{tab}</button>)}
    </nav>
    <ErrorNotice message={error}/>
    {pending && <p role="status" className="panel muted">Loading instance details…</p>}
    {data && <>
      {['Overview','Monitoring'].includes(section) && <Monitoring monitoring={details?.monitoring} expanded={section==='Monitoring'}/>}
      {['Overview','Backups'].includes(section) && <section className="panel">
        <div className="dashboard-toolbar"><h3>Latest backup</h3>{section==='Overview' && <button className="row-link" onClick={()=>setSection('Backups')}>View backups</button>}</div>
        <p className={details?.backup?.completedAt?'metric':'muted'}>{details?.backup?.completedAt ? date(details.backup.completedAt) : 'No successful backup reported.'}</p>
      </section>}
      {['Overview','Logs'].includes(section) && <section className="panel dashboard-logs">
        <div className="dashboard-toolbar"><h3>Recent Odoo logs</h3>{section==='Overview'
          ? <button className="row-link" onClick={()=>setSection('Logs')}>View all logs</button>
          : <select aria-label="Log severity" value={level} onChange={event=>setLevel(event.target.value)}><option value="all">All levels</option><option value="WARNING">Warnings</option><option value="ERROR">Errors</option></select>}</div>
        {(section==='Overview' ? logs.slice(0,3) : visibleLogs).length
          ? <ul className="log-entries">{(section==='Overview' ? logs.slice(0,3) : visibleLogs).map((log,i)=><li key={i}><strong data-level={log.level}>{log.level}</strong><span>{log.message}</span></li>)}</ul>
          : <p className="muted">{logs.length?'No recent logs match this filter.':'No logs available.'}</p>}
      </section>}
    </>}
  </section>;
}

function ActivitySteps({steps}) {
  return <ol className="workspace-steps">{steps.map(([label,detail,state])=><li key={label} data-state={state}>
    <strong>{label}</strong>{detail && <span>{detail}</span>}
  </li>)}</ol>;
}

function Account({account}) {
  const {data,error}=useData('/subscriptions',10000);
  const [id,setId]=useState(new URLSearchParams(location.search).get('subscription'));
  const [screen,setScreen]=useState('My subscription');
  const rows=data?.subscriptions || [];
  const selected=rows.find(row=>row.id===id) || rows[0];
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
    failed:'Your Odoo instance could not be provisioned.',
    suspended:'Odoo access is suspended. Contact your administrator to restore access.',
    expired:'Your subscription has expired. Contact your administrator to renew access.',
    ready:lifecycle.error || (currentLifecycle && !ready ? 'Odoo is starting or temporarily unavailable.' : null)
  };
  const launch=screen==='Instance health' && <OdooLink url={url}/>;
  return <Workspace account={account} navigation={<>
    {['My subscription','Instance health'].map(tab=><button key={tab} aria-current={screen===tab?'page':undefined} onClick={()=>setScreen(tab)}>{tab}</button>)}
    <a href="/request">New request</a>
  </>}>
    <WorkspaceHeading section={screen==='My subscription'?'Subscription':'Instances'} title={screen}
      description={screen==='My subscription'?'Your OdooTec Cloud plan, instance, and requests.':'Monitor availability, backups, and logs for your Odoo instance.'} action={launch}/>
    <ErrorNotice message={error}/>
    {!data&&!error&&<p role="status" className="panel">Loading subscriptions…</p>}
    {data&&!rows.length&&<div className="panel"><p>You haven’t requested a subscription yet.</p><a href="/#solutions">Explore solutions →</a></div>}
    {selected && <div className="dashboard-stack">
      <label className="workspace-picker">{screen==='My subscription'?'Subscription':'Instance'}
        <select value={selected.id} onChange={event=>setId(event.target.value)}>
          {rows.map(row=><option key={row.id} value={row.id}>{row.company_name || products[row.solution]?.name || row.solution} · {date(row.requested_at)}</option>)}
        </select>
      </label>
      {screen==='My subscription' ? <>
        <section className="panel"><div className="instance"><div><h2>{selected.company_name || title}</h2><p className="muted">{products[selected.solution]?.summary}</p></div><Status value={status}/></div>
          <Facts items={[
            ['Included users',selected.seats],['Subscription term',termLabel(selected.term)],
            ...(selected.ready_at ? [['Ready since',date(selected.ready_at)]] : []),
            ...(selected.restore_monthly_usd_cents ? [['Monthly charge',restoreCharge.format(selected.restore_monthly_usd_cents/100)]] : [])
          ]}/>
        </section>
        {ready && <section className="panel"><div className="instance"><div><h3>Your instance</h3><p className="muted">{url ? hostname(url) : 'Managed Odoo instance'}</p></div><OdooLink url={url}/></div></section>}
        {ready && <TenantAccess key={selected.id} order={selected}/>}
        <section className="panel"><h3>Subscription request</h3>
          <ActivitySteps steps={[
            ['Submitted',date(selected.requested_at),'done'],
            ['Approved',selected.reviewed_at && date(selected.reviewed_at),['provisioning','ready','failed'].includes(selected.status)?'done':'pending'],
            [selected.status==='failed'?'Provisioning failed':'Ready',selected.ready_at && date(selected.ready_at),ready?'done':selected.status==='failed'?'failed':'pending']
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
      <p>Initial password <code style={{overflowWrap:'anywhere'}}>{state.credentials.password}</code></p>
      <p>Change this password after your first Odoo sign-in.</p>
      <a className="button primary" href={state.credentials.url} target="_blank" rel="noreferrer">Open Odoo ↗</a>
    </> : <button className="button primary" disabled={state.busy} onClick={reveal}>{state.busy?'Loading…':'Show initial credentials'}</button>}
  </section>;
}
function ProvisioningActivity({request}) {
  const {status,reviewed_at,ready_at,provisioning_finished_at,provisioning_error,access_email_sent_at,access_email_error}=request;
  const [now,setNow]=useState(Date.now);
  useEffect(() => {
    if (status!=='provisioning') return;
    setNow(Date.now());
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[status,reviewed_at]);
  if (!reviewed_at || !['provisioning','ready','failed'].includes(status)) return null;
  const finishedAt=ready_at || provisioning_finished_at;
  const seconds=Math.max(0,Math.floor(((finishedAt?Date.parse(finishedAt):now)-Date.parse(reviewed_at))/1000));
  const duration=seconds>=60 ? Math.floor(seconds/60)+'m '+seconds%60+'s' : seconds+'s';
  return <section className="provisioning-activity" aria-label="Provisioning activity">
    <h3>Provisioning activity</h3>
    {(finishedAt || status==='provisioning') && <p><strong>{duration}</strong> {status==='provisioning'?'elapsed':'total'}</p>}
    <ActivitySteps steps={[
      ['Approved and queued',date(reviewed_at),'done'],
      [status==='failed'?'Provisioning failed':status==='ready'?'Instance ready':provisioning_error?'Retrying provisioning':'Preparing instance',
        finishedAt && date(finishedAt),status==='failed'?'failed':status==='ready'?'done':'active'],
      ['Access email',access_email_sent_at?'Sent · '+date(access_email_sent_at):access_email_error==='failed'?'Delivery failed':access_email_error==='retrying'?'Retrying delivery':status==='ready'?'Queued':null,
        access_email_sent_at?'done':access_email_error==='failed'?'failed':'pending']
    ]}/>
  </section>;
}
function AdminNavigation({customers=false,updates=false,resources=false}) {
  return <><a href="/admin" aria-current={customers||updates||resources?undefined:'page'}>Subscription requests</a>
    <a href="/admin/customers" aria-current={customers?'page':undefined}>Customers</a>
    <a href="/admin/updates" aria-current={updates?'page':undefined}>Updates</a>
    <a href="/admin/resources" aria-current={resources?'page':undefined}>Resource usage</a></>;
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
  ['percent','RAM used %',memoryPercent,value=>Number.isFinite(value)?<div className="resource-meter">
    <meter aria-label="RAM used" min="0" max="100" low="65" high="85" optimum="0" value={Math.min(100,value)}/>
    <span>{formatMemoryPercent(value)}</span>
  </div>:'—'],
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

function AdminResources({account}) {
  const {data,error}=useData('/admin/resources',30000);
  const [search,setSearch]=useState('');
  const [solution,setSolution]=useState('');
  const [sort,setSort]=useState({key:'company',descending:false});
  const getValue=resourceColumns.find(([key])=>key===sort.key)[2];
  const query=search.trim().toLocaleLowerCase();
  const rows=(data?.instances || []).filter(row=>(!solution||row.solution===solution) &&
    [row.company,hostname(row.instance_url)].some(value=>value.toLocaleLowerCase().includes(query))).sort((a,b)=>{
      const left=getValue(a),right=getValue(b);
      if (left==null || right==null) return Number(left==null)-Number(right==null);
      const order=typeof left==='string'?left.localeCompare(right):left-right;
      return (sort.descending?-order:order) || a.company.localeCompare(b.company);
    });
  const totals=new Map(resourceColumns.slice(1).filter(([key])=>key!=='percent')
    .map(([key,_label,get])=>[key,sumResource(rows,get)]));
  const memory=totals.get('memory'),limit=totals.get('limit');
  const totalPercent=memory.missing || limit.missing ? null :
    memoryPercent({memoryBytes:memory.value,memoryLimitBytes:limit.value});
  return <Workspace account={account} navigation={<AdminNavigation resources/>}>
    <WorkspaceHeading section="Administration" title="Running SaaS instances"/>
    <div className="dashboard-stack">
      <ErrorNotice message={error}/>
      <div className="resource-filters">
        <input type="search" aria-label="Search instances" placeholder="Search by company or Odoo address" value={search} onChange={e=>setSearch(e.target.value)}/>
        <label>Package <select value={solution} onChange={e=>setSolution(e.target.value)}>
          <option value="">All packages</option>
          {Object.entries(products).map(([key,product])=><option key={key} value={key}>{product.name}</option>)}
        </select></label>
      </div>
      {data && <p className="muted">{rows.length} of {data.instances.length} running · Sampled {date(data.checkedAt)}</p>}
      {data?.partial && <p role="status">Some metrics are temporarily unavailable.</p>}
      {!data&&!error && <p role="status">Loading resource usage…</p>}
      {data&&!rows.length && <p>{data.instances.length?'No instances match these filters.':'No running managed SaaS instances.'}</p>}
      {rows.length>0 && <div className="panel table-wrap resource-table" tabIndex="0" role="region" aria-label="Running SaaS instance resources">
        <table aria-label="Instance resource usage"><thead><tr>{resourceColumns.map(([key,label])=><th key={key} scope="col"
          aria-sort={sort.key===key?(sort.descending?'descending':'ascending'):undefined}>
          <button className="resource-sort" onClick={()=>setSort({key,descending:sort.key===key?!sort.descending:key!=='company'})}>
            {label}{sort.key===key&&<span aria-hidden="true">{sort.descending?' ↓':' ↑'}</span>}
          </button>
        </th>)}</tr></thead><tbody>{rows.map(row=><tr key={row.id}>
          <th scope="row"><a href={'/admin/customers?'+new URLSearchParams({customer:row.account_id,subscription:row.id})}><bdi>{row.company}</bdi></a>
            <small dir="ltr">{hostname(row.instance_url)}</small></th>
          {resourceColumns.slice(1).map(([key,_label,get,format])=><td key={key}>{format(get(row))}</td>)}
        </tr>)}</tbody><tfoot><tr>
          <th scope="row">Total · {rows.length} {rows.length===1?'instance':'instances'}</th>
          {resourceColumns.slice(1).map(([key,_label,_get,format])=>{
            if (key==='percent') return <td key={key}>{formatMemoryPercent(totalPercent)}</td>;
            const {value,missing}=totals.get(key);
            return <td key={key}>{format(value)}
              {value!==null && missing>0 && <small>{missing} missing</small>}
            </td>;
          })}
        </tr></tfoot></table>
      </div>}
      {data && <p className="muted resource-note">CPU usage and network show five-minute averages. Requests show what Kubernetes reserves for the running Odoo and PostgreSQL pods, including init container requirements and pod overhead. Limits sum the regular containers' configured limits. Disk covers bound PostgreSQL volumes. A dash indicates an unavailable value or an incomplete set of limits.</p>}
    </div>
  </Workspace>;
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
    const action=canDiscard?'discard':canDelete?'delete':'prepare';
    setBusy(true);
    setFailure('');
    try {
      await api(path,{method:'POST',body:JSON.stringify({action,confirmation})});
      setConfirmation('');
      reload();
    } catch (e) { setFailure(e.message); }
    finally { setBusy(false); }
  }
  if (!data?.hostname && !error) return null;
  return <section className="subscription-retirement" aria-label={discard?'Retire failed subscription':'Delete subscription'}>
    <h3>{discard?'Retire failed subscription':'Delete subscription'}</h3>
    <ErrorNotice message={failure || error}/>
    {messages[phase] && <p role="status">{messages[phase]}</p>}
    {state?.backup && <Facts items={[
      ['Final backup ID',state.backup.id],['Verified',date(state.verifiedAt)],['SHA-256',state.backup.sha256]
    ]}/>}
    {(canDiscard || canPrepare || canDelete) && data?.hostname && <form className="subscription-retirement-form" onSubmit={submit}>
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

function SubscriptionOperations({id,status}) {
  const [section,setSection]=useState(null);
  return <div className="dashboard-stack">
    <div className="workspace-tabs" aria-label="Subscription operations">
      <button type="button" aria-pressed={section==='usage'} onClick={()=>setSection('usage')}>Usage</button>
      <button type="button" aria-pressed={section==='backups'} onClick={()=>setSection('backups')}>Backups</button>
      <button type="button" aria-pressed={section==='logs'} onClick={()=>setSection('logs')}>Odoo logs</button>
    </div>
    {section==='usage' && <SubscriptionUsage id={id}/>}
    {section==='backups' && <SubscriptionBackups id={id} status={status}/>}
    {section==='logs' && <SubscriptionLogView id={id}/>}
  </div>;
}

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
    {!current && !error && <p role="status">Loading usage…</p>}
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
      <div className="actions"><button type="button" className="button outline" onClick={reload}>Refresh backups</button></div>
      <ErrorNotice message={error}/>
      {!data && !error && <p role="status">Loading…</p>}
      {data && (data.backups.length ? <div className="table-wrap">
        <table aria-label="Subscription backups">
          <thead><tr><th scope="col">Backup</th><th scope="col">Created</th><th scope="col">Status</th><th scope="col">Size</th><th scope="col">Action</th></tr></thead>
          <tbody>{data.backups.map(backup=><tr key={backup.id}>
            <td><strong>{backupTypes[backup.type] || 'Backup'}</strong><div className="backup-id">{backup.id}</div>
              {backup.verifiedAt && <details><summary>Verification</summary><div>{date(backup.verifiedAt)}</div><code className="backup-id">{backup.sha256}</code></details>}</td>
            <td>{date(backup.createdAt)}</td><td>{backupStatuses[backup.status] || 'Unknown'}</td>
            <td>{backup.size==null?'—':backup.size<1000000?backup.size.toLocaleString()+' bytes':backupSize.format(backup.size/1000000)}</td>
            <td>{backup.restorable && restoreData && <button type="button" className="button outline"
              aria-pressed={selected?.id===backup.id} onClick={()=>setSelected(backup)}>Restore to new instance</button>}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p>No backups found.</p>)}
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
    <div className="dashboard-toolbar">
      <div className="dashboard-toolbar">
        <label className="workspace-picker">Refresh interval <select value={interval} onChange={event=>setInterval(Number(event.target.value))}>
          <option value="5000">5 seconds</option>
          <option value="30000">30 seconds</option>
          <option value="60000">1 minute</option>
        </select></label>
        <button type="button" className="button outline" onClick={()=>setPaused(value=>!value)}>{paused?'Resume':'Pause'}</button>
      </div>
      <span className="muted" role="status">{paused?'Auto-refresh paused':'Auto-refresh on'}</span>
    </div>
    <ErrorNotice message={error}/>
    {!data && !error && !paused && <p role="status">Loading logs…</p>}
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
    <label>Log level <select value={level} onChange={event=>{follow.current=true;setLevel(event.target.value);}}>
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
  ['postgresCpuMillis','PostgreSQL CPU limit (millicores)',500,16000], ['postgresMemoryMiB','PostgreSQL RAM limit (MiB)',1024,65536],
  ['retentionDays','Backup retention (days)',1,365]
];

function ResourceSizing({id}) {
  const path = id ? '/admin/subscriptions/'+id+'/sizing' : '/admin/sizing-defaults';
  const [open,setOpen] = useState(false);
  const {data,error,reload} = useData(open ? path : null);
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
  return <details className="resource-sizing" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>{id ? 'Resources and backup retention' : 'New subscription defaults'}</summary>
    <p className="muted">{id ? 'Volume sizes are the requested sizes. Changing bound volumes requires a storage migration. Saving compute limits can restart Odoo or PostgreSQL.' :
      'These settings apply when a new HMLAB subscription is reserved. CPU and memory requests stay at 0.75 vCPU and 1.5 GiB for the standard instance.'}</p>
    <p className="muted">Retention applies to scheduled and manual backups and object-storage rollback backups. Final retirement backups are retained separately.</p>
    <ErrorNotice message={failure || error}/>
    {notice && <p role="status">{notice}</p>}
    {id && data && <p className="muted">Bound capacity · PostgreSQL {data.postgresCapacityGiB?.length ? data.postgresCapacityGiB.map(size=>size+' GiB').join(', ') : '—'} · Rollback backups {data.backupCapacityGiB==null?'—':data.backupCapacityGiB+' GiB'}</p>}
    {data && <form className="form" onSubmit={save}>
      <div className="sizing-fields">{sizingFields.map(([key,label,min,max])=>{
        const fixed = id && ['databaseGiB','backupGiB'].includes(key);
        return <label key={key}>{label}<input type="number" min={min} max={max} step="1"
          required={!fixed && (key!=='retentionDays' || data.values[key]!==null || key in edited)}
          readOnly={Boolean(fixed)} placeholder={key==='retentionDays'?'Legacy policy':undefined}
          value={edited[key] ?? data.values[key] ?? ''}
          onChange={event=>setEdited({...edited,[key]:event.target.value})}/></label>;
      })}</div>
      <button className="button primary" disabled={busy || !Object.keys(edited).length}>Save {id?'settings':'defaults'}</button>
    </form>}
  </details>;
}

function AdminSubscription({order,company}) {
  const path='/admin/subscriptions/'+order.id+'/lifecycle';
  const {data,error,reload}=useData(path,5000);
  const [state,setState]=useState({busy:false,error:'',notice:''});
  const [retirement,setRetirement]=useState(null);
  const lifecycle=data?.lifecycle;
  const status=retirement==='retired'?'retired':retirement==='discarding'?order.status:retirement?'suspended':lifecycle?.suspended?'suspended':lifecycle?.expired?'expired':order.status;
  const runtime=lifecycle?.suspended?(lifecycle.paused?'Odoo access blocked':'Suspending…'):
    lifecycle?.expired?'Subscription expired':lifecycle?.ready?'Operational':'Odoo unavailable or starting';
  async function change(action) {
    if (action==='suspend' && !confirm('Suspend Odoo access for this subscription? The database and backups will be kept.')) return;
    setState({busy:true,error:'',notice:''});
    try {
      await api(path,{method:'POST',body:JSON.stringify({action})});
      setState({busy:false,error:'',notice:action==='suspend'?'Suspension requested.':'Resume requested.'});
      reload();
    } catch (failure) { setState({busy:false,error:failure.message,notice:''}); }
  }
  return <section className="panel subscription-detail">
    <div className="request-detail-header"><h2 dir="auto">{company}</h2><Status value={status}/></div>
    <div className="subscription-overview">
      <Facts items={[
        ['Solution',products[order.solution]?.name || order.solution],['Term',termLabel(order.term)],['Users',order.seats],
        ['Requested',date(order.requested_at)],['Odoo address',hostname(order.instance_url) || '—'],
        ...(lifecycle ? [['Odoo access',runtime],['Expires',date(lifecycle.expiresAt)],['Database',lifecycle.databaseReady?'Ready':'Unavailable'],
          ['Project',lifecycle.project],['Deployed revision',lifecycle.revision?.slice(0,12) || '—']] : [])
      ]}/>
      <ErrorNotice message={state.error || (!retirement && error)}/>
      {state.notice && <p role="status">{state.notice}</p>}
      {!retirement && lifecycle && <div className="actions">
        {lifecycle.ready && <OdooLink url={order.instance_url}/>}
        <button className={'button '+(lifecycle.suspended?'primary':'danger')} disabled={state.busy || Boolean(error)}
          onClick={()=>change(lifecycle.suspended?'resume':'suspend')}>{lifecycle.suspended?'Resume':'Suspend'}</button>
      </div>}
    </div>
    {['ready','retired'].includes(order.status) && <section className="subscription-operations" aria-label="Subscription operations">
      <SubscriptionOperations key={order.id} id={order.id} status={order.status}/>
    </section>}
    {lifecycle && !retirement && order.status==='ready' && <ResourceSizing key={order.id} id={order.id}/>}
    <Retirement order={order} onChange={setRetirement}/>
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
  const rolloutActive=['scheduled','running','paused'].includes(rollout?.phase);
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
  return <Workspace account={account} navigation={<AdminNavigation updates/>}>
    <WorkspaceHeading section="Administration" title="SaaS Kit updates"/>
    <div className="dashboard-toolbar updates-package-filter">
      <label>SaaS package <select value={solution} onChange={changeSolution} disabled={busy}>
        {Object.entries(products).map(([key,product])=><option key={key} value={key}>{product.name}</option>)}
      </select></label>
    </div>
    <ErrorNotice message={error || failure}/>
    <ErrorNotice message={rolloutQuery.error}/>
    {notice && <p role="status">{notice}</p>}
    {rollout && <section className="panel dashboard-stack" aria-label="Latest rollout">
      <h2>Rollout {rollout.release.slice(0,8)}</h2>
      <p>{({scheduled:'Scheduled',running:'Running',paused:'Paused',succeeded:'Succeeded',cancelled:'Cancelled'})[rollout.phase]}
        {' · '}{new Date(rollout.startAt).toLocaleString()} ({timeZone})</p>
      {rollout.phase==='paused' && <p>Remaining customers are on hold. Review the failed update before cancelling and approving a new rollout for the remaining customers.</p>}
      <ol>{rollout.targets.map(target=><li key={target.id}>
        <strong>{target.host}</strong>{' · '}{updateLabels[target.phase] || 'Pending'}
        {target.message && <div>{target.message}</div>}
        {target.build && <div className="backup-id">Build {target.build}</div>}
        {target.backup && <div>Rollback snapshot retained</div>}
      </li>)}</ol>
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
    {!data && !error && <p role="status">Loading subscriptions…</p>}
    {data && !upgradesSupported && <p>{data.linkUnavailable ? 'Kit link status is temporarily unavailable.' :
      'Link and pin a Kit in SaaS Packages to enable upgrades for '+products[solution].name+'.'}</p>}
    {data && (rows.length ? <div className="panel table-wrap"><table aria-label={products[solution].name+' subscriptions'}>
      <thead><tr>{upgradesSupported && <th scope="col">Select</th>}<th scope="col">Customer</th>
        {upgradesSupported && <><th scope="col">Serving commit</th><th scope="col">Installed Kit release</th><th scope="col">Pinned Kit release</th><th scope="col">Status</th><th scope="col">Action</th></>}</tr></thead>
      <tbody>{rows.map(row=><tr key={row.id}>
        {upgradesSupported && <td><input type="checkbox" aria-label={'Select '+row.company} checked={targets.some(target=>target.id===row.id)}
          disabled={busy || rolloutActive || (!targets.some(target=>target.id===row.id) &&
            (!row.ready || targets.length>=50 || Boolean(release && release!==row.release)))}
          onChange={()=>toggleTarget(row)}/></td>}
        <td><strong dir="auto">{row.company}</strong><div>{hostname(row.instance_url)}</div></td>
        {upgradesSupported && <><td>{row.serving?.slice(0,8) || '—'}</td>
        <td title={row.installedRelease || undefined}>{row.installedRelease?.slice(0,8) || 'Unknown'}</td>
        <td title={row.release || undefined}>{row.release?.slice(0,8) || '—'}</td>
        <td>{row.ready?'Update available':row.reason || (row.available?'Review needed':'Current')}
          {row.update && <details><summary>{updateLabels[row.update.phase] || row.update.phase}</summary>
            {row.update.message && <p>{row.update.message}</p>}
            {row.update.build && <p className="backup-id">Build {row.update.build}</p>}
            {row.update.backup && <p>Rollback snapshot retained</p>}
          </details>}</td>
        <td>{row.ready && <button className="button outline" disabled={busy || ['running','paused'].includes(rollout?.phase)} onClick={()=>{
          setConfirmation('');setFailure('');setSelected(row.id);
        }}>Review update</button>}</td></>}
      </tr>)}</tbody></table></div> : <p>No managed subscriptions for {products[solution].name}.</p>)}
    {(page>1 || data?.hasMore) && <div className="actions">
      <button disabled={page===1 || busy} onClick={()=>{setSelected(null);setPage(page-1);}}>Previous</button>
      <span>Page {page}</span><button disabled={!data?.hasMore || busy} onClick={()=>{setSelected(null);setPage(page+1);}}>Next</button>
    </div>}
    {current?.ready && <form className="panel dashboard-stack" onSubmit={promote}>
      <h2>Upgrade {current.company}</h2>
      <p>HMLAB runs isolated checks, stops Odoo for the backup and upgrade, and restores the previous database and code if the upgrade fails.</p>
      <label>Type {current.host}<input value={confirmation} onChange={event=>setConfirmation(event.target.value)}
        autoComplete="off" spellCheck={false}/></label>
      <div className="actions"><button className="button primary" disabled={busy || ['running','paused'].includes(rollout?.phase) || confirmation!==current.host}>Upgrade subscription</button>
        <button type="button" className="button outline" disabled={busy} onClick={()=>setSelected(null)}>Cancel</button></div>
    </form>}
  </Workspace>;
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
  </form> : <button type="button" className="row-link" onClick={()=>setEditing(true)}>Edit full name</button>;
}

function Customers({account}) {
  const id=new URLSearchParams(location.search).get('customer');
  const [search,setSearch]=useState('');
  const [status,setStatus]=useState('ready');
  const [page,setPage]=useState(1);
  const [selected,setSelected]=useState(()=>new URLSearchParams(location.search).get('subscription'));
  const path=id?'/admin/customers/'+encodeURIComponent(id):
    '/admin/customers?'+new URLSearchParams({q:search,status,page:String(page)});
  const result=useData(path,id?10000:0);
  const {data,error}=result.path===path ? result : {};
  const order=data?.subscriptions?.find(item=>item.id===selected);
  return <Workspace account={account} navigation={<AdminNavigation customers/>}>
    <WorkspaceHeading section="Administration" title={data?.customer ? <bdi>{data.customer.full_name || data.customer.email}</bdi> : 'Customers'}/>
    <ErrorNotice message={error}/>
    {!data && !error && <p role="status">Loading customers…</p>}
    {!id && <>
      <div className="customers-toolbar">
        <label>Search<input type="search" placeholder="Search by name, email or company"
          value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></label>
        <label>Subscription status<select value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}>
          <option value="all">All statuses</option>
          {['ready','review','provisioning','failed','declined','retired'].map(value=>
            <option key={value} value={value}>{statusLabels[value]}</option>)}
        </select></label>
      </div>
      {data?.customers?.length ? <div className="panel table-wrap customers-table"><table aria-label="Customers">
        <thead><tr><th scope="col">Customer</th><th scope="col">Instances</th><th scope="col">Shown</th></tr></thead>
        <tbody>{data.customers.map(customer=><tr key={customer.id}>
          <th scope="row"><a className="row-link" href={'/admin/customers?customer='+customer.id}>
            <bdi>{customer.full_name || customer.email}</bdi></a>
            {customer.full_name && <small dir="ltr">{customer.email}</small>}</th>
          <td>{customer.instances?.length ? <ul className="customer-companies">
            {customer.instances.map(instance=><li key={instance.id}>
              <a href={'/admin/customers?'+new URLSearchParams({customer:customer.id,subscription:instance.id})}>
                <bdi>{instance.company}</bdi></a>
              <Status value={instance.status}/>
            </li>)}
          </ul> : <span className="muted">No subscriptions</span>}</td>
          <td className="customer-count">{customer.subscriptions}</td>
        </tr>)}</tbody></table></div>
        : data && <p className="panel customers-empty">{status==='ready' ? 'No matching customers with Ready instances.' : 'No matching customers.'}</p>}
      {(page>1 || data?.hasMore) && <div className="actions"><button disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button>
        <span>Page {page}</span><button disabled={!data?.hasMore} onClick={()=>setPage(page+1)}>Next</button></div>}
    </>}
    {data?.customer && <div className="dashboard-stack customer-detail">
      <a className="row-link" href="/admin/customers">← Customers</a>
      <div className="panel customer-account">
        {data.customer.full_name && <span dir="ltr" className="muted">{data.customer.email}</span>}
        <CustomerNameForm key={data.customer.id} customer={data.customer} reload={result.reload}/>
      </div>
      {data.subscriptions.length ? <div className="panel table-wrap"><table aria-label="Customer subscriptions"><thead><tr><th scope="col">Company</th><th scope="col">Package</th><th scope="col">Requested</th><th scope="col">Status</th></tr></thead>
        <tbody>{data.subscriptions.map(item=><tr key={item.id} className={selected===item.id?'selected':undefined}><td><button className="row-link" aria-pressed={selected===item.id} dir="auto"
          onClick={()=>setSelected(item.id)}>{item.company_name?.trim() || data.customer.company}</button></td>
          <td>{products[item.solution]?.name || item.solution}</td><td>{date(item.requested_at)}</td><td><Status value={item.status}/></td></tr>)}</tbody></table></div>
        : <p>No subscriptions yet.</p>}
      {order && <AdminSubscription key={order.id} order={order} company={order.company_name?.trim() || data.customer.company}/>}
    </div>}
  </Workspace>;
}

function Admin({account,domain}) {
  const {data,error,reload}=useData('/admin/requests',10000);
  const [selected,setSelected]=useState(null);
  const [search,setSearch]=useState('');
  const [status,setStatus]=useState('all');
  const [state,setState]=useState({busy:false,error:'',id:null});
  const rows=data?.requests || [];
  const query=search.trim().toLowerCase();
  const filtered=rows.filter(row=>(status==='all'||row.status===status) &&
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
    if (decision==='delete' && !confirm('Delete the subscription request for '+company+'?')) return;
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

  return <Workspace account={account} navigation={<AdminNavigation/>}>
    <ErrorNotice message={error}/>
    {!selected ? <>
      <WorkspaceHeading section="Subscriptions" title="Subscription requests" description="Review and approve subscription requests for OdooTec Cloud."/>
      <ResourceSizing/>
      {!data&&!error&&<p className="panel" role="status">Loading requests…</p>}
      {data && <>
        <div className="request-counts" aria-label="Recent request counts">
          {['review','provisioning','ready','failed'].map(value=><button key={value} type="button" data-status={value} aria-pressed={status===value} onClick={()=>setStatus(status===value?'all':value)}>
            <span>{statusLabels[value]}</span><strong>{rows.filter(row=>row.status===value).length}</strong>
          </button>)}
        </div>
        <div className="dashboard-stack">
          <div className="dashboard-toolbar">
            <input type="search" aria-label="Search requests" placeholder="Search customer, email, solution or request ID" value={search} onChange={event=>setSearch(event.target.value)}/>
            <select aria-label="Request status" value={status} onChange={event=>setStatus(event.target.value)}>
              <option value="all">All statuses</option>{Object.entries(statusLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          {filtered.length ? <div className="panel table-wrap"><table aria-label="Subscription requests"><thead><tr><th scope="col">Customer</th><th scope="col">Solution</th><th scope="col">Term</th><th scope="col">Users</th><th scope="col">Status</th></tr></thead><tbody>{filtered.map(row=><tr key={row.id}>
            <td><button className="row-link" ref={node=>{
              if (node) requestButtons.current.set(row.id,node);
              else requestButtons.current.delete(row.id);
            }} onClick={()=>setSelected(row.id)}>{row.company} <span aria-hidden="true">›</span></button></td><td>{products[row.solution]?.name || row.solution}</td><td className="term-cell">{row.term} mo.</td><td>{row.seats}</td><td><Status value={row.status}/></td>
          </tr>)}</tbody></table></div> : <p className="panel" role="status">{rows.length?'No requests match your search and filters.':'There are no subscription requests yet.'}</p>}
        </div>
      </>}
    </> : <>
      <button ref={reviewBack} className="row-link workspace-back" disabled={state.busy} onClick={()=>setSelected(null)}>← Subscription requests</button>
      <WorkspaceHeading section="Subscriptions" title="Review request" description="Review this subscription and its provisioning activity."/>
      {!current && <p className="panel" role="status">This request is no longer available.</p>}
        {current && <section className="panel request-detail" aria-label="Selected request">
          <div className="request-detail-header"><h2>{current.company}</h2><Status value={current.status}/></div><p className="muted">{current.email}</p>
          <Facts items={[
            ['Solution',products[current.solution]?.name || current.solution],['Term',termLabel(current.term)],['Users',current.seats],['Requested',date(current.requested_at)],
            ...(domain && current.odoo_subdomain ? [['Requested Odoo address',current.odoo_subdomain+'.'+domain]] : [])
          ]}/>
          {state.id===current.id && <ErrorNotice message={state.error}/>}
          <ProvisioningActivity key={current.id} request={current}/>
          {current.status==='review' && <p className="note">{current.approvalAvailable ? 'Approval queues provisioning for this subscription.' : 'Provisioning is unavailable for this request. You can still review or decline it.'}</p>}
          <div className="actions">
            {current.status==='ready' && current.instance_url && <a className="button secondary" href={current.instance_url} target="_blank" rel="noreferrer">Open Odoo ↗</a>}
            {current.status==='review' && <>
              <button className="button primary" disabled={state.busy || !current.approvalAvailable} onClick={()=>updateRequest('approve')}>Approve request</button>
              <button className="button secondary" disabled={state.busy} onClick={()=>updateRequest('decline')}>Decline</button>
            </>}
            {['review','declined'].includes(current.status) && <button className="button danger" disabled={state.busy} onClick={()=>updateRequest('delete')}>Delete request</button>}
          </div>
        </section>}
    </>}
  </Workspace>;
}

// Administrator second factor: set up an authenticator app (TOTP) or verify this sign-in.
function AdminMfa({mfa}) {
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
  if (!mfa.configured) body=<p className="error" role="alert">Administrator sign-in codes are not configured on this Store. Ask the platform operator to set STORE_MFA_KEY.</p>;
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
  return <div className="auth-layout"><div className="auth-image"><img src="/images/hero.webp" alt="OdooTec SaaS software workspace"/></div>
    <section className="auth-panel"><h1>{mfa.enrolled?'Verify it’s you':'Secure your admin account'}</h1>{body}
      <button className="auth-alt row-link" onClick={signOut}>Sign out</button></section></div>;
}

function App() {
  const {data,error}=useData('/session');
  const account=data?.account;
  const preview=data?.preview;
  const acceptingRequests=data?.acceptingRequests;
  const path=location.pathname;
  const solution=path.match(/^\/solutions\/([a-z]+)$/)?.[1];
  const mode=path.slice(1);
  const protectedRoute=['/request','/account','/admin','/admin/customers','/admin/updates','/admin/resources'].includes(path);
  let content;
  if (acceptingRequests === false && ['/request','/create-account','/verify-email','/forgot-password'].includes(path)) content=<main className="shell page"><h1>Subscriptions open soon</h1><p>Explore the solutions while we prepare the first hosted Odoo environments.</p><a href="/#solutions">Browse solutions</a></main>;
  else if (protectedRoute && !data) content=<main className="shell page">{error?<ErrorNotice message={error}/>:<p role="status">Loading…</p>}</main>;
  else if (protectedRoute && !account) content=<Auth mode="sign-in"/>;
  else if (path.startsWith('/admin') && account.role==='admin' && !data.mfa?.verified) content=<AdminMfa mfa={data.mfa || {}}/>;
  else if (path==='/request') content=<RequestForm account={account} domain={data.odooDomain}/>;
  else if (path==='/account') content=<Account account={account}/>;
  else if (path==='/admin') content=account.role==='admin'?<Admin account={account} domain={data.odooDomain}/>:<main className="shell page"><h1>Access denied</h1><a href="/account">My subscriptions</a></main>;
  else if (path==='/admin/updates') content=account.role==='admin'?<Updates account={account}/>:<main className="shell page"><h1>Access denied</h1><a href="/account">My subscriptions</a></main>;
  else if (path==='/admin/customers') content=account.role==='admin'?<Customers account={account}/>:<main className="shell page"><h1>Access denied</h1><a href="/account">My subscriptions</a></main>;
  else if (path==='/admin/resources') content=account.role==='admin'?<AdminResources account={account}/>:<main className="shell page"><h1>Access denied</h1><a href="/account">My subscriptions</a></main>;
  else if (mode==='verify-email') content=<VerifyEmail/>;
  else if (['sign-in','create-account','forgot-password','reset-password'].includes(mode)) content=<Auth mode={mode} domain={data?.odooDomain}/>;
  else if (Object.hasOwn(products,solution)) content=<Solution id={solution}/>;
  else if (path==='/') content=<Storefront/>;
  else content=<main className="shell page"><h1>Page unavailable</h1><a href="/">Back to the store</a></main>;
  const workspace=account && (path==='/account' || (path.startsWith('/admin') && account.role==='admin' && data.mfa?.verified));
  return <>{!workspace && <Header account={account} acceptingRequests={acceptingRequests}/>} {preview && <div className="preview-banner">{acceptingRequests ? 'Developer pilot · Requests require manual approval. No payment is collected.' : 'Pilot preview · Subscription requests are not open yet.'}</div>}{content}</>;
}

createRoot(document.getElementById('root')).render(<App/>);
