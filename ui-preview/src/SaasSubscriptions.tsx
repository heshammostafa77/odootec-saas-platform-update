import {useState} from 'react';
import {readJson} from './create-project';
import {useRemote} from './useRemote';

const subscriptionsEndpoint = '/api/saas-subscriptions';
const viewersEndpoint = '/api/admin/saas-subscription-viewers';
const solutions: Record<string, string> = {
  construction: 'Odoo Construction',
  property: 'Odoo Property Management',
  fund: 'Odoo Fund Management'
};
const statuses: Record<string, string> = {provisioning:'Provisioning', ready:'Ready', failed:'Needs attention'};
const date = new Intl.DateTimeFormat(undefined, {dateStyle:'medium', timeStyle:'short'});

type Subscription = {
  id: string; company: string; solution: string; term: number; seats: number;
  status: string; reviewed_at: string | null; ready_at: string | null; instance_url: string | null;
};
type Viewer = {id: string; login: string};

function parseSubscriptions(value: unknown) {
  const result = value as {subscriptions: Subscription[]; hasMore: boolean} | null;
  if (!Array.isArray(result?.subscriptions)) throw Error('SaaS subscription information is unavailable.');
  return result;
}
function parseViewers(value: unknown) {
  const result = value as {viewers: Viewer[]} | null;
  if (!Array.isArray(result?.viewers)) throw Error('Viewer access settings are unavailable.');
  return result;
}
function instanceLink(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
function displayDate(value: string | null) {
  const timestamp = value ? Date.parse(value) : NaN;
  return Number.isFinite(timestamp) ? date.format(timestamp) : '—';
}

function ViewerAccess() {
  const remote = useRemote(viewersEndpoint, parseViewers, 0, false, '', true, 15000);
  const [login, setLogin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [updated, setUpdated] = useState<Viewer[] | null>(null);
  const viewers = updated ?? remote.data?.viewers;
  async function save(method: 'POST' | 'DELETE', input: {login: string} | {id: string}) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch(viewersEndpoint, {
        method, credentials:'same-origin', signal:AbortSignal.timeout(15000),
        headers:{'Content-Type':'application/json','X-HMLAB-Project':'1'},
        body:JSON.stringify(input)
      });
      setUpdated(parseViewers(await readJson(response)).viewers);
      if (method === 'POST') setLogin('');
      setMessage(method === 'POST' ? 'Viewer access granted.' : 'Viewer access revoked.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not change viewer access.');
    } finally { setBusy(false); }
  }
  return <section className="sftp-admin-card">
    <h2>Viewer access</h2>
    <p>Grant a GitHub user read-only access to all SaaS subscriptions.</p>
    <form className="sftp-admin-key-form" onSubmit={event=>{event.preventDefault();void save('POST',{login});}}>
      <label htmlFor="saas-viewer-login">GitHub username</label>
      <input id="saas-viewer-login" value={login} onChange={event=>setLogin(event.target.value)} autoComplete="off" maxLength={39} required disabled={busy}/>
      <button className="primary" disabled={busy || !login.trim()}>Grant access</button>
    </form>
    {remote.loading && !viewers && <p role="status">Loading viewers…</p>}
    {(error || remote.error && !viewers) && <p className="status error" role="alert">{error || remote.error}</p>}
    {message && <p className="sftp-admin-feedback" role="status">{message}</p>}
    {viewers && (viewers.length ? <ul className="sftp-admin-list">{viewers.map(viewer=>
      <li className="sftp-admin-row" key={viewer.id}>
        <span>@{viewer.login}</span>
        <button type="button" className="link" disabled={busy} onClick={()=>void save('DELETE',{id:viewer.id})} aria-label={'Revoke access for '+viewer.login}>Revoke</button>
      </li>
    )}</ul> : <p>No additional viewers.</p>)}
  </section>;
}

function SubscriptionCard({item}: {item: Subscription}) {
  const href = item.status === 'ready' ? instanceLink(item.instance_url) : null;
  return <article className="card saas-subscription-card">
    <h2>{item.company}</h2>
    <dl>
      <div><dt>Status</dt><dd><span aria-hidden="true" className={'dot'+(item.status==='ready'?' ready':'')}/>{statuses[item.status] || item.status}</dd></div>
      <div><dt>Solution</dt><dd>{solutions[item.solution] || item.solution}</dd></div>
      <div><dt>Term</dt><dd>{item.term} {item.term===1?'month':'months'}</dd></div>
      <div><dt>Users</dt><dd>{item.seats}</dd></div>
      <div><dt>Approved</dt><dd>{displayDate(item.reviewed_at)}</dd></div>
      {item.ready_at && <div><dt>Ready since</dt><dd>{displayDate(item.ready_at)}</dd></div>}
    </dl>
    {href && <footer><a href={href} target="_blank" rel="noopener noreferrer" aria-label={'Open Odoo for '+item.company}>Open Odoo ↗</a></footer>}
  </article>;
}

export function SaasSubscriptions({administrator}: {administrator: boolean}) {
  const [page, setPage] = useState(1);
  const remote = useRemote(subscriptionsEndpoint + '?page=' + page, parseSubscriptions, 15000, false, '', true, 12000);
  const data = remote.error ? undefined : remote.data;
  return <section aria-labelledby="saas-subscription-heading">
    <div className="toolbar">
      <h1 id="saas-subscription-heading">SaaS Subscriptions</h1>
      <button className="refresh" onClick={()=>void remote.refresh()} disabled={remote.loading}>{remote.loading?'Refreshing…':'Refresh'}</button>
    </div>
    {remote.loading && !data && <p role="status">Loading SaaS subscriptions…</p>}
    {remote.error && <p role="alert" className="status error">{remote.error}</p>}
    {data?.subscriptions.length === 0 && <p className="empty">No approved SaaS subscriptions on this page.</p>}
    {Boolean(data?.subscriptions.length) && <div className="grid" aria-label="Customer instances">
      {data?.subscriptions.map(item=><SubscriptionCard key={item.id} item={item}/>)}
    </div>}
    {(page > 1 || data?.hasMore) && <nav className="saas-subscription-pagination" aria-label="SaaS subscription pages">
      <button className="refresh" disabled={page === 1} onClick={()=>setPage(page-1)}>Previous</button>
      <span>Page {page}</span>
      <button className="refresh" disabled={!data?.hasMore} onClick={()=>setPage(page+1)}>Next</button>
    </nav>}
    {administrator && <div className="sftp-admin saas-viewer-access"><ViewerAccess/></div>}
  </section>;
}
