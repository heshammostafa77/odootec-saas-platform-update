// OdooTec Console building blocks for the portal (same look as the Store admin).
import {useEffect, useState, type CSSProperties, type ReactNode} from 'react';
import logoUrl from './odootec-logo.png';

export {logoUrl};

// Theme: follows the system setting until the user picks light or dark with the moon/sun button;
// the choice is kept per browser. Applied at import time so the first paint uses it.
const themeKey = 'console-theme';
const storedTheme = (): 'light' | 'dark' | '' => {
  try { const value = localStorage.getItem(themeKey); return value === 'light' || value === 'dark' ? value : ''; } catch { return ''; }
};
const systemDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
if (typeof document !== 'undefined') { const theme = storedTheme(); if (theme) document.documentElement.dataset.theme = theme; }

export function ThemeToggle() {
  const [theme, setTheme] = useState(storedTheme);
  const [system, setSystem] = useState(systemDark);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const query = matchMedia('(prefers-color-scheme: dark)'), update = () => setSystem(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  const dark = theme ? theme === 'dark' : system;
  const toggle = () => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(themeKey, next); } catch { /* storage unavailable: applies to this page only */ }
    setTheme(next);
  };
  const label = dark ? 'Use light theme' : 'Use dark theme';
  return <button type="button" className="icon-button theme-toggle" onClick={toggle} title={label}><Icon name={dark ? 'sun' : 'moon'} label={label}/></button>;
}
// Sign out: same-origin POST to the portal, which clears the session cookie and returns to /projects.
export function SignOutForm({compact = false}: {compact?: boolean}) {
  return <form className="sign-out-form" method="post" action="/github/logout">
    <button type="submit" className={compact ? 'icon-button sign-out-button' : 'sign-out-button'} title="Sign out">
      <Icon name="logout" label={compact ? 'Sign out' : undefined}/>{compact ? null : 'Sign out'}</button>
  </form>;
}
export function AccountMenu({user}: {user: string}) {
  return <details className="site-menu account-menu"><summary aria-label={'Account: ' + user}><Avatar name={user} small/><span className="account-name">{user}</span></summary>
    <div className="site-menu-panel"><p className="account-menu-who">Signed in with GitHub as <strong>{user}</strong></p><SignOutForm/></div>
  </details>;
}

const iconPaths: Record<string, string[]> = {
  inbox:['M22 12h-6l-2 3h-4l-2-3H2','M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z'],
  bell:['M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9','M10.3 21a1.94 1.94 0 0 0 3.4 0'],
  users:['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2','M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z','M22 21v-2a4 4 0 0 0-3-3.87','M16 3.13a4 4 0 0 1 0 7.75'],
  activity:['M22 12h-4l-3 9L9 3l-3 9H2'],
  refresh:['M21 12a9 9 0 1 1-3-6.7L21 8','M21 3v5h-5'],
  sliders:['M4 21v-7','M4 10V3','M12 21v-9','M12 8V3','M20 21v-5','M20 12V3','M1 14h6','M9 8h6','M17 16h6'],
  layers:['m12 2 10 5-10 5L2 7z','m2 17 10 5 10-5','m2 12 10 5 10-5'],
  plus:['M12 5v14','M5 12h14'],
  external:['M15 3h6v6','M10 14 21 3','M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'],
  logout:['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4','m16 17 5-5-5-5','M21 12H9'],
  sun:['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z','M12 2v2','M12 20v2','m4.93 4.93 1.41 1.41','m17.66 17.66 1.41 1.41','M2 12h2','M20 12h2','m6.34 17.66-1.41 1.41','m19.07 4.93-1.41 1.41'],
  arrow:['M5 12h14','m13 6 6 6-6 6'],
  moon:['M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z'],
  menu:['M4 6h16','M4 12h16','M4 18h16'],
  search:['M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16z','m21 21-4.3-4.3'],
  chevronRight:['m9 18 6-6-6-6'],
  chevronLeft:['m15 18-6-6 6-6'],
  arrowUp:['M12 19V5','m5 12 7-7 7 7'],
  arrowDown:['M12 5v14','m19 12-7 7-7-7'],
  alert:['M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z','M12 9v4','M12 17h.01'],
  bag:['M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z','M3 6h18','M16 10a4 4 0 0 1-8 0'],
  shield:['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'],
  database:['M3 5c0 1.66 4 3 9 3s9-1.34 9-3-4-3-9-3-9 1.34-9 3','M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5','M3 12c0 1.66 4 3 9 3s9-1.34 9-3'],
  file:['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z','M14 2v6h6','M16 13H8','M16 17H8'],
  trash:['M3 6h18','M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6','M10 11v6','M14 11v6','M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2'],
  grid:['M3 3h7v7H3z','M14 3h7v7h-7z','M14 14h7v7h-7z','M3 14h7v7H3z'],
  pause:['M10 4H6v16h4z','M18 4h-4v16h4z'],
  play:['m6 3 14 9-14 9z'],
  check:['M20 6 9 17l-5-5'],
  cloud:['M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9z'],
  gauge:['m12 14 4-4','M3.34 19a10 10 0 1 1 17.32 0'],
  lock:['M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z','M7 11V7a5 5 0 0 1 10 0v4'],
  key:['M7.5 13a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z','m10.7 14.3 9.8-9.8','m16 8 3 3','m19 5 2 2'],
  terminal:['m4 17 6-6-6-6','M12 19h8'],
  merge:['M6 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6z','M18 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6z','M6 9v12','M6 9a9 9 0 0 0 9 9'],
  mail:['M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z','m22 6-10 7L2 6'],
  box:['M21 8 12 3 3 8v8l9 5 9-5z','m3 8 9 5 9-5','M12 13v8']
};
export function Icon({name, label}: {name: string; label?: string}) {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden={label ? undefined : true} role={label ? 'img' : undefined} aria-label={label}>
    {(iconPaths[name] || []).map(path => <path key={path} d={path}/>)}
  </svg>;
}
const initials = (value: string) => (value || '?').trim().split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || '?';
const hue = (value: string) => [...(value || '')].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 4;
export function Avatar({name, small = false}: {name: string; small?: boolean}) {
  return <span className={'avatar' + (small ? ' small' : '')} data-hue={hue(name)} aria-hidden="true">{initials(name)}</span>;
}
export function PageHead({eyebrow, title, description, actions, meta}: {eyebrow?: string; title: ReactNode; description?: ReactNode; actions?: ReactNode; meta?: ReactNode}) {
  return <div className="page-head">
    <div>{eyebrow && <p className="page-eyebrow">{eyebrow}</p>}<h1>{title}</h1>
      {description && <p className="page-description">{description}</p>}
      {meta && <div className="page-meta">{meta}</div>}
    </div>
    {actions && <div className="page-actions">{actions}</div>}
  </div>;
}
export function EmptyState({icon = 'inbox', title, children, action}: {icon?: string; title: string; children?: ReactNode; action?: ReactNode}) {
  return <div className="empty-state"><Icon name={icon}/><strong>{title}</strong>{children && <p>{children}</p>}{action}</div>;
}
export function Loading({label = 'Loading…', rows = 4}: {label?: string; rows?: number}) {
  return <div className="skeleton" role="status" aria-label={label}>{Array.from({length: rows}, (_, index) => <i key={index}/>)}</div>;
}
const statusTones: Record<string, string> = {ready: 'ok', provisioning: 'info', review: 'warn', suspended: 'warn', failed: 'bad', declined: 'mute', retired: 'mute', expired: 'mute'};
export function StatusBadge({status, label}: {status: string; label: string}) {
  return <span className="badge" data-tone={statusTones[status] || 'mute'}>{label}</span>;
}
const percentOf = (used: number | null, limit: number | null) => used !== null && limit !== null && limit > 0 ? 100 * used / limit : null;
export const meterLevel = (value: number | null) => value === null ? 'none' : value >= 85 ? 'bad' : value >= 65 ? 'warn' : 'ok';
// Used vs limit with a tick for the Kubernetes request; the numbers are always shown as text.
export function Meter({label, used, limit, request = null, format, detail}: {label: string; used: number | null; limit: number | null; request?: number | null; format: (value: number | null) => string; detail?: string}) {
  const percent = percentOf(used, limit);
  const style = {'--v': Math.min(100, percent ?? 0) + '%', ...(request !== null && limit ? {'--r': Math.min(100, 100 * request / limit) + '%'} : {})} as CSSProperties;
  return <div className="meter" data-level={meterLevel(percent)}>
    <div className="meter-text"><b>{format(used)}</b><span>{percent !== null ? Math.round(percent) + '% of ' + format(limit) : detail || (limit !== null ? 'of ' + format(limit) : 'no limit')}</span></div>
    <div className="meter-track" role="img" aria-label={label + ': ' + (percent !== null ? percent.toFixed(1) + '% of limit' : 'limit unavailable')}>
      <i style={style}/>{request !== null && limit ? <u style={style}/> : null}
    </div>
  </div>;
}
