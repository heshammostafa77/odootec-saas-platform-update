// Signed-out portal home: OdooTec Cloud Platform landing with GitHub sign-in.
import {Icon, ThemeToggle, logoUrl} from './console/ui';
import './landing.css';

const flow = ['Development', 'Staging', 'Production'];

// Product features as they work today. Development branches are checked on a fresh database; only Production
// and Staging run as live environments.
const features: Array<{icon: string; title: string; text: string}> = [
  {icon: 'layers', title: 'Branches become environments', text: 'Connect a GitHub repository. Production and Staging run as live Odoo environments, each with its own database and address. Development branches are built and tested on a fresh database with every push.'},
  {icon: 'check', title: 'Checks on every push', text: 'Every commit is built and tested, with the full build log in Builds. Production and configured Staging branches update automatically once checks pass, with a fresh backup taken first.'},
  {icon: 'mail', title: 'Staging with real data', text: 'Staging runs on a neutralised copy of your Production data: outgoing email, scheduled actions and integrations are switched off, and the emails Odoo would send appear in the Mails tab.'},
  {icon: 'merge', title: 'Merge, promote and roll back', text: 'Drag a branch onto another to merge it, and promote tested work to Production. If a release misbehaves, roll Production back to the previous release.'},
  {icon: 'database', title: 'Backups, restore and import', text: 'Daily backups kept as 7 daily, 4 weekly and 3 monthly copies, plus one before every update. Back up on demand, download, restore, or import your own database as a ZIP or over SFTP.'},
  {icon: 'terminal', title: 'Logs, Monitor and Shell', text: 'Follow Odoo logs live, watch CPU, memory and storage, and open a browser Shell with the Odoo shell and psql. Connect as any Odoo user to reproduce what they see.'},
  {icon: 'users', title: 'Your team, your roles', text: 'Invite collaborators by GitHub username as Admin or Developer. Developers work on Staging while Production stays hidden, and project activity is listed in Audit Logs.'},
  {icon: 'gauge', title: 'Sized for Production', text: 'Choose the CPU and memory of Production, grow its disks as your data grows, and tune Odoo workers from Settings.'},
  {icon: 'grid', title: 'Community, Enterprise or managed', text: 'Choose the Odoo version and edition per project; Enterprise uses your own Odoo licence. Or let OdooTec run a ready-made managed Odoo subscription for you.'},
];

const steps: Array<[string, string]> = [
  ['Sign in with GitHub', 'Use your GitHub account; the platform only sees the repositories you allow.'],
  ['Create a project', 'Pick an existing repository or start a new one, then choose the Odoo version and edition. Production is created and backed up for you.'],
  ['Develop on branches', 'Every push to a Development branch is built and tested on a fresh database, with the results in Builds.'],
  ['Test on Staging', 'Promote work to a Staging branch running on a neutralised copy of Production data. Invite your team to test it.'],
  ['Release to Production', 'Merge to Production when it is ready. Checks run first, a backup is taken, and you can roll back if needed.'],
];

// Customer-facing security summary. Every statement must match the Infrastructure Security Overview v1.3
// (docs/reports/infrastructure-security/report.html). Never add internal names, addresses or versions here,
// and never present a roadmap item (Section 7 of the report) as done.
const security: Array<{icon: string; title: string; points: string[]}> = [
  {icon: 'layers', title: 'Isolated environments', points: [
    'Each Production and Staging environment has its own Odoo, its own PostgreSQL database and its own randomly generated credentials.',
    'Network traffic is denied by default. An environment reaches only its own database; environments cannot reach one another.',
    'The Odoo database manager is switched off and cannot be turned back on.',
  ]},
  {icon: 'lock', title: 'Encrypted in transit', points: [
    'Only TLS 1.2 and TLS 1.3 are accepted, with publicly trusted certificates that renew automatically.',
    'HTTP is redirected to HTTPS, and HSTS is set for one year.',
    'Traffic to the database and to backup storage is encrypted too.',
  ]},
  {icon: 'database', title: 'Backups nobody can erase', points: [
    'Every database is backed up daily and before every update, and customer backups are kept for up to three months.',
    'Backups are versioned and locked for 14 days: nobody can delete or overwrite them, not even an administrator.',
    'Encrypted offline copies are kept on separate media, and you can restore from the portal.',
  ]},
  {icon: 'key', title: 'Access you control', points: [
    'Sign in with GitHub. Access is granted per project and role, bound to your GitHub account ID.',
    'OdooTec administrator accounts require multi-factor authentication. Signing out ends the session on the server.',
    'Odoo blocks an address for 60 seconds after 5 failed sign-ins, and each environment caps sign-in attempts.',
    'On managed subscriptions, signing in as another Odoo user, runtime access and backups are reserved for OdooTec administrators.',
  ]},
  {icon: 'terminal', title: 'Audited support access', points: [
    'Every Shell session is recorded, including the commands typed.',
    'Input the terminal does not show, such as passwords, is never recorded.',
    'A session ends if its record is full or cannot be saved.',
  ]},
  {icon: 'shield', title: 'Hardened workloads and supply chain', points: [
    'Odoo runs as a non-root user with no extra privileges and no access to the cluster.',
    'Only approved application images, pinned by cryptographic digest, may run in customer environments.',
    'Every change is peer reviewed and scanned for leaked secrets and vulnerable dependencies; images with fixable high or critical vulnerabilities are blocked.',
  ]},
  {icon: 'activity', title: 'Verified, not just promised', points: [
    'Each control was checked on the running platform, through configuration reviews and tests of blocked traffic, backups and failover.',
    'The platform source code is audited with a structured security methodology, and every fix ships with regression tests.',
    'The claims in our Security Overview are re-checked against the live platform every month.',
  ]},
];

const securityGlance: Array<[string, string]> = [
  ['TLS 1.2+', 'only, HSTS for one year'],
  ['14 days', 'backup lock nobody can override'],
  ['1 database', 'per environment, own credentials'],
  ['Every Shell', 'session recorded, never passwords'],
];

const responsibility: Array<[string, string[]]> = [
  ['OdooTec takes care of', [
    'Hosting, network security and isolation between customers',
    'Patching, monitoring, backups and recovery',
    'Secure Odoo defaults and audited support access',
  ]],
  ['You manage', [
    'Odoo users, roles and access rights, and removing leavers promptly',
    'Two-factor authentication for your Odoo users, at least administrators and finance',
    'The modules and custom code you install, tested on Staging first',
  ]],
];

const planned = 'Planned with our next platform move: encryption at rest for data volumes, a managed, highly available control plane, and per-address sign-in limits at the edge.';

const faq: Array<[string, string]> = [
  ['Which Odoo versions are supported?', 'Current Odoo releases in Community and Enterprise editions. Enterprise needs your own Odoo Enterprise licence.'],
  ['Where does my Odoo run?', 'On OdooTec Cloud. Each Production and Staging environment has its own database and storage, isolated from other customers.'],
  ['Do I keep control of my code?', 'Yes. Your code stays in your GitHub repository; the platform builds from it and changes your repository only when you ask, for example to merge a branch.'],
  ['Can I bring my existing database?', 'Yes. Upload an Odoo backup ZIP from Backups, or send a large one over SFTP. It is validated first, and the current data is kept in a safety backup before anything is replaced.'],
  ['What can a Developer see?', 'Developers work on Staging: history, builds, logs, monitoring, Shell and Connect. Production, Development branches and project settings stay with project Admins.'],
  ['How is my data protected?', 'Isolated environments, TLS-only connections and daily backups that are locked for 14 days. See Security above, and ask your OdooTec contact for the full Security Overview.'],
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
        <nav aria-label="Sections"><a href="#features">Features</a><a href="#how">How it works</a><a href="#security">Security</a><a href="#faq">FAQ</a></nav>
        <div className="landing-top-actions"><ThemeToggle/>{configured && <a className="landing-signin" href="/github/login" target={live ? undefined : '_blank'} rel="noopener noreferrer">Sign in</a>}</div>
      </header>
      <div className="landing-intro">
        <h1><span>The OdooTec</span> Cloud Platform</h1>
        <ol className="landing-flow" aria-label="Release flow">{flow.map((stage, index) => <li key={stage}>{index > 0 && <Icon name="arrow"/>}{stage}</li>)}</ol>
        <p className="landing-lede">Git-driven hosting for Odoo: every push is built and tested, Staging runs on a copy of your Production data, and Production is backed up every day.</p>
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
      <h2>From first commit to Production in five steps</h2>
      <ol>{steps.map(([title, text], index) => <li key={title}><span>{index + 1}</span><h3>{title}</h3><p>{text}</p></li>)}</ol>
    </section>
    <section id="security" className="landing-section landing-security" aria-labelledby="security-title">
      <p className="landing-eyebrow">Security</p>
      <h2 id="security-title">How your Odoo and your data are protected</h2>
      <p className="landing-sub">Every environment is isolated, every connection is encrypted and every backup is locked. Here is what that means, in plain words, for you and your IT and security team.</p>
      <ul className="landing-glance" aria-label="Security at a glance">{securityGlance.map(([value, text]) => <li key={value}><strong>{value}</strong><span>{text}</span></li>)}</ul>
      <div className="landing-features landing-security-grid">{security.map(block => <article key={block.title}><span className="landing-icon"><Icon name={block.icon}/></span><h3>{block.title}</h3><ul>{block.points.map(point => <li key={point}>{point}</li>)}</ul></article>)}</div>
      <p className="landing-planned"><Icon name="cloud"/><span>{planned}</span></p>
      <h3 className="landing-split-title">Security is shared</h3>
      <div className="landing-split">{responsibility.map(([title, items]) => <div key={title}><h4>{title}</h4><ul>{items.map(item => <li key={item}><Icon name="check"/>{item}</li>)}</ul></div>)}</div>
      <aside className="landing-report" aria-labelledby="security-report">
        <span className="landing-icon"><Icon name="file"/></span>
        <div><h3 id="security-report">Need the details for your security review?</h3><p>Ask your OdooTec contact for the full Infrastructure Security Overview (PDF): every control, how it was verified and what is planned next.</p></div>
        <a className="landing-report-link" href="https://www.odootec.com" target="_blank" rel="noopener noreferrer">Contact OdooTec<span className="sr-only"> (opens odootec.com in a new tab)</span> ↗</a>
      </aside>
    </section>
    <section id="faq" className="landing-section landing-faq">
      <p className="landing-eyebrow">FAQ</p>
      <h2>Questions</h2>
      {faq.map(([question, answer]) => <details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
    </section>
    <footer className="landing-foot"><span>© OdooTec</span><a href="https://www.odootec.com" target="_blank" rel="noopener noreferrer">odootec.com ↗</a></footer>
  </div>;
}
