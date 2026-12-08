// Consultant screens: My demos (mockup: dashboard), New demo (mockup: new-demo), Templates, Profile.
import React, { useEffect, useMemo, useState } from 'react';
import { RecoveryCodes, Enroll } from './auth.jsx';
import { creationTime } from './creation-time.js';
import { api, artClass, copy, daysUntil, demoState, ErrorNotice, Field, Loading, matches, Modal, Pill, plural, shortDate, useBusy, useData } from './lib.jsx';

const suggestLabel = text => text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '');

export function Dashboard({ session }) {
  const { data, error, reload } = useData('/demos', 15000);
  const templates = useData('/templates');
  const [dialog, setDialog] = useState(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('newest');
  const first = (session.account.full_name || session.account.email).split(/\s+/)[0];
  const quota = data?.quota;
  const demos = data?.demos || [];
  const free = quota ? Math.max(quota.limit - quota.used, 0) : 0;
  const next = demos.filter(demo => ['ready','provisioning'].includes(demo.status)).sort((a, b) => new Date(a.expires_at) - new Date(b.expires_at))[0];
  const available = (templates.data?.templates || []).filter(item => item.available);
  const missing = (templates.data?.templates || []).filter(item => !item.available);
  const blocked = quota && (free === 0 ? 'You are using all ' + quota.limit + ' of your demos. Delete one to create another.' :
    quota.running >= quota.cap ? 'The demo capacity is full. Try again later.' : '');
  const close = changed => { setDialog(null); if (changed) reload(); };
  // Search and sort (QA report C1-B); the empty "free slot" card stays last.
  const order = { newest:(a, b) => new Date(b.created_at) - new Date(a.created_at),
    expiry:(a, b) => new Date(a.expires_at) - new Date(b.expires_at), name:(a, b) => String(a.company).localeCompare(String(b.company)) }[sort];
  const shown = demos.filter(demo => matches(query, demo.company, demo.label, demo.host, demo.template_name)).sort(order);
  return <div className="page">
    <div className="head"><div><p className="eyebrow">Welcome back, {first}</p><h1>My demos</h1></div>
      <button className="btn primary" disabled={!quota || Boolean(blocked)} title={blocked || undefined} onClick={() => setDialog({ kind:'new' })}>+ New demo</button></div>
    <ErrorNotice message={error} onRetry={reload}/>
    {!data && !error && <Loading/>}
    {quota && <div className="stats">
      <div className="card stat"><small>Demos in use</small><b>{quota.used} <span className="muted" style={{ fontSize:18 }}>of {quota.limit}</span></b>
        <div className="meter"><i style={{ width:Math.min(100, quota.limit ? quota.used / quota.limit * 100 : 100) + '%' }}/></div></div>
      <div className="card stat"><small>Next expiry</small><b>{next ? plural(Math.max(daysUntil(next.expires_at), 0), 'day') : '—'}</b>
        <small>{next ? next.label + ' · ' + shortDate(next.expires_at).replace(/ \d{4}$/, '') : 'No running demos'}</small></div>
      <div className="card stat"><small>Demo lifetime</small><b>{plural(quota.lifetimeDays, 'day')}</b>
        <small>{quota.extensionsAllowed ? 'Extend ' + (quota.extensionsAllowed === 1 ? 'once' : quota.extensionsAllowed + ' times') + ', by up to ' + plural(quota.extensionDays, 'day') : 'No extensions'}</small></div>
      <div className="card stat"><small>Templates</small><b>{templates.data ? available.length : '—'}</b>
        <small>{!templates.data ? (templates.error ? 'Templates unavailable' : 'Loading…') :
          missing.length ? missing.map(item => item.name.replace(/ Demo$/, '')).join(', ') + ' not yet available' : 'All templates available'}</small></div>
    </div>}
    {blocked && free === 0 && <p className="note" style={{ marginBottom:20 }}>{blocked}</p>}
    {demos.length > 1 && <div className="toolbar">
      <input className="input" type="search" placeholder="Search prospect or address" aria-label="Search my demos" value={query} onChange={event => setQuery(event.target.value)}/>
      <select className="input" value={sort} onChange={event => setSort(event.target.value)} aria-label="Sort">
        <option value="newest">Newest first</option><option value="expiry">Expiring first</option><option value="name">Prospect A–Z</option></select>
    </div>}
    <div className="grid3">
      {shown.map(demo => <DemoCard key={demo.id} demo={demo} quota={quota} templates={templates.data?.templates} onAction={kind => setDialog({ kind, demo })}/>)}
      {quota && free > 0 && <div className="empty"><div>
        <div className="plus">+</div><b style={{ color:'var(--fg)' }}>{plural(free, 'demo slot')} free</b>
        <p style={{ margin:'6px 0 14px' }}>Create a demo from an approved template.</p>
        <button className="btn primary" disabled={Boolean(blocked)} onClick={() => setDialog({ kind:'new' })}>New demo</button></div></div>}
    </div>
    {dialog?.kind === 'new' && <NewDemo quota={quota} templates={templates.data?.templates || []} languages={data?.languages || {}} domain={session.demoDomain} onClose={close}/>}
    {dialog?.kind === 'access' && <AccessDialog demo={dialog.demo} base="/demos/" onClose={close}/>}
    {dialog?.kind === 'copy' && <AccessDialog demo={dialog.demo} base="/demos/" copyOnly onClose={close}/>}
    {dialog?.kind === 'extend' && <ExtendDialog demo={dialog.demo} path={'/demos/' + dialog.demo.id + '/extend'} maxDays={quota.extensionDays} onClose={close}/>}
    {dialog?.kind === 'delete' && <DeleteDialog demo={dialog.demo} path={'/demos/' + dialog.demo.id} onClose={close}/>}
  </div>;
}

function DemoCard({ demo, quota, templates, onAction }) {
  const state = demoState(demo);
  const days = daysUntil(demo.expires_at);
  const built = creationTime(demo);
  const pinned = templates?.find(item => item.id === demo.template_id)?.commit;
  const ready = demo.status === 'ready';
  const canExtend = ['ready','provisioning'].includes(demo.status) && demo.extensions_used < (quota?.extensionsAllowed ?? 0) && quota?.extensionDays > 0;
  return <div className="card demo">
    <div className={'art ' + artClass(demo.template_id)}><Pill tone={state.tone} dot>{state.label}</Pill></div>
    <div className="body">
      <h3>{demo.company}</h3><div className="url">{demo.host || demo.label + '…'}</div>
      <dl>
        <dt>Template</dt><dd>{demo.template_name}{demo.odoo_release ? ' · ' + demo.odoo_release.replace('-enterprise', '.0 EE') : ''}</dd>
        <dt>Created</dt><dd>{shortDate(demo.created_at)}</dd>
        {built && <><dt>{built.pending ? 'Creating' : 'Creation time'}</dt><dd>{built.label}</dd></>}
        {demo.status === 'stopped' ? <><dt>Deleted on</dt><dd>{shortDate(demo.delete_after)} <Pill tone="warn">stopped</Pill></dd></> :
          <><dt>Expires</dt><dd>{shortDate(demo.expires_at)} <Pill tone={days <= demo.warning_days ? 'warn' : 'grey'}>in {plural(Math.max(days, 0), 'day')}</Pill></dd></>}
        {pinned && demo.template_commit && pinned !== demo.template_commit && <><dt>Template</dt><dd className="muted">Updated since this demo was created</dd></>}
        {demo.status === 'failed' && demo.last_error && <><dt>Problem</dt><dd style={{ color:'var(--bad)' }}>{demo.last_error}</dd></>}
      </dl>
      <div className="actions">
        <button className="btn primary sm" disabled={!ready} onClick={() => onAction('access')}>Open Odoo ↗</button>
        <button className="btn sm" disabled={!ready} onClick={() => onAction('copy')}>Copy login</button>
        <button className="btn sm" disabled={!canExtend} title={canExtend ? undefined : 'Already extended, or not running. Ask the administrator.'} onClick={() => onAction('extend')}>Extend</button>
        <button className="btn sm danger" disabled={demo.status === 'removing'} onClick={() => onAction('delete')}>Delete</button>
      </div>
    </div>
  </div>;
}

function NewDemo({ quota, templates, languages, domain, onClose }) {
  const usable = templates.filter(item => item.available);
  const [template, setTemplate] = useState(usable[0]?.id || '');
  const [company, setCompany] = useState('');
  const [label, setLabel] = useState('');
  const [edited, setEdited] = useState(false);
  const [language, setLanguage] = useState('en_US');
  const [check, setCheck] = useState({ state:'idle' });
  const [state, setState] = useState({ busy:false, error:'' });
  const address = edited ? label : suggestLabel(company);
  useEffect(() => {
    if (address.length < 3) return setCheck({ state:'idle' });
    setCheck({ state:'checking' });
    const timer = setTimeout(() => api('/address?name=' + encodeURIComponent(address)).then(
      result => setCheck({ state:result.available ? 'ok' : 'bad', reason:result.reason }),
      failure => setCheck({ state:'bad', reason:failure.message })), 350);
    return () => clearTimeout(timer);
  }, [address]);
  const expires = useMemo(() => new Date(Date.now() + quota.lifetimeDays * 86400000), [quota.lifetimeDays]);
  async function submit(event) {
    event.preventDefault();
    setState({ busy:true, error:'' });
    try {
      await api('/demos', { method:'POST', body:{ template, company, label:address, language } });
      onClose(true);
    } catch (failure) { setState({ busy:false, error:failure.message }); }
  }
  return <Modal eyebrow={'New demo · slot ' + (quota.used + 1) + ' of ' + quota.limit} title="Create a demo" onClose={() => onClose(false)}>
    <p className="muted" style={{ margin:'4px 0 0' }}>Choose a template. The demo is ready in about 3–5 minutes and expires after {plural(quota.lifetimeDays, 'day')}.</p>
    <form onSubmit={submit}>
      <div className="tpl" role="radiogroup" aria-label="Template">
        {templates.map(item => <button type="button" key={item.id} role="radio" aria-checked={template === item.id} disabled={!item.available}
          className={'card' + (template === item.id ? ' sel' : '')} onClick={() => setTemplate(item.id)}>
          <div className={'art ' + artClass(item.id)}/><div className="t">{item.name.replace(/ Demo$/, '')}<small>{item.available ? item.release : 'Not available yet'}</small></div>
        </button>)}
      </div>
      {!usable.length && <p className="note">No template is available yet. Ask the administrator to map one.</p>}
      <div className="row2">
        <Field label="Prospect or demo name" id="company" hint="Shown on your dashboard and as the Odoo company name.">
          <input className="input" id="company" value={company} onChange={event => setCompany(event.target.value)} required minLength={2} maxLength={100}/></Field>
        <Field label="Demo address" id="label" hint={{ ok:'✓ Available', bad:check.reason || 'Unavailable', checking:'Checking…' }[check.state] || '3–30 lowercase letters, digits or hyphens.'}
          hintTone={check.state === 'ok' ? 'ok' : check.state === 'bad' ? 'bad' : ''}>
          <div className="suffixed"><input className="input mono" id="label" value={address} required
            onChange={event => { setEdited(true); setLabel(event.target.value.toLowerCase()); }}/><span className="suffix">.{domain}</span></div></Field>
      </div>
      <div className="row2">
        <Field label="Language" id="language"><select className="input" id="language" value={language} onChange={event => setLanguage(event.target.value)}>
          {Object.entries(languages).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></Field>
        <Field label="Expires" id="expires"><div className="suffixed"><input className="input" id="expires" readOnly
          value={shortDate(expires) + ' (' + plural(quota.lifetimeDays, 'day') + ')'}/><span className="suffix">fixed</span></div></Field>
      </div>
      <div className="note">Outgoing email is disabled in demos so prospects are never contacted. Don't put real customer data in a demo.</div>
      <ErrorNotice message={state.error}/>
      <div className="modal-actions">
        <button type="button" className="btn ghost" onClick={() => onClose(false)}>Cancel</button>
        <button className="btn primary" disabled={state.busy || !template || check.state !== 'ok'}>{state.busy ? 'Creating…' : 'Create demo'}</button>
      </div>
    </form>
  </Modal>;
}

// Open Odoo and Copy login: the engine returns the demo's Odoo login and password.
export function AccessDialog({ demo, base, copyOnly, onClose }) {
  const [access, setAccess] = useState(null);
  const [state, setState] = useState({ error:'', copied:'' });
  const load = () => api(base + demo.id + '/access', { method:'POST', body:{} }).then(setAccess, failure => setState({ error:failure.message, copied:'' }));
  useEffect(() => { void load(); }, []);
  const [busy, guard] = useBusy();
  async function copied(what, text) { setState({ error:'', copied:await copy(text) ? what + ' copied.' : 'Copy failed; select the text instead.' }); }
  const reset = guard(async () => {
    if (!confirm('Give the demo login a new password? The old password stops working.')) return;
    try { await api(base + demo.id + '/password', { method:'POST', body:{} }); await load(); setState({ error:'', copied:'New password set.' }); }
    catch (failure) { setState({ error:failure.message, copied:'' }); }
  });
  const text = access && 'Odoo: ' + access.url + '\nLogin: ' + access.login + '\nPassword: ' + access.password;
  return <Modal narrow eyebrow={demo.host} title={copyOnly ? 'Demo login' : 'Open Odoo'} onClose={() => onClose(false)}>
    <ErrorNotice message={state.error}/>
    {!access ? !state.error && <p className="muted">Getting the login…</p> : <>
      <p className="muted">Sign in to Odoo with this login. Share it only with the prospect for this demo.</p>
      <Field label="Login" id="login"><div className="secret"><code id="login">{access.login}</code>
        <button type="button" className="btn sm" onClick={() => copied('Login', access.login)}>Copy</button></div></Field>
      <Field label="Password" id="pw"><div className="secret"><code id="pw">{access.password}</code>
        <button type="button" className="btn sm" onClick={() => copied('Password', access.password)}>Copy</button></div></Field>
      {state.copied && <p className="success">{state.copied}</p>}
      <div className="modal-actions">
        <button type="button" className="btn ghost" disabled={busy} onClick={reset}>New password</button>
        <button type="button" className="btn" onClick={() => copied('Login details', text)}>Copy login</button>
        <a className="btn primary" href={access.url} target="_blank" rel="noopener noreferrer">Open Odoo ↗</a>
      </div>
    </>}
  </Modal>;
}

export function ExtendDialog({ demo, path, maxDays, admin, onClose }) {
  // Kept as typed text, so clearing the box to type a new number does not turn it into 0 (QA report D-10).
  const [typed, setTyped] = useState(String(Math.min(maxDays, 5)));
  const [error, setError] = useState('');
  const [busy, guard] = useBusy();
  const days = /^\d{1,3}$/.test(typed.trim()) ? Number(typed) : Number.NaN;
  const valid = days >= 1 && days <= maxDays;
  const until = valid && new Date((demo.status === 'stopped' ? Date.now() : new Date(demo.expires_at).getTime()) + days * 86400000);
  const submit = guard(async () => {
    if (!valid) return setError('Enter a number of days from 1 to ' + maxDays + '.');
    try { await api(path, { method:'POST', body:{ days } }); onClose(true); } catch (failure) { setError(failure.message); }
  });
  return <Modal narrow eyebrow={demo.host || demo.label} title="Extend demo" onClose={() => onClose(false)}>
    <form onSubmit={submit}>
      <p className="muted">{admin ? (demo.status === 'stopped' ? 'The demo restarts and runs from today.' : 'Administrators can extend any demo.') :
        'You can extend a demo once. After that, ask the administrator.'}</p>
      <Field label="Extend by" id="days"><div className="suffixed"><input className="input" id="days" type="number" min={1} max={maxDays} value={typed}
        onChange={event => { setTyped(event.target.value); setError(''); }}/><span className="suffix">days (up to {maxDays})</span></div></Field>
      <p>New expiry: <b>{until ? shortDate(until) : '—'}</b></p>
      <ErrorNotice message={error}/>
      <div className="modal-actions"><button type="button" className="btn ghost" onClick={() => onClose(false)}>Cancel</button><button type="submit" className="btn primary" disabled={busy || !valid}>Extend</button></div>
    </form>
  </Modal>;
}

export function DeleteDialog({ demo, path, onClose }) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const [busy, guard] = useBusy();
  const submit = guard(async () => {
    try { await api(path, { method:'DELETE' }); onClose(true); } catch (failure) { setError(failure.message); }
  });
  return <Modal narrow eyebrow={demo.host || demo.label} title="Delete demo" onClose={() => onClose(false)}>
    <form onSubmit={submit}>
      <p>This deletes the Odoo instance, its database and its address. Demos have no backups, so this cannot be undone.</p>
      <Field label={'Type ' + demo.label + ' to confirm'} id="confirm"><input className="input mono" id="confirm" value={typed} onChange={event => setTyped(event.target.value)}/></Field>
      <ErrorNotice message={error}/>
      <div className="modal-actions"><button type="button" className="btn ghost" onClick={() => onClose(false)}>Cancel</button>
        <button type="submit" className="btn primary" disabled={busy || typed !== demo.label}>Delete demo</button></div>
    </form>
  </Modal>;
}

export function TemplatesPage() {
  const { data, error, reload } = useData('/templates');
  return <div className="page">
    <div className="head"><div><p className="eyebrow">OdooTec Demos</p><h1>Templates</h1>
      <p className="muted" style={{ margin:'6px 0 0' }}>The administrator maps each template to a tested version. New demos use the pinned version.</p></div></div>
    <ErrorNotice message={error} onRetry={reload}/>
    {!data && !error && <Loading/>}
    <div className="grid3">{(data?.templates || []).map(item => <div className="card demo" key={item.id}>
      <div className={'art ' + artClass(item.id)}><Pill tone={item.available ? 'ok' : 'warn'} dot>{item.available ? 'Available' : 'Not available yet'}</Pill></div>
      <div className="body"><h3>{item.name}</h3><p className="muted" style={{ margin:0 }}>{item.release || '—'}{item.commit ? ' · ' + item.commit.slice(0, 7) : ''}</p></div>
    </div>)}</div>
  </div>;
}

export function Profile({ onChanged }) {
  const { data, error, reload } = useData('/profile');
  const [mode, setMode] = useState('');
  const [codes, setCodes] = useState(null);
  const [replacement, setReplacement] = useState(null);
  const [message, setMessage] = useState({ error:'', ok:'' });
  const [busy, guard] = useBusy();
  if (!data) return <div className="page"><ErrorNotice message={error} onRetry={reload}/>{!error && <Loading/>}</div>;
  const { profile, mfa } = data;
  const saveName = guard(async event => {
    try { await api('/profile', { method:'PATCH', body:{ fullName:new FormData(event.currentTarget).get('fullName') } }); setMessage({ error:'', ok:'Saved.' }); onChanged(); }
    catch (failure) { setMessage({ error:failure.message, ok:'' }); }
  });
  const withCode = guard(async (event, path) => {
    const value = String(new FormData(event.currentTarget).get('code')).trim();
    try {
      const result = await api(path, { method:'POST', body:/^\d{6}$/.test(value) ? { code:value } : { recoveryCode:value } });
      if (path === '/mfa/replace') { setReplacement(result); setMode('replace-scan'); setMessage({ error:'', ok:'' }); return; }
      setMode(''); setMessage({ error:'', ok:'Sign-in codes turned off.' }); reload();
    } catch (failure) { setMessage({ error:failure.message, ok:'' }); }
  });
  const confirmReplace = guard(async event => {
    try {
      const result = await api('/mfa/replace/confirm', { method:'POST', body:{ code:String(new FormData(event.currentTarget).get('code')).trim() } });
      setCodes(result.recoveryCodes); setMode('');
    } catch (failure) { setMessage({ error:failure.message, ok:'' }); }
  });
  const admin = profile.role === 'admin';
  return <div className="page">
    <div className="head"><div><p className="eyebrow">{admin ? 'Administration' : 'OdooTec Demos'}</p><h1>Profile</h1></div></div>
    <ErrorNotice message={message.error}/>{message.ok && <p className="success">{message.ok}</p>}
    <div className="row2">
      <div className="card panel"><h3>Your details</h3>
        <form onSubmit={saveName}>
          <Field label="Full name" id="fullName"><input className="input" id="fullName" name="fullName" defaultValue={profile.fullName || ''} required minLength={2}/></Field>
          <Field label="Email" id="email"><input className="input" id="email" value={profile.email} readOnly/></Field>
          <button type="submit" className="btn primary" disabled={busy}>Save</button>
        </form>
        <dl className="facts" style={{ marginTop:20 }}><dt>Account created</dt><dd>{shortDate(profile.createdAt)}</dd><dt>Previous sign-in</dt><dd>{shortDate(profile.previousSignInAt)}</dd></dl>
      </div>
      <div className="card panel"><h3>Google Authenticator</h3>
        {codes ? <RecoveryCodes codes={codes} onDone={() => { setCodes(null); reload(); }}/> :
         mode === 'enroll' ? <Enroll onDone={() => { setMode(''); reload(); onChanged(); }}/> :
         mode === 'replace-scan' ? <form onSubmit={confirmReplace}>
           <p className="muted">Scan this code with the new device, then enter its 6-digit code.</p>
           <img className="qr" src={replacement?.qr} alt="QR code for the new device"/>
           <Field label="Code from the new device" id="newcode"><input className="input otp" id="newcode" name="code" inputMode="numeric" required/></Field>
           <button type="submit" className="btn primary" disabled={busy}>Move to this device</button></form> :
         mode ? <form onSubmit={event => withCode(event, mode === 'disable' ? '/mfa/disable' : '/mfa/replace')}>
           <Field label="Current code or a recovery code" id="code"><input className="input mono" id="code" name="code" required autoComplete="one-time-code"/></Field>
           <div style={{ display:'flex', gap:8 }}><button type="submit" className="btn primary" disabled={busy}>{mode === 'disable' ? 'Turn off' : 'Continue'}</button>
             <button type="button" className="btn ghost" onClick={() => setMode('')}>Cancel</button></div></form> :
         mfa.enrolled ? <>
           <p><Pill tone="ok" dot>On</Pill> since {shortDate(mfa.enabledAt)} · {plural(mfa.recoveryCodesRemaining ?? 0, 'recovery code')} left</p>
           <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
             <button className="btn" onClick={() => setMode('replace')}>Move to a new phone</button>
             {!admin && <button className="btn danger" onClick={() => setMode('disable')}>Turn off</button>}</div>
           {admin && <p className="muted" style={{ marginTop:12 }}>Administrators always sign in with a code.</p>}
         </> : <>
           <p className="muted">Optional for consultants: after you turn it on, every sign-in also asks for a 6-digit code from Google Authenticator.</p>
           <button className="btn primary" disabled={!mfa.configured} onClick={() => setMode('enroll')}>Turn on</button>
         </>}
      </div>
    </div>
  </div>;
}
