import {useEffect, useRef, useState} from 'react';
import {readJson} from './create-project';
import {useRemote} from './useRemote';
import {accountChoices,accountOf,parseRepositoryCatalog,repositoriesOf,type RepositoryCatalog} from './package-sources';

const endpoint = '/api/admin/saas-packages';
type RepositorySource = {repository: string; ref: string; revision: string; odooRelease: string};
type OdooRelease = {id: string; version: string; edition: string};
type PackageMapping = {id: string; name: string; source: RepositorySource | null; revision: string | null; legacy: boolean};
type Commit = {sha: string; message: string; date: string | null};
type CommitPage = {commits: Commit[]; hasMore: boolean};
type Settings = {packages: PackageMapping[]; releases: OdooRelease[]};

function parseSettings(value: unknown): Settings {
  const settings = value as Settings | null;
  if (!Array.isArray(settings?.packages) || !Array.isArray(settings?.releases)) {
    throw Error('SaaS package settings are unavailable.');
  }
  return settings;
}

function MappingRow({item, releases, catalog, disabled, onSaved}: {
  item: PackageMapping; releases: OdooRelease[]; catalog: RepositoryCatalog | null; disabled: boolean; onSaved: (message: string) => void;
}) {
  const [repository, setRepository] = useState(item.source?.repository ?? '');
  const choices = catalog ? accountChoices(catalog) : [];
  const [account, setAccount] = useState(() => {
    const current = accountOf(item.source?.repository ?? '');
    return choices.some(choice => choice.id === current) ? current : choices[0]?.id ?? '';
  });
  const [ref, setRef] = useState(item.source?.ref ?? '');
  const [odooRelease, setOdooRelease] = useState(item.source?.odooRelease ?? '');
  const [commitSha, setCommitSha] = useState('');
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [history, setHistory] = useState<{key: string; data?: CommitPage; error?: string}>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const selected = repository.trim().replace(/^https:\/\/github\.com\//i, '').replace(/\/$/, '').replace(/\.git$/, '');
  const branch = ref.trim();
  const historyKey = JSON.stringify([selected, branch, page, refresh]);
  const commitPage = history?.key === historyKey ? history.data : undefined;
  const historyError = history?.key === historyKey ? history.error : undefined;
  const commit = commitPage?.commits.find(entry => entry.sha === commitSha);
  const valid = selected ? Boolean(commit && releases.some(release => release.id === odooRelease)) : Boolean(item.source || item.legacy);

  useEffect(() => {
    if (disabled || !/^[^/]+\/[^/]+$/.test(selected) || !branch) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const query = new URLSearchParams({repository:selected, ref:branch, page:String(page)});
        const response = await fetch(endpoint + '/commits?' + query, {
          credentials:'same-origin', signal:AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
        });
        const data = await readJson(response) as CommitPage;
        if (!Array.isArray(data?.commits)) throw Error('Commit history is unavailable.');
        if (!controller.signal.aborted) setHistory({key:historyKey, data});
      } catch (error) {
        if (!controller.signal.aborted) setHistory({key:historyKey,
          error:error instanceof Error ? error.message : 'Could not load commits.'});
      }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [selected, branch, page, historyKey, disabled]);

  function resetCommits() {
    setCommitSha('');
    setPage(1);
    setError('');
  }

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
        body: JSON.stringify({source: selected ? {repository: selected, ref: branch, commitSha: commit?.sha, odooRelease} : null, revision: item.revision}),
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
      {catalog ? <div className="saas-repository-fields">
        <label>GitHub account
          <select value={account} disabled={saving || disabled} onChange={event => {
            setAccount(event.target.value);
            if (accountOf(repository) !== event.target.value) { setRepository(''); resetCommits(); }
          }}>
            {choices.map(choice => <option key={choice.id} value={choice.id}>{choice.label}{choice.count ? '' : ' (App not installed)'}</option>)}
          </select>
        </label>
        <label htmlFor={'source-' + item.id}>GitHub repository
          <select id={'source-' + item.id} value={repository} disabled={saving || disabled} onChange={event => {
            const picked = repositoriesOf(catalog, account).find(entry => entry.repository === event.target.value);
            setRepository(event.target.value);
            if (picked?.defaultBranch && !ref.trim()) setRef(picked.defaultBranch);
            resetCommits();
          }}>
            <option value="">{item.source ? 'None (unlink)' : 'Choose a repository'}</option>
            {repository && !repositoriesOf(catalog, account).some(entry => entry.repository === repository) &&
              <option value={repository}>{repository} (current)</option>}
            {repositoriesOf(catalog, account).map(entry => <option key={entry.repository} value={entry.repository}>{entry.repository}</option>)}
          </select>
        </label>
      </div> : <>
        <label htmlFor={'source-' + item.id}>GitHub repository</label>
        <input id={'source-' + item.id} value={repository} placeholder="owner/repository or GitHub URL"
          onChange={event => { setRepository(event.target.value); resetCommits(); }} disabled={saving || disabled}/>
      </>}
      {catalog && account && !repositoriesOf(catalog, account).length &&
        <p className="settings-note">The HMLAB GitHub App is not installed on {choices.find(choice => choice.id === account)?.label ?? account}, or it has no private repositories there.</p>}
      {(repository.trim() || item.source) && <div className="saas-repository-fields">
        <label>Branch or commit
          <input value={ref} placeholder="main" onChange={event => { setRef(event.target.value); resetCommits(); }} disabled={saving || disabled}/>
        </label>
        <label>Odoo version
          <select value={odooRelease} onChange={event => setOdooRelease(event.target.value)} disabled={saving || disabled}>
            <option value="">Choose a version</option>
            {releases.map(release => <option key={release.id} value={release.id}>{release.version} {release.edition}</option>)}
          </select>
        </label>
      </div>}
      {selected && branch && <div className="saas-commit-picker">
        <label>Commit
          <select value={commit?.sha ?? ''} onChange={event => setCommitSha(event.target.value)}
            disabled={!commitPage?.commits.length || saving || disabled}>
            <option value="">{commitPage?.commits.length ? 'Select a commit' : 'No commits loaded'}</option>
            {commitPage?.commits.map(entry => <option key={entry.sha} value={entry.sha}>
              {entry.sha.slice(0,8)} · {entry.message.split(/\r?\n/)[0] || 'No commit message'}{entry.sha === item.source?.revision ? ' (pinned)' : ''}
            </option>)}
          </select>
        </label>
        <div className="saas-commit-actions">
          <button type="button" className="link" disabled={saving || disabled} onClick={() => {
            resetCommits(); setRefresh(value => value + 1);
          }}>Refresh commits</button>
          {page > 1 && <button type="button" className="link" disabled={saving || disabled} onClick={() => {
            setCommitSha(''); setPage(value => value - 1);
          }}>Newer commits</button>}
          {commitPage?.hasMore && <button type="button" className="link" disabled={saving || disabled} onClick={() => {
            setCommitSha(''); setPage(value => value + 1);
          }}>Older commits</button>}
        </div>
        {historyError && <p className="status error" role="alert">{historyError}</p>}
        {!commitPage && !historyError && !disabled && /^[^/]+\/[^/]+$/.test(selected) && <p role="status">Loading commits…</p>}
        {commitPage?.commits.length === 0 && <p role="status">No commits on this page.</p>}
        {commit && <p className="saas-commit-message">{commit.message || 'No commit message'}{commit.date && <small>{new Date(commit.date).toLocaleString()}</small>}</p>}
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
  const sources = useRemote(endpoint + '/repositories', parseRepositoryCatalog, 0, demo, '', true, 30000);
  const [message, setMessage] = useState('');
  return <section className="sftp-admin" aria-labelledby="saas-package-heading">
    <header className="sftp-admin-heading">
      <h1 id="saas-package-heading">SaaS Packages</h1>
      <p>Choose a repository, branch and commit for each package. The saved pin applies to future approvals and appears in Store Admin → Updates for eligible subscriptions.</p>
    </header>
    {remote.error && <p className="status error" role="alert">{remote.error}</p>}
    {remote.loading && !remote.data && <p role="status">Loading SaaS packages…</p>}
    {message && <p className="sftp-admin-feedback" role="status">{message}</p>}
    {sources.error && <p className="status error" role="alert">{sources.error} Type the repository instead.</p>}
    {remote.data && (sources.data || sources.error || demo) && <div className="sftp-admin-card saas-package-card">
      {remote.data.packages.map(item => <MappingRow key={item.id + ':' + item.revision + ':' + (sources.data ? 'list' : 'text')} item={item}
        releases={remote.data!.releases} catalog={sources.data ?? null} disabled={demo || remote.loading || Boolean(remote.error)}
        onSaved={message => { setMessage(message); void remote.refresh(); }}/>)}
    </div>}
    <button className="link saas-reload" disabled={remote.loading} onClick={() => {
      setMessage('');
      void remote.refresh();
      void sources.refresh();
    }}>Reload settings</button>
  </section>;
}
