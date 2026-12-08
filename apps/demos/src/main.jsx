// OdooTec Demos portal: routing between the auth screens, the consultant pages and the admin pages.
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './demos.css';
import logoUrl from './console/odootec-logo.png';
import { AcceptInvitation, ForgotPassword, MfaStep, RequestAccount, ResetPassword, SignIn, VerifyEmail, Waiting } from './auth.jsx';
import { Dashboard, Profile, TemplatesPage } from './consultant.jsx';
import { Activity, AllDemos, Consultants, Overview, Settings, Templates } from './admin.jsx';
import { api, initials, Link, navigate, signOut, usePath, useTheme } from './lib.jsx';
import { afterSignIn } from './sign-in-return.js';

const consultantNav = [['/', 'My demos'], ['/templates', 'Templates'], ['/profile', 'Profile']];
const adminNav = [['/admin', 'Overview'], ['/admin/consultants', 'Consultants'], ['/admin/demos', 'All demos'], ['/admin/templates', 'Templates'],
  ['/admin/settings', 'Settings'], ['/admin/activity', 'Activity']];
const publicPaths = ['/sign-in', '/request-account', '/verify-email', '/forgot-password', '/reset-password', '/accept-invitation', '/waiting'];

function TopBar({ session, path }) {
  const admin = session.account.role === 'admin';
  const [dark, toggle] = useTheme();
  const nav = admin ? adminNav : consultantNav;
  const name = session.account.full_name || session.account.email;
  return <header className="top">
    <img src={logoUrl} alt="OdooTec"/><span className="tag">{admin ? 'Demos · Admin' : 'Demos'}</span>
    <nav aria-label="Main">{nav.map(([to, label]) => <Link key={to} to={to} className={path === to ? 'on' : ''}>{label}</Link>)}</nav>
    <div className="who">
      <button className="btn ghost sm" onClick={toggle} aria-label={dark ? 'Use light theme' : 'Use dark theme'}>{dark ? '☀' : '☾'}</button>
      {admin ? <Link to="/profile" className={path === '/profile' ? 'on' : ''}><span className="avatar" aria-hidden="true">{initials(name)}</span></Link> :
        <span className="avatar" aria-hidden="true">{initials(name)}</span>}
      <span>{admin ? session.account.email : name}</span>
      <button className="btn ghost sm" onClick={signOut}>Sign out</button>
    </div>
  </header>;
}

function App() {
  const path = usePath();
  const [session, setSession] = useState(null);
  const [pendingEmail, setPendingEmail] = useState('');
  const load = async () => setSession(await api('/session'));
  useEffect(() => { void load(); }, []);
  if (!session) return <div className="console"/>;
  const account = session.account;
  const page = (() => {
    if (path === '/verify-email') return <VerifyEmail onPending={email => { setPendingEmail(email); navigate('/waiting'); }}/>;
    if (path === '/reset-password') return <ResetPassword/>;
    if (path === '/accept-invitation') return <AcceptInvitation onSignedIn={async role => { await load(); navigate(role === 'admin' ? '/admin' : '/'); }}/>;
    if (!account) {
      if (path === '/request-account') return <RequestAccount domain={session.allowedDomain}/>;
      if (path === '/forgot-password') return <ForgotPassword/>;
      if (path === '/waiting') return <Waiting email={pendingEmail}/>;
      // Remember the page asked for, so sign-in can open it afterwards (QA report D-02).
      if (path !== '/sign-in') history.replaceState(null, '', path === '/' ? '/sign-in' : '/sign-in?next=' + encodeURIComponent(path));
      return <SignIn onSignedIn={load} onPending={email => { setPendingEmail(email); navigate('/waiting'); }}/>;
    }
    if (session.mfa?.pending) return <MfaStep session={session} onVerified={load}/>;
    const admin = account.role === 'admin';
    // The address bar can still show /sign-in while path keeps the page asked for (replaceState above sends no popstate).
    const signingIn = location.pathname === '/sign-in';
    if (signingIn || publicPaths.includes(path) || (admin && path === '/') || (!admin && path.startsWith('/admin'))) {
      setTimeout(() => navigate(signingIn ? afterSignIn(admin) : admin ? '/admin' : '/', { replace:true }));
      return null;
    }
    const content = admin ? { '/admin':<Overview/>, '/admin/consultants':<Consultants/>, '/admin/demos':<AllDemos/>, '/admin/templates':<Templates/>,
      '/admin/settings':<Settings/>, '/admin/activity':<Activity/>, '/profile':<Profile onChanged={load}/> }[path] :
      { '/':<Dashboard session={session}/>, '/templates':<TemplatesPage/>, '/profile':<Profile onChanged={load}/> }[path];
    return <><TopBar session={session} path={path}/><main>{content || <div className="page"><h1>Page not found</h1><p><Link to={admin ? '/admin' : '/'}>Go back</Link></p></div>}</main></>;
  })();
  return <div className="console">{page}</div>;
}

// A page the browser restores from its back-forward cache shows what it showed before, even after sign-out:
// load it again, so it asks the server who is signed in (QA report D-01).
addEventListener('pageshow', event => { if (event.persisted) location.reload(); });

createRoot(document.getElementById('root')).render(<App/>);
