'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

export default function ConsultantRoster({ overview, onReview, busy: approvalBusy }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState(null)

  async function change(person, action, payload) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/admin/consultants/' + person.id + '/' + action, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload)
      })
      if (response.status === 401) return location.assign('/admin/consultants')
      if (!response.ok) {
        setError(response.status === 409 ? 'The requested change could not be applied. Refresh the roster and check the current value.' :
          'Could not update the consultant.')
        return
      }
      setConfirm(null)
      setNotice(action === 'limit' ? 'Demo limit saved.' : payload.status === 'disabled' ? 'Consultant disabled.' : 'Consultant enabled.')
      router.refresh()
    } catch {
      setError('Could not update the consultant. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <div className="settings-title">
      <div className="admin-page-title"><h1>Consultants</h1></div>
      {overview.poolSettingsEnabled && <a className="admin-secondary" href="/api/admin/consultants.csv">Download CSV</a>}
    </div>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <section className="card admin-panel" aria-label="Consultant accounts">
      {overview.consultants.length ? <div className="admin-table"><table>
        <thead><tr>
          <th scope="col">Consultant</th><th scope="col">Status</th>
          {overview.poolSettingsEnabled && <><th scope="col">Demos in use</th><th scope="col">Demo limit</th></>}
          <th scope="col">Actions</th>
        </tr></thead>
        <tbody>{overview.consultants.map(person => {
          const editable = ['active', 'disabled'].includes(person.status) && overview.poolSettingsEnabled
          return <tr key={person.id}>
            <td><strong>{person.fullName}</strong><div className="admin-muted">{person.email}</div></td>
            <td className="admin-status">{person.status}</td>
            {overview.poolSettingsEnabled && <>
              <td>{person.demosInUse}</td>
              <td>{editable ? <form className="consultant-limit" key={String(person.demoLimit)} onSubmit={event => {
                event.preventDefault()
                const value = new FormData(event.currentTarget).get('limit')
                change(person, 'limit', { demoLimit: value === '' ? null : Number(value) })
              }}>
                <select name="limit" aria-label={'Demo limit for ' + person.email} defaultValue={person.demoLimit ?? ''}>
                  <option value="">Default ({overview.defaultLimit})</option>
                  <option value="0">0</option><option value="1">1</option><option value="2">2</option>
                </select>
                <button className="admin-secondary" type="submit" disabled={busy}>Save</button>
              </form> : '—'}</td>
            </>}
            <td>{person.status === 'pending' ? <div className="review-actions">
              <button disabled={approvalBusy} onClick={() => onReview(person.id, 'approve')}>Approve</button>
              <button disabled={approvalBusy} onClick={() => onReview(person.id, 'decline')}>Decline</button>
            </div> : editable && (person.status === 'disabled' ?
              <button className="admin-secondary" disabled={busy} onClick={() => change(person, 'status', { status: 'active' })}>Enable</button> :
              confirm === person.id ? <div className="consultant-confirm">
                <p>Disabling revokes access and starts expiry for this consultant’s pool demos.</p>
                <button className="admin-secondary" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>{' '}
                <button className="admin-danger" disabled={busy} onClick={() => change(person, 'status', { status: 'disabled' })}>Confirm disable</button>
              </div> :
              <button className="admin-secondary admin-danger" disabled={busy} onClick={() => setConfirm(person.id)}>Disable</button>)}</td>
          </tr>
        })}</tbody>
      </table></div> : <p>No verified applications yet.</p>}
    </section>
  </>
}
