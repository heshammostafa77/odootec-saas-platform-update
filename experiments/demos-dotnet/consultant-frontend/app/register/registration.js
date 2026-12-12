'use client'

import { useEffect, useState } from 'react'

export default function Registration({ emailDomain }) {
  const [code, setCode] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const verification = new URLSearchParams(location.hash.slice(1)).get('verify')
    if (verification) setCode(verification)
  }, [])

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const input = Object.fromEntries(new FormData(event.currentTarget))
    try {
      const response = await fetch(code ? '/api/registration/verify' : '/api/registration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(code ? { password: input.password, code } : input)
      })
      if (response.ok) {
        setStatus(code ? 'pending' : 'verify')
        if (code) history.replaceState(null, '', '/register')
      } else if (response.status === 410) {
        setError('This verification link expired or was used. Request another link.')
      } else if (response.status === 401) {
        setError('Enter the password you chose when you registered.')
      } else if (response.status === 429) {
        setError('Too many attempts. Try again in a minute.')
      } else {
        const result = await response.json().catch(() => null)
        setError(result?.error || 'Registration is temporarily unavailable. Try again.')
      }
    } catch {
      setError('Connection lost. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="auth">
    <div className="hero">
      <strong className="brand">ERP<span>Unity</span></strong>
      <h2>Odoo demo access</h2>
      <a href="/">Back to sign-in</a>
    </div>
    <div className="form">
      {status ? <div role="status">
        <h1>{status === 'pending' ? 'Awaiting administrator approval' : 'Check your work email'}</h1>
        <p>{status === 'pending' ? 'Your email is verified. You can sign in after an administrator approves your account.'
          : 'Open the verification link and enter the password you chose.'}</p>
        <a href="/">Back to sign-in</a>
      </div> : <form method="post" onSubmit={submit}>
        <h1>{code ? 'Verify your email' : 'Request a consultant account'}</h1>
        {!code && <>
          <label>Full name<input name="fullName" autoComplete="name" required minLength={2} maxLength={100} /></label>
          <label>Work email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
          <p>Use your @{emailDomain} email address.</p>
        </>}
        <label>Password<input name="password" type="password" autoComplete={code ? 'current-password' : 'new-password'}
          required minLength={12} maxLength={128} /></label>
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy}>{code ? 'Verify email' : 'Request access'}</button>
      </form>}
    </div>
  </main>
}
