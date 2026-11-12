import {useRef, useState} from 'react';
import {readJson} from './create-project';
import {useRemote} from './useRemote';

const endpoint = '/api/admin/saas-packages';
type SourceProject = {projectUid: string; name: string; host: string | null; branch: string | null; version: string | null; edition: string | null};
type PackageMapping = {id: string; name: string; projectUid: string | null; revision: string | null};
type Settings = {packages: PackageMapping[]; projects: SourceProject[]};

function parseSettings(value: unknown): Settings {
  const settings = value as Settings | null;
  if (!Array.isArray(settings?.packages) || !Array.isArray(settings?.projects)) {
    throw Error('SaaS package settings are unavailable.');
  }
  return settings;
}

function MappingRow({item, projects, disabled, onSaved}: {
  item: PackageMapping; projects: SourceProject[]; disabled: boolean; onSaved: (message: string) => void;
}) {
  const [selected, setSelected] = useState(item.projectUid ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const project = projects.find(project => project.projectUid === selected);
  const unavailable = !item.projectUid && Boolean(item.revision);
  const changed = selected !== (item.projectUid ?? '') || unavailable;

  async function save() {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      await readJson(await fetch(endpoint + '?' + new URLSearchParams({package: item.id}), {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {'Content-Type': 'application/json', 'X-HMLAB-Project': '1'},
        body: JSON.stringify({projectUid: selected || null, revision: item.revision}),
        signal: AbortSignal.timeout(15000)
      }));
      onSaved(item.name + (selected ? ' source saved.' : ' source cleared.'));
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save the source project.');
    } finally {
      setSaving(false);
      pending.current = false;
    }
  }

  return <form className="saas-package-row" onSubmit={event => { event.preventDefault(); void save(); }}>
    <div>
      <h2>{item.name}</h2>
      <span className="sftp-admin-badge">{item.projectUid ? 'Linked' : unavailable ? 'Source unavailable' : 'Unlinked'}</span>
    </div>
    <div className="saas-project-picker">
      <label htmlFor={'source-' + item.id}>Source project</label>
      <select id={'source-' + item.id} value={selected} onChange={event => setSelected(event.target.value)}
        disabled={saving || disabled}>
        <option value="">No project linked</option>
        {projects.map(project => <option key={project.projectUid} value={project.projectUid}>{project.name}</option>)}
      </select>
      {project && <p>{[project.branch, [project.version, project.edition].filter(Boolean).join(' '), project.host].filter(Boolean).join(' · ')}</p>}
      {error && <p className="status error" role="alert">{error}</p>}
    </div>
    <button className="primary" disabled={!changed || saving || disabled}>
      {saving ? 'Saving…' : 'Save mapping'}
    </button>
  </form>;
}

export function SaasPackages({demo}: {demo: boolean}) {
  const remote = useRemote(endpoint, parseSettings, 0, demo, '', true, 15000);
  const [message, setMessage] = useState('');
  return <section className="sftp-admin" aria-labelledby="saas-package-heading">
    <header className="sftp-admin-heading">
      <h1 id="saas-package-heading">SaaS Packages</h1>
      <p>Choose the HMLAB project that will serve as the source for each OdooTec Store package. Changes apply to future approvals.</p>
    </header>
    {remote.error && <p className="status error" role="alert">{remote.error}</p>}
    {remote.loading && !remote.data && <p role="status">Loading SaaS packages…</p>}
    {message && <p className="sftp-admin-feedback" role="status">{message}</p>}
    {remote.data && <div className="sftp-admin-card saas-package-card">
      {!remote.data.projects.length && <p>No provisioned projects are available to link.</p>}
      {remote.data.packages.map(item => <MappingRow key={item.id + ':' + item.revision} item={item}
        projects={remote.data!.projects} disabled={demo || remote.loading || Boolean(remote.error)}
        onSaved={message => { setMessage(message); void remote.refresh(); }}/>)}
    </div>}
    <button className="link saas-reload" disabled={remote.loading} onClick={() => {
      setMessage('');
      void remote.refresh();
    }}>Reload settings</button>
  </section>;
}
