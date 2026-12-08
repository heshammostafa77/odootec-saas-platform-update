// Administrator screens (mockups: admin-templates, admin-consultants, admin-settings) plus
// Overview, All demos and Activity.
import React, { useEffect, useState } from 'react';
import { AccessDialog, DeleteDialog, ExtendDialog } from './consultant.jsx';
import { creationTime } from './creation-time.js';
import { api, dateTime, demoState, ErrorNotice, Field, Link, Loading, matches, Modal, Pill, plural, relative, shortDate, useBusy, useData } from './lib.jsx';

const Head = ({ title, children, text }) => <div className="head"><div><p className="eyebrow">Administration</p><h1>{title}</h1>
  {text && <p className="muted" style={{ margin:'6px 0 0', maxWidth:'80ch' }}>{text}</p>}</div>{children}</div>;
const short = sha => sha ? sha.slice(0, 7) : '—';
const releaseName = (releases, id) => {
  const release = releases?.find(item => item.id === id);
  return release ? release.version + (String(release.edition).toLowerCase() === 'enterprise' ? ' EE' : ' CE') : id || '—';
};

export function Overview() {
  const { data, error, reload } = useData('/admin/overview', 30000);
  const counts = data?.counts;
  return <div className="page">
    <Head title="Overview"/>
    <ErrorNotice message={error} onRetry={reload}/>
    {!data && !error && <Loading/>}
    {counts && <div className="stats">
      <div className="card stat"><small>Running demos</small><b>{counts.running} <span className="muted" style={{ fontSize:18 }}>of {counts.cap}</span></b>
        <div className="meter"><i style={{ width:Math.min(100, counts.cap ? counts.running / counts.cap * 100 : 100) + '%' }}/></div></div>
      <div className="card stat"><small>Expiring soon</small><b>{counts.expiring}</b><small>{counts.stopped} stopped, waiting for deletion</small></div>
      <div className="card stat"><small>Consultants</small><b>{counts.active}</b><small>{counts.pending ? <Link to="/admin/consultants">{plural(counts.pending, 'request')} waiting</Link> : 'No requests waiting'}</small></div>
      <div className="card stat"><small>Demo engine</small><b style={{ fontSize:20, marginTop:10 }}>
        <Pill tone={data.engine === 'connected' ? 'ok' : 'bad'} dot>{{ connected:'Connected', unreachable:'Unreachable', 'not-configured':'Not configured' }[data.engine]}</Pill></b>
        <small>{counts.failed ? plural(counts.failed, 'failed demo') : 'No failed demos'}</small></div>
    </div>}
    {data && <div className="row2">
      <div className="card"><div className="panel" style={{ paddingBottom:8 }}><h3>Next expiries</h3></div><div className="table-wrap"><table>
        <thead><tr><th>Demo</th><th>Consultant</th><th>Status</th><th>Expires</th></tr></thead>
        <tbody>{data.upcoming.map(demo => <tr key={demo.id}><td><b>{demo.company}</b><div className="muted mono">{demo.label}</div></td>
          <td>{demo.owner_name || demo.owner_email}</td><td><Pill tone={demoState(demo).tone} dot>{demoState(demo).label}</Pill></td>
          <td className="nowrap">{shortDate(demo.status === 'stopped' ? demo.delete_after : demo.expires_at)}</td></tr>)}
          {!data.upcoming.length && <tr><td colSpan={4} className="muted">No running demos.</td></tr>}</tbody></table></div></div>
      <div className="card"><div className="panel" style={{ paddingBottom:8 }}><h3>Recent activity</h3></div><div className="table-wrap"><table><tbody>
        {data.activity.map((item, i) => <tr key={i}><td className="nowrap muted">{dateTime(item.at)}</td><td>{actionLabel(item.action)}</td><td className="mono">{item.subject}</td></tr>)}
      </tbody></table></div><div className="panel" style={{ paddingTop:8 }}><Link to="/admin/activity">All activity →</Link></div></div>
    </div>}
  </div>;
}

export function Consultants() {
  const { data, error, reload } = useData('/admin/consultants');
  const [tab, setTab] = useState('pending');
  const [message, setMessage] = useState('');
  const [limitFor, setLimitFor] = useState(null);
  const [invite, setInvite] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [busy, guard] = useBusy();
  const people = (data?.consultants || []).filter(person => matches(query, person.full_name, person.email));
  const groups = { pending:people.filter(p => p.status === 'pending'), active:people.filter(p => p.status === 'active'),
    disabled:people.filter(p => ['disabled','declined'].includes(p.status)),
    invited:(data?.invitations || []).filter(item => matches(query, item.full_name, item.email, item.invited_by)) };
  const changeTab = key => { setTab(key); setSelected(new Set()); };
  // One action at a time: the row buttons are disabled while it runs (QA report D-06).
  const act = guard(async (path, body, confirmText) => {
    if (confirmText && !confirm(confirmText)) return;
    try { await api(path, { method:'POST', body }); setMessage(''); reload(); } catch (failure) { setMessage(failure.message); }
  });
  const revoke = guard(async id => {
    try { await api('/admin/invitations/' + id, { method:'DELETE' }); setMessage(''); reload(); } catch (failure) { setMessage(failure.message); }
  });
  // Bulk actions (QA report A1-C): the same calls as the row buttons, one after another; stops at the first refusal.
  const bulk = guard(async (people, path, body, confirmText) => {
    if (!people.length || !confirm(confirmText)) return;
    let done = 0;
    try {
      for (const person of people) { await api('/admin/consultants/' + person.id + path, { method:'POST', body }); done++; }
      setMessage('');
    } catch (failure) { setMessage(done + ' of ' + people.length + ' done. ' + failure.message); }
    setSelected(new Set()); reload();
  });
  // Until the list arrives, show no counts and no "nobody here" lines (QA report D-10).
  const count = key => data ? ' (' + groups[key].length + ')' : '';
  const none = (columns, text) => <tr><td colSpan={columns} className="muted">{data ? (query ? 'Nobody matches "' + query + '".' : text) : error ? '—' : 'Loading…'}</td></tr>;
  const limitPill = person => person.demo_limit === null ? <Pill>Default ({data.defaultLimit})</Pill> : <Pill tone="info">Custom ({person.demo_limit})</Pill>;
  const rows = groups[tab] || [];
  const picked = rows.filter(person => selected.has(person.id));
  const toggle = id => setSelected(previous => { const next = new Set(previous); next.has(id) ? next.delete(id) : next.add(id); return next; });
  const allBox = list => <th className="check"><input type="checkbox" aria-label="Select all shown" disabled={!list.length}
    checked={list.length > 0 && list.every(person => selected.has(person.id))}
    onChange={event => setSelected(event.target.checked ? new Set(list.map(person => person.id)) : new Set())}/></th>;
  const box = person => <td className="check"><input type="checkbox" aria-label={'Select ' + person.email} checked={selected.has(person.id)} onChange={() => toggle(person.id)}/></td>;
  return <div className="page">
    <Head title="Consultants" text="Consultants with a work email sign up themselves and wait for approval. Invite anyone else, such as a freelancer or partner, by email: they are approved when they accept.">
      <span style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
        <a className="btn" href="/api/admin/consultants.csv" download>Export CSV</a>
        <button type="button" className="btn primary" onClick={() => setInvite(true)}>Invite consultant</button></span></Head>
    <ErrorNotice message={error || message} onRetry={error ? reload : undefined}/>
    <div className="toolbar">
      <input className="input" type="search" placeholder="Search name or email" aria-label="Search consultants" value={query}
        onChange={event => { setQuery(event.target.value); setSelected(new Set()); }}/>
      {tab === 'pending' && <>
        <button type="button" className="btn sm primary" disabled={busy || !picked.length}
          onClick={() => bulk(picked, '/decision', { decision:'approve' }, 'Approve ' + plural(picked.length, 'consultant') + '?')}>Approve selected</button>
        <button type="button" className="btn sm" disabled={busy || !picked.length}
          onClick={() => bulk(picked, '/decision', { decision:'decline' }, 'Decline ' + plural(picked.length, 'consultant') + '?')}>Decline selected</button></>}
      {tab === 'active' && <button type="button" className="btn sm danger" disabled={busy || !picked.length}
        onClick={() => bulk(picked, '/status', { status:'disabled' }, 'Disable ' + plural(picked.length, 'consultant') +
          '? They are signed out, and their demos stop now and are deleted after the grace period.')}>Disable selected</button>}
      {tab === 'disabled' && <button type="button" className="btn sm" disabled={busy || !picked.length}
        onClick={() => bulk(picked, '/status', { status:'active' }, 'Enable ' + plural(picked.length, 'consultant') + '?')}>Enable selected</button>}
      {picked.length > 0 && <span className="muted">{picked.length} selected</span>}
    </div>
    <div className="tabs" role="tablist">
      {[['pending','Pending approval'],['active','Active'],['invited','Invited'],['disabled','Disabled']].map(([key, label]) =>
        <button type="button" key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'on' : ''} onClick={() => changeTab(key)}>{label}{count(key)}</button>)}
    </div>
    {tab === 'pending' && <div className="card table-wrap"><table>
      <thead><tr>{allBox(groups.pending)}<th>Consultant</th><th>Email</th><th>Requested</th><th>Email confirmed</th><th/></tr></thead>
      <tbody>{groups.pending.map(person => <tr key={person.id}>{box(person)}<td><b>{person.full_name}</b></td><td>{person.email}</td><td className="nowrap">{dateTime(person.created_at)}</td>
        <td><Pill tone="ok">Yes</Pill></td><td className="right">
          <button type="button" className="btn sm primary" disabled={busy} onClick={() => act('/admin/consultants/' + person.id + '/decision', { decision:'approve' })}>Approve</button>{' '}
          <button type="button" className="btn sm" disabled={busy} onClick={() => act('/admin/consultants/' + person.id + '/decision', { decision:'decline' }, 'Decline ' + person.email + '?')}>Decline</button></td></tr>)}
        {!groups.pending.length && none(6, 'No requests waiting.')}</tbody></table></div>}
    {tab === 'active' && <div className="card table-wrap"><table>
      <thead><tr>{allBox(groups.active)}<th>Consultant</th><th>Demos in use</th><th>Demo limit</th><th>Authenticator</th><th>Last sign-in</th><th/></tr></thead>
      <tbody>{groups.active.map(person => <tr key={person.id}>{box(person)}<td><b>{person.full_name}</b><div className="muted">{person.email}</div></td>
        <td>{person.demos_in_use ? <Link to={'/admin/demos?owner=' + person.id}>{person.demos_in_use}</Link> : 0}</td><td>{limitPill(person)}</td><td>{person.mfa_enrolled ? <Pill tone="ok">On</Pill> : <Pill>Off</Pill>}</td>
        <td>{relative(person.last_sign_in_at)}</td><td className="right">
          <button type="button" className="btn sm" onClick={() => setLimitFor(person)}>Change limit</button>{' '}
          <button type="button" className="btn sm danger" disabled={busy} onClick={() => act('/admin/consultants/' + person.id + '/status', { status:'disabled' },
            'Disable ' + person.email + '? They are signed out, and their demos stop now and are deleted after the grace period.')}>Disable</button></td></tr>)}
        {!groups.active.length && none(7, 'No active consultants.')}</tbody></table></div>}
    {tab === 'disabled' && <div className="card table-wrap"><table>
      <thead><tr>{allBox(groups.disabled)}<th>Consultant</th><th>State</th><th>Changed</th><th/></tr></thead>
      <tbody>{groups.disabled.map(person => <tr key={person.id}>{box(person)}<td><b>{person.full_name}</b><div className="muted">{person.email}</div></td>
        <td><Pill tone={person.status === 'declined' ? 'warn' : 'grey'}>{person.status === 'declined' ? 'Declined' : 'Disabled'}</Pill></td>
        <td>{dateTime(person.reviewed_at)}</td><td className="right">
          <button type="button" className="btn sm" disabled={busy} onClick={() => act('/admin/consultants/' + person.id + '/status', { status:'active' })}>Enable</button></td></tr>)}
        {!groups.disabled.length && none(5, 'Nobody is disabled.')}</tbody></table></div>}
    {tab === 'invited' && <div className="card table-wrap"><table>
      <thead><tr><th>Email</th><th>Invited by</th><th>Sent</th><th>State</th><th/></tr></thead>
      <tbody>{groups.invited.map(item => <tr key={item.id}><td>{item.full_name && <b>{item.full_name}</b>}<div className={item.full_name ? 'muted' : ''}>{item.email}</div></td>
        <td>{item.invited_by}</td><td className="nowrap">{dateTime(item.created_at)}</td>
        <td><Pill tone={item.expired ? 'grey' : 'warn'}>{item.expired ? 'Expired' : 'Waiting'}</Pill></td>
        <td className="right"><button type="button" className="btn sm" disabled={busy} onClick={() => revoke(item.id)}>Revoke</button></td></tr>)}
        {!groups.invited.length && none(5, 'No open invitations.')}</tbody></table></div>}
    {invite && <InviteDialog role="consultant" onClose={changed => { setInvite(false); if (changed) { changeTab('invited'); reload(); } }}/>}
    {limitFor && <LimitDialog person={limitFor} defaultLimit={data.defaultLimit} onClose={changed => { setLimitFor(null); if (changed) reload(); }}/>}
  </div>;
}

function LimitDialog({ person, defaultLimit, onClose }) {
  const [custom, setCustom] = useState(person.demo_limit !== null);
  const [value, setValue] = useState(person.demo_limit ?? defaultLimit);
  const [error, setError] = useState('');
  const [busy, guard] = useBusy();
  const submit = guard(async () => {
    try { await api('/admin/consultants/' + person.id, { method:'PATCH', body:{ demoLimit:custom ? Number(value) : null } }); onClose(true); }
    catch (failure) { setError(failure.message); }
  });
  return <Modal narrow eyebrow={person.email} title="Demo limit" onClose={() => onClose(false)}>
    <form onSubmit={submit}>
      <p><label><input type="radio" checked={!custom} onChange={() => setCustom(false)}/> Default ({defaultLimit} demos at a time)</label></p>
      <p><label><input type="radio" checked={custom} onChange={() => setCustom(true)}/> Custom</label></p>
      {custom && <Field label="Demos at a time" id="limit"><input className="input" id="limit" type="number" min={0} max={50} value={value} onChange={event => setValue(event.target.value)}/></Field>}
      <ErrorNotice message={error}/>
      <div className="modal-actions"><button type="button" className="btn ghost" onClick={() => onClose(false)}>Cancel</button><button type="submit" className="btn primary" disabled={busy}>Save</button></div>
    </form>
  </Modal>;
}

// Owner and sort for the All demos view (QA report A3-B): ?owner= in the address, so a consultant's demo count can link here.
const ownerFromAddress = () => { const owner = new URLSearchParams(location.search).get('owner'); return /^[0-9a-f-]{36}$/i.test(owner || '') ? owner : ''; };
const sorters = {
  newest:(a, b) => new Date(b.created_at) - new Date(a.created_at),
  expiry:(a, b) => new Date(a.status === 'stopped' ? a.delete_after : a.expires_at) - new Date(b.status === 'stopped' ? b.delete_after : b.expires_at),
  consultant:(a, b) => String(a.owner_name || a.owner_email).localeCompare(String(b.owner_name || b.owner_email))
};

export function AllDemos() {
  const [filter, setFilter] = useState('live');
  const [owner, setOwnerState] = useState(ownerFromAddress);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('newest');
  const { data, error, reload } = useData('/admin/demos?status=' + filter + (owner ? '&owner=' + owner : ''), 20000);
  const consultants = useData('/admin/consultants');
  const setOwner = value => { setOwnerState(value); history.replaceState(null, '', '/admin/demos' + (value ? '?owner=' + value : '')); };
  const shown = (data?.demos || []).filter(demo => matches(query, demo.company, demo.label, demo.host, demo.template_name, demo.owner_name, demo.owner_email))
    .sort(sorters[sort]);
  const [dialog, setDialog] = useState(null);
  const [retrying, setRetrying] = useState(null);
  const [retryError, setRetryError] = useState('');
  const close = changed => { setDialog(null); if (changed) reload(); };
  async function retry(demo) {
    setRetrying(demo.id); setRetryError('');
    try { await api('/admin/demos/' + demo.id + '/retry', { method:'POST' }); reload(); }
    catch (failure) { setRetryError(demo.label + ': ' + failure.message); }
    finally { setRetrying(null); }
  }
  return <div className="page">
    <Head title="All demos"><select className="input" style={{ width:200 }} value={filter} onChange={event => setFilter(event.target.value)} aria-label="Status filter">
      <option value="live">Current</option><option value="failed">Failed</option><option value="stopped">Stopped</option><option value="deleted">Deleted</option><option value="all">All</option></select></Head>
    <div className="toolbar">
      <input className="input" type="search" placeholder="Search prospect, address or template" aria-label="Search demos" value={query} onChange={event => setQuery(event.target.value)}/>
      <select className="input" value={owner} onChange={event => setOwner(event.target.value)} aria-label="Consultant">
        <option value="">All consultants</option>
        {owner && !consultants.data?.consultants.some(person => person.id === owner) && <option value={owner}>Selected consultant</option>}
        {(consultants.data?.consultants || []).map(person => <option key={person.id} value={person.id}>{person.full_name || person.email}{person.status === 'active' ? '' : ' (' + person.status + ')'}</option>)}
      </select>
      <select className="input" value={sort} onChange={event => setSort(event.target.value)} aria-label="Sort">
        <option value="newest">Newest first</option><option value="expiry">Expiring first</option><option value="consultant">By consultant</option></select>
      {data && <span className="muted">{plural(shown.length, 'demo')}</span>}
    </div>
    <ErrorNotice message={error} onRetry={reload}/>
    <ErrorNotice message={retryError}/>
    <div className="card table-wrap"><table className="compact">
      <thead><tr><th>Demo</th><th>Consultant</th><th>Status</th><th>Expires</th><th/></tr></thead>
      <tbody>{shown.map(demo => { const state = demoState(demo); return <tr key={demo.id}>
        <td><b>{demo.company}</b><div className="muted mono">{demo.host || demo.label}</div>
          <div className="muted">{demo.template_name} · <span className="mono">{short(demo.template_commit)}</span></div></td>
        <td>{demo.kind === 'test' ? <Pill tone="info">Template test</Pill> : demo.owner_name || demo.owner_email}<div className="muted">{demo.kind === 'demo' && demo.owner_email}</div></td>
        <td><Pill tone={state.tone} dot>{state.label}</Pill>
          {creationTime(demo) && <div className="muted nowrap">{creationTime(demo).pending ? 'Creating, ' : 'Created in '}{creationTime(demo).label}</div>}
          {demo.status === 'failed' && demo.last_error && <div className="muted" style={{ color:'var(--bad)', maxWidth:360, whiteSpace:'normal' }}>{demo.last_error}</div>}</td>
        <td className="nowrap">{shortDate(demo.status === 'stopped' ? demo.delete_after : demo.expires_at)}
          <div className="muted">{demo.status === 'stopped' ? 'deleted then' : 'created ' + shortDate(demo.created_at)}</div></td>
        <td>{demo.status !== 'deleted' && <div className="row-actions">
          <button className="btn sm" onClick={() => setDialog({ kind:'logs', demo })}>Errors</button>
          {demo.status === 'ready' && <button className="btn sm" onClick={() => setDialog({ kind:'access', demo })}>Login</button>}
          {demo.kind === 'demo' && demo.status === 'failed' && <button className="btn sm" disabled={retrying === demo.id} onClick={() => retry(demo)}>{retrying === demo.id ? 'Retrying…' : 'Retry'}</button>}
          {demo.kind === 'demo' && !['removing','failed'].includes(demo.status) && <button className="btn sm" onClick={() => setDialog({ kind:'extend', demo })}>Extend</button>}
          {demo.status !== 'removing' && <button className="btn sm danger" onClick={() => setDialog({ kind:'delete', demo })}>Delete</button>}</div>}</td>
      </tr>; })}
      {!data && <tr><td colSpan={5} className="muted">{error ? '—' : 'Loading…'}</td></tr>}
      {data && !shown.length && <tr><td colSpan={5} className="muted">{query || owner ? 'No demos match these filters.' : 'No demos.'}</td></tr>}</tbody></table></div>
    {dialog?.kind === 'logs' && <LogsDialog demo={dialog.demo} onClose={close}/>}
    {dialog?.kind === 'access' && <AccessDialog demo={dialog.demo} base="/admin/demos/" onClose={close}/>}
    {dialog?.kind === 'extend' && <ExtendDialog admin demo={dialog.demo} path={'/admin/demos/' + dialog.demo.id + '/extend'} maxDays={30} onClose={close}/>}
    {dialog?.kind === 'delete' && <DeleteDialog demo={dialog.demo} path={'/admin/demos/' + dialog.demo.id} onClose={close}/>}
  </div>;
}

function LogsDialog({ demo, onClose }) {
  const { data, error } = useData('/admin/demos/' + demo.id + '/logs');
  return <Modal eyebrow={demo.host || demo.label} title="Status and recent errors" onClose={() => onClose(false)}>
    <ErrorNotice message={error}/>
    <dl className="facts" style={{ margin:'16px 0' }}><dt>Status</dt><dd>{demoState(demo).label}</dd><dt>Template</dt><dd>{demo.template_name} · <code>{short(demo.template_commit)}</code></dd>
      <dt>Created</dt><dd>{dateTime(demo.created_at)}</dd><dt>Ready</dt><dd>{dateTime(demo.ready_at)}</dd>
      {creationTime(demo) && <><dt>Creation time</dt><dd>{creationTime(demo).label}</dd></>}
      {data?.lastError && <><dt>Last problem</dt><dd style={{ color:'var(--bad)' }}>{data.lastError}</dd></>}</dl>
    {data && (data.unavailable ? <p className="muted">The engine has no logs for this demo right now.</p> :
      data.errors.length ? data.errors.map((line, i) => <div className="logline" key={i}>{line}</div>) : <p className="muted">No recent errors in the Odoo log.</p>)}
    <div className="modal-actions"><button className="btn" onClick={() => onClose(false)}>Close</button></div>
  </Modal>;
}

export function Templates() {
  const { data, error, reload } = useData('/admin/templates', 20000);
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState({ error:'', ok:'' });
  const tests = data?.tests || [];
  return <div className="page">
    <Head title="Demo templates" text={<>Map each demo template to a GitHub repository and pinned commit. Consultants see only the templates mapped here. Each new demo database is created from the pinned commit and initialized by the repository's <code>initial_database</code> module.</>}>
      <span style={{ display:'flex', gap:8 }}><button className="btn" onClick={() => setEditing({ id:'', name:'', source:null, revision:null, isNew:true })}>+ Add template</button></span></Head>
    <ErrorNotice message={error || message.error}/>{message.ok && <p className="success">{message.ok}</p>}
    <div className="card table-wrap"><table>
      <thead><tr><th>Template</th><th>GitHub repository</th><th>Branch · pinned commit</th><th>Odoo</th><th>Demos running</th><th>Status</th><th/></tr></thead>
      <tbody>{(data?.templates || []).map(item => <tr key={item.id}>
        <td><b>{item.name}</b><div className="muted">{item.id}</div></td>
        <td><code>{item.source?.repository || '—'}</code></td>
        <td className="nowrap"><code>{item.source?.ref || '—'}</code> · <code>{short(item.source?.revision)}</code></td>
        <td className="nowrap">{releaseName(data.releases, item.source?.odooRelease)}</td>
        <td>{item.running}</td>
        <td>{item.disabled ? <Pill>Disabled</Pill> : item.source?.revision ? <Pill tone="ok" dot>Ready</Pill> : <Pill tone="warn" dot>Not mapped</Pill>}</td>
        <td className="right"><button className={'btn sm' + (item.source ? '' : ' primary')} onClick={() => setEditing(item)}>{item.source ? 'Edit' : 'Map'}</button></td></tr>)}
      {data && !data.templates.length && <tr><td colSpan={7} className="muted">No templates yet. Add HR Demo, Construction Demo, Property Management Demo and Fund Management Demo.</td></tr>}</tbody></table></div>
    <div className="row2" style={{ marginTop:24 }}>
      {editing ? <TemplateEditor key={editing.id || 'new'} item={editing} releases={data?.releases || []}
        onDone={(ok, text) => { setEditing(null); setMessage({ error:'', ok:text || '' }); if (ok) reload(); }}
        onTested={text => { setMessage({ error:'', ok:text }); reload(); }}/> :
        <div className="card panel"><h3>Test demos</h3>
          {tests.length ? <table><tbody>{tests.map(demo => <tr key={demo.id}><td className="mono">{demo.host || demo.label}</td><td>{demo.template_id} · <code>{short(demo.template_commit)}</code></td>
            <td><Pill tone={demoState(demo).tone} dot>{demoState(demo).label}</Pill></td><td className="muted nowrap">removed {shortDate(demo.expires_at)}</td></tr>)}</tbody></table> :
            <p className="muted">Use Edit → Test this commit to try a commit before pinning it. Test demos are removed after a day.</p>}</div>}
      <div className="card panel"><h3>Demos environment</h3>
        <dl className="facts">
          <dt>Demo engine</dt><dd>Internal only <Pill tone={error ? 'bad' : 'ok'}>{error ? 'Unreachable' : 'Connected'}</Pill></dd>
          <dt>Demo addresses</dt><dd><code>&lt;name&gt;.{data?.demoDomain || 'demos.odootec.com'}</code></dd>
          <dt>Templates mapped</dt><dd>{(data?.templates || []).filter(item => item.source?.revision && !item.disabled).length}</dd>
          <dt>Outgoing mail</dt><dd>Disabled in every demo (neutralized)</dd>
        </dl>
        <p className="muted" style={{ margin:'14px 0 0' }}>Separate from portal.dev.odootec.com. Limits and expiry are on the <Link to="/admin/settings">Settings</Link> tab.</p></div>
    </div>
  </div>;
}

function TemplateEditor({ item, releases, onDone, onTested }) {
  const [id, setId] = useState(item.id);
  const [name, setName] = useState(item.name || '');
  const [repository, setRepository] = useState(item.source?.repository || '');
  const [ref, setRef] = useState(item.source?.ref || 'main');
  const [release, setRelease] = useState(item.source?.odooRelease || releases[0]?.id || '');
  const [commit, setCommit] = useState(item.source?.revision || '');
  const [disabled, setDisabled] = useState(Boolean(item.disabled));
  const [commits, setCommits] = useState({ list:[], error:'', loading:false });
  const [repos, setRepos] = useState({ list:[], accounts:[], error:'', loading:true });
  const [account, setAccount] = useState(item.source?.repository?.split('/')[0] || '');
  const [branches, setBranches] = useState({ list:[], error:'', loading:false });
  const [state, setState] = useState({ busy:false, error:'' });
  async function loadCommits(repo = repository, branch = ref) {
    if (!repo || !branch) return;
    setCommits({ list:[], error:'', loading:true });
    try {
      const result = await api('/admin/templates/commits?' + new URLSearchParams({ repository:repo, ref:branch, page:'1' }));
      setCommits({ list:result.commits, error:'', loading:false });
    } catch (failure) { setCommits({ list:[], error:failure.message, loading:false }); }
  }
  async function loadBranches(repo, preferred) {
    setBranches({ list:[], error:'', loading:true });
    try {
      const result = await api('/admin/templates/branches?' + new URLSearchParams({ repository:repo }));
      setBranches({ list:result.branches, error:'', loading:false });
      const branch = preferred && result.branches.includes(preferred) ? preferred : result.defaultBranch || result.branches[0] || '';
      setRef(branch);
      void loadCommits(repo, branch);
    } catch (failure) { setBranches({ list:[], error:failure.message, loading:false }); }
  }
  useEffect(() => {
    (async () => {
      try {
        const result = await api('/admin/templates/repositories');
        const accounts = [...new Set([...result.accounts.map(name => name.toLowerCase()), ...result.repositories.map(entry => entry.account.toLowerCase())])];
        setRepos({ list:result.repositories, accounts, error:'', loading:false });
        if (!account) setAccount(result.repositories[0]?.account.toLowerCase() || accounts[0] || '');
      } catch (failure) { setRepos({ list:[], accounts:[], error:failure.message, loading:false }); }
    })();
    if (item.source?.repository) void loadBranches(item.source.repository, item.source.ref);
  }, []);
  function pickRepository(repo) {
    setRepository(repo);
    setCommit('');
    setCommits({ list:[], error:'', loading:false });
    if (repo) void loadBranches(repo, repos.list.find(entry => entry.repository === repo)?.defaultBranch);
    else setBranches({ list:[], error:'', loading:false });
  }
  function pickBranch(branch) {
    setRef(branch);
    setCommit('');
    void loadCommits(repository, branch);
  }
  const accountRepos = repos.list.filter(entry => entry.account.toLowerCase() === account.toLowerCase());
  const source = { repository, ref, ...(commit && { commitSha:commit }), odooRelease:release };
  async function save(event) {
    event.preventDefault();
    setState({ busy:true, error:'' });
    try {
      await api('/admin/templates/' + encodeURIComponent(id), { method:'PATCH', body:{ name, disabled, source:repository ? source : null, revision:item.revision ?? null } });
      onDone(true, name + ' saved. New demos use commit ' + short(commit) + '.');
    } catch (failure) { setState({ busy:false, error:failure.message }); }
  }
  async function test() {
    setState({ busy:true, error:'' });
    try {
      const result = await api('/admin/templates/' + encodeURIComponent(id) + '/test', { method:'POST', body:{ name, source } });
      setState({ busy:false, error:'' });
      onTested('Test demo ' + result.demo.host + ' is being created from ' + short(commit) + '. It is removed after a day.');
    } catch (failure) { setState({ busy:false, error:failure.message }); }
  }
  const picked = commits.list.find(entry => entry.sha === commit);
  return <form className="card panel" onSubmit={save}><h3>{item.isNew ? 'Add template' : 'Edit · ' + item.name}</h3>
    <ErrorNotice message={state.error}/>
    <div className="row2">
      <Field label="Name" id="tname"><input className="input" id="tname" value={name} onChange={event => setName(event.target.value)} required/></Field>
      <Field label="Template id" id="tid" hint="For example hr, construction, property, fund."><input className="input mono" id="tid" value={id} readOnly={!item.isNew}
        onChange={event => setId(event.target.value.toLowerCase())} required pattern="[a-z][a-z0-9-]{1,30}"/></Field>
    </div>
    <div className="row2">
      <Field label="GitHub account" id="acct" hint={repos.error || (repos.loading ? 'Loading accounts…' : 'Accounts and organizations where the OdooTec Demos app is installed.')} hintTone={repos.error ? 'bad' : ''}>
        <select className="input" id="acct" value={account} onChange={event => { setAccount(event.target.value); pickRepository(''); }}>
          {!repos.accounts.includes(account.toLowerCase()) && account && <option value={account}>{account}</option>}
          {repos.accounts.map(name => { const sample = repos.list.find(entry => entry.account.toLowerCase() === name);
            return <option key={name} value={name}>{sample?.account || name}{sample?.accountType === 'Organization' ? ' (organization)' : ''}{sample ? '' : ' (app not installed)'}</option>; })}
        </select></Field>
      <Field label="GitHub repository" id="repo">
        <select className="input mono" id="repo" value={repository} onChange={event => pickRepository(event.target.value)}>
          <option value="">{repos.loading ? 'Loading…' : accountRepos.length ? 'Choose a repository' : 'No repositories the app can read'}</option>
          {repository && !accountRepos.some(entry => entry.repository === repository) && <option value={repository}>{repository} (current)</option>}
          {accountRepos.map(entry => <option key={entry.repository} value={entry.repository}>{entry.repository}{entry.private ? '' : ' (public)'}</option>)}
        </select></Field>
    </div>
    <div className="row2">
      <Field label="Branch" id="ref" hint={branches.error || (branches.loading ? 'Loading branches…' : '')} hintTone={branches.error ? 'bad' : ''}>
        <select className="input mono" id="ref" value={ref} disabled={!repository} onChange={event => pickBranch(event.target.value)}>
          {ref && !branches.list.includes(ref) && <option value={ref}>{ref}</option>}
          {branches.list.map(name => <option key={name} value={name}>{name}</option>)}
        </select></Field>
      <Field label="Odoo version" id="rel"><select className="input" id="rel" value={release} onChange={event => setRelease(event.target.value)}>
        {releases.map(entry => <option key={entry.id} value={entry.id}>{entry.version} {String(entry.edition).toLowerCase() === 'enterprise' ? 'Enterprise' : 'Community'}</option>)}</select></Field>
    </div>
    <Field label="Pinned commit" id="commit" hint={commits.error || 'New demos use this commit. Running demos keep the commit they were created from.'} hintTone={commits.error ? 'bad' : ''}>
      <select className="input mono" id="commit" value={commit} onChange={event => setCommit(event.target.value)}>
        <option value="">Latest commit of the branch</option>
        {commit && !picked && <option value={commit}>{short(commit)} (current pin)</option>}
        {commits.list.map(entry => <option key={entry.sha} value={entry.sha}>{short(entry.sha)} · "{entry.message}" · {relative(entry.date)}</option>)}
      </select></Field>
    <p><label><input type="checkbox" checked={disabled} onChange={event => setDisabled(event.target.checked)}/> Disabled (consultants cannot pick it)</label></p>
    <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
      <button className="btn primary" disabled={state.busy || !id || !name}>{repository ? 'Pin and save mapping' : 'Save'}</button>
      <button type="button" className="btn" disabled={state.busy || item.isNew || !repository || !release} onClick={test}>Test this commit</button>
      <button type="button" className="btn ghost" onClick={() => onDone(false)}>Cancel</button></div>
  </form>;
}

const settingFields = {
  default_limit:['Demos per consultant (default)', 'demos at a time', 'You can override this for one consultant on the Consultants page.'],
  running_cap:['Total running demos (cluster cap)', 'demos', 'Protects the cluster. New demos wait when the cap is reached.'],
  lifetime_days:['Demo lifetime', 'days', 'Applies to new demos. Existing demos keep their expiry date.'],
  extension_days:['Consultant extension', 'days at most', 'How many days a consultant may add.'],
  extensions_allowed:['Extensions per demo', 'times', 'The default is once.'],
  warning_days:['Expiry warning email', 'days before', ''],
  delete_after_days:['After expiry', 'days, then delete', 'A demo stops at expiry and is deleted after this many days. A stopped demo can still be extended by the administrator before deletion.']
};

export function Settings() {
  const { data, error, reload } = useData('/admin/settings');
  const [form, setForm] = useState(null);
  const [state, setState] = useState({ error:'', ok:'' });
  const [busy, guard] = useBusy();
  useEffect(() => { if (data) setForm(data.settings); }, [data]);
  const save = guard(async () => {
    try {
      const body = { ...form, ...Object.fromEntries(Object.keys(settingFields).map(key => [key, Number(form[key])])) };
      const result = await api('/admin/settings', { method:'PUT', body });
      setForm(result.settings); setState({ error:'', ok:'Settings saved. They apply to new demos.' });
    } catch (failure) { setState({ error:failure.message, ok:'' }); if (failure.status === 409) reload(); }
  });
  if (!form) return <div className="page"><ErrorNotice message={error} onRetry={reload}/>{!error && <Loading/>}</div>;
  const input = key => <Field key={key} label={settingFields[key][0]} id={key} hint={settingFields[key][2]}>
    <div className="suffixed"><input className="input" id={key} type="number" value={form[key]} onChange={event => setForm({ ...form, [key]:event.target.value })}/>
      <span className="suffix">{settingFields[key][1]}</span></div></Field>;
  return <div className="page"><form onSubmit={save}>
    <Head title="Demo settings"><button type="submit" className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button></Head>
    <ErrorNotice message={state.error}/>{state.ok && <p className="success">{state.ok}</p>}
    <div className="row2">
      <div className="card panel"><h3>Limits</h3>
        {input('default_limit')}{input('running_cap')}
        <Field label="Who can request an account" id="domain" hint="Only this email domain can request a consultant account.">
          <div className="suffixed"><span className="suffix" style={{ paddingLeft:12, paddingRight:0 }}>Emails ending in @</span>
            <input className="input" id="domain" value={form.allowed_domain} onChange={event => setForm({ ...form, allowed_domain:event.target.value })}/></div></Field>
      </div>
      <div className="card panel"><h3>Lifetime</h3>
        {input('lifetime_days')}{input('extension_days')}{input('extensions_allowed')}{input('warning_days')}{input('delete_after_days')}
      </div>
    </div>
  </form><Administrators/></div>;
}

function Administrators() {
  const { data, error, reload } = useData('/admin/administrators');
  const [invite, setInvite] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, guard] = useBusy();
  const revoke = guard(async id => {
    try { await api('/admin/invitations/' + id, { method:'DELETE' }); setMessage(''); reload(); } catch (failure) { setMessage(failure.message); }
  });
  return <div className="card" style={{ marginTop:24 }}>
    <div className="panel" style={{ display:'flex', justifyContent:'space-between', alignItems:'center', paddingBottom:8 }}><h3 style={{ margin:0 }}>Administrators</h3>
      <button type="button" className="btn sm" onClick={() => setInvite(true)}>Invite administrator</button></div>
    <ErrorNotice message={error || message}/>
    <div className="table-wrap"><table><tbody>
      {(data?.administrators || []).map(person => <tr key={person.id}><td><b>{person.full_name}</b> {person.self && <Pill tone="info">You</Pill>}<div className="muted">{person.email}</div></td>
        <td>{person.mfa_enrolled ? <Pill tone="ok">Authenticator on</Pill> : <Pill tone="warn">Setup pending</Pill>}</td><td className="muted">Last sign-in {relative(person.last_sign_in_at)}</td></tr>)}
      {(data?.invitations || []).map(item => <tr key={item.id}><td>{item.email}<div className="muted">Invited by {item.invited_by}</div></td>
        <td><Pill tone={item.expired ? 'grey' : 'warn'}>{item.expired ? 'Expired' : 'Invited'}</Pill></td>
        <td className="right"><button type="button" className="btn sm" disabled={busy} onClick={() => revoke(item.id)}>Revoke</button></td></tr>)}
    </tbody></table></div>
    {invite && <InviteDialog onClose={changed => { setInvite(false); if (changed) reload(); }}/>}
  </div>;
}

function InviteDialog({ onClose, role = 'admin' }) {
  const [error, setError] = useState('');
  const admin = role === 'admin';
  const [busy, guard] = useBusy();
  const submit = guard(async event => {
    const form = new FormData(event.currentTarget);
    try { await api('/admin/invitations', { method:'POST', body:{ role, email:form.get('email'), fullName:form.get('fullName'), ...(admin && { code:form.get('code') }) } }); onClose(true); }
    catch (failure) { setError(failure.message); }
  });
  return <Modal narrow title={admin ? 'Invite an administrator' : 'Invite a consultant'} onClose={() => onClose(false)}>
    <form onSubmit={submit}>
      <p className="muted">{admin ? 'Administrators have full access and always sign in with Google Authenticator.' :
        'Any email address works. The link is valid for 72 hours; the consultant is approved as soon as they accept and gets the default demo limit.'}</p>
      {/* The invitation is sent to this address, so it is required; what was typed stays in the form (QA report D-11). */}
      <Field label="Email" id="iemail" hint="Required: the invitation link is sent to this address."><input className="input" id="iemail" name="email" type="email" required/></Field>
      <Field label="Name (optional)" id="iname"><input className="input" id="iname" name="fullName"/></Field>
      {admin && <Field label="Your current 6-digit code" id="icode"><input className="input otp" id="icode" name="code" inputMode="numeric" required/></Field>}
      <ErrorNotice message={error}/>
      <div className="modal-actions"><button type="button" className="btn ghost" onClick={() => onClose(false)}>Cancel</button><button type="submit" className="btn primary" disabled={busy}>{busy ? 'Sending…' : 'Send invitation'}</button></div>
    </form>
  </Modal>;
}

const actionNames = {
  'account.requested':'Account requested', 'account.approved':'Account approved', 'account.declined':'Account declined', 'account.disabled':'Consultant disabled',
  'account.enabled':'Consultant enabled', 'account.limit-changed':'Demo limit changed', 'account.mfa-reset':'Authenticator reset',
  'demo.created':'Demo created', 'demo.ready':'Demo ready', 'demo.failed':'Demo failed', 'demo.extended':'Demo extended', 'demo.warned':'Expiry warning sent',
  'demo.stopped':'Demo stopped', 'demo.resumed':'Demo restarted', 'demo.deleted':'Demo deleted', 'demo.removed':'Demo removed', 'demo.expired':'Demo expired',
  'demo.grace-ended':'Grace period ended', 'demo.access':'Odoo login viewed', 'demo.password-reset':'Odoo password reset',
  'template.saved':'Template saved', 'template.test':'Template test started', 'settings.changed':'Settings changed',
  'admin.created':'Administrator created', 'admin.invited':'Administrator invited', 'admin.joined':'Administrator joined', 'admin.invitation-revoked':'Invitation revoked',
  'consultant.invited':'Consultant invited', 'consultant.joined':'Consultant joined'
};
const actionLabel = action => actionNames[action] || action;

export function Activity() {
  const [before, setBefore] = useState(null);
  const { data, error, reload } = useData('/admin/activity' + (before ? '?before=' + encodeURIComponent(before) : ''));
  return <div className="page">
    <Head title="Activity" text="Who created, extended or deleted what, approvals, template and settings changes. System steps have no person."/>
    <ErrorNotice message={error} onRetry={reload}/>
    {!data && !error && <Loading/>}
    <div className="card table-wrap"><table>
      <thead><tr><th>When</th><th>Who</th><th>What</th><th>Subject</th><th>Details</th></tr></thead>
      <tbody>{(data?.events || []).map(item => <tr key={item.id}><td className="nowrap">{dateTime(item.at)}</td><td>{item.actor_email || <span className="muted">system</span>}</td>
        <td>{actionLabel(item.action)}</td><td className="mono">{item.subject || item.demo_label || ''}</td>
        <td className="muted" style={{ fontSize:12 }}>{Object.entries(item.detail || {}).filter(([, value]) => typeof value !== 'object' || value === null)
          .map(([key, value]) => key + ': ' + value).join(' · ').slice(0, 160)}</td></tr>)}</tbody></table></div>
    <div style={{ display:'flex', gap:8, marginTop:16 }}>
      {before && <button className="btn" onClick={() => setBefore(null)}>Newest</button>}
      {data?.more && <button className="btn" onClick={() => setBefore(data.events.at(-1).at)}>Older</button>}</div>
  </div>;
}
