import {useState} from 'react';
import {readJson} from './create-project';
import {checkedAgo, creatorAccessUrl, parseCreatorAccess, type CreatorAccess} from './creator-access';

// Shown to a project creator until GitHub confirms they can reach their project's repository.
export function GithubAccessBanner({project, access, onChecked}: {project: string; access: CreatorAccess; onChecked: (access: CreatorAccess) => void}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!access.required || access.githubAccess === 'granted') return null;
  async function check() {
    setBusy(true); setError('');
    try {
      const next = parseCreatorAccess(await readJson(await fetch(creatorAccessUrl(project, true),
        {credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(15000), headers: {Accept: 'application/json'}})));
      onChecked(next);
      if (next.required && next.githubAccess !== 'granted') setError('No access yet. Accept the invitation from GitHub, then check again.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not check GitHub access.'); }
    finally { setBusy(false); }
  }
  return <section className="github-wait" role="status" aria-live="polite">
    <span className="github-wait-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg></span>
    <div className="github-wait-text">
      <h3>Waiting for GitHub access</h3>
      <p>The platform owner needs to add you to <code>{access.repository || 'this project’s repository'}</code>. Until then you can&apos;t clone or push code. GitHub will send you an invitation: accept it, then click <strong>Check again</strong>.</p>
      <p className="github-wait-note">Your project is running. Builds, logs, Shell and Monitor work as usual.</p>
      {error && <p className="github-wait-error">{error}</p>}
    </div>
    <div className="github-wait-actions">
      <button type="button" className="primary" disabled={busy} onClick={() => void check()}>{busy ? 'Checking…' : 'Check again'}</button>
      <small>{checkedAgo(access.checkedAt)}</small>
    </div>
  </section>;
}
