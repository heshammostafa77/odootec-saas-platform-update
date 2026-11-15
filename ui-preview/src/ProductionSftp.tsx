import {useRef, useState} from 'react';
import {object} from './branch-history';
import {readJson} from './create-project';
import {useRemote} from './useRemote';

const endpoint = '/api/admin/production-sftp';

function parseSettings(value: unknown) {
  const data = object(value);
  if (!Array.isArray(data.projects) || !Array.isArray(data.keys) ||
      !data.keys.every(key => typeof key === 'string' && /^SHA256:[A-Za-z0-9+/]{43}$/.test(key))) {
    throw Error('Production SFTP settings are unavailable.');
  }
  const projects = data.projects.map(value => {
    const {project, name, branch, revision, eligible, selected, configurable} = object(value);
    if (typeof project !== 'string' || typeof name !== 'string' || typeof branch !== 'string' ||
        typeof revision !== 'string' || typeof eligible !== 'boolean' ||
        typeof selected !== 'boolean' || typeof configurable !== 'boolean') {
      throw Error('Invalid Production SFTP settings.');
    }
    return {project, name, branch, revision, eligible, selected, configurable};
  });
  return {projects: projects.sort((a, b) => a.name.localeCompare(b.name)), keys: data.keys as string[]};
}

export function ProductionSftp({demo}: {demo: boolean}) {
  const [publicKey, setPublicKey] = useState('');
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState('');
  const [message, setMessage] = useState<{text: string; error?: boolean}>();
  const [revision, refresh] = useState(0);
  const saving = useRef(false);
  const remote = useRemote(endpoint, parseSettings, 0, demo, String(revision), true, 15000);
  const data = remote.data;
  const projects = data?.projects.filter(row =>
    (row.name + ' ' + row.project).toLowerCase().includes(query.trim().toLowerCase())) ?? [];

  async function save(method: 'PATCH' | 'POST', target: string, payload: Record<string, unknown>, success: string) {
    if (saving.current || demo) return;
    saving.current = true;
    setPending(target);
    setMessage(undefined);
    try {
      const url = method === 'PATCH' ? endpoint + '?' + new URLSearchParams({project: target}) : endpoint;
      const result = object(await readJson(await fetch(url, {
        method, credentials: 'same-origin',
        headers: {'Content-Type': 'application/json', 'X-HMLAB-Project': '1'},
        body: JSON.stringify(payload), signal: AbortSignal.timeout(15000),
      })));
      if (method === 'PATCH' ? result.project !== target || result.eligible !== payload.eligible :
          typeof result.fingerprint !== 'string') throw Error('Could not confirm the change.');
      if (method === 'POST') setPublicKey('');
      setMessage({text: success});
    } catch (error) {
      setMessage({text: error instanceof Error ? error.message : 'Could not confirm the change.', error: true});
    } finally {
      refresh(value => value + 1);
      saving.current = false;
      setPending('');
    }
  }

  const disabled = Boolean(pending) || remote.loading || Boolean(remote.error) || demo;
  return <div className="sftp-admin">
    <header className="sftp-admin-heading">
      <h1>Production SFTP</h1>
      <p>Manage which projects can receive Production backup uploads and register the SSH keys you use to upload them.</p>
    </header>
    {remote.error && <p className="status error" role="alert">{remote.error} <button className="link" onClick={() => void remote.refresh()}>Retry</button></p>}
    {!data && remote.loading && <p role="status">Loading Production SFTP settings…</p>}
    {message && <p className={message.error ? 'status error' : 'sftp-admin-feedback'}
      role={message.error ? 'alert' : 'status'}>{message.text}</p>}
    {data && <div className="sftp-admin-grid">
      <section className="sftp-admin-card" aria-labelledby="production-eligibility">
        <h2 id="production-eligibility">Project eligibility</h2>
        <p>Once eligible, a project admin can select the Production branch and set approved source IPs in Project Settings → SSH Access.</p>
        <input type="search" aria-label="Filter projects" placeholder="Filter projects…" value={query}
          onChange={event => setQuery(event.target.value)} />
        <ul className="sftp-admin-list">
          {projects.map(row => <li className="sftp-admin-row" key={row.project}>
            <div className="sftp-admin-project"><strong>{row.name}</strong><span>{row.branch}</span></div>
            <span className={'sftp-admin-badge' + (row.selected ? ' is-active' : row.eligible ? ' is-eligible' : '')}>
              {row.selected ? 'Upload enabled' : row.eligible ? 'Eligible' : 'Staging only'}
            </span>
            <button className="sftp-admin-switch" type="button" role="switch" aria-checked={row.eligible}
              aria-label={'Production SFTP for ' + row.name} disabled={disabled || !row.configurable}
              onClick={() => void save('PATCH', row.project, {eligible: !row.eligible, revision: row.revision},
                row.name + (row.eligible ? ' is now Staging only.' : ' is now eligible for Production SFTP.'))}>
              <span />
            </button>
          </li>)}
        </ul>
        {!projects.length && <p>{query.trim() ? 'No projects match your search.' : 'No provisioned projects.'}</p>}
      </section>
      <section className="sftp-admin-card" aria-labelledby="sftp-account-keys">
        <h2 id="sftp-account-keys">Your SSH public keys</h2>
        <p>Register your existing Ed25519 public key once. It will be available when you create an upload session.</p>
        <form className="sftp-admin-key-form" onSubmit={event => {
          event.preventDefault();
          void save('POST', 'key', {publicKey: publicKey.trim()}, 'SSH public key registered.');
        }}>
          <label htmlFor="sftp-admin-public-key">Ed25519 public key</label>
          <textarea id="sftp-admin-public-key" rows={3} maxLength={200} value={publicKey}
            onChange={event => setPublicKey(event.target.value)} placeholder="ssh-ed25519 …"
            spellCheck={false} required disabled={disabled} />
          <button className="primary" disabled={disabled || !publicKey.trim()}>
            {pending === 'key' ? 'Registering…' : 'Register key'}
          </button>
        </form>
        <h3>Registered fingerprints</h3>
        {data.keys.length ? <ul className="sftp-admin-list sftp-admin-key-list">
          {data.keys.map(key => <li key={key}><code>{key}</code></li>)}
        </ul> : <p>No keys registered for your account.</p>}
      </section>
    </div>}
  </div>;
}
