'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Activity, DemoInventory, DemoOverview } from './overview'

function Brand() {
  return <strong className="brand">ERP<span>Unity</span></strong>
}

export default function Administrator({ overview, section = 'overview' }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const transitioning = overview?.demos?.some(demo =>
    ['queued', 'provisioning', 'suspending', 'resuming', 'removing'].includes(demo.status))

  useEffect(() => {
    if (!transitioning) return
    const timer = setInterval(() => router.refresh(), 3000)
    return () => clearInterval(timer)
  }, [transitioning, router])

  async function changeLifecycle(demo, days, restart) {
    setBusy(true)
    setError('')
    try {
      const extension = days !== undefined
      const path = !extension ? 'lifecycle' : restart ? 'extend' : 'extend-running'
      const requestId = crypto.randomUUID()
      const response = await fetch('/api/admin/demos/' + demo.id + '/' + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(extension ? { requestId, days } : { requestId, action: demo.lifecycleAction })
      })
      if (response.status === 401) return location.replace('/admin')
      if (response.ok) return location.reload()
      setError(response.status === 409 ? 'This action is no longer available. Refresh to see the current status.' :
        'Could not change the demo state. Try again.')
    } catch {
      setError('Connection lost. Please try again.')
    }
    setBusy(false)
  }

  async function operateDemo(demo, action) {
    const login = action === 'login'
    const popup = login ? window.open('about:blank', '_blank') : null
    if (popup) popup.opener = null
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/admin/demos/' + demo.id + '/' + action, {
        method: 'POST',
        headers: action === 'delete' ? { 'content-type': 'application/json' } : undefined,
        body: action === 'delete' ? JSON.stringify({ confirmation: demo.id }) : undefined
      })
      if (response.status === 401) {
        popup?.close()
        return location.replace('/admin')
      }
      if (!response.ok) throw new Error(response.status === 409 ?
        'This action is no longer available. Refresh to see the current state.' : 'Could not complete the demo action.')
      if (login) {
        const { location: next } = await response.json()
        const expected = 'https://' + demo.address + '/_erp-admin/launch'
        if (next !== expected) throw new Error('The Odoo login could not be verified.')
        if (popup) popup.location.replace(next)
        else location.assign(next)
      } else {
        router.refresh()
      }
    } catch (error) {
      popup?.close()
      setError(error.message)
    }
    setBusy(false)
  }

  async function submit(action, form) {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/admin/' + action, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: form && JSON.stringify(Object.fromEntries(new FormData(form)))
      })
      if (response.ok || (action === 'sign-out' && response.status === 401)) return location.replace('/admin')
      setError(response.status === 429 ? 'Too many attempts. Try again in a minute.' :
        response.status === 401 ? 'Check your email, password and authenticator code.' : 'Could not complete your request.')
    } catch {
      setError('Connection lost. Please try again.')
    }
    setBusy(false)
  }

  async function review(id, decision) {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/admin/consultants/' + id + '/decision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision })
      })
      if (response.ok || response.status === 401) return location.reload()
      setError(response.status === 409 ? 'This application has already been reviewed.' : 'Could not save the decision.')
    } catch {
      setError('Connection lost. Please try again.')
    }
    setBusy(false)
  }

  if (!overview) return <main className="auth">
    <div className="hero"><Brand /><h2>Manage Odoo demos</h2><a href="/">Consultant sign-in</a></div>
    <div className="form">
      <form method="post" onSubmit={event => {
        event.preventDefault()
        submit('sign-in', event.currentTarget)
      }}>
        <h1>Administrator sign-in</h1>
        <label>Email<input type="email" name="email" maxLength={254} required autoComplete="username" /></label>
        <label>Password<input type="password" name="password" maxLength={256} required autoComplete="current-password" /></label>
        <label>Authenticator code<input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required autoComplete="one-time-code" /></label>
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  </main>

  return <div className="admin-shell" data-theme="slate">
    <aside className="admin-sidebar">
      <div className="admin-brand"><span className="brand-mark" aria-hidden="true">E</span><Brand /></div>
      <nav aria-label="Administration">
        <a href="/admin" aria-current={section === 'overview' ? 'page' : undefined}>Demo overview</a>
        <a href="/admin/demos" aria-current={section === 'demos' ? 'page' : undefined}>All demos</a>
        {(overview.registrationEnabled || section === 'consultants') &&
          <a href="/admin/consultants" aria-current={section === 'consultants' ? 'page' : undefined}>Consultants</a>}
        <a href="/admin/activity" aria-current={section === 'activity' ? 'page' : undefined}>Activity</a>
      </nav>
      <a className="admin-portal-link" href="/">Consultant portal ↗</a>
    </aside>
    <div className="admin-workspace">
      <header className="admin-bar">
        <span className="admin-location">ERPUnity Demos / Administration</span>
        <div className="admin-account">
          <span className="avatar" aria-hidden="true">{overview.email[0]?.toUpperCase()}</span>
          <span className="email">{overview.email}</span>
          <button className="admin-secondary" disabled={busy} onClick={() => submit('sign-out')}>Sign out</button>
        </div>
      </header>
      <main className="admin-content">
        {error && <p role="alert">{error}</p>}
        {section === 'consultants' ? <>
          <h1>Consultants</h1>
          <section className="card admin-panel" aria-label="Consultant applications">
            {overview.consultants.length ? <div className="admin-table"><table>
              <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Status</th><th scope="col">Decision</th></tr></thead>
              <tbody>{overview.consultants.map(person => <tr key={person.id}>
                <td>{person.fullName}</td><td>{person.email}</td><td className="admin-status">{person.status}</td>
                <td>{person.status === 'pending' && <div className="review-actions">
                  <button disabled={busy} onClick={() => review(person.id, 'approve')}>Approve</button>
                  <button disabled={busy} onClick={() => review(person.id, 'decline')}>Decline</button>
                </div>}</td>
              </tr>)}</tbody>
            </table></div> : <p>No verified applications yet.</p>}
          </section>
        </> : section === 'demos' ? <DemoInventory demos={overview.demos} busy={busy} onAction={changeLifecycle}
            onOperate={operateDemo} odooLoginEnabled={overview.odooLoginEnabled} />
          : section === 'activity' ? <Activity events={overview.events} before={overview.before} />
          : <DemoOverview overview={overview} />}
      </main>
    </div>
  </div>
}
