import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

const products = {
  construction:{ name:'Odoo Construction', summary:'Manage construction projects in one hosted Odoo workspace.', workflow:'Project planning and cost tracking' },
  property:{ name:'Odoo Property Management', summary:'Organize property operations in one hosted Odoo workspace.', workflow:'Lease and maintenance workflows' },
  fund:{ name:'Odoo Fund Management', summary:'Bring fund operations and reporting into one hosted Odoo workspace.', workflow:'Fund operations and portfolio reporting' }
};
const statusLabels = { review:'Awaiting review', declined:'Declined', provisioning:'Provisioning', ready:'Ready', failed:'Needs attention' };
const moneylessTerms = [1,3,6,12,24];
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
      try { const data = await api(path); if (active) setState({data,error:''}); }
      catch (error) { if (active) setState(previous => ({...previous,error:error.message})); }
      finally { running = false; }
    };
    void refresh();
    const timer = interval ? setInterval(refresh,interval) : null;
    return () => { active=false; clearInterval(timer); };
  },[path,interval,version]);
  return {...state,reload:()=>reload(value=>value+1)};
}

function Brand() { return <a href="/" className="brand"><span className="mark" aria-hidden="true"><i/><i/></span><strong>OdooTec</strong> Store</a>; }
function Header({account,acceptingRequests}) {
  async function signOut() { try { await api('/session',{method:'DELETE'}); location.assign('/'); } catch { alert('Could not sign out. Try again.'); } }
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
function Auth({mode}) {
  const [state,setState] = useState({busy:false,error:'',done:false});
  const signIn = mode==='sign-in', create=mode==='create-account', forgot=mode==='forgot-password';
  const title=signIn?'Welcome back':create?'Create your account':forgot?'Reset your password':'Choose a new password';
  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setState({busy:true,error:'',done:false});
    try {
      const path=signIn?'/session':create?'/accounts':forgot?'/password/request':'/password/reset';
      const result=await api(path,{method:'POST',body:JSON.stringify({...fields,...(!signIn&&!create&&!forgot && {token:location.hash.slice(1)})})});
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
    {state.done ? <p role="status">If an account uses this email, a reset link will arrive shortly.</p> : <form className="form" onSubmit={submit}>
      {create && <label>Company name<input name="company" autoComplete="organization" minLength="2" maxLength="100" required/></label>}
      {(signIn||create||forgot) && <label>Email address<input name="email" type="email" maxLength="254" autoComplete="email" required/></label>}
      {!forgot && <label>Password<input name="password" type="password" autoComplete={signIn?'current-password':'new-password'} minLength={signIn?undefined:12} maxLength="128" required/></label>}
      {signIn && <a href="/forgot-password">Forgot password?</a>}
      <ErrorNotice message={state.error}/><button className="button primary" disabled={state.busy}>{state.busy?'Please wait…':signIn?'Sign in':create?'Create account':forgot?'Send reset link':'Set password'}</button>
    </form>}
    <a className="auth-alt" href={signIn?'/create-account'+(location.pathname==='/request'?'?next='+encodeURIComponent(location.pathname+location.search):location.search):'/sign-in'}>{signIn?'Create account':'Back to sign in'}</a>
  </section></div>;
}
function RequestForm() {
  const initial=new URLSearchParams(location.search).get('solution');
  const [solution,setSolution]=useState(Object.hasOwn(products,initial)?initial:'construction');
  const [term,setTerm]=useState(12);
  const [seats,setSeats]=useState('20');
  const [state,setState]=useState({busy:false,error:''});
  async function submit(event) {
    event.preventDefault(); setState({busy:true,error:''});
    try {
      const {subscription}=await api('/subscriptions',{method:'POST',body:JSON.stringify({solution,term,seats:Number(seats)})});
      location.assign('/account?subscription='+subscription.id);
    } catch(error) { setState({busy:false,error:error.message}); }
  }
  return <main className="shell page"><h1>Configure your subscription</h1><div className="split">
    <form className="panel form" onSubmit={submit}>
      <label>Odoo solution<select value={solution} onChange={e=>setSolution(e.target.value)}>{Object.entries(products).map(([id,p])=><option value={id} key={id}>{p.name}</option>)}</select></label>
      <label>Subscription term<select value={term} onChange={e=>setTerm(Number(e.target.value))}>{moneylessTerms.map(m=><option value={m} key={m}>{m} {m===1?'month':'months'}</option>)}</select></label>
      <label>Number of users<input type="number" min="1" max="1000" step="1" required value={seats} onChange={e=>setSeats(e.target.value)}/></label>
      <p className="muted">Your request will be reviewed before your instance is provisioned.</p><ErrorNotice message={state.error}/>
      <button className="button primary" disabled={state.busy}>{state.busy?'Submitting…':'Submit request'}</button>
    </form>
    <section className="panel summary"><h2>Request summary</h2><dl><div><dt>Odoo solution</dt><dd>{products[solution].name}</dd></div><div><dt>Subscription term</dt><dd>{term} {term===1?'month':'months'}</dd></div><div><dt>Number of users</dt><dd>{seats || '—'}</dd></div></dl></section>
  </div></main>;
}
function InstanceDetails({id}) {
  const {data,error}=useData('/subscriptions/'+id+'/details',30000);
  const details=data?.details;
  return <><ErrorNotice message={error}/><div className="metrics">
    <section className="panel"><h2>Monitoring</h2><p className="metric">{details?.monitoring?.status || 'Unavailable'}</p>{Number.isFinite(details?.monitoring?.availability) && <p>{details.monitoring.availability}% availability</p>}</section>
    <section className="panel"><h2>Last successful backup</h2><p>{details?.backup?.completedAt ? date(details.backup.completedAt) : 'No backup status available.'}</p></section>
    <section className="panel"><h2>Recent logs</h2>{details?.logs?.length ? <ul className="logs">{details.logs.slice(0,20).map((log,i)=><li key={i}><strong>{log.level}</strong> {log.message}</li>)}</ul> : <p>No logs available.</p>}</section>
  </div></>;
}
function Account({account}) {
  const {data,error}=useData('/subscriptions',10000);
  const [id,setId]=useState(new URLSearchParams(location.search).get('subscription'));
  const rows=data?.subscriptions || [];
  const selected=rows.find(r=>r.id===id) || rows[0];
  return <main className="shell page"><div className="page-heading"><div><p className="context">{account.company}</p><h1>My subscriptions</h1></div><a className="button primary" href="/request">New request</a></div>
    <ErrorNotice message={error}/>{!data&&!error&&<p role="status">Loading subscriptions…</p>}
    {data&&!rows.length&&<div className="panel"><p>You haven’t requested a subscription yet.</p><a href="/#solutions">Explore solutions →</a></div>}
    {selected && <><label className="selector">Subscription<select value={selected.id} onChange={event=>setId(event.target.value)}>{rows.map(r=><option key={r.id} value={r.id}>{products[r.solution].name} · {date(r.requested_at)}</option>)}</select></label>
    <section className="panel instance"><div><h2>{products[selected.solution].name}</h2><p>{selected.term} {selected.term===1?'month':'months'} · {selected.seats} users</p><Status value={selected.status}/></div>
    {selected.status==='ready'&&selected.instance_url&&<a className="button primary" href={selected.instance_url} target="_blank" rel="noreferrer">Open Odoo ↗</a>}</section>
    {selected.status==='ready' && <><TenantAccess key={selected.id} order={selected}/><InstanceDetails key={selected.id} id={selected.id}/></>}</>}
  </main>;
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
  return <section aria-label="Provisioning activity">
    <h3>Provisioning activity</h3>
    {(finishedAt || status==='provisioning') && <p><strong>{duration}</strong> {status==='provisioning'?'elapsed':'total'}</p>}
    <ul>
      <li>Approved and queued · {date(reviewed_at)}</li>
      {status==='provisioning' && <li>{provisioning_error?'Retrying provisioning':'Preparing your Odoo instance'}</li>}
      {status==='failed' && <li>Provisioning did not complete{finishedAt?' · '+date(finishedAt):''}</li>}
      {status==='ready' && <li>Odoo instance ready · {date(ready_at)}</li>}
      {status==='ready' && <li>{access_email_sent_at?'Access email sent · '+date(access_email_sent_at):access_email_error==='failed'?'Access email could not be sent':access_email_error==='retrying'?'Retrying access email':'Access email queued'}</li>}
    </ul>
  </section>;
}
function Admin() {
  const {data,error,reload}=useData('/admin/requests',10000);
  const [selected,setSelected]=useState(null);
  const [state,setState]=useState({busy:false,error:''});
  const rows=data?.requests || [];
  const current=rows.find(r=>r.id===selected) || rows.find(r=>r.status==='review') || rows[0];
  async function decide(decision) {
    setSelected(current.id);
    setState({busy:true,error:''});
    try { await api('/admin/requests/'+current.id+'/decision',{method:'POST',body:JSON.stringify({decision})}); reload(); setState({busy:false,error:''}); }
    catch(error) { setState({busy:false,error:error.message}); }
  }
  async function remove() {
    if (!confirm('Delete the subscription request for ' + current.company + '?')) return;
    setState({busy:true,error:''});
    try {
      await api('/admin/requests/'+current.id,{method:'DELETE'});
      setSelected(null);
      reload();
      setState({busy:false,error:''});
    } catch(error) { setState({busy:false,error:error.message}); }
  }
  return <main className="shell page"><p className="context">OdooTec SaaS Platform</p><h1>Subscription requests</h1><ErrorNotice message={error}/>
    {!data&&!error&&<p role="status">Loading requests…</p>}{data&&!rows.length&&<div className="panel"><p>There are no subscription requests yet.</p></div>}
    {current && <div className="split admin-layout"><div className="panel table-wrap"><table><thead><tr><th>Customer</th><th>Solution</th><th>Term</th><th>Users</th><th>Status</th></tr></thead><tbody>{rows.map(r=><tr key={r.id} className={r.id===current.id?'selected':''}><td><button className="row-link" onClick={()=>setSelected(r.id)}>{r.company}</button></td><td>{products[r.solution].name}</td><td>{r.term} mo.</td><td>{r.seats}</td><td><Status value={r.status}/></td></tr>)}</tbody></table></div>
      <section className="panel summary"><h2>{current.company}</h2><p className="muted">{current.email}</p><dl><div><dt>Solution</dt><dd>{products[current.solution].name}</dd></div><div><dt>Term</dt><dd>{current.term} months</dd></div><div><dt>Users</dt><dd>{current.seats}</dd></div><div><dt>Status</dt><dd><Status value={current.status}/></dd></div></dl>
      <ErrorNotice message={state.error}/>
      <ProvisioningActivity key={current.id} request={current}/>
      {current.status==='review' && <p className="note">{current.approvalAvailable ? 'Approval queues the Construction pilot instance.' : 'Provisioning is unavailable for this request. You can still review or decline it.'}</p>}
      <div className="actions">
        {current.status==='review' && <>
          <button className="button primary" disabled={state.busy || !current.approvalAvailable} onClick={()=>decide('approve')}>Approve request</button>
          <button className="button secondary" disabled={state.busy} onClick={()=>decide('decline')}>Decline</button>
        </>}
        {['review','declined'].includes(current.status) && <button className="button secondary" disabled={state.busy} onClick={remove}>Delete request</button>}
      </div></section>
    </div>}
  </main>;
}

function App() {
  const {data,error}=useData('/session');
  const account=data?.account;
  const preview=data?.preview;
  const acceptingRequests=data?.acceptingRequests;
  const path=location.pathname;
  const solution=path.match(/^\/solutions\/([a-z]+)$/)?.[1];
  const mode=path.slice(1);
  const protectedRoute=['/request','/account','/admin'].includes(path);
  let content;
  if (acceptingRequests === false && ['/request','/create-account','/forgot-password'].includes(path)) content=<main className="shell page"><h1>Subscriptions open soon</h1><p>Explore the solutions while we prepare the first hosted Odoo environments.</p><a href="/#solutions">Browse solutions</a></main>;
  else if (protectedRoute && !data) content=<main className="shell page">{error?<ErrorNotice message={error}/>:<p role="status">Loading…</p>}</main>;
  else if (protectedRoute && !account) content=<Auth mode="sign-in"/>;
  else if (path==='/request') content=<RequestForm/>;
  else if (path==='/account') content=<Account account={account}/>;
  else if (path==='/admin') content=account.role==='admin'?<Admin/>:<main className="shell page"><h1>Access denied</h1><a href="/account">My subscriptions</a></main>;
  else if (['sign-in','create-account','forgot-password','reset-password'].includes(mode)) content=<Auth mode={mode}/>;
  else if (Object.hasOwn(products,solution)) content=<Solution id={solution}/>;
  else if (path==='/') content=<Storefront/>;
  else content=<main className="shell page"><h1>Page unavailable</h1><a href="/">Back to the store</a></main>;
  return <><Header account={account} acceptingRequests={acceptingRequests}/>{preview && <div className="preview-banner">{acceptingRequests ? 'Developer pilot · Requests require manual approval. No payment is collected.' : 'Pilot preview · Subscription requests are not open yet.'}</div>}{content}</>;
}

createRoot(document.getElementById('root')).render(<App/>);
