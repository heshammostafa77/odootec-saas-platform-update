'use client'

import { useEffect, useState } from 'react'

const statuses = {
  queued: 'Request queued',
  provisioning: 'Setting up Odoo',
  ready: 'Ready'
}

export default function Portal({ session, order }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = ['queued', 'provisioning'].includes(order?.status ?? session?.status)
  useEffect(() => {
    if (!pending || busy || error) return
    const timer = setTimeout(() => location.reload(), 4000)
    return () => clearTimeout(timer)
  }, [pending, busy, error])

  async function submit(action, data) {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/' + action, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: data && JSON.stringify(data)
      })
      if (response.ok || (response.status === 401 && action !== 'login') || response.status === 409)
        return location.replace('/')
      setError(response.status === 401 ? 'Check your email and password.' : 'Could not complete your request. Try again.')
    } catch {
      setError('Connection lost. Please try again.')
    }
    setBusy(false)
  }

  if (!session) return <article>
    <small>Consultant portal</small>
    <h1>Sign in to Demos</h1>
    <form method="post" onSubmit={event => {
      event.preventDefault()
      submit('login', Object.fromEntries(new FormData(event.currentTarget)))
    }}>
      <label>Email<input type="email" name="email" required autoComplete="username" /></label>
      <label>Password<input type="password" name="password" required autoComplete="current-password" /></label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy}>Sign in</button>
    </form>
  </article>

  return <article>
    <div className="account">{session.email}
      <button id="logout" disabled={busy} onClick={() => submit('logout')}>Sign out</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {order ? <>
      <a className="back" href="/">← My demos</a>
      <h1>Demo details</h1>
      <small>Order ID</small><p className="id">{order.id}</p>
      <small>Status</small><p>{statuses[order.status] || 'Unavailable'}</p>
      {order.status === 'ready' && <>
        <p>Use your Odoo credentials to sign in.</p>
        <a id="launch" href={'/api/orders/' + order.id + '/launch'} target="_blank" rel="noopener">Open Odoo ↗</a>
      </>}
    </> : <>
      <h1>My demos</h1>
      {!session.orders.length && session.status === 'new' && <>
        <p>Request your own Odoo demo. You can return here while it’s being set up.</p>
        <button id="request" disabled={busy} onClick={() => submit('request')}>Request a demo</button>
      </>}
      {session.orders.map(item => <a className="order" key={item.id} data-order-id={item.id} href={'/orders/' + item.id}>
        <strong>Odoo demo →</strong><span>{statuses[item.status] || 'Unavailable'}</span>
        <div className="id">{item.id}</div>
      </a>)}
    </>}
    {pending && <p role="status">This page updates automatically.</p>}
  </article>
}
