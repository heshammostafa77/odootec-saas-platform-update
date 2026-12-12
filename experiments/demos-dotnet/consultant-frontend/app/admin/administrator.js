'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'

function Brand() {
  return <strong className="brand">ERP<span>Unity</span></strong>
}

export default function Administrator({ overview, section = 'overview' }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const transitioning = overview?.demos?.some(demo => ['suspending', 'resuming'].includes(demo.status))
  const showActions = overview?.demos?.some(demo => demo.lifecycleAction || demo.restartUntil ||
    ['suspending', 'resuming'].includes(demo.status))

  useEffect(() => {
    if (!transitioning) return
    const timer = setInterval(() => router.refresh(), 3000)
    return () => clearInterval(timer)
  }, [transitioning, router])

  async function changeLifecycle(demo, days) {
    setBusy(true)
    setError('')
    try {
      const extension = days !== undefined
      const path = extension ? 'extend' : 'lifecycle'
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

  return <>
    <header className="top">
      <Brand />
      <nav aria-label="Administration">
        <a href="/admin" aria-current={section === 'overview' ? 'page' : undefined}>Overview</a>
        {(overview.registrationEnabled || section === 'consultants') &&
          <a href="/admin/consultants" aria-current={section === 'consultants' ? 'page' : undefined}>Consultants</a>}
      </nav>
      <div className="account">
        <span className="email">{overview.email}</span>
        <button disabled={busy} onClick={() => submit('sign-out')}>Sign out</button>
      </div>
    </header>
    <main className="page">
      <h1>{section === 'consultants' ? 'Consultants' : 'Overview'}</h1>
      {error && <p role="alert">{error}</p>}
      {section === 'consultants' ? <section className="card admin-panel" aria-label="Consultant applications">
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
      </section> : <section className="card admin-panel" aria-labelledby="all-demos">
        <h2 id="all-demos">All demos</h2>
        {overview.demos.length ? <div className="admin-table">
          <table>
            <thead><tr><th scope="col">Consultant</th><th scope="col">Order ID</th><th scope="col">Status</th>
            {showActions && <th scope="col">Actions</th>}</tr></thead>
            <tbody>{overview.demos.map(demo => <tr key={demo.id}>
              <td>{demo.consultant}</td><td className="id">{demo.id}</td><td className="admin-status">{demo.status}</td>
              {showActions && <td>{demo.lifecycleAction && <button disabled={busy} onClick={() => changeLifecycle(demo)}>
                {demo.lifecycleAction === 'suspend' ? 'Suspend' : 'Resume'}
              </button>}
              {demo.restartUntil && <form onSubmit={event => {
                event.preventDefault()
                changeLifecycle(demo, Number(new FormData(event.currentTarget).get('days')))
              }}>
                <label>Extend by days <input name="days" type="number" min="1" max="30" defaultValue="1" required /></label>
                <button disabled={busy} type="submit">Extend and restart</button>
              </form>}</td>}
            </tr>)}</tbody>
          </table>
        </div> : <p>No demos have been requested.</p>}
      </section>}
    </main>
  </>
}
