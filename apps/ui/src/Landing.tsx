// Signed-out portal home: OdooTec Cloud Platform landing with GitHub sign-in.
import {Icon, ThemeToggle, logoUrl} from './console/ui';
import './landing.css';

const flow = ['Development', 'Staging', 'Production'];

const features: Array<{icon: string; title: string; text: string}> = [
  {icon: 'layers', title: 'Branches become environments', text: 'Connect a GitHub repository. Production, Staging and Development branches each get their own Odoo, database and address.'},
  {icon: 'check', title: 'Checks on every push', text: 'Each commit is built and tested. Production and configured Staging branches deploy automatically once checks pass.'},
  {icon: 'database', title: 'Daily backups', text: 'Production is backed up every night with daily, weekly and monthly retention. Download a backup or take one before an update.'},
  {icon: 'activity', title: 'Logs, monitoring and shell', text: 'Follow Odoo logs live, watch CPU, memory and storage, and open a shell or SQL session from the browser.'},
  {icon: 'shield', title: 'Isolated and secure', text: 'Every environment runs in its own Kubernetes workload with its own PostgreSQL, network policies and HTTPS.'},
  {icon: 'grid', title: 'Community and Enterprise', text: 'Choose the Odoo version and edition per project. Bring your own addons; platform modules are installed for you.'},
];

const steps: Array<[string, string]> = [
  ['Sign in with GitHub', 'Use your GitHub account; the platform only sees the repositories you allow.'],
  ['Create a project', 'Pick an existing repository or start a new one, the Odoo version and where it runs.'],
  ['Push and promote', 'Develop on branches, test on Staging, then merge to Production when it is ready.'],
];

const faq: Array<[string, string]> = [
  ['Which Odoo versions are supported?', 'Current Odoo releases in Community and Enterprise editions. Enterprise needs your own Odoo Enterprise licence.'],
  ['Where does my Odoo run?', 'On the OdooTec HMLAB Kubernetes cluster. Each environment has its own database and storage.'],
  ['Do I keep control of my code?', 'Yes. Your code stays in your GitHub repository; the platform builds from it and never pushes to Production on its own.'],
  ['How do I get access?', 'Sign in with GitHub. New projects need an active OdooTec subscription; ask your administrator if you do not see your project.'],
];

function GitHubMark() {
  return <svg className="landing-gh" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.92-.89-1.17-.89-1.17-.73-.5.05-.49.05-.49.8.06 1.23.83 1.23.83.72 1.22 1.87.87 2.33.66.07-.52.28-.87.5-1.07-1.78-.2-3.65-.89-3.65-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.66 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>;
}

// Static, decorative picture of a project workspace (sample names only).
function Preview() {
  const branches: Array<[string, Array<[string, string]>]> = [
    ['Production', [['PRD', 'ok']]],
    ['Staging', [['stg-release', 'ok'], ['stg-migration', 'warn']]],
    ['Development', [['feature/invoice-layout', 'busy'], ['fix/stock-report', 'bad'], ['feature/portal-sign', 'ok']]],
  ];
  const commits: Array<{who: string; when: string; lines: string[]; state: 'ok' | 'bad' | 'busy'}> = [
    {who: 'Mona Adel', when: '12 minutes ago', lines: ['[IMP] invoice: new layout with QR code'], state: 'busy'},
    {who: 'Karim Saleh', when: '1 hour ago', lines: ['[FIX] stock: report totals per warehouse', '[REF] stock: split report helpers'], state: 'ok'},
    {who: 'Mona Adel', when: '3 hours ago', lines: ['[ADD] portal: customer signature step'], state: 'bad'},
  ];
  const label = {ok: 'Checks passed', bad: 'Checks failed', busy: 'Building…'};
  return <div className="landing-preview" aria-hidden="true">
    <div className="lp-chrome"><i/><i/><i/></div>
    <div className="lp-bar"><span className="lp-brand">odoo<b>Tec</b></span><span className="lp-tab on">Branches</span><span className="lp-tab">Builds</span><span className="lp-tab">Settings</span><span className="lp-project">acme-erp ▾</span><span className="lp-me">MA</span></div>
    <div className="lp-body">
      <div className="lp-side"><div className="lp-filter">Filter branches…</div>
        {branches.map(([stage, list]) => <div key={stage} className="lp-stage"><p>{stage}</p>{list.map(([name, state]) => <div key={name} className={'lp-branch' + (name === 'feature/invoice-layout' ? ' on' : '')}><span>{name}</span><i data-state={state}/></div>)}</div>)}
      </div>
      <div className="lp-main">
        <div className="lp-head"><strong>feature/invoice-layout</strong><span className="lp-tools">Clone · Fork · Merge · Delete</span></div>
        <div className="lp-tabs"><span className="on">History</span><span>Logs</span><span>Shell</span><span>Monitor</span><span>Backups</span></div>
        {commits.map((commit, index) => <div key={index} className="lp-commit">
          <span className="lp-avatar">{commit.who.split(' ').map(part => part[0]).join('')}</span>
          <div className="lp-commit-main"><p><b>{commit.who}</b> · {commit.when}</p>{commit.lines.map(line => <code key={line}>{line}</code>)}</div>
          <div className="lp-commit-side"><span data-state={commit.state}>{label[commit.state]}</span>{commit.state === 'ok' && <span className="lp-connect">Connect</span>}</div>
        </div>)}
      </div>
    </div>
  </div>;
}

export function Landing({configured, live, onRefresh}: {configured: boolean; live: boolean; onRefresh: () => void}) {
  const signIn = configured
    ? <a className="landing-cta" href="/github/login" target={live ? undefined : '_blank'} rel="noopener noreferrer"><GitHubMark/>Sign in with GitHub{live ? '' : ' ↗'}</a>
    : <p className="landing-note">A platform administrator needs to connect GitHub before you can sign in.</p>;
  return <div className="landing">
    <section className="landing-hero">
      <div className="landing-sky" aria-hidden="true"/>
      <header className="landing-top">
        <a className="landing-logo" href="/projects"><img src={logoUrl} alt="OdooTec" width="86" height="40"/><span>Platform</span></a>
        <nav aria-label="Sections"><a href="#features">Features</a><a href="#how">How it works</a><a href="#faq">FAQ</a></nav>
        <div className="landing-top-actions"><ThemeToggle/>{configured && <a className="landing-signin" href="/github/login" target={live ? undefined : '_blank'} rel="noopener noreferrer">Sign in</a>}</div>
      </header>
      <div className="landing-intro">
        <h1><span>The OdooTec</span> Cloud Platform</h1>
        <ol className="landing-flow" aria-label="Release flow">{flow.map((stage, index) => <li key={stage}>{index > 0 && <Icon name="arrow"/>}{stage}</li>)}</ol>
        <p className="landing-lede">Git-driven hosting for Odoo: every branch is a live environment, every push is checked, and Production is backed up every night.</p>
        <div className="landing-actions">{signIn}<button className="landing-refresh" type="button" onClick={onRefresh}>I’m signed in — refresh</button></div>
      </div>
    </section>
    <div className="landing-shot"><Preview/></div>
    <section id="features" className="landing-section">
      <p className="landing-eyebrow">Features</p>
      <h2>Everything your Odoo project needs, from first commit to Production</h2>
      <div className="landing-features">{features.map(feature => <article key={feature.title}><span className="landing-icon"><Icon name={feature.icon}/></span><h3>{feature.title}</h3><p>{feature.text}</p></article>)}</div>
    </section>
    <section id="how" className="landing-section landing-how">
      <p className="landing-eyebrow">How it works</p>
      <h2>Three steps to a running platform</h2>
      <ol>{steps.map(([title, text], index) => <li key={title}><span>{index + 1}</span><h3>{title}</h3><p>{text}</p></li>)}</ol>
    </section>
    <section id="faq" className="landing-section landing-faq">
      <p className="landing-eyebrow">FAQ</p>
      <h2>Questions</h2>
      {faq.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
    </section>
    <footer className="landing-foot"><span>© OdooTec</span><a href="https://www.odootec.com" target="_blank" rel="noopener noreferrer">odootec.com ↗</a></footer>
  </div>;
}
