// Drawn, theme-aware app screens for each SaaS kit (sample data). Everything is sized in em and the
// root scales with its container width, so one design works for heroes, cards and thumbnails.
import React from 'react';

const apps = {
  construction: {app: 'Construction', menu: ['Projects', 'Job Costing', 'Purchase', 'Invoicing'],
    kpis: [['Active projects', '12'], ['Budget used', '68%'], ['Open POs', '23']]},
  property: {app: 'Property', menu: ['Properties', 'Leases', 'Maintenance', 'Owners'],
    kpis: [['Units', '148'], ['Occupancy', '94%'], ['Rent collected', '87%']]},
  fund: {app: 'Fund', menu: ['Investors', 'Capital Calls', 'Portfolio', 'Reporting'],
    kpis: [['AUM', '$248M'], ['Net IRR', '14.2%'], ['Investors', '312']]}
};

function Construction() {
  const rows = [['Foundation', 0, 22, 'done'], ['Structure', 16, 56, 'live'], ['MEP works', 44, 80, 'plan'], ['Finishing', 70, 100, 'plan']];
  const budget = [['Concrete', 82, 76], ['Steel', 64, 70], ['Labour', 71, 58]];
  return <div className="kp-grid">
    <section className="kp-panel kp-gantt"><header><b>Office Tower · Schedule</b><span>Jan – Jun</span></header>
      <div className="kp-months">{['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'].map(m => <span key={m}>{m}</span>)}</div>
      <div className="kp-rows">{rows.map(([name, start, end, state]) => <div className="kp-row" key={name}><span>{name}</span><div><i data-state={state} style={{'--s': start + '%', '--e': end + '%'}}/></div></div>)}
        <div className="kp-today-track"><u style={{left: '52%'}}/></div></div>
    </section>
    <section className="kp-panel kp-budget"><header><b>Budget vs actual</b></header>
      {budget.map(([name, plan, actual]) => <div className="kp-bar" key={name}><span>{name}</span><div><i style={{'--v': plan + '%'}}/><i data-actual style={{'--v': actual + '%'}}/></div></div>)}
      <p className="kp-legend"><em/>Budget <em data-actual/>Actual</p>
    </section>
  </div>;
}

function Property() {
  const states = 'oooovooomooooooovoooooom';
  const leases = [['A-203', 'Nile Foods', '30 d'], ['B-110', 'Delta Clinic', '45 d'], ['C-305', 'M. Adel', '60 d']];
  return <div className="kp-grid">
    <section className="kp-panel kp-units"><header><b>Riverside Tower · Units</b><span>Floor 1–4</span></header>
      <div className="kp-unit-grid">{[...states].map((state, index) => <i key={index} data-state={state}>{String.fromCharCode(65 + Math.floor(index / 6))}{101 + index % 6}</i>)}</div>
      <p className="kp-legend"><em data-state="o"/>Occupied <em data-state="v"/>Vacant <em data-state="m"/>Maintenance</p>
    </section>
    <section className="kp-panel kp-list"><header><b>Lease renewals</b></header>
      {leases.map(([unit, tenant, due]) => <div key={unit}><b>{unit}</b><span>{tenant}</span><em>{due}</em></div>)}
    </section>
  </div>;
}

function Fund() {
  const points = [12, 18, 16, 24, 30, 28, 36, 42, 40, 50, 56, 62];
  const line = points.map((value, index) => `${(index * 100 / (points.length - 1)).toFixed(1)},${(70 - value).toFixed(1)}`).join(' ');
  return <div className="kp-grid">
    <section className="kp-panel kp-chart"><header><b>NAV per unit</b><span>+12.6% YTD</span></header>
      <svg viewBox="0 0 100 72" preserveAspectRatio="none" aria-hidden="true">
        {[18, 36, 54].map(y => <line key={y} x1="0" x2="100" y1={y} y2={y}/>)}
        <polygon points={'0,72 ' + line + ' 100,72'}/><polyline points={line}/>
      </svg>
    </section>
    <section className="kp-panel kp-call"><header><b>Capital call #4</b><span>$12.5M</span></header>
      <div className="kp-progress"><i style={{'--v': '76%'}}/></div><p className="kp-progress-label"><b>76%</b> received</p>
      {[['Atlas Partners', 'Paid'], ['Sinai Family Office', 'Paid'], ['Karma Holdings', 'Due']].map(([name, state]) => <div className="kp-investor" key={name}><span>{name}</span><em data-state={state}>{state}</em></div>)}
    </section>
  </div>;
}

const bodies = {construction: Construction, property: Property, fund: Fund};

export function KitPreview({id, className = ''}) {
  const app = apps[id];
  const Body = bodies[id];
  if (!app) return null;
  return <div className={'kit-preview ' + className} role="img" aria-label={'Sample ' + app.app + ' kit screen: ' + app.kpis.map(([label, value]) => label + ' ' + value).join(', ')}>
    <div className="kp" aria-hidden="true">
      <div className="kp-bar-top"><i/><i/><i/><b>odoo<em>Tec</em></b><span className="kp-app">{app.app}</span>{app.menu.map((item, index) => <span key={item} className={index === 0 ? 'on' : undefined}>{item}</span>)}</div>
      <div className="kp-body">
        <div className="kp-kpis">{app.kpis.map(([label, value]) => <div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
        <Body/>
      </div>
    </div>
  </div>;
}

// Home hero: the three kits as overlapping app windows.
export function KitStack() {
  return <div className="kit-stack" role="img" aria-label="Sample screens of the Construction, Property Management and Fund Management kits">
    <KitPreview id="property" className="stack-back"/>
    <KitPreview id="fund" className="stack-mid"/>
    <KitPreview id="construction" className="stack-front"/>
  </div>;
}
