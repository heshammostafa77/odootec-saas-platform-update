import { failureReason, redactLog } from './builds.mjs';

// Read-only provisioning log for one managed SaaS subscription (Store admin → Requests).
// Built only from what the portal already records: the reservation record (saasPhase, saasError,
// saasTimeline stamps, restore/update/retirement state), the build records (phase history) and the
// live CNPG cluster status. Every reason is one redacted line; logs, tokens and passwords never leave.

const credentialUrl = /:\/\/[^/\s:@]+:[^/\s@]+@/g;
const odooPrefix = /^\d{4}-\d{2}-\d{2}[ T][\d:,.]+\s+\d+\s+(?:ERROR|CRITICAL|WARNING|INFO)\s+\S+\s+[\w.]+:\s?/;
export function safeReason(text) {
  const clean = redactLog(text);
  const reason = (clean.includes('\n') ? failureReason(clean) : '') || clean.split('\n').map(line => line.trim()).find(Boolean) || '';
  return reason.trim().replace(odooPrefix, '').replace(credentialUrl, '://***@').slice(0, 300);
}

const terminalBuild = new Set(['succeeded', 'failed', 'rolled_back', 'recovery_required', 'superseded', 'skipped']);
const failedBuild = new Set(['failed', 'rolled_back', 'recovery_required', 'superseded']);
const recoveryBuild = new Set(['restoring', 'recovering', 'rollback_stopping']);
const buildLabels = {
  queued: 'Build queued', copying: 'Copying Production data', checking: 'Isolated checks', checked: 'Checks passed',
  quiescing: 'Pausing Odoo', backing_up: 'Database snapshot', refreshing: 'Refreshing data', upgrading: 'Module upgrade',
  deploying: 'Rollout and readiness', restoring: 'Restoring the previous database', recovering: 'Recovering the previous revision',
  rollback_stopping: 'Stopping the failed revision'
};

const time = value => typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null;
const step = (key, label, status, startedAt = null, finishedAt = null, extra = {}) =>
  ({ key, label, status, startedAt: time(startedAt), finishedAt: status === 'running' || status === 'pending' ? null : time(finishedAt), ...extra });

// One build's phases as sub-steps. Builds recorded before `history` existed show their current phase only.
export function buildSteps(build) {
  if (!build) return [];
  const history = Array.isArray(build.history) && build.history.length ? build.history :
    [{ phase: 'queued', at: build.createdAt }, ...(build.phase !== 'queued' ? [{ phase: build.phase, at: build.enteredAt || build.updatedAt }] : [])];
  const entries = history.filter(entry => entry && typeof entry.phase === 'string' && time(entry.at));
  const end = entries.at(-1);
  const terminal = terminalBuild.has(end?.phase);
  const failed = failedBuild.has(end?.phase);
  // After a failed upgrade or rollout the build restores the previous state: the phase before the
  // recovery phases is the one that failed, and recovery fails only when recovery is required.
  const failedAt = failed ? entries.findLastIndex(entry => !terminalBuild.has(entry.phase) && !recoveryBuild.has(entry.phase) && entry.phase !== 'checked') : -1;
  const reason = safeReason(build.message) || 'The build ended as ' + String(end?.phase).replaceAll('_', ' ') + '.';
  const steps = [];
  for (const [index, entry] of entries.entries()) {
    if (terminalBuild.has(entry.phase) || entry.phase === 'checked') continue;
    const next = entries[index + 1];
    const recovery = recoveryBuild.has(entry.phase);
    const status = !next ? 'running' : index === failedAt ? 'failed' :
      recovery && end.phase === 'recovery_required' && index === entries.length - 2 ? 'failed' : 'done';
    steps.push(step('build:' + entry.phase + ':' + index, buildLabels[entry.phase] || entry.phase.replaceAll('_', ' '), status, entry.at,
      next?.at, status === 'failed' ? { error: recovery ? 'Recovery did not finish; maintenance remains enabled.' : reason } :
        recovery && status === 'done' && terminal ? { detail: 'The previous database and revision were restored.' } : {}));
  }
  return steps;
}

function group(key, label, children, extra = {}) {
  const status = children.some(c => c.status === 'failed') ? 'failed' : children.some(c => c.status === 'running') ? 'running' :
    children.length && children.every(c => ['done', 'skipped'].includes(c.status)) ? 'done' : 'pending';
  const starts = children.map(c => c.startedAt).filter(Boolean).sort();
  const ends = children.map(c => c.finishedAt).filter(Boolean).sort();
  return step(key, label, status, starts[0], ends.at(-1), { ...extra, steps: children });
}

// Steps are 'done', 'failed', 'running' (a build in progress) or 'waiting'. The first step that is not
// done is the one running, or the one that failed when the subscription failed; later steps are pending.
// After a retry the step being worked on is timed from the retry, not from the first attempt.
function settle(steps, phase, error, failedAt, retriedAt = null) {
  let found = false;
  const since = start => retriedAt && (!start || retriedAt > start) ? retriedAt : start;
  return steps.map(({ failure, ...item }) => {
    if (found) return { ...item, status: 'pending', startedAt: null, finishedAt: null };
    if (item.status === 'done') return item;
    found = true;
    if (item.status === 'failed') return item;
    if (phase === 'failed') return { ...item, status: 'failed', startedAt: since(item.startedAt), finishedAt: time(failedAt), error: safeReason(error) || failure || 'This step did not complete.' };
    return { ...item, status: 'running', startedAt: since(item.startedAt), finishedAt: null };
  });
}

export function saasSteps({ data, build = null, database = null, update = null, updateBuild = null, buildAttempts = 1 }) {
  const times = (() => { try { return JSON.parse(data.saasTimeline || '{}') || {}; } catch { return {}; } })();
  const demo = data.saasDemo === 'true' || Boolean(times.demo);
  const restore = Boolean(data.saasRestore);
  const created = data.saasCreatedAt;
  const ready = data.saasPhase === 'ready';
  const provisioned = data.provisioned === 'true';
  const databaseReadyAt = times.database || database?.readyAt || null;
  const databaseReady = Boolean(times.database || database?.ready || (build && build.phase !== 'queued') || ready);
  const firstBuild = buildSteps(build);
  const restorePhase = data.saasRestorePhase;
  const restoreDone = ['review', 'activating', 'activated'].includes(restorePhase);
  const steps = [
    step('reservation', 'Reservation', 'done', created, created, { detail: data.host ? 'Odoo address ' + data.host : undefined }),
    step('capacity', 'Capacity and storage', times.capacity || data.saasRevision || provisioned ? 'done' : 'waiting', created, times.capacity,
      { failure: 'Not enough cluster capacity or storage was available.' }),
    step('repository', demo ? 'Template repository verified' : 'Private repository', data.saasRevision ? 'done' : 'waiting',
      times.capacity || created, times.repository, { failure: demo ? 'The template repository or its commit could not be verified.' : 'The private repository could not be created, verified or seeded.',
        ...(data.saasRevision && { detail: 'Commit ' + String(data.saasRevision).slice(0, 12) }) }),
    step('workload', 'Workload and database', times.workload || provisioned || data.saasDemoWorkload ? 'done' : 'waiting',
      times.repository, times.workload, { failure: 'The Odoo workload and its database could not be created.' }),
    step('database', 'PostgreSQL ready', databaseReady ? 'done' : 'waiting', times.workload, databaseReadyAt,
      { failure: 'PostgreSQL did not become ready.' }),
    build || provisioned
      ? group('build', buildAttempts > 1 ? 'First build (attempt ' + buildAttempts + ')' : 'First build', firstBuild.length ? firstBuild : [step('build:queued', 'Build queued', 'waiting', times.workload)], { detail: build?.sha ? 'Commit ' + build.sha.slice(0, 12) : undefined })
      : step('build', 'First build', 'waiting', null, null, { steps: [] }),
    ...(restore ? [
      step('restore-import', 'Restore backup data', restorePhase === 'importing' ? 'waiting' : restoreDone ? 'done' : ['failed', 'rolled_back', 'recovery_required'].includes(restorePhase) ? 'failed' : 'waiting',
        times['restore:importing'], times['restore:review'] || times.failed, ['failed', 'rolled_back', 'recovery_required'].includes(restorePhase) ? { error: safeReason(data.saasError) || 'The backup restore ended as ' + restorePhase.replaceAll('_', ' ') + '.' } : {}),
      step('restore-review', 'Administrator activation', ['activating', 'activated'].includes(restorePhase) ? 'done' : 'waiting',
        times['restore:review'], times['restore:activating'], restorePhase === 'review' ? { detail: 'Waiting for an administrator to activate the restored instance.' } : {})
    ] : []),
    step('readiness', 'DNS and HTTPS readiness', ready ? 'done' : 'waiting', restore ? times['restore:activating'] : firstBuild.at(-1)?.finishedAt, times.ready,
      { failure: 'Odoo did not answer on its public address.' }),
    step('access', 'Access link', ready ? 'done' : 'waiting', times.ready, times.ready, ready ? { detail: 'https://' + data.host + '/web/login' } : {})
  ].map(item => item.status === 'pending' ? { ...item, status: 'waiting' } : item);
  const lastRetry = Array.isArray(times.retries) ? time(times.retries.at(-1)?.at) : null;
  const settled = settle(steps, data.saasPhase, data.saasError, times.failed, lastRetry);
  const sections = [{ key: 'provision', label: restore ? 'Restore on OdooTec Cloud' : 'Provisioning on OdooTec Cloud', steps: settled }];

  if (update) {
    const phase = update.phase;
    const failed = ['blocked', 'failed', 'rolled_back', 'recovery_required', 'superseded'].includes(phase);
    const updateSteps = [
      step('update-prepare', 'Prepare Kit promotion', update.commit || updateBuild || phase === 'succeeded' ? 'done' : failed && !update.build ? 'failed' : 'running',
        update.requestedAt, updateBuild?.createdAt, failed && !update.build ? { error: safeReason(update.message) || 'The update was blocked.' } : {}),
      ...(updateBuild ? [group('update-build', 'Update build', buildSteps(updateBuild), { detail: 'Commit ' + String(updateBuild.sha || '').slice(0, 12) })] : [])
    ];
    sections.push({ key: 'update', label: 'Latest Kit update', steps: updateSteps });
  }

  const retirement = (() => { try { return JSON.parse(data.saasRetirement || 'null'); } catch { return null; } })();
  if (retirement) {
    const phase = retirement.phase;
    const retireSteps = retirement.discarded ? [
      step('retire-discard', 'Discard instance', phase === 'retired' ? 'done' : 'running', retirement.requestedAt, retirement.retiredAt)
    ] : [
      step('retire-backup', 'Final backup', phase === 'backup_failed' ? 'failed' : ['verified', 'deleting', 'retired'].includes(phase) ? 'done' : 'running',
        retirement.requestedAt, retirement.verifiedAt, phase === 'backup_failed' ? { error: 'The final backup could not be verified.' } : {}),
      step('retire-delete', 'Delete workload and database', phase === 'retired' ? 'done' : phase === 'deleting' ? 'running' : 'pending',
        retirement.verifiedAt, retirement.retiredAt, phase === 'verified' ? { detail: 'Waiting for an administrator to confirm deletion.' } : {})
    ];
    const purge = retirement.purge;
    if (purge) retireSteps.push(step('retire-purge', 'Delete backups and archive repository',
      purge.phase === 'done' ? 'done' : purge.phase === 'failed' ? 'failed' : 'running', purge.requestedAt, purge.completedAt || purge.failedAt,
      purge.phase === 'failed' ? { error: safeReason(purge.error) || 'Backup deletion failed.' } : {}));
    sections.push({ key: 'retirement', label: 'Retirement', steps: retireSteps });
  }
  const retries = (Array.isArray(times.retries) ? times.retries : []).filter(item => time(item?.at))
    .map(item => ({ at: time(item.at), automatic: item.automatic === true, mode: item.mode === 'release' ? 'release' : 'same' }));
  return { phase: data.saasPhase, ...(data.saasPhase === 'failed' && { error: safeReason(data.saasError) || null }), sections, retries };
}
