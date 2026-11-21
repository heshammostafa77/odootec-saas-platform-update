import {useState} from 'react';
import {useRemote} from './useRemote';
import {projectsPath} from './ui-location';
import {endOfDay, expiryState, monthLabel, parseSubscriptions, postSubscriptions, subscriptionsEndpoint,
  type Bounds, type IssuedCode, type SubscriptionProject} from './project-subscriptions';

const range = ([min, max]: [number, number]) => Array.from({length: max - min + 1}, (_, index) => min + index);

function NewCode({bounds, defaults}: {bounds: Bounds; defaults: {months: number; staging: number; development: number}}) {
  const [months, setMonths] = useState(defaults.months);
  const [staging, setStaging] = useState(defaults.staging);
  const [development, setDevelopment] = useState(defaults.development);
  const [issued, setIssued] = useState<IssuedCode>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  async function generate() {
    setBusy(true); setError(''); setCopied(false);
    try { setIssued(await postSubscriptions({action: 'issue', months: String(months), staging: String(staging), development: String(development)}) as IssuedCode); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not generate a code.'); }
    finally { setBusy(false); }
  }
  return <form className="sftp-admin-card subscription-new" onSubmit={event => { event.preventDefault(); void generate(); }}>
    <h2>New subscription code</h2>
    <p>The customer enters this code in Create Project. Activation starts the subscription and applies these limits.</p>
    <div className="subscription-fields">
      <label>Duration
        <select value={months} onChange={event => setMonths(Number(event.target.value))} disabled={busy}>
          {range(bounds.months).map(value => <option key={value} value={value}>{monthLabel(value)}</option>)}
        </select>
      </label>
      <label>Staging environments
        <select value={staging} onChange={event => setStaging(Number(event.target.value))} disabled={busy}>
          {range(bounds.staging).map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <label>Development branches
        <select value={development} onChange={event => setDevelopment(Number(event.target.value))} disabled={busy}>
          {range(bounds.development).map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <button className="primary" disabled={busy}>{busy ? 'Generating…' : 'Generate code'}</button>
    </div>
    {error && <p className="status error" role="alert">{error}</p>}
    {issued && <div className="subscription-issued" role="status">
      <code>{issued.code}</code>
      <button type="button" className="link" onClick={() => { void navigator.clipboard?.writeText(issued.code).then(() => setCopied(true)); }}>{copied ? 'Copied' : 'Copy'}</button>
      <span>{monthLabel(issued.months)} · {issued.staging} Staging · {issued.development} Development. Shown once; it is stored only as a hash.</span>
    </div>}
  </form>;
}

function ProjectRow({item, bounds, onChanged}: {item: SubscriptionProject; bounds: Bounds; onChanged: (message: string) => void}) {
  const [staging, setStaging] = useState(item.limits.staging);
  const [development, setDevelopment] = useState(item.limits.development);
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const state = expiryState(item.expiresAt);
  const changedLimits = staging !== item.limits.staging || development !== item.limits.development;
  async function run(action: () => Promise<string>) {
    setBusy(true); setError('');
    try { onChanged(await action()); }
    catch (e) { setError(e instanceof Error ? e.message : 'The request failed. Try again.'); }
    finally { setBusy(false); }
  }
  const saveLimits = () => run(async () => {
    await postSubscriptions({action: 'limits', project: item.name, version: item.version, staging: String(staging), development: String(development)});
    return item.name + ': limits saved.';
  });
  const extend = () => run(async () => {
    await postSubscriptions({project: item.name, expiresAt: item.expiresAt ?? '', newExpiry: endOfDay(date)});
    setDate('');
    return item.name + ': expiry extended.';
  });
  return <article className="subscription-row">
    <div className="subscription-project">
      <h3>{item.name}</h3>
      <div className="subscription-badges">
        <span className="sftp-admin-badge">{item.saas ? 'SaaS instance' : 'Portal project'}</span>
        <span className={'subscription-expiry is-' + state.tone}>{state.label}</span>
        {item.trial && <span className="subscription-expiry is-muted">{item.removesAt ? 'Free trial · removal due ' + new Date(item.removesAt).toLocaleDateString() : 'Free trial'}</span>}
      </div>
      {item.code && <small className="mono">{item.code}</small>}
      {!item.code && item.order && <small>Store subscription <a className="mono" href={projectsPath() + '?' + new URLSearchParams({screen: 'saas-subscriptions', subscription: item.order})}>{item.order}</a></small>}
    </div>
    <div className="subscription-limits">
      <label>Staging
        <select value={staging} onChange={event => setStaging(Number(event.target.value))} disabled={busy}>
          {range(bounds.staging).map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <label>Development
        <select value={development} onChange={event => setDevelopment(Number(event.target.value))} disabled={busy}>
          {range(bounds.development).map(value => <option key={value} value={value}>{value}</option>)}
        </select>
      </label>
      <button type="button" className="secondary" disabled={busy || !changedLimits} onClick={() => void saveLimits()}>Save limits</button>
      <small className="subscription-usage">{item.staging} Staging environment{item.staging === 1 ? '' : 's'} in use</small>
    </div>
    <div className="subscription-extend">
      {item.saas ? <p className="subscription-note">Expiry follows the Store subscription.</p> : <>
        <label>New expiry date
          <input type="date" value={date} min={new Date().toISOString().slice(0, 10)} onChange={event => setDate(event.target.value)} disabled={busy}/>
        </label>
        <button type="button" className="primary" disabled={busy || !date} onClick={() => void extend()}>Extend</button>
      </>}
    </div>
    {error && <p className="status error subscription-error" role="alert">{error}</p>}
  </article>;
}

export function ProjectSubscriptions({demo}: {demo: boolean}) {
  const remote = useRemote(subscriptionsEndpoint, parseSubscriptions, 0, demo, '', true, 15000);
  const [message, setMessage] = useState('');
  const data = remote.data;
  return <section className="sftp-admin" aria-labelledby="subscriptions-heading">
    <header className="sftp-admin-heading">
      <h1 id="subscriptions-heading">Subscriptions</h1>
      <p>Generate subscription codes and manage each project's expiry and environment limits. New projects default to 2 Staging environments and 2 Development branches; Production is always included.</p>
    </header>
    {remote.error && <p className="status error" role="alert">{remote.error}</p>}
    {remote.loading && !data && <p role="status">Loading subscriptions…</p>}
    {data && <NewCode bounds={data.bounds} defaults={data.defaults}/>}
    {message && <p className="sftp-admin-feedback" role="status">{message}</p>}
    {data && <div className="sftp-admin-card subscription-list">
      <h2>Projects</h2>
      {data.projects.length === 0 && <p>No active projects.</p>}
      {data.projects.map(item => <ProjectRow key={item.name + ':' + item.version} item={item} bounds={data.bounds}
        onChanged={text => { setMessage(text); void remote.refresh(); }}/>)}
    </div>}
    <button className="link saas-reload" disabled={remote.loading} onClick={() => { setMessage(''); void remote.refresh(); }}>Reload</button>
  </section>;
}
