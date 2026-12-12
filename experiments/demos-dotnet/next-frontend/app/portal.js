'use client'

import { useEffect, useState } from 'react'

const offline = 'Cannot reach Demos. Check your connection and refresh this page.'

export default function Portal({ initial }) {
  const [session, setSession] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const status = session?.status
  const waiting = status === 'queued' || status === 'provisioning'

  useEffect(() => {
    if (!waiting || busy) return
    let stopped = false
    let timer
    async function poll() {
      try {
        const response = await fetch('/api/session', { cache: 'no-store', signal: AbortSignal.timeout(10000) })
        if (!response.ok && response.status !== 401) throw new Error()
        const next = response.ok ? await response.json() : null
        if (stopped) return
        setSession(next)
        setError(next ? '' : 'Your session expired. Sign in again.')
      } catch {
        if (!stopped) setError('Cannot check progress. Retrying…')
      }
      if (!stopped) timer = setTimeout(poll, 3000)
    }
    timer = setTimeout(poll, 3000)
    return () => { stopped = true; clearTimeout(timer) }
  }, [waiting, busy])

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const login = form.name === 'login'
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/' + form.name, {
        method: 'POST', signal: AbortSignal.timeout(10000),
        headers: login ? { 'Content-Type': 'application/json' } : {},
        body: login ? JSON.stringify(Object.fromEntries(new FormData(form))) : undefined
      })
      if (response.status === 401) {
        setSession(null)
        setError(login ? 'Check your email and password.' : 'Your session expired. Sign in again.')
      } else if (response.ok || response.status === 409) {
        window.location.replace('/')
        return
      } else setError(offline)
    } catch {
      setError(offline)
    }
    setBusy(false)
  }

  return <article>
    {session && <form name="logout" method="post" onSubmit={submit} className="account">
      {session.email}<button disabled={busy}>Sign out</button>
    </form>}
    <small>{session ? 'Odoo 19 Community' : 'Consultant access'}</small>
    {error && <p role="alert">{error}</p>}
    {!session ? <form name="login" method="post" onSubmit={submit}>
      <h1>Sign in to Demos</h1>
      <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <button disabled={busy}>Sign in</button>
    </form> : status === 'new' ? <form name="request" method="post" onSubmit={submit}>
      <h1>Request a demo</h1>
      <p>Create a private Odoo workspace with its own database and file storage.</p>
      <button disabled={busy}>Request demo</button>
    </form> : waiting ? <section role="status">
      <h1>{status === 'queued' ? 'Request queued' : 'Setting up Odoo'}</h1>
      <progress aria-label="Preparing workspace" />
      <p>This page will update when your workspace is ready.</p>
    </section> : status === 'ready' ? <>
      <h1>Your demo is ready</h1>
      <p>Sign in with your separate Odoo credentials.</p>
      <a href="http://localhost:18469/odoo" target="_blank" rel="noopener noreferrer">Open Odoo ↗</a>
    </> : <>
      <h1>Demo unavailable</h1>
      <p>Ask the pilot operator to check your request.</p>
    </>}
  </article>
}
