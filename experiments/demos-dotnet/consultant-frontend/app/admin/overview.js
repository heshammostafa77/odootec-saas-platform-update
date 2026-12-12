'use client'

import { useState } from 'react'

const statusLabels = {
  ready: 'Ready', suspended: 'Suspended', suspending: 'Suspending', resuming: 'Resuming',
  removing: 'Cleaning up', deleted: 'Expired', queued: 'Queued', provisioning: 'Provisioning',
  failed: 'Failed', unavailable: 'Unavailable'
}
const filters = [['all', 'All demos'], ['pool', 'Expiry pool'], ['fixed', 'Fixed demos']]
const dateLabel = new Intl.DateTimeFormat('en', {
  month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC'
})

function Deadline({ value }) {
  if (!value) return <span className="admin-muted">—</span>
  return <time dateTime={value}>{dateLabel.format(new Date(value))} UTC</time>
}

function Actions({ demo, busy, onAction }) {
  if (demo.restartUntil) {
    return <form className="restart-demo" onSubmit={event => {
      event.preventDefault()
      onAction(demo, Number(new FormData(event.currentTarget).get('days')))
    }}>
      <label>Days<input name="days" type="number" min="1" max="30" defaultValue="1" required /></label>
      <button disabled={busy} type="submit">Extend and restart</button>
    </form>
  }
  if (demo.lifecycleAction) return <button className="admin-secondary" disabled={busy} onClick={() => onAction(demo)}>
    {demo.lifecycleAction === 'suspend' ? 'Suspend' : 'Resume'}
  </button>
  return <span className="admin-muted">—</span>
}

export function DemoOverview({ demos, busy, onAction }) {
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const terms = query.trim().toLowerCase()
  const rows = demos.filter(demo => (filter === 'all' || (filter === 'pool') === Boolean(demo.inExpiryPool)) &&
    (!terms || demo.consultant.toLowerCase().includes(terms) || demo.id.toLowerCase().includes(terms)))
  const metrics = [
    ['Total demos', demos.length, 'total'],
    ['Ready', demos.filter(demo => demo.status === 'ready').length, 'ready'],
    ['Awaiting restart', demos.filter(demo => Boolean(demo.restartUntil)).length, 'grace'],
    ['Expired', demos.filter(demo => demo.status === 'deleted').length, 'expired']
  ]

  return <>
    <div className="admin-page-title">
      <h1>Demo overview</h1>
      <p>Monitor Odoo demos and manage their lifecycle.</p>
    </div>
    <dl className="admin-metrics" aria-label="Demo counts">
      {metrics.map(([label, value, tone]) => <div className={'admin-metric '+tone} key={tone}>
        <dt>{label}</dt><dd>{value}</dd>
      </div>)}
    </dl>
    <section className="admin-inventory" aria-labelledby="inventory-title">
      <div className="inventory-title">
        <h2 id="inventory-title">Odoo demos</h2>
        <input type="search" aria-label="Search demos" placeholder="Search consultant or order ID"
          value={query} onChange={event => setQuery(event.target.value)} />
      </div>
      <div className="inventory-filters" aria-label="Demo pool filters">
        {filters.map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value}
          onClick={() => setFilter(value)}>{label}</button>)}
      </div>
      {rows.length ? <div className="admin-table"><table>
        <thead><tr>
          <th scope="col">Consultant / order</th><th scope="col">Pool</th><th scope="col">Status</th>
          <th scope="col">Deadline</th><th scope="col">Actions</th>
        </tr></thead>
        <tbody>{rows.map(demo => <tr key={demo.id}>
          <td><strong>{demo.consultant}</strong><div className="id">{demo.id}</div></td>
          <td><span className="pool-label">{demo.inExpiryPool ? 'Expiry' : 'Fixed'}</span></td>
          <td><span className={'demo-status '+demo.status}><i aria-hidden="true" />{statusLabels[demo.status] ?? demo.status}</span></td>
          <td><Deadline value={demo.restartUntil ?? demo.expiresAt} />
            {demo.restartUntil && <div className="admin-muted">Cleanup begins</div>}</td>
          <td><Actions demo={demo} busy={busy} onAction={onAction} /></td>
        </tr>)}</tbody>
      </table></div> : <p className="inventory-empty">{demos.length ? 'No demos match this view.' : 'No demos have been requested.'}</p>}
    </section>
  </>
}
