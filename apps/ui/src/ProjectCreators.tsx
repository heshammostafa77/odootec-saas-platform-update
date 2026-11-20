import {useState} from 'react';
import {useRemote} from './useRemote';
import {readJson} from './create-project';

// Owner-only: GitHub users who may create their own projects (new repositories only, up to a limit,
// each with a subscription code). They become Admin of the projects they create and of nothing else.
const endpoint = '/api/admin/project-creators';
const date = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium'});

export type Creator = {id: string; login: string; maxProjects: number; used: number; grantedBy: string; grantedAt: string | null};
type Limits = {min: number; max: number; standard: number};
export function parseCreators(value: unknown): {creators: Creator[]; limits: Limits} {
  const data = value as {creators?: unknown; limits?: Partial<Limits>} | null;
  if (!Array.isArray(data?.creators)) throw Error('Project creator settings are unavailable.');
  const limits = data.limits ?? {};
  return {
    limits: {min: Number(limits.min) || 1, max: Number(limits.max) || 20, standard: Number(limits.standard) || 3},
    creators: data.creators.map(item => {
      const c = item as Record<string, unknown>;
      if (typeof c.id !== 'string' || !/^\d+$/.test(c.id) || typeof c.login !== 'string') throw Error('Project creator settings are invalid.');
      return {id: c.id, login: c.login, maxProjects: Number(c.maxProjects), used: Number(c.used) || 0,
        grantedBy: typeof c.grantedBy === 'string' ? c.grantedBy : '', grantedAt: typeof c.grantedAt === 'string' ? c.grantedAt : null};
    })
  };
}
const range = (limits: Limits) => Array.from({length: limits.max - limits.min + 1}, (_, index) => limits.min + index);
const granted = (value: string | null) => { const at = value ? Date.parse(value) : NaN; return Number.isFinite(at) ? date.format(at) : ''; };

export function ProjectCreators({demo}: {demo: boolean}) {
  const remote = useRemote(endpoint, parseCreators, 0, demo, '', true, 15000);
  const [login, setLogin] = useState('');
  const [limit, setLimit] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [updated, setUpdated] = useState<ReturnType<typeof parseCreators> | null>(null);
  const data = updated ?? remote.data;
  const limits = data?.limits ?? {min: 1, max: 20, standard: 3};
  async function save(method: 'POST' | 'PATCH' | 'DELETE', body: Record<string, unknown>, done: string) {
    setBusy(true); setError(''); setMessage('');
    try {
      const response = await fetch(endpoint, {method, credentials: 'same-origin', signal: AbortSignal.timeout(15000),
        headers: {'Content-Type': 'application/json', 'X-HMLAB-Project': '1'}, body: JSON.stringify(body)});
      setUpdated(parseCreators(await readJson(response)));
      if (method === 'POST') setLogin('');
      setMessage(done);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not change project creators.');
    } finally { setBusy(false); }
  }
  return <section className="sftp-admin" aria-labelledby="creators-heading">
    <header className="sftp-admin-heading">
      <h1 id="creators-heading">Project creators</h1>
      <p>Let a GitHub user create their own Odoo projects. They can only create new repositories, each project needs a single-use subscription code, and they become Admin of the projects they create and of nothing else.</p>
    </header>
    <form className="sftp-admin-card" onSubmit={event => { event.preventDefault(); void save('POST', {login: login.trim(), maxProjects: limit || limits.standard}, 'Project creation granted to @' + login.trim() + '.'); }}>
      <h2>Grant project creation</h2>
      <div className="creator-fields">
        <label>GitHub username<input value={login} onChange={event => setLogin(event.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={39} required disabled={busy} placeholder="github-username"/></label>
        <label>Running projects limit<select value={limit || limits.standard} onChange={event => setLimit(Number(event.target.value))} disabled={busy}>
          {range(limits).map(value => <option key={value} value={value}>{value}</option>)}</select></label>
        <button className="primary" disabled={busy || !login.trim()}>Grant access</button>
      </div>
      <p className="status">Revoking stops new projects. Projects the user already created keep running, and you keep full access to all of them.</p>
    </form>
    {remote.loading && !data && <p role="status">Loading project creators…</p>}
    {(error || remote.error && !data) && <p className="status error" role="alert">{error || remote.error}</p>}
    {message && <p className="sftp-admin-feedback" role="status">{message}</p>}
    {data && <div className="sftp-admin-card">
      <h2>Project creators</h2>
      {data.creators.length === 0 ? <p>No project creators yet.</p> : <ul className="sftp-admin-list">{data.creators.map(creator =>
        <li className="sftp-admin-row creator-row" key={creator.id}>
          <span><strong>@{creator.login}</strong><small>{[granted(creator.grantedAt), creator.grantedBy && 'by ' + creator.grantedBy].filter(Boolean).join(' · ')}</small></span>
          <span className="creator-usage">{creator.used} of {creator.maxProjects} projects</span>
          <label className="creator-limit">Limit<select aria-label={'Project limit for ' + creator.login} value={creator.maxProjects} disabled={busy}
            onChange={event => void save('PATCH', {id: creator.id, maxProjects: Number(event.target.value)}, 'Limit for @' + creator.login + ' changed.')}>
            {range(limits).map(value => <option key={value} value={value}>{value}</option>)}</select></label>
          <button type="button" className="link" disabled={busy} aria-label={'Revoke project creation for ' + creator.login}
            onClick={() => void save('DELETE', {id: creator.id}, 'Project creation revoked for @' + creator.login + '.')}>Revoke</button>
        </li>)}</ul>}
    </div>}
  </section>;
}
