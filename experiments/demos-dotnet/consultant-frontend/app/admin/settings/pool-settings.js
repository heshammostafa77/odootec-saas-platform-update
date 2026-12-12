'use client'

import { useState } from 'react'

const day = 86400

function NumberField({ label, name, value, min, max, unit, step = 1 }) {
  return <label className="settings-field">{label}
    <span className="settings-input">
      <input type="number" name={name} defaultValue={value} min={min} max={max} step={step} required />
      {unit && <span>{unit}</span>}
    </span>
  </label>
}

export default function PoolSettings({ overview }) {
  const [settings, setSettings] = useState(overview.settings)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState(null)

  async function save(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const number = name => Number(form.get(name))
    const seconds = name => Math.round(number(name) * day)
    const value = {
      revision: settings.revision,
      defaultLimit: number('defaultLimit'),
      poolCap: number('poolCap'),
      allowedDomain: String(form.get('allowedDomain')).trim(),
      lifetimeSeconds: seconds('lifetime'),
      warningSeconds: seconds('warning'),
      graceSeconds: seconds('grace'),
      extensionDays: number('extensionDays'),
      extensionsAllowed: number('extensionsAllowed')
    }
    if (value.warningSeconds >= value.lifetimeSeconds) {
      setFeedback({ error: true, text: 'The warning must come before the demo expires.' })
      return
    }
    setBusy(true)
    setFeedback(null)
    try {
      const response = await fetch('/api/admin/settings', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value)
      })
      if (response.status === 401) return location.assign('/admin/settings')
      if (!response.ok) {
        setFeedback({ error: true, text: response.status === 409 ?
          'Someone else changed these settings. Reload the page before saving again.' :
          'Check the settings and try again.' })
        return
      }
      setSettings(await response.json())
      setFeedback({ text: 'Settings saved. Lifetime, warning, grace and extension changes apply to new demos.' })
    } catch {
      setFeedback({ error: true, text: 'Could not save settings. Please try again.' })
    } finally {
      setBusy(false)
    }
  }

  return <form className="pool-settings" key={settings.revision} onSubmit={save}>
    <div className="settings-title">
      <div className="admin-page-title">
        <h1>Demo settings</h1>
        <p>Control allocation and expiry for the C/D pool. Existing expiry dates stay in place.</p>
      </div>
      <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
    </div>
    {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
    <div className="settings-grid">
      <section className="card admin-panel" aria-labelledby="pool-limits">
        <h2 id="pool-limits">Pool limits</h2>
        <NumberField label="Default per consultant" name="defaultLimit" value={settings.defaultLimit}
          min={0} max={overview.physicalCapacity} unit="demos" />
        <NumberField label="Pool capacity" name="poolCap" value={settings.poolCap}
          min={0} max={overview.physicalCapacity} unit="slots" />
        <p>A limit of 0 stops new requests. Existing demos keep their current assignments.</p>
        <label className="settings-field">Allowed signup domain
          <input name="allowedDomain" maxLength={253} defaultValue={settings.allowedDomain} required />
        </label>
        <p>{overview.publicSignup ? 'Only new applicants need an email address from this domain.' :
          'Public signup is currently disabled. Existing accounts can still sign in.'}</p>
      </section>
      <section className="card admin-panel" aria-labelledby="pool-lifetime">
        <h2 id="pool-lifetime">Demo lifetime</h2>
        <NumberField label="Demo lifetime" name="lifetime" value={settings.lifetimeSeconds / day}
          min={30 / day} max={60} step="any" unit="days" />
        <NumberField label="Expiry warning" name="warning" value={settings.warningSeconds / day}
          min={0} max={30} step="any" unit="days before" />
        <p>Set the warning to 0 to turn it off for new demos.</p>
        <NumberField label="Cleanup grace period" name="grace" value={settings.graceSeconds / day}
          min={0} max={30} step="any" unit="days" />
        <NumberField label="Maximum consultant extension" name="extensionDays" value={settings.extensionDays}
          min={0} max={30} unit="days per extension" />
        <NumberField label="Consultant extensions allowed" name="extensionsAllowed" value={settings.extensionsAllowed}
          min={0} max={5} unit="per demo" />
      </section>
    </div>
  </form>
}
