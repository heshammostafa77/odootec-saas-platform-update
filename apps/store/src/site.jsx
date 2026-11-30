// Public OdooTec Store: header, home, kit pages, pricing calculator, subscription wizard and the
// sign-in/up layout. Brand colours come from the shared Console tokens (odootec.com palette).
import React, { useEffect, useState } from 'react';
import logoUrl from './console/odootec-logo.png';
import { api, Icon, useTheme } from './ui.jsx';
import { KitPreview, KitStack } from './kit-preview.jsx';
import './site.css';
import { kitPrice, money, priceState, setCurrency, termDiscount, terms } from './prices.js';

export { money };

// Kit descriptions. Prices come from the billing service through /api/prices (prices.js).
export const kits = {
  construction: {
    name: 'Odoo Construction SaaS Kit', short: 'Construction', icon: 'building',
    tagline: 'Projects, budgets and site work in one Odoo.',
    summary: 'Plan projects, control job costs and keep site, purchasing and invoicing connected — from tender to handover.',
    modules: [['Projects & tasks', 'Phases, milestones and Gantt planning for every site.'], ['Job costing & budgets', 'Budget versus actual per project, phase and cost code.'],
      ['Purchase & subcontracting', 'Requests, RFQs and subcontractor orders tied to projects.'], ['Equipment & inventory', 'Materials, stock moves and equipment per site.'],
      ['Progress invoicing', 'Milestone and progress billing with retention.'], ['Site documents', 'Drawings, reports and approvals kept with the project.']],
    audience: ['General contractors', 'Specialty subcontractors', 'Developers and project owners']
  },
  property: {
    name: 'Odoo Property Management Kit', short: 'Property', icon: 'home',
    tagline: 'Units, leases and maintenance without spreadsheets.',
    summary: 'Manage buildings, units and tenants, automate rent invoicing and keep maintenance and owner reporting on track.',
    modules: [['Properties & units', 'Buildings, floors and units with status and availability.'], ['Leases & contracts', 'Terms, renewals and escalations with reminders.'],
      ['Rent invoicing', 'Recurring invoices, payments and collections follow-up.'], ['Maintenance requests', 'Tickets, work orders and vendor assignment.'],
      ['Tenant portal', 'Tenants see invoices and raise requests online.'], ['Owner statements', 'Income, expenses and statements per owner.']],
    audience: ['Property managers', 'Real estate owners', 'Facility management teams']
  },
  fund: {
    name: 'Odoo Fund Management Kit', short: 'Fund', icon: 'chart',
    tagline: 'Investors, capital and portfolio reporting together.',
    summary: 'Track investors and commitments, run capital calls and distributions, and report on portfolio performance from one ledger.',
    modules: [['Investors & commitments', 'Investor records, KYC documents and commitments.'], ['Capital calls & distributions', 'Calls, notices and distributions with allocations.'],
      ['Portfolio tracking', 'Holdings, valuations and investment history.'], ['NAV & reporting', 'Period reporting built on Odoo accounting.'],
      ['Investor portal', 'Statements and documents shared securely.'], ['Accounting & compliance', 'Multi-entity accounting with audit trail.']],
    audience: ['Private equity and VC funds', 'Family offices', 'Real estate funds']
  }
};
export const kitIds = Object.keys(kits);
export { terms };
export function planPrice(kit, seats, term) {
  const list = kitPrice(kit), discount = termDiscount(kit, term), users = Math.max(0, Number(seats) || 0);
  const perUser = list * (1 - discount), monthly = perUser * users;
  return {list, discount, perUser, monthly, total: monthly * term, saved: list * users * term - monthly * term};
}
const monthsLabel = months => months + (months === 1 ? ' month' : ' months');

export function OdooAddress({domain, value, onChange, compact = false}) {
  const [check, setCheck] = useState(null);
  async function checkAddress() {
    const name = value;
    setCheck({name, busy: true});
    try {
      const {available} = await api('/odoo-address?' + new URLSearchParams({name}));
      setCheck({name, ok: available, message: available ? 'Available — reserved for you when your request is approved.' : 'Already taken. Try a different address.'});
    } catch (error) { setCheck({name, ok: false, message: error.message}); }
  }
  const result = check?.name === value ? check : null;
  return <div className="odoo-address">
    <label htmlFor="odoo-subdomain">Odoo login address</label>
    <div className="address-field">
      <span dir="ltr">https://</span>
      <input id="odoo-subdomain" name="odooSubdomain" dir="ltr" value={value} onChange={e => onChange(e.target.value.toLowerCase())}
        pattern="[a-z0-9][a-z0-9\x2d]{1,28}[a-z0-9]" minLength="3" maxLength="30" autoCapitalize="none" spellCheck={false} placeholder="your-company" required/>
      <span dir="ltr">.{domain}</span>
    </div>
    <div className="address-actions">
      <button type="button" className="button" onClick={checkAddress} disabled={Boolean(result?.busy) || !(/^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/).test(value)}>
        {result?.busy ? 'Checking…' : 'Check availability'}</button>
      <small role="status" data-ok={result && !result.busy ? String(Boolean(result.ok)) : undefined}>{result?.busy ? '' : result?.message}</small>
    </div>
    {!compact && <small className="hint">3–30 lowercase letters, digits or hyphens. You can enter your company name in Arabic and choose a Latin spelling here.</small>}
  </div>;
}
export function suggestAddress(company) {
  return company.normalize('NFKD').replace(/\p{Mark}/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '');
}

async function signOut() { try { await api('/session', {method: 'DELETE'}); location.assign('/'); } catch { alert('Could not sign out. Try again.'); } }

export function SiteHeader({account, acceptingRequests}) {
  const [open, setOpen] = useState(false);
  const [dark, toggleTheme] = useTheme();
  const home = location.pathname === '/';
  const link = hash => (home ? '' : '/') + hash;
  return <header className="site-header" data-open={open ? 'true' : undefined}>
    <div className="site-header-inner">
      <a href="/" className="site-brand"><img src={logoUrl} alt="OdooTec" width="95" height="44"/><span>Store</span></a>
      <nav className="site-nav" aria-label="Store">
        <a href={link('#solutions')} onClick={() => setOpen(false)}>Solutions</a>
        <a href={link('#pricing')} onClick={() => setOpen(false)}>Pricing</a>
        <a href={link('#how')} onClick={() => setOpen(false)}>How it works</a>
        <a href={link('#faq')} onClick={() => setOpen(false)}>FAQ</a>
        {account ? account.role === 'admin' && <a className="site-nav-account" href="/admin">Admin dashboard</a>
          : acceptingRequests !== false && <a className="site-nav-account" href="/sign-in">Sign in</a>}
      </nav>
      <div className="site-actions">
        <button type="button" className="icon-button" onClick={toggleTheme} title={dark ? 'Use light theme' : 'Use dark theme'}><Icon name={dark ? 'sun' : 'moon'} label={dark ? 'Use light theme' : 'Use dark theme'}/></button>
        {account ? <>
          {account.role === 'admin' && <a className="site-link" href="/admin">Admin</a>}
          <a className="button primary" href="/account">My subscriptions</a>
          <button type="button" className="icon-button" onClick={signOut} title="Sign out"><Icon name="logout" label="Sign out"/></button>
        </> : acceptingRequests !== false && <>
          <a className="site-link" href="/sign-in">Sign in</a>
          <a className="button primary" href="/request">Get started</a>
        </>}
        <button type="button" className="icon-button site-menu-button" aria-expanded={open} onClick={() => setOpen(value => !value)}><Icon name="menu" label="Menu"/></button>
      </div>
    </div>
  </header>;
}

export function SiteFooter() {
  return <footer className="site-footer"><div className="site-wrap site-footer-grid">
    <div><a href="/" className="site-brand"><img src={logoUrl} alt="OdooTec" width="95" height="44"/></a>
      <p>Odoo vertical SaaS kits, hosted and managed by OdooTec.</p></div>
    <div><h4>Solutions</h4>{kitIds.map(id => <a key={id} href={'/solutions/' + id}>{kits[id].name.replace('Odoo ', '')}</a>)}</div>
    <div><h4>Store</h4><a href="/#pricing">Pricing</a><a href="/#how">How it works</a><a href="/#faq">FAQ</a></div>
    <div><h4>Account</h4><a href="/sign-in">Sign in</a><a href="/create-account">Create account</a><a href="/account">My subscriptions</a></div>
  </div><div className="site-wrap site-footer-base"><span>© OdooTec</span><a href="https://www.odootec.com" target="_blank" rel="noopener noreferrer">odootec.com ↗</a><span>Prices shown are demo prices during the pilot. No payment is collected.</span></div></footer>;
}

function Stepper({value, onChange, min = 1, max = 1000, label}) {
  const set = next => onChange(String(Math.min(max, Math.max(min, Number(next) || min))));
  return <div className="stepper" role="group" aria-label={label}>
    <button type="button" onClick={() => set(Number(value) - 1)} disabled={Number(value) <= min} aria-label="Fewer users"><Icon name="minus"/></button>
    <input type="number" inputMode="numeric" min={min} max={max} value={value} onChange={e => onChange(e.target.value)} onBlur={e => set(e.target.value)} aria-label={label}/>
    <button type="button" onClick={() => set(Number(value) + 1)} disabled={Number(value) >= max} aria-label="More users"><Icon name="plus"/></button>
  </div>;
}

function TermPicker({value, onChange, kit}) {
  return <div className="term-picker" role="radiogroup" aria-label="Subscription period">
    {terms.map(months => [months, termDiscount(kit, months)]).map(([months, discount]) => <button type="button" role="radio" aria-checked={value === months} key={months} onClick={() => onChange(months)}>
      <strong>{months}</strong><span>{months === 1 ? 'month' : 'months'}</span>{discount > 0 && <em>−{Math.round(discount * 100)}%</em>}
    </button>)}
  </div>;
}

function PriceSummary({kit, seats, term, children}) {
  const price = planPrice(kit, seats, term);
  return <div className="price-summary">
    <p className="price-kit"><Icon name={kits[kit].icon}/>{kits[kit].name}</p>
    <div className="price-big"><strong>{money(price.monthly)}</strong><span>/ month</span></div>
    <dl>
      <div><dt>Per user / month</dt><dd>{price.discount > 0 && <s>{money(price.list)}</s>} {money(price.perUser, 2)}</dd></div>
      <div><dt>Users</dt><dd>{Number(seats) || 0}</dd></div>
      <div><dt>Period</dt><dd>{monthsLabel(term)}</dd></div>
      <div className="price-total"><dt>Total for {monthsLabel(term)}</dt><dd>{money(price.total)}</dd></div>
    </dl>
    {price.saved > 0 && <p className="price-save"><Icon name="sparkle"/>You save {money(price.saved)} with a {monthsLabel(term)} plan</p>}
    {children}
    <p className="price-note">Prices exclude {priceState().vatPercent}% VAT · No payment is collected during the pilot.</p>
  </div>;
}

function CurrencySwitch() {
  const {currency} = priceState();
  return <div className="field"><span className="field-label">Currency</span>
    <div className="currency-switch" role="radiogroup" aria-label="Currency">{['SAR', 'USD'].map(code =>
      <button type="button" role="radio" aria-checked={currency === code} key={code} onClick={() => setCurrency(code)}>{code}</button>)}</div></div>;
}

export function PricingCalculator({initialKit = 'construction', lockKit = false}) {
  const [kit, setKit] = useState(initialKit);
  const [seats, setSeats] = useState('10');
  const [term, setTerm] = useState(12);
  const href = '/request?' + new URLSearchParams({solution: kit, seats: String(Number(seats) || 1), term: String(term)});
  return <div className="calculator">
    <div className="calculator-controls">
      {!lockKit && <div className="field"><span className="field-label">Solution</span>
        <div className="kit-switch" role="radiogroup" aria-label="Solution">{kitIds.map(id => <button type="button" role="radio" aria-checked={kit === id} key={id} onClick={() => setKit(id)}>
          <Icon name={kits[id].icon}/><span>{kits[id].short}</span><small>{money(kitPrice(id))}/user</small></button>)}</div></div>}
      <div className="field"><span className="field-label">Number of users</span>
        <div className="users-row"><Stepper value={seats} onChange={setSeats} label="Number of users"/>
          <input className="users-range" type="range" min="1" max="200" value={Math.min(200, Number(seats) || 1)} onChange={e => setSeats(e.target.value)} aria-label="Number of users"/></div></div>
      <div className="field"><span className="field-label">Subscription period</span><TermPicker value={term} onChange={setTerm} kit={kit}/></div>
      <CurrencySwitch/>
    </div>
    <PriceSummary kit={kit} seats={seats} term={term}><a className="button primary block" href={href}>Continue <Icon name="arrowRight"/></a></PriceSummary>
  </div>;
}

const included = [['cloud', 'Hosted and managed', 'Your own Odoo on OdooTec Cloud — we run updates, security and capacity.'],
  ['database', 'Daily backups', 'Automatic backups with restore on request, kept off the server.'],
  ['activity', 'Monitoring', 'Availability, usage and logs for your instance in your account.'],
  ['shield', 'Isolated and secure', 'A separate database and workload for every customer, with HTTPS.'],
  ['globe', 'Your own address', 'Pick your Odoo login address, such as your-company.dev.odootec.com.'],
  ['users', 'Grow anytime', 'Add users or extend your period as your team grows.']];
const steps = [['layers', 'Choose your kit', 'Construction, Property Management or Fund Management.'],
  ['sliders', 'Pick users and period', 'See your price instantly; longer periods save more.'],
  ['globe', 'Reserve your address', 'Create your account and choose your Odoo login address.'],
  ['check', 'Start working', 'We review your request and your Odoo is ready, usually the same day.']];
const faq = [['How is the price calculated?', 'Each kit has a price per user per month. Choose how many users and for how long; 3, 6, 12 and 24-month periods get 5–20% off. Prices shown during the pilot are demo prices.'],
  ['Do I pay now?', 'No. During the pilot no payment is collected. Your request is reviewed by OdooTec before your Odoo is created.'],
  ['How long until my Odoo is ready?', 'After approval your instance is created automatically, usually within minutes. You can follow progress in My subscriptions.'],
  ['Can I change the number of users later?', 'Yes. Contact OdooTec to add users or extend your subscription period.'],
  ['Where is my data stored?', 'On OdooTec Cloud, in a database dedicated to your company, with daily backups.']];

function KitCard({id}) {
  const kit = kits[id];
  return <article className="kit-card">
    <div className="kit-card-media"><KitPreview id={id}/><span className="kit-badge"><Icon name={kit.icon}/>{kit.short}</span></div>
    <div className="kit-card-body">
      <h3>{kit.name}</h3><p>{kit.tagline}</p>
      <ul>{kit.modules.slice(0, 4).map(([name]) => <li key={name}><Icon name="check"/>{name}</li>)}</ul>
      <div className="kit-card-foot"><span className="kit-price"><small>from</small> <strong>{money(kitPrice(id) * (1 - termDiscount(id, 24)))}</strong><small>/user/month</small></span>
        <div><a className="button" href={'/solutions/' + id}>Details</a><a className="button primary" href={'/request?solution=' + id}>Subscribe</a></div></div>
    </div>
  </article>;
}

function Faq() {
  return <section className="site-section" id="faq"><div className="site-wrap site-faq">
    <div><p className="site-eyebrow">FAQ</p><h2>Questions, answered</h2><p className="site-lede">Anything else? Write to OdooTec through <a href="https://www.odootec.com" target="_blank" rel="noopener noreferrer">odootec.com</a>.</p></div>
    <div>{faq.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
  </div></section>;
}

function CtaBand() {
  return <section className="site-wrap cta-band"><div><h2>Your industry. Your Odoo. Ready this week.</h2><p>Pick a kit, choose your users and period, and we take care of the rest.</p></div>
    <a className="button primary large" href="/request">Start your subscription <Icon name="arrowRight"/></a></section>;
}

export function Home() {
  return <>
    <section className="site-hero"><div className="site-wrap site-hero-grid">
      <div className="site-hero-copy">
        <p className="site-eyebrow"><Icon name="sparkle"/>Odoo vertical SaaS by OdooTec</p>
        <h1>Odoo, tailored to <em>your industry</em>.</h1>
        <p className="site-lede">Ready-made Odoo kits for construction, property management and fund management — hosted, monitored and backed up for you. Choose your users and period, and start working.</p>
        <div className="site-hero-actions"><a className="button primary large" href="#solutions">Choose your kit <Icon name="arrowRight"/></a><a className="button large" href="#pricing">See pricing</a></div>
        <ul className="site-trust"><li><Icon name="cloud"/>Hosted Odoo</li><li><Icon name="database"/>Daily backups</li><li><Icon name="clock"/>Ready after approval</li></ul>
      </div>
      <div className="site-hero-visual">
        <KitStack/>
        <div className="hero-chip chip-a"><Icon name="check"/><div><strong>Instance ready</strong><small>acme.dev.odootec.com</small></div></div>
        <div className="hero-chip chip-b"><Icon name="users"/><div><strong>25 users · 12 months</strong><small>{money(planPrice('construction', 25, 12).monthly)} / month</small></div></div>
      </div>
    </div></section>

    <section className="site-section" id="solutions"><div className="site-wrap">
      <div className="section-head"><p className="site-eyebrow">Solutions</p><h2>Three kits. Built on Odoo. Ready for your team.</h2>
        <p className="site-lede">Each kit bundles the Odoo apps, configuration and reports your industry needs, so you start from a working system instead of a blank one.</p></div>
      <div className="kit-grid">{kitIds.map(id => <KitCard key={id} id={id}/>)}</div>
    </div></section>

    <section className="site-section tinted" id="how"><div className="site-wrap">
      <div className="section-head"><p className="site-eyebrow">How it works</p><h2>From choice to a running Odoo in four steps</h2></div>
      <ol className="steps">{steps.map(([icon, title, text], index) => <li key={title}><span className="step-icon"><Icon name={icon}/></span><small>Step {index + 1}</small><h3>{title}</h3><p>{text}</p></li>)}</ol>
    </div></section>

    <section className="site-section" id="pricing"><div className="site-wrap">
      <div className="section-head"><p className="site-eyebrow">Pricing</p><h2>Simple pricing per user, per month</h2>
        <p className="site-lede">Pay only for the users you need. Longer periods cost less per month.</p></div>
      <PricingCalculator/>
      <div className="included">{included.map(([icon, title, text]) => <div key={title}><span className="included-icon"><Icon name={icon}/></span><h3>{title}</h3><p>{text}</p></div>)}</div>
    </div></section>
    <Faq/>
    <CtaBand/>
    <SiteFooter/>
  </>;
}

export function SolutionPage({id}) {
  const kit = kits[id];
  useEffect(() => { document.title = kit.name + ' · OdooTec Store'; }, [kit]);
  return <>
    <section className="site-hero kit-hero"><div className="site-wrap site-hero-grid">
      <div className="site-hero-copy">
        <a className="back-link" href="/#solutions"><Icon name="chevronLeft"/>All solutions</a>
        <p className="site-eyebrow"><Icon name={kit.icon}/>{kit.short} kit</p>
        <h1>{kit.name}</h1>
        <p className="site-lede">{kit.summary}</p>
        <div className="site-hero-actions"><a className="button primary large" href={'/request?solution=' + id}>Subscribe <Icon name="arrowRight"/></a><a className="button large" href="#kit-pricing">Calculate price</a></div>
        <p className="kit-from">From <strong>{money(kitPrice(id) * (1 - termDiscount(id, 24)))}</strong> per user / month with a 24-month plan · {money(kitPrice(id))} monthly</p>
      </div>
      <div className="site-hero-visual"><div className="hero-frame"><KitPreview id={id}/></div></div>
    </div></section>
    <section className="site-section"><div className="site-wrap">
      <div className="section-head"><p className="site-eyebrow">What’s inside</p><h2>Everything a {kit.short.toLowerCase()} team runs on</h2></div>
      <div className="module-grid">{kit.modules.map(([name, text]) => <div key={name}><Icon name="check"/><h3>{name}</h3><p>{text}</p></div>)}</div>
      <div className="audience"><span>Made for</span>{kit.audience.map(item => <em key={item}>{item}</em>)}</div>
    </div></section>
    <section className="site-section tinted" id="kit-pricing"><div className="site-wrap">
      <div className="section-head"><p className="site-eyebrow">Pricing</p><h2>Your price for the {kit.short} kit</h2></div>
      <PricingCalculator initialKit={id} lockKit/>
    </div></section>
    <section className="site-section"><div className="site-wrap">
      <div className="section-head"><p className="site-eyebrow">Other kits</p><h2>Explore other solutions</h2></div>
      <div className="kit-grid two">{kitIds.filter(other => other !== id).map(other => <KitCard key={other} id={other}/>)}</div>
    </div></section>
    <CtaBand/>
    <SiteFooter/>
  </>;
}

const wizardSteps = ['Solution', 'Users & period', 'Your workspace', 'Review'];
export function RequestWizard({account, domain}) {
  const query = new URLSearchParams(location.search);
  const startKit = query.get('solution'), startTerm = Number(query.get('term')), startSeats = Number(query.get('seats'));
  const [kit, setKit] = useState(Object.hasOwn(kits, startKit) ? startKit : 'construction');
  const [term, setTerm] = useState(terms.includes(startTerm) ? startTerm : 12);
  const [seats, setSeats] = useState(String(startSeats >= 1 && startSeats <= 1000 ? Math.floor(startSeats) : 10));
  const [companyName, setCompanyName] = useState(account.company || '');
  const [address, setAddress] = useState(account.odoo_subdomain || suggestAddress(account.company || ''));
  const [step, setStep] = useState(startKit && Object.hasOwn(kits, startKit) ? 1 : 0);
  const [state, setState] = useState({busy: false, error: ''});
  const seatsValid = Number.isInteger(Number(seats)) && Number(seats) >= 1 && Number(seats) <= 1000;
  const workspaceValid = !domain || (companyName.trim().length >= 2 && /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/.test(address));
  const canGo = index => index <= 1 || (index === 2 ? seatsValid : seatsValid && workspaceValid);
  useEffect(() => { document.title = 'New subscription · OdooTec Store'; }, []);
  async function submit() {
    setState({busy: true, error: ''});
    try {
      const {subscription} = await api('/subscriptions', {method: 'POST', body: JSON.stringify({solution: kit, term, seats: Number(seats), ...(domain && {odooSubdomain: address, companyName})})});
      location.assign('/account?subscription=' + subscription.id);
    } catch (error) { setState({busy: false, error: error.message}); }
  }
  const next = event => { event?.preventDefault(); if (step < 3 && canGo(step + 1)) setStep(step + 1); };
  return <main className="wizard site-wrap">
    <div className="wizard-head"><p className="site-eyebrow">New subscription</p><h1>Set up your Odoo</h1>
      <ol className="wizard-steps">{wizardSteps.map((label, index) => <li key={label} data-state={index < step ? 'done' : index === step ? 'current' : undefined}>
        <button type="button" onClick={() => canGo(index) && setStep(index)} disabled={!canGo(index)}><span>{index < step ? <Icon name="check"/> : index + 1}</span>{label}</button></li>)}</ol></div>
    <div className="wizard-grid">
      <form className="wizard-card" onSubmit={next}>
        {step === 0 && <><h2>Which kit fits your business?</h2><p className="muted">You can subscribe to other kits later.</p>
          <div className="kit-options" role="radiogroup" aria-label="Solution">{kitIds.map(id => <button type="button" role="radio" aria-checked={kit === id} key={id} onClick={() => setKit(id)}>
            <KitPreview id={id}/><div><strong>{kits[id].name}</strong><span>{kits[id].tagline}</span><small>{money(kitPrice(id))} per user / month</small></div><i aria-hidden="true"><Icon name="check"/></i></button>)}</div></>}
        {step === 1 && <><h2>How many users, for how long?</h2><p className="muted">Users are the people who sign in to Odoo. Longer periods lower the monthly price.</p>
          <div className="field"><span className="field-label">Number of users</span><div className="users-row"><Stepper value={seats} onChange={setSeats} label="Number of users"/>
            <input className="users-range" type="range" min="1" max="200" value={Math.min(200, Number(seats) || 1)} onChange={e => setSeats(e.target.value)} aria-label="Number of users"/></div>
            {!seatsValid && <small className="field-error">Choose between 1 and 1000 users.</small>}</div>
          <div className="field"><span className="field-label">Subscription period</span><TermPicker value={term} onChange={setTerm} kit={kit}/></div></>}
        {step === 2 && <><h2>Your company workspace</h2><p className="muted">This is the name and address your team uses to sign in to Odoo.</p>
          {domain ? <><label className="field"><span className="field-label">Company name</span><input dir="auto" value={companyName} onChange={e => setCompanyName(e.target.value)} minLength="2" maxLength="100" required/></label>
            <OdooAddress domain={domain} value={address} onChange={setAddress}/></> : <p className="note">Your Odoo address is assigned when your request is approved.</p>}</>}
        {step === 3 && <><h2>Review and submit</h2><p className="muted">Check your choices. OdooTec reviews every request before creating your Odoo.</p>
          <dl className="review-list">
            <div><dt>Solution</dt><dd>{kits[kit].name}</dd><button type="button" className="link-button" onClick={() => setStep(0)}>Change</button></div>
            <div><dt>Users</dt><dd>{seats}</dd><button type="button" className="link-button" onClick={() => setStep(1)}>Change</button></div>
            <div><dt>Period</dt><dd>{monthsLabel(term)}</dd><button type="button" className="link-button" onClick={() => setStep(1)}>Change</button></div>
            {domain && <><div><dt>Company</dt><dd dir="auto">{companyName}</dd><button type="button" className="link-button" onClick={() => setStep(2)}>Change</button></div>
              <div><dt>Odoo address</dt><dd dir="ltr">https://{address}.{domain}</dd><button type="button" className="link-button" onClick={() => setStep(2)}>Change</button></div></>}
            <div><dt>Account</dt><dd dir="ltr">{account.email}</dd></div>
          </dl>
          {state.error && <p className="error" role="alert">{state.error}</p>}</>}
        <div className="wizard-nav">
          {step > 0 ? <button type="button" className="button" onClick={() => setStep(step - 1)}><Icon name="chevronLeft"/>Back</button> : <a className="button" href="/#solutions">Cancel</a>}
          {step < 3 ? <button className="button primary" disabled={!canGo(step + 1)}>Continue <Icon name="arrowRight"/></button>
            : <button type="button" className="button primary" disabled={state.busy || !canGo(3)} onClick={submit}>{state.busy ? 'Submitting…' : 'Submit request'}</button>}
        </div>
      </form>
      <aside className="wizard-summary"><PriceSummary kit={kit} seats={seats} term={term}>
        <ul className="summary-points"><li><Icon name="check"/>Hosted, monitored and backed up</li><li><Icon name="check"/>Reviewed by OdooTec before creation</li><li><Icon name="check"/>Track progress in My subscriptions</li></ul>
      </PriceSummary></aside>
    </div>
  </main>;
}

// Sign-in / sign-up layout: form on one side, brand panel (with the chosen plan on /request) on the other.
export function AuthShell({title, subtitle, children}) {
  const query = new URLSearchParams(location.pathname === '/request' ? location.search : new URLSearchParams(location.search).get('next')?.split('?')[1] || '');
  const kit = Object.hasOwn(kits, query.get('solution') || '') ? query.get('solution') : null;
  const seats = Number(query.get('seats')) || 10, term = Number(query.get('term')) || 12;
  const plan = kit && planPrice(kit, seats, terms.includes(term) ? term : 12);
  return <main className="auth-split">
    <section className="auth-form">{title && <h1>{title}</h1>}{subtitle && <p className="site-lede">{subtitle}</p>}{children}</section>
    <aside className="auth-aside"><div className="auth-aside-inner">
      {kit ? <><p className="site-eyebrow">Your selection</p><h2>{kits[kit].name}</h2>
        <p>{seats} users · {monthsLabel(terms.includes(term) ? term : 12)}</p>
        <p className="auth-price"><strong>{money(plan.monthly)}</strong> / month <small>demo price</small></p>
        <p>Sign in or create your account to finish your request.</p></>
        : <><p className="site-eyebrow">OdooTec Store</p><h2>Odoo for your industry, ready when you are.</h2>
          <ul>{kitIds.map(id => <li key={id}><Icon name={kits[id].icon}/>{kits[id].name}</li>)}</ul></>}
      {kit ? <KitPreview id={kit}/> : <KitStack/>}
    </div></aside>
  </main>;
}
