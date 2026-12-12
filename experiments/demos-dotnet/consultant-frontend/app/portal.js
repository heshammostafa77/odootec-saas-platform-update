'use client'

import { useEffect, useRef, useState } from 'react'

const statuses = {
  queued: 'Request queued',
  provisioning: 'Setting up Odoo',
  ready: 'Ready',
  suspending: 'Suspending',
  suspended: 'Suspended',
  resuming: 'Resuming',
  removing: 'Cleaning up',
  deleted: 'Expired and removed',
  failed: 'Lifecycle action failed'
}

function Brand() {
  return <strong className="brand">ERP<span>Unity</span></strong>
}

function Status({ value }) {
  return <span className={'pill ' + value}><span className="dot" />{statuses[value] || 'Unavailable'}</span>
}

export default function Portal({ session, order, registrationEnabled }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const demoRequestId = useRef(null)
  const transition = ['queued', 'provisioning', 'suspending', 'resuming', 'removing']
  const pending = order ? transition.includes(order.status) : session?.orders?.some(item => transition.includes(item.status))
  useEffect(() => {
    if (!pending || busy || error) return
    const timer = setTimeout(() => location.reload(), 4000)
    return () => clearTimeout(timer)
  }, [pending, busy, error])

  async function submit(action, data, destination = '/') {
    setBusy(true)
    setError('')
    try {
      const headers = { 'content-type': 'application/json' }
      if (action === 'request') {
        demoRequestId.current ??= crypto.randomUUID()
        headers['idempotency-key'] = demoRequestId.current
      }
      const response = await fetch('/api/' + action, {
        method: 'POST',
        headers,
        body: data && JSON.stringify(data)
      })
      if (response.ok || (response.status === 401 && action !== 'login'))
        return location.replace(destination)
      const result = [403, 409].includes(response.status) ? await response.json().catch(() => null) : null
      if (response.status === 409 && !result?.error) return location.replace(destination)
      setError(result?.error ?? (result?.status === 'pending' ? 'Your account is waiting for administrator approval.' :
        result?.status === 'unverified' ? 'Verify your work email before signing in.' :
        result?.status === 'declined' ? 'Your access request was declined.' :
        response.status === 401 ? 'Check your email and password.' : 'Could not complete your request. Try again.'))
    } catch {
      setError('Connection lost. Please try again.')
    }
    setBusy(false)
  }

  if (!session) return <main className="auth">
    <div className="hero">
      <Brand />
      <div>
        <h2>Your Odoo demos</h2>
        <p>Request a demo, track setup and open Odoo from your consultant account.</p>
      </div>
      <small>Isolated pilot</small>
    </div>
    <div className="form">
      <form method="post" onSubmit={event => {
        event.preventDefault()
        submit('login', Object.fromEntries(new FormData(event.currentTarget)))
      }}>
        <p className="eyebrow">Consultant portal</p>
        <h1>Sign in to Demos</h1>
        <label>Email<input type="email" name="email" required autoComplete="username" /></label>
        <label>Password<input type="password" name="password" required autoComplete="current-password" /></label>
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {registrationEnabled && <a href="/register">Request a consultant account</a>}
      </form>
    </div>
  </main>

  return <>
    <header className="top">
      <Brand /><small>Demos</small>
      <nav aria-label="Main"><a href="/" aria-current={order ? undefined : 'page'}>My demos</a></nav>
      <div className="account">
        <span className="avatar" aria-hidden="true">{session.email.slice(0, 1).toUpperCase()}</span>
        <span className="email">{session.email}</span>
        <button id="logout" disabled={busy} onClick={() => submit('logout')}>Sign out</button>
      </div>
    </header>
    <main className="page">
      {error && <p role="alert">{error}</p>}
      {order ? <>
        <a className="back" href="/">← My demos</a>
        <h1>Demo details</h1>
        <article className="card detail">
          <h2>Odoo demo</h2>
          <dl>
            <dt>Order ID</dt><dd className="id">{order.id}</dd>
            <dt>Status</dt><dd><Status value={order.status} /></dd>
            {order.expiresAt && <><dt>Expiry</dt>
              <dd><time dateTime={order.expiresAt}>{order.expiresAt.slice(0, 16).replace('T', ' ')} UTC</time></dd></>}
          </dl>
          {order.canExtend && <form onSubmit={event => {
            event.preventDefault()
            const days = Number(new FormData(event.currentTarget).get('days'))
            submit('orders/' + order.id + '/extend', { days }, '/orders/' + order.id)
          }}>
            <label>Extension days<input name="days" type="number" min="1" max={order.maxExtensionDays ?? 5} defaultValue="1" required /></label>
            <button type="submit" disabled={busy}>Extend demo</button>
          </form>}
          {order.status === 'ready' && <>
            <p>Use your Odoo credentials to sign in.</p>
            <a id="launch" href={'/api/orders/' + order.id + '/launch'} target="_blank" rel="noopener">Open Odoo ↗</a>
          </>}
        </article>
      </> : <>
        <p className="eyebrow">Consultant portal · Isolated pilot</p>
        <h1>My demos</h1>
        {session.canRequest === false && !session.orders.length && <p>Demo requests are unavailable for your account.</p>}
        {session.canRequest !== false && (session.multipleOrders || ['new', 'deleted'].includes(session.status)) && <div className="empty">
          <h2>{session.orders.length ? 'Request another demo' : 'Request your first demo'}</h2>
          <p>You can return here while Odoo is being set up.</p>
          <button id="request" disabled={busy} onClick={() => submit('request')}>Request a demo</button>
        </div>}
        <div className="grid">
          {session.orders.map(item => <a className="order card" key={item.id} data-order-id={item.id} href={'/orders/' + item.id}>
            <div className="art"><Status value={item.status} /></div>
            <div className="body">
              <strong>Odoo demo →</strong>
              <div className="id">{item.id}</div>
            </div>
          </a>)}
        </div>
      </>}
      {pending && <p role="status">This page updates automatically.</p>}
    </main>
  </>
}
