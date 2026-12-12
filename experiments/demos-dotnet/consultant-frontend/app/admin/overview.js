'use client'

import { useRef, useState } from 'react'

const statusLabels = {
  ready: 'Ready', suspended: 'Suspended', suspending: 'Suspending', resuming: 'Resuming',
  removing: 'Cleaning up', deleted: 'Expired', queued: 'Queued', provisioning: 'Provisioning',
  failed: 'Failed', unavailable: 'Unavailable'
}
const filters = [['all', 'All pools'], ['pool', 'Expiry pool'], ['fixed', 'Fixed demos']]
const dateLabel = new Intl.DateTimeFormat('en', {
  month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC'
})

function Deadline({ value }) {
  if (!value) return <span className="admin-muted">—</span>
  return <time dateTime={value}>{dateLabel.format(new Date(value))} UTC</time>
}

function Status({ value }) {
  return <span className={'demo-status '+value}><i aria-hidden="true" />{statusLabels[value] ?? value}</span>
}

function Actions({ demo, busy, onAction, onOperate, onInspect, onDelete, odooLoginEnabled }) {
  if (!demo.inExpiryPool) return <span className="admin-muted">—</span>
  const canExtend = demo.status === 'ready' && demo.expiresAt
  const canRemove = ['ready', 'suspended'].includes(demo.status) && demo.expiresAt
  return <div className="inventory-actions">
    {(demo.restartUntil || canExtend) && <form className="restart-demo" onSubmit={event => {
      event.preventDefault()
      onAction(demo, Number(new FormData(event.currentTarget).get('days')), Boolean(demo.restartUntil))
    }}>
      <label>Days<input name="days" type="number" min="1" max="30" defaultValue="1" required /></label>
      <button disabled={busy} type="submit">{demo.restartUntil ? 'Extend and restart' : 'Extend'}</button>
    </form>}
    {demo.lifecycleAction && <button className="admin-secondary" disabled={busy} onClick={() => onAction(demo)}>
      {demo.status === 'failed' ? 'Retry '+demo.lifecycleAction : demo.lifecycleAction === 'suspend' ? 'Suspend' : 'Resume'}
    </button>}
    {demo.status === 'failed' && !demo.expiresAt && <button className="admin-secondary" disabled={busy}
      onClick={() => onOperate(demo, 'retry')}>Retry</button>}
    {odooLoginEnabled && canExtend && <button className="admin-secondary" disabled={busy}
      onClick={() => onOperate(demo, 'login')}>Login to Odoo</button>}
    <button className="admin-secondary" onClick={() => onInspect(demo)}>Diagnostics</button>
    {canRemove && <button className="admin-secondary admin-danger" disabled={busy} onClick={() => onDelete(demo)}>Delete</button>}
  </div>
}

const deadline = demo => demo.restartUntil ?? demo.expiresAt
const timeValue = value => value ? Date.parse(value) : null
const byDeadline = (left, right) => (timeValue(deadline(left)) ?? Infinity) - (timeValue(deadline(right)) ?? Infinity)
const byCreated = (left, right) => (timeValue(right.info?.createdAt) ?? 0) - (timeValue(left.info?.createdAt) ?? 0)
const pageSize = 25

function DemoLabel({ demo, metadata = false }) {
  const [template, revision] = demo.info?.template?.replace(/^demo:/, '').split('@') ?? []
  const duration = demo.info?.createdAt && demo.info?.readyAt
    ? Math.max(0, Math.round((Date.parse(demo.info.readyAt) - Date.parse(demo.info.createdAt)) / 1000))
    : null
  return <>
    <strong>{demo.info?.label ?? demo.address ?? demo.id}</strong>
    {demo.address && demo.address !== demo.info?.label && <div className="admin-muted">{demo.address}</div>}
    {metadata && <>
      <div className="id">{demo.id}</div>
      {template && <div className="admin-muted">{template}{revision && ' · '+revision.slice(0, 7)}</div>}
      {duration !== null && <div className="admin-muted">Provisioned in {Math.floor(duration / 60)} min {duration % 60} sec</div>}
    </>}
  </>
}

const failureText = {
  'engine-rejected-order': 'The demo engine rejected the order.',
  'invalid-engine-response': 'The demo engine returned an invalid reply.',
  'engine-order-missing': 'The demo engine could not find the order.',
  'engine-status-failed': 'The demo engine reported a failure.'
}

export function DemoInventory({ demos, busy, onAction, onOperate, odooLoginEnabled }) {
  const dialog = useRef(null)
  const detailsRequest = useRef(null)
  const [modal, setModal] = useState(null)
  const [details, setDetails] = useState(null)

  async function inspect(demo) {
    detailsRequest.current?.abort()
    const controller = new AbortController()
    detailsRequest.current = controller
    setDetails(null)
    setModal({ action: 'inspect', demo })
    dialog.current.showModal()
    try {
      const response = await fetch('/api/admin/demos/' + demo.id + '/diagnostics', { signal: controller.signal })
      const result = response.ok ? await response.json() : { unavailable: true }
      if (!controller.signal.aborted) setDetails(result)
    } catch {
      if (!controller.signal.aborted) setDetails({ unavailable: true })
    }
  }

  function confirmDelete(demo) {
    setModal({ action: 'delete', demo })
    dialog.current.showModal()
  }
  const [filter, setFilter] = useState('all')
  const [state, setState] = useState('current')
  const [owner, setOwner] = useState('')
  const [sort, setSort] = useState('newest')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const terms = query.trim().toLowerCase()
  const owners = [...new Set(demos.map(demo => demo.consultant))].sort()
  const rows = demos.filter(demo => (filter === 'all' || (filter === 'pool') === Boolean(demo.inExpiryPool)) &&
    (state === 'all' || (state === 'current' ? demo.status !== 'deleted' : demo.status === state)) &&
    (!owner || demo.consultant === owner) &&
    (!terms || [demo.consultant, demo.id, demo.address, demo.info?.label, demo.info?.template]
      .some(value => value?.toLowerCase().includes(terms)))).sort(sort === 'deadline' ? byDeadline : byCreated)
  const lastPage = Math.max(0, Math.ceil(rows.length / pageSize) - 1)
  const currentPage = Math.min(page, lastPage)
  const shown = rows.slice(currentPage * pageSize, (currentPage + 1) * pageSize)

  function change(setter, value) {
    setter(value)
    setPage(0)
  }

  return <>
    <div className="admin-page-title"><h1>All demos</h1></div>
    <section className="admin-inventory" aria-label="Demo inventory">
      <div className="inventory-title">
        <input type="search" aria-label="Search demos" placeholder="Search demo, consultant or template"
          value={query} onChange={event => change(setQuery, event.target.value)} />
        <span className="admin-muted" role="status">{rows.length} {rows.length === 1 ? 'demo' : 'demos'}</span>
      </div>
      <div className="inventory-filters" aria-label="Demo filters">
        {filters.map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value}
          onClick={() => change(setFilter, value)}>{label}</button>)}
        <select aria-label="Demo status" value={state} onChange={event => change(setState, event.target.value)}>
          <option value="current">Current</option><option value="all">All statuses</option><option value="ready">Ready</option>
          <option value="suspended">Suspended</option><option value="failed">Failed</option><option value="deleted">Expired</option>
        </select>
        <select aria-label="Consultant" value={owner} onChange={event => change(setOwner, event.target.value)}>
          <option value="">All consultants</option>{owners.map(email => <option key={email}>{email}</option>)}
        </select>
        <select aria-label="Sort demos" value={sort} onChange={event => change(setSort, event.target.value)}>
          <option value="newest">Newest first</option><option value="deadline">Next deadline</option>
        </select>
      </div>
      {shown.length ? <div className="admin-table"><table>
        <thead><tr>
          <th scope="col">Demo</th><th scope="col">Consultant</th><th scope="col">Pool</th>
          <th scope="col">Status</th><th scope="col">Deadline</th><th scope="col">Actions</th>
        </tr></thead>
        <tbody>{shown.map(demo => <tr key={demo.id}>
          <td><DemoLabel demo={demo} metadata /></td>
          <td>{demo.consultant}</td>
          <td><span className="pool-label">{demo.inExpiryPool ? 'Expiry' : 'Fixed'}</span></td>
          <td><Status value={demo.status} /></td>
          <td><Deadline value={deadline(demo)} />
            {demo.restartUntil && <div className="admin-muted">Cleanup begins</div>}</td>
          <td><Actions demo={demo} busy={busy} onAction={onAction} onOperate={onOperate}
            onInspect={inspect} onDelete={confirmDelete} odooLoginEnabled={odooLoginEnabled} /></td>
        </tr>)}</tbody>
      </table></div> : <p className="inventory-empty">{demos.length ? 'No demos match this view.' : 'No demos have been requested.'}</p>}
      {lastPage > 0 && <div className="admin-pagination">
        <button className="admin-secondary" disabled={!currentPage} onClick={() => setPage(currentPage - 1)}>Previous</button>
        <span>Page {currentPage + 1} of {lastPage + 1}</span>
        <button className="admin-secondary" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>Next</button>
      </div>}
    </section>
    <dialog className="admin-dialog" ref={dialog} aria-labelledby="demo-dialog-title"
      onClose={() => { detailsRequest.current?.abort(); setModal(null) }}>
      {modal && <>
        <h2 id="demo-dialog-title">{modal.action === 'delete' ? 'Delete demo?' : 'Demo diagnostics'}</h2>
        <p>{modal.demo.address ?? modal.demo.id}</p>
        {modal.action === 'delete' ? <>
          <p>This permanently removes the demo’s database and filestore. The slot can then be reused.</p>
          <div className="admin-pagination">
            <button className="admin-secondary" autoFocus onClick={() => dialog.current.close()}>Cancel</button>
            <button className="admin-danger" disabled={busy} onClick={() => {
              dialog.current.close()
              onOperate(modal.demo, 'delete')
            }}>Delete demo permanently</button>
          </div>
        </> : <>
          {!details ? <p role="status">Loading diagnostics…</p> : details.unavailable ? <p role="alert">Diagnostics are unavailable.</p> :
            <dl>
              <dt>Provisioning</dt><dd>{statusLabels[details.provisioningStatus] ?? details.provisioningStatus} · {details.provisioningAttempts} attempts</dd>
              {details.provisioningError && <><dt>Last error</dt><dd>{failureText[details.provisioningError] ?? 'The last attempt failed.'}</dd></>}
              {details.nextProvisioningAttempt && <><dt>Next attempt</dt><dd><Deadline value={details.nextProvisioningAttempt} /></dd></>}
              {details.lifecycleStatus && <><dt>Lifecycle</dt><dd>{details.lifecycleAction} · {details.lifecycleStatus} · {details.lifecycleAttempts} attempts</dd></>}
              {details.expiryPhase && <><dt>Expiry</dt><dd>{details.expiryPhase} · {details.expiryAttempts} attempts</dd></>}
              {details.cleanupAfter && <><dt>Cleanup deadline</dt><dd><Deadline value={details.cleanupAfter} /></dd></>}
            </dl>}
          <div className="admin-pagination"><button className="admin-secondary" onClick={() => dialog.current.close()}>Close</button></div>
        </>}
      </>}
    </dialog>
  </>
}

function EventTable({ events, compact }) {
  if (!events?.length) return <p className="inventory-empty">No activity recorded yet.</p>
  return <div className="admin-table"><table>
    <thead><tr><th scope="col">When</th>{!compact && <th scope="col">Who</th>}
      <th scope="col">What</th><th scope="col">Subject</th>{!compact && <th scope="col">Details</th>}</tr></thead>
    <tbody>{events.map(event => <tr key={event.id}><td><Deadline value={event.at} /></td>
      {!compact && <td>{event.actor ?? 'System'}</td>}<td>{event.action}</td>
      <td className="id">{event.subject}</td>{!compact && <td>{event.details ?? '—'}</td>}</tr>)}</tbody>
  </table></div>
}

export function Activity({ events, before }) {
  return <>
    <div className="admin-page-title"><h1>Activity</h1></div>
    <section className="admin-inventory" aria-label="Administrator activity">
      <EventTable events={events} />
      <div className="admin-pagination">
        <a href="/admin/activity">Latest activity</a>
        {before && <a href={'/admin/activity?before='+before}>Older activity →</a>}
      </div>
    </section>
  </>
}

export function DemoOverview({ overview }) {
  const { demos, counts, recent, poolCapacity } = overview
  const ready = demos.filter(demo => demo.status === 'ready').length
  const occupied = demos.filter(demo => demo.inExpiryPool && demo.status !== 'deleted').length
  const expiring = demos.filter(demo => demo.inExpiryPool && demo.status === 'ready' &&
    timeValue(demo.expiresAt) !== null && timeValue(demo.expiresAt) <= Date.now() + 86400000).length
  const suspended = demos.filter(demo => demo.restartUntil).length
  const failed = demos.filter(demo => demo.status === 'failed').length
  const metrics = [
    ['Running demos', ready, 'ready', poolCapacity ? occupied+' of '+poolCapacity+' expiry slots allocated' : null],
    ['Expiring in 24 hours', expiring, 'grace', suspended ? suspended+' awaiting restart or cleanup' : null],
    ['Active consultants', counts?.active ?? '—', 'total', counts?.pending ? counts.pending+' applications waiting' : null],
    ['Demo engine', counts?.engine ?? 'Unknown', 'expired', failed ? failed+' failed demos' : 'No failed demos']
  ]
  const upcoming = demos.filter(demo => deadline(demo) && demo.status !== 'deleted').sort(byDeadline).slice(0, 6)
  return <>
    <div className="admin-page-title"><h1>Demo overview</h1><a href="/admin/demos">Manage demos →</a></div>
    <dl className="admin-metrics" aria-label="Demo counts">
      {metrics.map(([label, value, tone, detail]) => <div className={'admin-metric '+tone} key={label}>
        <dt>{label}</dt><dd>{value}</dd>{detail && <div className="admin-muted">{detail}</div>}
      </div>)}
    </dl>
    <div className="admin-overview-grid">
      <section className="admin-inventory" aria-labelledby="next-expiries">
        <div className="inventory-title"><h2 id="next-expiries">Next expiries</h2></div>
        {upcoming.length ? <div className="admin-table"><table>
          <thead><tr><th scope="col">Demo</th><th scope="col">Status</th><th scope="col">Deadline</th></tr></thead>
          <tbody>{upcoming.map(demo => <tr key={demo.id}><td><DemoLabel demo={demo} /></td>
            <td><Status value={demo.status} /></td><td><Deadline value={deadline(demo)} /></td></tr>)}</tbody>
        </table></div> : <p className="inventory-empty">No demos have a scheduled expiry.</p>}
      </section>
      <section className="admin-inventory" aria-labelledby="recent-activity">
        <div className="inventory-title"><h2 id="recent-activity">Recent activity</h2><a href="/admin/activity">All activity →</a></div>
        <EventTable events={recent} compact />
      </section>
    </div>
  </>
}
