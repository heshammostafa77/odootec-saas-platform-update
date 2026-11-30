// Shared Store helpers: API client, icons and the light/dark theme switch.
import React, { useEffect, useState } from 'react';

export async function api(path, options = {}) {
  const response = await fetch('/api'+path,{...options,headers:{'X-Store-Request':'1',...(options.body && {'Content-Type':'application/json'}),...options.headers}});
  if (response.status === 204 || response.status === 202) return null;
  const data = await response.json();
  // Extra fields (such as needsConfirmation) stay on the error for the caller.
  if (!response.ok) throw Object.assign(new Error(data.error || 'Request unavailable.'), {...data, error: undefined});
  return data;
}

export const iconPaths = {
  arrowRight:['M5 12h14','m13 6 6 6-6 6'],
  building:['M3 21h18','M5 21V7l8-4v18','M19 21V11l-6-4','M9 9v.01','M9 12v.01','M9 15v.01','M9 18v.01'],
  home:['m3 10 9-7 9 7','M5 9v12h14V9','M10 21v-6h4v6'],
  chart:['M3 3v18h18','m7 15 4-4 3 3 6-6'],
  clock:['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z','M12 6v6l4 2'],
  mail:['M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z','m22 6-10 7L2 6'],
  globe:['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z','M2 12h20','M12 2a15 15 0 0 1 0 20','M12 2a15 15 0 0 0 0 20'],
  minus:['M5 12h14'],
  sparkle:['M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z'],
  inbox:['M22 12h-6l-2 3h-4l-2-3H2','M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z'],
  user:['M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2','M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'],
  users:['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2','M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z','M22 21v-2a4 4 0 0 0-3-3.87','M16 3.13a4 4 0 0 1 0 7.75'],
  activity:['M22 12h-4l-3 9L9 3l-3 9H2'],
  refresh:['M21 12a9 9 0 1 1-3-6.7L21 8','M21 3v5h-5'],
  sliders:['M4 21v-7','M4 10V3','M12 21v-9','M12 8V3','M20 21v-5','M20 12V3','M1 14h6','M9 8h6','M17 16h6'],
  layers:['m12 2 10 5-10 5L2 7z','m2 17 10 5 10-5','m2 12 10 5 10-5'],
  plus:['M12 5v14','M5 12h14'],
  external:['M15 3h6v6','M10 14 21 3','M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'],
  logout:['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4','m16 17 5-5-5-5','M21 12H9'],
  sun:['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z','M12 2v2','M12 20v2','m4.93 4.93 1.41 1.41','m17.66 17.66 1.41 1.41','M2 12h2','M20 12h2','m6.34 17.66-1.41 1.41','m19.07 4.93-1.41 1.41'],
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
  gauge:['m12 14 4-4','M3.34 19a10 10 0 1 1 17.32 0']
};

export function Icon({name,label}) {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden={label?undefined:'true'} role={label?'img':undefined} aria-label={label}>
    {(iconPaths[name] || []).map(path=><path key={path} d={path}/>)}
  </svg>;
}

function readTheme() { try { return localStorage.getItem('console-theme'); } catch { return null; } }
export function useTheme() {
  const [theme,setTheme]=useState(readTheme);
  useEffect(()=>{
    if (theme) document.documentElement.dataset.theme=theme; else delete document.documentElement.dataset.theme;
    try { theme ? localStorage.setItem('console-theme',theme) : localStorage.removeItem('console-theme'); } catch { /* storage unavailable */ }
  },[theme]);
  const dark=theme ? theme==='dark' : window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  return [dark,()=>setTheme(dark?'light':'dark')];
}
