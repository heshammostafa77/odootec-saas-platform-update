// Shared helpers: API client, routing, data loading, dates, small UI pieces.
import React, { useEffect, useRef, useState } from 'react';

export class ApiError extends Error {
  constructor(message, status, body) { super(message); this.status = status; this.body = body; }
}
// Shown when the browser could not reach the portal at all (QA report D-08), instead of the browser's own
// "Failed to fetch".
export const CONNECTION_LOST = 'Connection lost. Check your network and try again.';
export async function api(path, options = {}) {
  const body = options.body === undefined ? undefined : JSON.stringify(options.body);
  let response;
  try {
    response = await fetch('/api' + path, { ...options, body,
      headers:{ 'X-Demos-Request':'1', ...(body && { 'Content-Type':'application/json' }), ...options.headers } });
  } catch (failure) {
    if (failure?.name === 'AbortError') throw failure;
    throw new ApiError(CONNECTION_LOST, 0, { network:true });
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(data.error || 'Request unavailable.', response.status, data);
  return data;
}

// Sign out, and leave no signed-in page in this tab's history (QA report D-01).
export async function signOut() {
  await api('/session', { method:'DELETE' }).catch(() => null);
  location.replace('/sign-in');
}

// Minimal history routing.
export function navigate(path, { replace = false } = {}) {
  if (location.pathname + location.search + location.hash === path) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', path);
  dispatchEvent(new PopStateEvent('popstate'));
}
export function usePath() {
  // A new object on every change, so the page renders again even when only the address bar caught up with
  // the page already shown (after sign-in returns to the requested page).
  const [state, setState] = useState(() => ({ path:location.pathname }));
  useEffect(() => {
    const update = () => setState({ path:location.pathname });
    addEventListener('popstate', update);
    return () => removeEventListener('popstate', update);
  }, []);
  return state.path;
}
export function Link({ to, className, children }) {
  return <a href={to} className={className} onClick={event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
    event.preventDefault(); navigate(to);
  }}>{children}</a>;
}

export function useData(path, interval = 0) {
  const [state, setState] = useState({ data:null, error:'' });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!path) return undefined;
    let active = true;
    const load = async () => {
      try { const data = await api(path); if (active) setState({ data, error:'' }); }
      catch (failure) { if (active) setState(previous => ({ data:previous.data, error:failure.message })); }
    };
    void load();
    const timer = interval ? setInterval(load, interval) : null;
    return () => { active = false; clearInterval(timer); };
  }, [path, interval, version]);
  return { ...state, reload:() => setVersion(value => value + 1) };
}

// Case-insensitive search across a few text fields; an empty query matches everything.
export function matches(query, ...fields) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  const text = fields.filter(Boolean).join(' ').toLowerCase();
  return words.every(word => text.includes(word));
}

export const shortDate = value => value ? new Intl.DateTimeFormat('en-GB', { day:'numeric', month:'short', year:'numeric' }).format(new Date(value)) : '—';
export const dateTime = value => value ? new Intl.DateTimeFormat('en-GB', { dateStyle:'medium', timeStyle:'short' }).format(new Date(value)) : '—';
export const daysUntil = value => Math.ceil((new Date(value).getTime() - Date.now()) / 86400000);
export const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');
export function relative(value) {
  if (!value) return '—';
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86400000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days + ' days ago';
}
export const initials = text => (text || '?').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('');
export const artClass = id => ['hr','construction','property','fund'].includes(id) ? 'art-' + id :
  id?.startsWith('hr') ? 'art-hr' : id?.startsWith('constr') ? 'art-construction' : id?.startsWith('prop') ? 'art-property' : id?.startsWith('fund') ? 'art-fund' : 'art-other';

export function ErrorNotice({ message, onRetry }) {
  if (!message) return null;
  return <p className="error" role="alert">{message}
    {onRetry && <>{' '}<button type="button" className="btn sm" onClick={onRetry}>Retry</button></>}</p>;
}
export const Loading = () => <p className="muted" role="status">Loading…</p>;

// Run one action at a time: while it runs, more clicks or submits are ignored, so a double-click does not
// send the request twice (QA report D-06). Forms get preventDefault even while busy.
export function useBusy() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const guard = action => async (...args) => {
    args[0]?.preventDefault?.();
    if (running.current) return;
    running.current = true; setBusy(true);
    try { await action(...args); } finally { running.current = false; setBusy(false); }
  };
  return [busy, guard];
}
export function Pill({ tone = 'grey', dot = false, children }) {
  return <span className={'pill ' + tone}>{dot && <span className="dot"/>}{children}</span>;
}
export function Field({ label, hint, hintTone, children, id }) {
  return <div className="field"><label htmlFor={id}>{label}</label>{children}{hint && <span className={'hint ' + (hintTone || '')}>{hint}</span>}</div>;
}
export function Modal({ title, eyebrow, onClose, narrow, children }) {
  useEffect(() => {
    const key = event => event.key === 'Escape' && onClose();
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [onClose]);
  return <div className="shade" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <div className={'modal' + (narrow ? ' narrow' : '')} role="dialog" aria-modal="true" aria-label={title}>
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}<h2>{title}</h2>{children}
    </div>
  </div>;
}

// Status of a demo as the consultant sees it.
export function demoState(demo) {
  if (demo.status === 'ready') {
    const days = daysUntil(demo.expires_at);
    return days <= demo.warning_days ? { tone:'warn', label:'Expires in ' + plural(Math.max(days, 0), 'day') } : { tone:'ok', label:'Ready' };
  }
  return { requested:{ tone:'info', label:'Requested' }, provisioning:{ tone:'info', label:'Provisioning' }, failed:{ tone:'bad', label:'Failed' },
    stopped:{ tone:'grey', label:'Stopped' }, removing:{ tone:'grey', label:'Deleting' }, deleted:{ tone:'grey', label:'Deleted' } }[demo.status] || { tone:'grey', label:demo.status };
}

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export function useTheme() {
  const read = () => { try { return localStorage.getItem('demos-theme'); } catch { return null; } };
  const [theme, setTheme] = useState(read);
  useEffect(() => {
    if (theme) document.documentElement.dataset.theme = theme; else delete document.documentElement.dataset.theme;
    try { theme ? localStorage.setItem('demos-theme', theme) : localStorage.removeItem('demos-theme'); } catch { /* storage unavailable */ }
  }, [theme]);
  const dark = theme ? theme === 'dark' : matchMedia?.('(prefers-color-scheme: dark)').matches;
  return [dark, () => setTheme(dark ? 'light' : 'dark')];
}
