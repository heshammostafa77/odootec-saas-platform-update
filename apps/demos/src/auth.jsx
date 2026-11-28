// Sign-in, account request, waiting for approval, password reset, invitations and the
// Google Authenticator steps (mockups: sign-in, sign-up, admin-mfa).
import React, { useEffect, useState } from 'react';
import logoUrl from './console/odootec-logo.png';
import { api, ErrorNotice, Field, Link, navigate, Pill } from './lib.jsx';

const templateChips = ['HR', 'Construction', 'Property Management', 'Fund Management'];

export function AuthLayout({ title, text, children, chips, steps, footer }) {
  return <div className="auth">
    <div className="hero"><img src={logoUrl} alt="OdooTec"/>
      <h1>{title}</h1>
      <p>{text}</p>
      {chips && <div className="chips">{templateChips.map(chip => <Pill key={chip} tone="info">{chip}</Pill>)}</div>}
      {steps && <ol className="steps">{steps.map((step, i) => <li key={step} className={i === steps.now ? 'now' : undefined}>{step}</li>)}</ol>}
      {footer && <p className="muted" style={{ fontSize:13, marginTop:40 }}>{footer}</p>}
    </div>
    <div className="form"><div className="box">{children}</div></div>
  </div>;
}

function useSubmit(action) {
  const [state, setState] = useState({ busy:false, error:'' });
  async function submit(event) {
    event.preventDefault();
    setState({ busy:true, error:'' });
    try { await action(new FormData(event.currentTarget)); setState({ busy:false, error:'' }); }
    catch (failure) { setState({ busy:false, error:failure.message }); }
  }
  return [state, submit];
}
const fragment = () => decodeURIComponent(location.hash.slice(1));

export function SignIn({ onSignedIn, onPending }) {
  const [state, submit] = useSubmit(async form => {
    try {
      await api('/session', { method:'POST', body:{ email:form.get('email'), password:form.get('password') } });
      await onSignedIn();
    } catch (failure) {
      if (failure.body?.status === 'pending') return onPending(failure.body.email);
      throw failure;
    }
  });
  return <AuthLayout title="Pre-sales demos in minutes."
    text="Spin up a ready-to-present Odoo for your next prospect from an approved OdooTec template. Each demo gets its own address and is cleaned up automatically."
    chips footer={'For OdooTec consultants only · ' + location.host}>
    <p className="eyebrow">OdooTec Demos</p><h2 style={{ marginBottom:6 }}>Sign in</h2><p className="muted" style={{ marginTop:0 }}>Use your OdooTec work email.</p>
    <form onSubmit={submit}>
      <ErrorNotice message={state.error}/>
      <Field label="Email" id="email"><input className="input" id="email" name="email" type="email" autoComplete="username" required/></Field>
      <Field label="Password" id="password"><input className="input" id="password" name="password" type="password" autoComplete="current-password" required/></Field>
      <button className="btn primary block" disabled={state.busy}>{state.busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
    <p style={{ textAlign:'center', marginTop:20 }} className="muted">New consultant? <Link to="/request-account">Request an account</Link></p>
    <p style={{ textAlign:'center' }}><Link to="/forgot-password">Forgot your password?</Link></p>
    <div className="note" style={{ marginTop:24 }}>New accounts must be approved by the OdooTec Demos administrator before you can sign in.</div>
  </AuthLayout>;
}

const requestSteps = Object.assign(['Request account', 'Confirm your email', 'Administrator approval', 'Sign in and create demos'], {});
function Steps(now) { return Object.assign([...requestSteps], { now }); }

export function RequestAccount({ domain }) {
  const [sent, setSent] = useState('');
  const [state, submit] = useSubmit(async form => {
    await api('/accounts', { method:'POST', body:{ fullName:form.get('fullName'), email:form.get('email'), password:form.get('password') } });
    setSent(String(form.get('email')));
  });
  return <AuthLayout title="Request a consultant account." steps={Steps(sent ? 1 : 0)}
    text="Verify your email, then the administrator approves your account. You will get an email when you can sign in.">
    {sent ? <div className="card waiting">
      <div className="icon" aria-hidden="true">✉</div>
      <h2 style={{ marginBottom:8 }}>Check your email</h2>
      <p className="muted">If <b>{sent}</b> can request an account, we sent a confirmation link. It works for 24 hours.</p>
      <p><Link to="/sign-in">Back to sign in</Link></p>
    </div> : <>
      <p className="eyebrow">OdooTec Demos</p><h2 style={{ marginBottom:6 }}>Request an account</h2>
      <p className="muted" style={{ marginTop:0 }}>Only <b>@{domain}</b> work emails can request an account. Without one, ask an
        OdooTec administrator to invite you.</p>
      <form onSubmit={submit}>
        <ErrorNotice message={state.error}/>
        <Field label="Full name" id="fullName"><input className="input" id="fullName" name="fullName" autoComplete="name" required minLength={2} maxLength={100}/></Field>
        <Field label="Work email" id="email"><input className="input" id="email" name="email" type="email" autoComplete="email" required placeholder={'name@' + domain}/></Field>
        <Field label="Password" id="password" hint="12–128 characters."><input className="input" id="password" name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={128}/></Field>
        <button className="btn primary block" disabled={state.busy}>{state.busy ? 'Sending…' : 'Request account'}</button>
      </form>
      <p style={{ textAlign:'center', marginTop:20 }} className="muted">Already approved? <Link to="/sign-in">Sign in</Link></p>
    </>}
  </AuthLayout>;
}

export function Waiting({ email }) {
  return <AuthLayout title="Request a consultant account." steps={Steps(2)}
    text="Verify your email, then the administrator approves your account. You will get an email when you can sign in.">
    <div className="card waiting">
      <div className="icon" aria-hidden="true">⏳</div>
      <h2 style={{ marginBottom:8 }}>Waiting for approval</h2>
      <p className="muted">Your email {email ? <b>{email}</b> : null} is confirmed. The administrator has been notified and will review your request.</p>
      <Pill tone="warn" dot>Pending approval</Pill>
      <p className="muted" style={{ fontSize:13, marginTop:20 }}>You can't sign in until your account is approved. We'll email you.</p>
      <p><Link to="/sign-in">Back to sign in</Link></p>
    </div>
  </AuthLayout>;
}

export function VerifyEmail({ onPending }) {
  // The emailed link and the password chosen in the request together confirm it (security audit run 5).
  const [token] = useState(fragment);
  useEffect(() => { history.replaceState(null, '', '/verify-email'); }, []);
  const [state, submit] = useSubmit(async form => {
    const result = await api('/accounts/verify', { method:'POST', body:{ token, password:form.get('password') } });
    onPending(result.email);
  });
  return <AuthLayout title="Confirm your email." text="Enter the password you chose when you requested the account.">
    <form onSubmit={submit}>
      <ErrorNotice message={state.error}/>
      <Field label="Password" id="password"><input className="input" id="password" name="password" type="password" autoComplete="current-password" required autoFocus/></Field>
      <button className="btn primary block" disabled={state.busy}>Confirm account request</button>
    </form>
    <p><Link to="/request-account">Request an account again</Link></p>
  </AuthLayout>;
}

export function ForgotPassword() {
  const [sent, setSent] = useState(false);
  const [state, submit] = useSubmit(async form => { await api('/password/request', { method:'POST', body:{ email:form.get('email') } }); setSent(true); });
  return <AuthLayout title="Reset your password." text="We email a link that works for 30 minutes.">
    {sent ? <p className="success">If the email has an account, a reset link is on its way.</p> : <form onSubmit={submit}>
      <h2 style={{ marginBottom:16 }}>Forgot password</h2>
      <ErrorNotice message={state.error}/>
      <Field label="Email" id="email"><input className="input" id="email" name="email" type="email" required/></Field>
      <button className="btn primary block" disabled={state.busy}>Send reset link</button>
    </form>}
    <p style={{ textAlign:'center', marginTop:20 }}><Link to="/sign-in">Back to sign in</Link></p>
  </AuthLayout>;
}

export function ResetPassword() {
  const [token] = useState(fragment);
  const [done, setDone] = useState(false);
  useEffect(() => { history.replaceState(null, '', '/reset-password'); }, []);
  const [state, submit] = useSubmit(async form => { await api('/password/reset', { method:'POST', body:{ token, password:form.get('password') } }); setDone(true); });
  return <AuthLayout title="Choose a new password." text="Your other sessions are signed out.">
    {done ? <p className="success">Password changed. <Link to="/sign-in">Sign in</Link></p> : <form onSubmit={submit}>
      <ErrorNotice message={state.error}/>
      <Field label="New password" id="password" hint="12–128 characters."><input className="input" id="password" name="password" type="password" autoComplete="new-password" required minLength={12}/></Field>
      <button className="btn primary block" disabled={state.busy}>Change password</button>
    </form>}
  </AuthLayout>;
}

export function AcceptInvitation({ onSignedIn }) {
  const [token] = useState(fragment);
  const [invitation, setInvitation] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    history.replaceState(null, '', '/accept-invitation');
    api('/invitations/lookup', { method:'POST', body:{ token } }).then(result => setInvitation(result.invitation), failure => setError(failure.message));
  }, []);
  const [state, submit] = useSubmit(async form => {
    const result = await api('/invitations/accept', { method:'POST', body:{ token, fullName:form.get('fullName'), password:form.get('password') } });
    await onSignedIn(result.account.role);
  });
  const consultant = invitation?.role === 'consultant';
  return <AuthLayout title={consultant ? 'Consultant invitation.' : 'Administrator invitation.'}
    text={consultant ? 'Choose a password to start creating Odoo demos. Google Authenticator is optional; you can turn it on later in your profile.' :
      'Choose a password, then set up Google Authenticator. Administrators always sign in with a code.'}>
    <ErrorNotice message={error || state.error}/>
    {invitation && <form onSubmit={submit}>
      <p className="muted">{invitation.invitedBy || 'An administrator'} invited <b>{invitation.email}</b>.</p>
      <Field label="Full name" id="fullName"><input className="input" id="fullName" name="fullName" defaultValue={invitation.fullName || ''} required/></Field>
      <Field label="Password" id="password" hint="12–128 characters."><input className="input" id="password" name="password" type="password" autoComplete="new-password" required minLength={12}/></Field>
      <button className="btn primary block" disabled={state.busy}>Accept invitation</button>
    </form>}
  </AuthLayout>;
}

export function RecoveryCodes({ codes, onDone }) {
  return <div>
    <h2 style={{ marginBottom:8 }}>Save your recovery codes</h2>
    <p className="muted">Each code works once if you lose your phone. They are shown only now.</p>
    <div className="codes">{codes.map(code => <span key={code}>{code}</span>)}</div>
    <div className="modal-actions" style={{ justifyContent:'flex-start' }}>
      <button className="btn" type="button" onClick={() => navigator.clipboard?.writeText(codes.join('\n'))}>Copy codes</button>
      <button className="btn primary" type="button" onClick={onDone}>I saved them</button>
    </div>
  </div>;
}

// Enrollment: scan the QR code, confirm one code, keep the recovery codes.
export function Enroll({ onDone, intro }) {
  const [setup, setSetup] = useState(null);
  const [codes, setCodes] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/mfa/setup', { method:'POST', body:{} }).then(setSetup, failure => setError(failure.message)); }, []);
  const [state, submit] = useSubmit(async form => {
    const result = await api('/mfa/enable', { method:'POST', body:{ code:String(form.get('code')).replace(/\s/g, '') } });
    setCodes(result.recoveryCodes);
  });
  if (codes) return <RecoveryCodes codes={codes} onDone={onDone}/>;
  return <div>
    <p className="eyebrow">Two-step verification</p><h2 style={{ marginBottom:6 }}>Set up Google Authenticator</h2>
    <p className="muted" style={{ marginTop:0 }}>{intro || 'Scan the code with Google Authenticator (or another authenticator app), then enter the 6-digit code.'}</p>
    <ErrorNotice message={error || state.error}/>
    {setup && <>
      <img className="qr" src={setup.qr} alt="QR code for the authenticator app"/>
      <p className="muted" style={{ fontSize:12, textAlign:'center' }}>Can't scan? Enter this key: <code>{setup.secret}</code></p>
      <form onSubmit={submit}>
        <Field label="6-digit code" id="code"><input className="input otp" id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required/></Field>
        <button className="btn primary block" disabled={state.busy}>Turn on</button>
      </form>
    </>}
  </div>;
}

export function MfaStep({ session, onVerified }) {
  const [recovery, setRecovery] = useState(false);
  const [state, submit] = useSubmit(async form => {
    const value = String(form.get('code'));
    await api('/mfa/verify', { method:'POST', body:recovery ? { recoveryCode:value } : { code:value.replace(/\s/g, '') } });
    await onVerified();
  });
  const signOut = async () => { await api('/session', { method:'DELETE' }); location.assign('/sign-in'); };
  const admin = session.account.role === 'admin';
  return <AuthLayout title={admin ? 'Administrator verification.' : 'Two-step verification.'}
    text={admin ? 'The administrator account always needs a code from Google Authenticator. Recovery codes are issued once when the authenticator is set up.' :
      'Your account has sign-in codes turned on.'}>
    {!session.mfa.enrolled ? <Enroll onDone={onVerified} intro="Administrators always sign in with a code. Scan this QR code with Google Authenticator, then enter the 6-digit code."/> : <>
      <p className="eyebrow">Two-step verification</p><h2 style={{ marginBottom:6 }}>Enter your code</h2>
      <p className="muted" style={{ marginTop:0 }}>{recovery ? 'Enter one of your unused recovery codes.' :
        <>Open Google Authenticator and enter the 6-digit code for <b>OdooTec Demos ({session.account.email})</b>.</>}</p>
      <form onSubmit={submit} key={recovery ? 'recovery' : 'code'}>
        <ErrorNotice message={state.error}/>
        <input className={'input' + (recovery ? ' mono' : ' otp')} name="code" aria-label={recovery ? 'Recovery code' : '6-digit code'} autoFocus required
          inputMode={recovery ? 'text' : 'numeric'} autoComplete="one-time-code" style={{ margin:'16px 0 20px' }}/>
        <button className="btn primary block" disabled={state.busy}>Verify</button>
      </form>
      <p style={{ textAlign:'center', marginTop:18 }}><button className="link" type="button" onClick={() => setRecovery(!recovery)}>
        {recovery ? 'Use a code from the app' : 'Use a recovery code'}</button></p>
    </>}
    <p style={{ textAlign:'center' }}><button className="link" type="button" onClick={signOut}>Sign out</button></p>
  </AuthLayout>;
}

export const goSignIn = () => navigate('/sign-in');
