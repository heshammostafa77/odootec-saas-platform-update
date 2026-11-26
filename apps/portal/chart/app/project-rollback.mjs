// Production "Roll back this update" (code only). Odoo.sh leaves this to a manual git revert; here it is one
// click that does the same through Git: a new commit on the Production branch with the files of the revision
// that served before the latest successful update. That commit then goes through the normal pipeline
// (checks, pre-update backup, zero-downtime rollout), so Git stays the source of truth and the next push
// does not bring the bad code back. The database is never touched here.
//
// Offered only when the update installed or upgraded no modules: older module code must not run on an
// upgraded database (Odoo does not downgrade). Restoring data as well ("Code and data") is a future
// enhancement (docs/FUTURE-ENHANCEMENTS.md).
const terminal = new Set(['succeeded', 'failed', 'superseded', 'skipped', 'rolled_back', 'recovery_required']);
const short = sha => String(sha || '').slice(0, 7);
const firstLine = text => String(text || '').split('\n')[0].slice(0, 200);
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;

export async function productionRollback({pilot, expired, buildLock, kubernetes, apiRequest, installationToken, listBuilds, confirm, by}) {
  const fail = (message, status = 409) => { const error = Error(message); error.status = status; throw error; };
  const data = pilot.record.data, branch = data.branch;
  if (!data.provisioned || data.deleting || expired(data)) fail('This project is suspended, deleting, or not provisioned.');
  const builds = ((await listBuilds(data.name, branch)) || []).filter(b => b.branch === branch && b.environmentType === 'production');
  if (builds.some(b => !terminal.has(b.phase))) fail('A Production build is in progress. Wait for it to finish.');
  const update = builds.find(b => b.phase === 'succeeded');
  if (!update) fail('There is no successful Production update to roll back.');
  if (!update.previousSha) fail('This was the first Production deployment; there is no earlier revision to return to.');
  if (!update.codeOnly) fail('The latest update (' + short(update.sha) + ') installed or upgraded modules, so its code cannot be rolled back alone: ' +
    'older module code must not run on the upgraded database. Push a fix, or download its Before update backup from Backups and bring it back with Import Database.');
  const live = await kubernetes('/apis/apps/v1/namespaces/' + pilot.workloadNamespace + '/deployments/' + pilot.workloadDeployment);
  if (live.status !== 200) fail('Production has no running deployment.');
  if (live.data.metadata.annotations?.[buildLock]) fail('A Production build is in progress. Wait for it to finish.');
  if (live.data.spec.template.metadata.annotations?.['hmlab.io/git-revision'] !== update.sha)
    fail('Production is not running ' + short(update.sha) + ' any more. Refresh Builds and review again.');
  const token = await installationToken(data.fullName), repo = '/repos/' + data.fullName;
  let head;
  try { head = (await apiRequest(repo + '/branches/' + encodeURIComponent(branch), token)).commit.sha; }
  catch (error) { if (error.status === 404) fail('Branch ' + branch + ' no longer exists on GitHub.', 404); throw error; }
  if (head !== update.sha) fail(branch + ' has newer commits than the deployed update (' + short(head) + '). Wait for their build, then review again.');
  const target = await apiRequest(repo + '/git/commits/' + update.previousSha, token);
  const comparison = await apiRequest(repo + '/compare/' + update.previousSha + '...' + update.sha, token);
  const preview = {project: data.name, branch, buildId: update.id, from: update.sha, fromMessage: firstLine(update.commitMessage),
    deployedAt: update.updatedAt, to: update.previousSha, toMessage: firstLine(target.message),
    files: (comparison.files || []).map(f => ({name: f.filename, status: f.status})), filesMayBeTruncated: (comparison.files || []).length >= 300};
  if (!confirm) return preview;
  if (confirm.project !== data.name || confirm.from !== update.sha || confirm.to !== update.previousSha)
    fail('Production changed since the preview. Close this dialog and review the rollback again.');
  let commit;
  try {
    commit = await apiRequest(repo + '/git/commits', token, 'POST', {tree: target.tree.sha, parents: [head],
      message: 'Roll back ' + branch + ' to ' + short(update.previousSha) + ' via OdooTec\n\nUndoes ' + short(update.sha) + ': ' +
        firstLine(update.commitMessage) + (typeof by === 'string' && LOGIN.test(by) ? '\n\nRolled-back-by: ' + by : '')});
    // Fast-forward only: the branch moved since the check if this is refused.
    await apiRequest(repo + '/git/refs/heads/' + encodeURIComponent(branch), token, 'PATCH', {sha: commit.sha, force: false});
  } catch (error) {
    if (error.status === 422) fail(branch + ' changed on GitHub during the rollback. Review again.');
    if (error.status === 403) fail('GitHub denied the commit. Check branch protection and the app’s Contents write permission.', 403);
    throw error;
  }
  return {...preview, rolledBack: true, sha: commit.sha};
}
