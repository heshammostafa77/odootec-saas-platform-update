import {useState} from 'react';
import {useRemote} from './useRemote';
import {readJson} from './create-project';
import {matchTrial, parseTrials, stateLabel, type TrialAccount} from './trials';

// Owner-only: every GitHub account that used its free trial. Reset trial gives the trial back once
// the trial project no longer exists (the same as the manual reset in the handover notes).
const endpoint = '/api/admin/trials';
const date = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium'});
const day = (value: string | null) => value ? date.format(Date.parse(value)) : '';

export function Trials({demo}: {demo: boolean}) {
  const remote = useRemote(endpoint, parseTrials, 30000, demo, '', true, 15000);
  const [updated, setUpdated] = useState<TrialAccount[] | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const accounts = updated ?? remote.data;
  async function reset(account: TrialAccount) {
    const name = account.login ? '@' + account.login : 'GitHub account ' + account.id;
    if (!window.confirm('Give ' + name + ' a new free trial?')) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const response = await fetch(endpoint, {method: 'DELETE', credentials: 'same-origin', signal: AbortSignal.timeout(15000),
        headers: {'Content-Type': 'application/json', 'X-HMLAB-Project': '1'}, body: JSON.stringify({id: account.id, projects: account.projects.map(p => p.name)})});
      setUpdated(parseTrials(await readJson(response)));
      setMessage(name + ' can start a new free trial.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not reset the trial.'); }
    finally { setBusy(false); }
  }
  const shown = (accounts ?? []).filter(account => matchTrial(account, query));
  return <section className="sftp-admin" aria-labelledby="trials-heading">
    <header className="sftp-admin-heading">
      <h1 id="trials-heading">Trials</h1>
      <p>GitHub accounts that have used their free trial. A trial can be given back once its project has been deleted. A project still running, being deleted or upgraded to a subscription keeps its trial.</p>
    </header>
    {remote.loading && !accounts && <p role="status">Loading trials…</p>}
    {(error || remote.error && !accounts) && <p className="status error" role="alert">{error || remote.error}</p>}
    {message && <p className="sftp-admin-feedback" role="status">{message}</p>}
    {accounts && <div className="sftp-admin-card">
      <div className="trials-toolbar"><h2>Trial accounts <small>({accounts.length})</small></h2>
        <input className="search" type="search" placeholder="Search GitHub user or project" aria-label="Search trials" value={query} onChange={event => setQuery(event.target.value)}/></div>
      {shown.length === 0 ? <p>{query ? 'No trials match your search.' : 'No free trials used yet.'}</p> : <ul className="sftp-admin-list">{shown.map(account =>
        <li className="sftp-admin-row trial-row" key={account.id}>
          <span>{account.login ? <a href={'https://github.com/' + account.login} target="_blank" rel="noopener noreferrer"><strong>@{account.login}</strong></a> : <strong>Unknown login</strong>}<small>GitHub ID {account.id}</small></span>
          <span className="trial-projects">{account.projects.map(project => <span key={project.name}>{project.name} · <em>{stateLabel[project.state]}</em>
            {project.state === 'running' && project.expiresAt && <small> · ends {day(project.expiresAt)}</small>}
            {project.removesAt && <small> · removed {day(project.removesAt)}</small>}</span>)}</span>
          <button type="button" className="link" disabled={busy || !account.canReset}
            title={account.canReset ? undefined : 'Delete the trial project first'} aria-label={'Reset trial for ' + (account.login || account.id)}
            onClick={() => void reset(account)}>Reset trial</button>
        </li>)}</ul>}
    </div>}
  </section>;
}
