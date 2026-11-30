// Post-deploy business smoke test for the Projects portal (docs/PORTAL-SMOKE-TESTS.md).
// Runs as the platform-setup Helm post-upgrade hook. Against one disposable test project it checks, through
// the same API calls the project page makes, that the project lists its branches and history, and that its
// Staging can start. Exit status 1 fails the hook, so `helm upgrade --rollback-on-failure` rolls the portal back.
// It changes nothing but that Staging's running state, and always puts it back the way it found it.
// Plain Node 18+ (global fetch), no packages.
import { createHmac } from 'node:crypto';
import { realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SESSION_COOKIE = '__Host-hmlab_session';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const commitId = /^[0-9a-f]{40}$/;

// The portal's own cookie format (github.mjs pack/unpack): base64url JSON + HMAC under the session key.
export function sessionCookie(key, user, now = Date.now(), lifetimeMs = 15 * 60000) {
  const value = Buffer.from(JSON.stringify({ login: user.login, id: user.id, iat: now, exp: now + lifetimeMs })).toString('base64url');
  return SESSION_COOKIE + '=' + value + '.' + createHmac('sha256', key).update('portal-session-v2:' + value).digest('base64url');
}

export async function runSmoke({ portalUrl, origin, sessionKey, owner, project, stagingBranch = '', stagingSeconds = 150,
  pollMs = 5000, fetch = globalThis.fetch, log = console.log, now = Date.now, wait = sleep }) {
  const results = [];
  const cookie = sessionCookie(sessionKey, owner, now());
  const call = async (path, method = 'GET') => {
    const response = await fetch(new URL(path, portalUrl), { method, redirect: 'manual', signal: AbortSignal.timeout(30000),
      headers: { cookie, accept: 'application/json', ...(method !== 'GET' && { origin, 'x-hmlab-project': '1' }) } });
    let body = null;
    try { body = await response.json(); } catch { /* not JSON */ }
    if (response.status !== 200) throw Error(method + ' ' + path.split('?')[0] + ' answered ' + response.status + (body?.error ? ': ' + body.error : ''));
    return body;
  };
  const q = params => new URLSearchParams({ project, ...params }).toString();
  const check = async (name, fn) => {
    try { const detail = await fn(); results.push({ name, ok: true, detail }); log('PASS ' + name + (detail ? ' (' + detail + ')' : '')); return true; }
    catch (error) { results.push({ name, ok: false, detail: error.message }); log('FAIL ' + name + ': ' + error.message); return false; }
  };
  const catalogEntry = async () => {
    const catalog = await call('/api/projects');
    if (!catalog.administrator) throw Error('the smoke session was not accepted as the platform owner');
    const item = catalog.projects?.find(p => p.name === project);
    if (!item) throw Error('project ' + project + ' is not listed');
    return item;
  };
  const stagingOf = item => {
    const stage = (item.staging || []).find(s => !stagingBranch || s.branch === stagingBranch);
    if (!stage) throw Error('Staging ' + (stagingBranch || '(any)') + ' is not listed');
    return stage;
  };

  // Waits for the condition on this Staging's catalog entry; returns the entry.
  async function until(label, condition, seconds) {
    const deadline = now() + seconds * 1000;
    for (;;) {
      const current = stagingOf(await catalogEntry());
      if (condition(current)) return current;
      if (now() >= deadline) throw Error(label + ' within ' + seconds + ' s');
      await wait(pollMs);
    }
  }
  const settled = s => !s.building && !s.idleResuming && !s.deleting;
  const running = s => settled(s) && !s.idleStopped && s.ready;
  const stopped = s => settled(s) && s.idleStopped && !s.ready;
  const action = name => call('/api/staging-environment?' + q({ branch: stage.branch, action: name }), 'POST');

  async function stagingStart() {
    // A build or an earlier Resume owns the workload: let it finish first.
    const before = await until('Staging did not become idle (build or start in progress)', settled, 60);
    const wasStopped = Boolean(before.idleStopped);
    let restored = false;
    try {
      if (!wasStopped) {
        await action('stop');
        await until('Staging did not stop', stopped, 60);
      }
      const started = now();
      await action('resume');
      await until('Staging did not start', running, stagingSeconds);
      const seconds = Math.round((now() - started) / 1000);
      if (wasStopped) { await action('stop'); await until('Staging did not stop again', stopped, 60); }
      restored = true;
      return 'started in ' + seconds + ' s; left ' + (wasStopped ? 'stopped' : 'running') + ' as found';
    } finally {
      if (!restored) {
        // Best effort: never leave the test Staging in a state it was not found in.
        try {
          const current = stagingOf(await catalogEntry());
          if (!wasStopped && current.idleStopped) await action('resume');
          if (wasStopped && !current.idleStopped && settled(current)) await action('stop');
        } catch (error) { log('WARN could not restore Staging ' + stage.branch + ': ' + error.message); }
      }
    }
  }

  let item, stage;
  const listed = await check('project is listed and ready', async () => {
    item = await catalogEntry();
    if (item.provisioning || item.deleting) throw Error('project is ' + (item.deleting ? 'being deleted' : 'still provisioning'));
    if (!item.ready) throw Error('Production is not ready');
    stage = stagingOf(item);
    return 'Production ' + item.branch + ', Staging ' + stage.branch;
  });
  if (listed) {
    await check('branches are listed', async () => {
      const { branches } = await call('/api/project-branches?' + q({}));
      if (!Array.isArray(branches) || branches.some(b => typeof b.name !== 'string' || !commitId.test(b.revision)))
        throw Error('branch list is malformed');
      return [item.branch, ...(item.staging || []).map(s => s.branch), ...branches.map(b => b.name)].join(', ');
    });
    await check('build history is listed', async () => {
      const { builds } = await call('/api/project-builds?' + q({}));
      if (!Array.isArray(builds) || !builds.length) throw Error('no builds listed');
      if (!builds.some(b => b.branch === item.branch)) throw Error('no Production build listed');
      return builds.length + ' builds';
    });
    for (const branch of [item.branch, stage.branch]) {
      await check('commit history of ' + branch + ' is listed', async () => {
        const { commits } = await call('/api/project-commits?' + q({ branch, page: '1' }));
        if (!Array.isArray(commits) || !commits.length) throw Error('no commits listed');
        if (commits.some(c => !commitId.test(c.id))) throw Error('commit list is malformed');
        return commits.length + ' commits';
      });
    }
    await check('Staging ' + stage.branch + ' can start', () => stagingStart());
  }

  const failed = results.filter(r => !r.ok);
  return { ok: failed.length === 0, results, summary: failed.length
    ? 'Projects smoke test failed on ' + project + ': ' + failed.map(r => r.name + ' (' + r.detail + ')').join('; ')
    : 'Projects smoke test passed on ' + project + ' (' + results.length + ' checks)' };
}

// Run directly (a ConfigMap mount is a symlink, so compare real paths), not when imported by the tests.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const env = name => { const value = process.env[name]; if (!value) { console.error(name + ' is required'); process.exit(2); } return value; };
  const outcome = await runSmoke({
    portalUrl: env('PORTAL_URL'), origin: env('PORTAL_ORIGIN'), sessionKey: env('PORTAL_SESSION_KEY'),
    owner: { login: env('PORTAL_OWNER'), id: Number(env('PORTAL_OWNER_ID')) }, project: env('SMOKE_PROJECT'),
    stagingBranch: process.env.SMOKE_STAGING_BRANCH || '', stagingSeconds: Number(process.env.SMOKE_STAGING_SECONDS || 150)
  }).catch(error => ({ ok: false, summary: 'Projects smoke test could not run: ' + error.message }));
  console.log(outcome.summary);
  // Shown by `kubectl describe pod` and kept with the failed Job.
  try { writeFileSync('/dev/termination-log', outcome.summary.slice(0, 4000)); } catch { /* not in a pod */ }
  process.exit(outcome.ok ? 0 : 1);
}
