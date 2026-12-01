// Production "Roll back this update". Two choices in one dialog:
//
// Code only: one click that does what Odoo.sh leaves to a manual git revert: a new commit on the Production
// branch with the files of the revision that served before the latest successful update. That commit then
// goes through the normal pipeline (checks, pre-update backup, zero-downtime rollout), so Git stays the
// source of truth and the next push does not bring the bad code back. The database is never touched.
// Offered only when the update installed or upgraded no modules: older module code must not run on an
// upgraded database (Odoo does not downgrade).
//
// Code and data: the update's own Before update backup is restored and the previous revision's saved pod
// template is deployed, through the database Restore path (project-imports.mjs: isolated check against the
// previous code, safety backup, maintenance, readiness, return to the safety backup on failure). The same
// rollback commit is added to GitHub only after Production is Ready on the restored data, so Git matches
// what runs. Data written since that backup is lost; the user types the project name to confirm. Not offered
// for SaaS subscriptions (their data is managed by the platform owner).
import { rollbackBlocked } from './production-branch.mjs';
const terminal = new Set(['succeeded', 'failed', 'superseded', 'skipped', 'rolled_back', 'recovery_required']);
const short = sha => String(sha || '').slice(0, 7);
const firstLine = text => String(text || '').split('\n')[0].slice(0, 200);
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const fail = (message, status = 409) => { const error = Error(message); error.status = status; throw error; };

export function rollbackMessage({branch, from, to, fromMessage, by, data = false}) {
  return 'Roll back ' + branch + ' to ' + short(to) + ' via OdooTec\n\nUndoes ' + short(from) + ': ' + firstLine(fromMessage) +
    (data ? '\n\nProduction data was restored from the Before update backup of ' + short(from) + '.' : '') +
    (typeof by === 'string' && LOGIN.test(by) ? '\n\nRolled-back-by: ' + by : '');
}

// A commit on top of `from` with the files of `to`, fast-forward only. Repeating it after a restart is safe:
// when the branch already points at a commit with the files of `to` on top of `from`, that commit is returned.
export async function rollbackCommit({apiRequest, installationToken, fullName, branch, from, to, message}) {
  const token = await installationToken(fullName), repo = '/repos/' + fullName;
  const target = await apiRequest(repo + '/git/commits/' + to, token);
  let head;
  try { head = (await apiRequest(repo + '/branches/' + encodeURIComponent(branch), token)).commit.sha; }
  catch (error) { if (error.status === 404) fail('Branch ' + branch + ' no longer exists on GitHub.', 404); throw error; }
  if (head !== from) {
    const current = await apiRequest(repo + '/git/commits/' + head, token);
    if (current.tree?.sha === target.tree.sha && current.parents?.some(p => p.sha === from)) return head;
    fail(branch + ' has newer commits than the deployed update (' + short(head) + '). Wait for their build, then review again.');
  }
  try {
    const commit = await apiRequest(repo + '/git/commits', token, 'POST', {tree: target.tree.sha, parents: [head], message});
    await apiRequest(repo + '/git/refs/heads/' + encodeURIComponent(branch), token, 'PATCH', {sha: commit.sha, force: false});
    return commit.sha;
  } catch (error) {
    if (error.status === 422) fail(branch + ' changed on GitHub during the rollback. Review again.');
    if (error.status === 403) fail('GitHub denied the commit. Check branch protection and the app’s Contents write permission.', 403);
    throw error;
  }
}

// What Code and data would restore, or why it is not offered.
async function dataOption({data, update, listBackups, dataRollback, previousCode}) {
  if (!dataRollback || !listBackups) return {reason: 'Database restore is not configured on this platform.'};
  if (data.saasOrderId) return {reason: 'This is a SaaS subscription: the platform owner restores its data.'};
  if (!update.updateBackup) return {reason: 'The update has no Before update backup.'};
  const listed = await listBackups(data.name, data.branch);
  if (listed?.running) return {reason: 'A backup is running. Wait for it to finish, then review again.'};
  const backup = (listed?.backups || []).find(b => b.id === update.updateBackup);
  if (!backup || backup.status !== 'completed') return {reason: 'The update’s Before update backup is not available (it may have expired after the backup retention).'};
  if (backup.revision !== update.previousSha) return {reason: 'The Before update backup was not taken on ' + short(update.previousSha) + '.'};
  if (previousCode && !await previousCode(update)) return {reason: 'The code of ' + short(update.previousSha) + ' is no longer kept on the platform. Push a fix, or restore the backup by hand.'};
  return {backup: {id: backup.id, createdAt: backup.createdAt, size: backup.size}};
}

export async function productionRollback({pilot, expired, buildLock, kubernetes, apiRequest, installationToken, listBuilds, listBackups, dataRollback, previousCode, confirm, by}) {
  const data = pilot.record.data, branch = data.branch;
  if (!data.provisioned || data.deleting || expired(data)) fail('This project is suspended, deleting, or not provisioned.');
  const builds = ((await listBuilds(data.name, branch)) || []).filter(b => b.branch === branch && b.environmentType === 'production');
  if (builds.some(b => !terminal.has(b.phase))) fail('A Production build is in progress. Wait for it to finish.');
  const update = builds.find(b => b.phase === 'succeeded');
  if (!update) fail('There is no successful Production update to roll back.');
  const changed = rollbackBlocked(update);
  if (changed) fail(changed);
  if (!update.previousSha) fail('This was the first Production deployment; there is no earlier revision to return to.');
  const live = await kubernetes('/apis/apps/v1/namespaces/' + pilot.workloadNamespace + '/deployments/' + pilot.workloadDeployment);
  if (live.status !== 200) fail('Production has no running deployment.');
  if (live.data.metadata.annotations?.[buildLock]) fail('A Production build is in progress. Wait for it to finish.');
  if (live.data.spec.template.metadata.annotations?.['hmlab.io/git-revision'] !== update.sha)
    fail('Production is not running ' + short(update.sha) + ' any more. Refresh Builds and review again.');
  const codeOnlyReason = update.codeOnly ? '' : 'The update (' + short(update.sha) + ') installed or upgraded modules, so its code cannot be rolled back alone: ' +
    'older module code must not run on the upgraded database.';
  const option = await dataOption({data, update, listBackups, dataRollback, previousCode});
  if (codeOnlyReason && !option.backup) fail('The latest update (' + short(update.sha) + ') installed or upgraded modules, so its code cannot be rolled back alone: ' +
    'older module code must not run on the upgraded database. Push a fix, or restore its Before update backup: Backups, Show system backups, Restore…. ' +
    'Code and data is not available: ' + option.reason);
  const token = await installationToken(data.fullName), repo = '/repos/' + data.fullName;
  let head;
  try { head = (await apiRequest(repo + '/branches/' + encodeURIComponent(branch), token)).commit.sha; }
  catch (error) { if (error.status === 404) fail('Branch ' + branch + ' no longer exists on GitHub.', 404); throw error; }
  if (head !== update.sha) fail(branch + ' has newer commits than the deployed update (' + short(head) + '). Wait for their build, then review again.');
  const target = await apiRequest(repo + '/git/commits/' + update.previousSha, token);
  const comparison = await apiRequest(repo + '/compare/' + update.previousSha + '...' + update.sha, token);
  const preview = {project: data.name, branch, buildId: update.id, from: update.sha, fromMessage: firstLine(update.commitMessage),
    deployedAt: update.updatedAt, to: update.previousSha, toMessage: firstLine(target.message),
    files: (comparison.files || []).map(f => ({name: f.filename, status: f.status})), filesMayBeTruncated: (comparison.files || []).length >= 300,
    codeOnly: !codeOnlyReason, ...(codeOnlyReason && {codeOnlyReason}),
    ...(option.backup ? {data: option.backup} : {dataReason: option.reason})};
  if (!confirm) return preview;
  if (confirm.project !== data.name || confirm.from !== update.sha || confirm.to !== update.previousSha)
    fail('Production changed since the preview. Close this dialog and review the rollback again.');
  if (confirm.mode === 'data') {
    if (!option.backup) fail('Code and data is not available: ' + option.reason);
    if (confirm.backup !== option.backup.id) fail('Production changed since the preview. Close this dialog and review the rollback again.');
    const started = await dataRollback({update, backup: option.backup, by: typeof by === 'string' && LOGIN.test(by) ? by : ''});
    return {...preview, mode: 'data', restoring: true, operation: started.id};
  }
  if (codeOnlyReason) fail(codeOnlyReason + ' Choose Code and data instead.');
  const sha = await rollbackCommit({apiRequest, installationToken, fullName: data.fullName, branch, from: head, to: update.previousSha,
    message: rollbackMessage({branch, from: update.sha, to: update.previousSha, fromMessage: update.commitMessage, by})});
  return {...preview, mode: 'code', rolledBack: true, sha};
}
