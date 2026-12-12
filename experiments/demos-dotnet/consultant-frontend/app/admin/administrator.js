'use client'

import { useState } from 'react'

function Brand() {
  return <strong className="brand">ERP<span>Unity</span></strong>
}

export default function Administrator({ overview }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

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
      <nav aria-label="Administration"><a href="/admin" aria-current="page">Overview</a></nav>
      <div className="account">
        <span className="email">{overview.email}</span>
        <button disabled={busy} onClick={() => submit('sign-out')}>Sign out</button>
      </div>
    </header>
    <main className="page">
      <h1>Overview</h1>
      {error && <p role="alert">{error}</p>}
      <section className="card admin-panel" aria-labelledby="all-demos">
        <h2 id="all-demos">All demos</h2>
        {overview.demos.length ? <div className="admin-table">
          <table>
            <thead><tr><th scope="col">Consultant</th><th scope="col">Order ID</th><th scope="col">Status</th></tr></thead>
            <tbody>{overview.demos.map(demo => <tr key={demo.id}>
              <td>{demo.consultant}</td><td className="id">{demo.id}</td><td className="admin-status">{demo.status}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p>No demos have been requested.</p>}
      </section>
    </main>
  </>
}
