import {useRef, useState} from 'react';
import {readJson} from './create-project';
import {useRemote} from './useRemote';

const endpoint = '/api/admin/saas-packages';
type RepositorySource = {repository: string; ref: string; revision: string; odooRelease: string};
type OdooRelease = {id: string; version: string; edition: string};
type PackageMapping = {id: string; name: string; source: RepositorySource | null; revision: string | null; legacy: boolean};
type Settings = {packages: PackageMapping[]; releases: OdooRelease[]};

function parseSettings(value: unknown): Settings {
  const settings = value as Settings | null;
  if (!Array.isArray(settings?.packages) || !Array.isArray(settings?.releases)) {
    throw Error('SaaS package settings are unavailable.');
  }
  return settings;
}

function MappingRow({item, releases, disabled, onSaved}: {
  item: PackageMapping; releases: OdooRelease[]; disabled: boolean; onSaved: (message: string) => void;
}) {
  const [repository, setRepository] = useState(item.source?.repository ?? '');
  const [ref, setRef] = useState(item.source?.ref ?? '');
  const [odooRelease, setOdooRelease] = useState(item.source?.odooRelease ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const selected = repository.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '').replace(/\.git$/, '');
  const valid = selected ? Boolean(ref.trim() && releases.some(release => release.id === odooRelease)) : Boolean(item.source || item.legacy);

  async function save() {
    if (pending.current || !valid || disabled) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      await readJson(await fetch(endpoint + '?' + new URLSearchParams({package: item.id}), {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {'Content-Type': 'application/json', 'X-HMLAB-Project': '1'},
        body: JSON.stringify({source: selected ? {repository: selected, ref: ref.trim(), odooRelease} : null, revision: item.revision}),
        signal: AbortSignal.timeout(30000)
      }));
      onSaved(item.name + (selected ? ' source saved.' : ' source cleared.'));
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save the source repository.');
    } finally {
      setSaving(false);
      pending.current = false;
    }
  }

  return <form className="saas-package-row" onSubmit={event => { event.preventDefault(); void save(); }}>
    <div>
      <h2>{item.name}</h2>
      <span className="sftp-admin-badge">{item.source ? 'Repository linked' : item.legacy ? 'Legacy project linked' : 'Unlinked'}</span>
    </div>
    <div className="saas-project-picker">
      <label htmlFor={'source-' + item.id}>GitHub repository</label>
      <input id={'source-' + item.id} value={repository} placeholder="owner/repository or GitHub URL"
        onChange={event => setRepository(event.target.value)} disabled={saving || disabled}/>
      {(repository.trim() || item.source) && <div className="saas-repository-fields">
        <label>Branch or commit
          <input value={ref} placeholder="PRD" onChange={event => setRef(event.target.value)} disabled={saving || disabled}/>
        </label>
        <label>Odoo version
          <select value={odooRelease} onChange={event => setOdooRelease(event.target.value)} disabled={saving || disabled}>
            <option value="">Choose a version</option>
            {releases.map(release => <option key={release.id} value={release.id}>{release.version} {release.edition}</option>)}
          </select>
        </label>
      </div>}
      {item.source && <p>Pinned commit <code>{item.source.revision}</code></p>}
      {error && <p className="status error" role="alert">{error}</p>}
    </div>
    <button className="primary" disabled={!valid || saving || disabled}>
      {saving ? 'Saving…' : selected ? 'Pin and save' : item.source || item.legacy ? 'Unlink' : 'Save mapping'}
    </button>
  </form>;
}

export function SaasPackages({demo}: {demo: boolean}) {
  const remote = useRemote(endpoint, parseSettings, 0, demo, '', true, 15000);
  const [message, setMessage] = useState('');
  return <section className="sftp-admin" aria-labelledby="saas-package-heading">
    <header className="sftp-admin-heading">
      <h1 id="saas-package-heading">SaaS Packages</h1>
      <p>Link a GitHub repository to each package. Saving pins its commit for future approvals. New databases install the repository’s initial_database addon.</p>
    </header>
    {remote.error && <p className="status error" role="alert">{remote.error}</p>}
    {remote.loading && !remote.data && <p role="status">Loading SaaS packages…</p>}
    {message && <p className="sftp-admin-feedback" role="status">{message}</p>}
    {remote.data && <div className="sftp-admin-card saas-package-card">
      {remote.data.packages.map(item => <MappingRow key={item.id + ':' + item.revision} item={item}
        releases={remote.data!.releases} disabled={demo || remote.loading || Boolean(remote.error)}
        onSaved={message => { setMessage(message); void remote.refresh(); }}/>)}
    </div>}
    <button className="link saas-reload" disabled={remote.loading} onClick={() => {
      setMessage('');
      void remote.refresh();
    }}>Reload settings</button>
  </section>;
}
