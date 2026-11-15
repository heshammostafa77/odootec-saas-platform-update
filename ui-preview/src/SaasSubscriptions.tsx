import {useEffect, useState} from 'react';
import {Monitor} from './Monitor';
import {OdooLogs} from './OdooLogs';
import {Shell} from './Shell';
import {readJson} from './create-project';
import {useRemote} from './useRemote';
import {projectsPath} from './ui-location';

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
  status: string; provisioning_finished_at?: string | null; reviewed_at: string | null; ready_at: string | null; instance_url: string | null;
  managed_project?: string; managed_workspace_only?: boolean;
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

function managedProjectHref(item: Subscription) {
  return item.managed_project && /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/.test(item.managed_project)
    ? projectsPath() + '?' + new URLSearchParams({project: item.managed_project})
    : null;
}

function SubscriptionCard({item, administrator}: {item: Subscription; administrator: boolean}) {
  const href = item.status === 'ready' ? instanceLink(item.instance_url) : null;
  const workspace = administrator && managedProjectHref(item) || subscriptionHref(item.id);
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
    <footer>{href && <a href={href} target="_blank" rel="noopener noreferrer" aria-label={'Open Odoo for '+item.company}>Open Odoo ↗</a>}<a href={workspace} aria-label={'Open workspace for '+item.company}>Open ›</a></footer>
  </article>;
}

export function SaasSubscriptions({administrator}: {administrator: boolean}) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const term = query.trim();
    if (term === search) return;
    const timer = setTimeout(() => {
      setSearch(term);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [query, search]);
  const params = new URLSearchParams({page: String(page)});
  if (search) params.set('q', search);
  const remote = useRemote(subscriptionsEndpoint + '?' + params, parseSubscriptions, 15000, false, '', true, 12000);
  const data = remote.error ? undefined : remote.data;
  return <section aria-labelledby="saas-subscription-heading">
    <div className="toolbar">
      <h1 id="saas-subscription-heading">SaaS Subscriptions</h1>
      <input className="search" type="search" placeholder="Search customer or solution" aria-label="Search SaaS subscriptions" value={query} maxLength={120} onChange={event=>setQuery(event.target.value)}/>
    </div>
    {remote.loading && !data && <p role="status">Loading SaaS subscriptions…</p>}
    {remote.error && <p role="alert" className="status error">{remote.error}</p>}
    {data?.subscriptions.length === 0 && <p className="empty">{search?'No SaaS subscriptions match your search.':'No approved SaaS subscriptions on this page.'}</p>}
    {Boolean(data?.subscriptions.length) && <div className="grid saas-subscription-grid" aria-label="Customer instances">
      {data?.subscriptions.map(item=><SubscriptionCard key={item.id} item={item} administrator={administrator}/>)}
    </div>}
    {(page > 1 || data?.hasMore) && <nav className="saas-subscription-pagination" aria-label="SaaS subscription pages">
      <button className="refresh" disabled={page === 1} onClick={()=>setPage(page-1)}>Previous</button>
      <span>Page {page}</span>
      <button className="refresh" disabled={!data?.hasMore} onClick={()=>setPage(page+1)}>Next</button>
    </nav>}
    {administrator && <div className="sftp-admin saas-viewer-access"><ViewerAccess/></div>}
  </section>;
}

const tabs = ['history', 'status', 'settings', 'shell', 'monitor', 'logs'] as const;
type WorkspaceTab = typeof tabs[number];
const day = new Intl.DateTimeFormat(undefined, {dateStyle:'long'});
const clock = new Intl.DateTimeFormat(undefined, {timeStyle:'short'});

function subscriptionHref(id?: string, view?: WorkspaceTab) {
  const params = new URLSearchParams({screen:'saas-subscriptions'});
  if (id) params.set('subscription', id);
  if (view && view !== 'history') params.set('view', view);
  return projectsPath() + '?' + params;
}

function parseSubscription(value: unknown): Subscription {
  const result = value as {subscription?: Subscription} | null;
  if (typeof result?.subscription?.id !== 'string') throw Error('SaaS subscription information is unavailable.');
  return result.subscription;
}

function Unavailable({label}: {label: string}) {
  return <span className="menu-item unavailable" aria-disabled="true" title="Unavailable for this SaaS instance">{label}</span>;
}

function SubscriptionHistory({item, connect}: {item: Subscription; connect: string | null}) {
  const approved = item.reviewed_at;
  const finished = item.ready_at ?? item.provisioning_finished_at ?? null;
  const events = [
    ...(item.status === 'ready' ? [{title:'Deployment ready', at:finished, summary:'The Odoo instance is ready.'}] :
      item.status === 'failed' ? [{title:'Provisioning needs attention', at:finished, summary:'The Store did not complete provisioning.'}] : []),
    {title:'Subscription approved', at:approved, summary:'The Store queued the Production instance.'}
  ];
  const groups = new Map<string, typeof events>();
  for (const event of events) {
    const timestamp = event.at ? Date.parse(event.at) : NaN;
    const key = Number.isFinite(timestamp) ? day.format(timestamp) : 'Date unavailable';
    const group = groups.get(key) ?? [];
    group.push(event);
    groups.set(key, group);
  }
  return <section className="history" aria-label="Deployment history">
    {item.status === 'provisioning' && <p className="history-context" role="status">The Store is provisioning this instance.</p>}
    {[...groups].map(([label, entries])=><section className="history-day" key={label}>
      <h2>{label}</h2>
      <div className="history-rows">{entries.map(event=><article className="commit-row" key={event.title}>
        <div className="commit-info">
          <strong>{event.title}</strong>
          {event.at && Number.isFinite(Date.parse(event.at)) && <span className="commit-meta"> · {clock.format(Date.parse(event.at))}</span>}
          <p>{event.summary}</p>
        </div>
        {connect && event.title==='Deployment ready' && <div className="commit-actions">
          <a className="connect" href={connect} target="_blank" rel="noopener noreferrer">Connect ↗</a>
          <span className="deployment-ready">Deployment ready</span>
        </div>}
      </article>)}</div>
    </section>)}
  </section>;
}

export function SaasSubscriptionWorkspace({id, account, runtime, shell}: {id: string; account: string; runtime: boolean; shell: boolean}) {
  const view = new URLSearchParams(location.search).get('view');
  const remote = useRemote(subscriptionsEndpoint + '?' + new URLSearchParams({id}), parseSubscription, 15000, false, '', true, 12000);
  const item = remote.error ? undefined : remote.data;
  const managed = item && managedProjectHref(item);
  const usesPilot = !managed || item?.managed_workspace_only === true;
  const toolTabs = {shell: shell && usesPilot, monitor: runtime && usesPilot, logs: runtime && usesPilot};
  const tab: WorkspaceTab = tabs.find(value => value === view && (!(value in toolTabs) ||
    toolTabs[value as keyof typeof toolTabs])) ?? 'history';
  const connect = item?.status === 'ready' ? instanceLink(item.instance_url) : null;
  return <section className="workspace workspace-compact saas-workspace" aria-label={item ? item.company + ' workspace' : 'SaaS workspace'}>
    <div className="workspace-head">
      <a className="workspace-brand" href={subscriptionHref()} aria-label="HMLAB cloud — SaaS Subscriptions">HMLAB<small>cloud</small></a>
      <nav className="project-nav" aria-label="SaaS workspace navigation">
        <a className="menu-item" href={subscriptionHref()}>SaaS Subscriptions</a>
        <a className="menu-item" href={subscriptionHref(id)} aria-current={tab==='history'?'page':undefined}>Production</a>
        <a className="menu-item" href={subscriptionHref(id,'status')} aria-current={tab==='status'?'page':undefined}>Status</a>
        <a className="menu-item" href={subscriptionHref(id,'settings')} aria-current={tab==='settings'?'page':undefined}>Subscription</a>
        {managed && <a className="menu-item" href={managed}>Managed project ↗</a>}
      </nav>
      <strong className="project-identity">{item?.company}</strong>
      <span className="workspace-account">{account}</span>
    </div>
    <div className="workspace-body">
      <aside className="branches" aria-label="SaaS environments">
        <section className="branch-group">
          <h2>Production</h2>
          <a className="branch-button" href={subscriptionHref(id)} aria-current="page">
            <span>PRD</span>
            <span className={'dot'+(item?.status==='ready'?' ready':'')} aria-hidden="true"/>
          </a>
        </section>
        <section className="branch-group"><h2>Staging</h2><p>No staging environment</p></section>
        <section className="branch-group"><h2>Development</h2><p>No development environment</p></section>
      </aside>
      <div className="branch-main">
        <div className="branch-heading"><h2>PRD</h2>{connect && <a className="connect" href={connect} target="_blank" rel="noopener noreferrer">Open Odoo ↗</a>}</div>
        <nav className="branch-tabs" aria-label="Production navigation">
          <a className="menu-item" href={subscriptionHref(id)} aria-current={tab==='history'?'page':undefined}>History</a>
          {(['Shell','Editor','Monitor','Logs','Backups','Upgrade','Tools'] as const).map(label=>{
            const tool = label.toLowerCase() as keyof typeof toolTabs;
            return toolTabs[tool] && item?.status==='ready'
              ? <a key={label} className="menu-item" href={subscriptionHref(id,tool)} aria-current={tab===tool?'page':undefined}>{label}</a>
              : <Unavailable key={label} label={label}/>;
          })}
          <a className="menu-item" href={subscriptionHref(id,'settings')} aria-current={tab==='settings'?'page':undefined}>Settings</a>
        </nav>
        <div className="branch-toolbar"><span>Production</span>{connect && <span>{new URL(connect).hostname}</span>}</div>
        {!item && !remote.error && <p className="project-data" role="status">Loading subscription…</p>}
        {remote.error && <p className="project-data status error" role="alert">{remote.error}</p>}
        {item && (tab==='history'?<SubscriptionHistory item={item} connect={connect}/>:
          item.status==='ready' && tab==='shell'?<Shell project={id} branch="PRD" demo={false} saas/>:
          item.status==='ready' && tab==='monitor'?<Monitor project={id} branch="PRD" demo={false} saas/>:
          item.status==='ready' && tab==='logs'?<OdooLogs project={id} branch="PRD" demo={false} canReadImports={false} saas/>:
          tab==='status' || tab==='settings'?<div className="project-data">
          <article className="card saas-workspace-details">
            <h2>{tab==='status'?'Provisioning status':'Subscription details'}</h2>
            <dl>
              <div><dt>Status</dt><dd>{statuses[item.status] || item.status}</dd></div>
              {tab==='status'?<>
                <div><dt>Approved</dt><dd>{displayDate(item.reviewed_at)}</dd></div>
                <div><dt>Ready since</dt><dd>{displayDate(item.ready_at)}</dd></div>
              </>:<>
                <div><dt>Customer</dt><dd>{item.company}</dd></div>
                <div><dt>Solution</dt><dd>{solutions[item.solution] || item.solution}</dd></div>
                <div><dt>Term</dt><dd>{item.term} {item.term===1?'month':'months'}</dd></div>
                <div><dt>Users</dt><dd>{item.seats}</dd></div>
              </>}
            </dl>
          </article>
        </div>:<p className="project-data">The Production instance is not ready.</p>)}
      </div>
    </div>
  </section>;
}
