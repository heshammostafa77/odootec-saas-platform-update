import { branchVersion } from './branch-releases.mjs';
import { randomBytes } from 'node:crypto';
import { notReadyReason } from './project-merge.mjs';

// Change Production branch (docs/PRODUCTION-BRANCH-CHANGE.md), Odoo.sh-style but in one guarded step.
//
// Production belongs to the project, not to a branch: its Deployment, PostgreSQL, hostname, DNS, Connect host,
// runtime settings and backups are keyed by the project name. Only `data.branch` on the project record says which
// branch feeds it. A change therefore flips that field and queues a Production build of the new branch's head,
// tagged `branchChange`. The normal pipeline then does the work and keeps every safeguard: checks against a copy
// of Production (here also refusing older module versions), maintenance, rollback dump, the off-site backup (here
// type `branch-change`, kept 90 days, always taken: never the live path), upgrade, readiness and restore on failure.
// Production data is kept (plan A). Fresh or restored data (plans B and C) are not part of this release.
//
// The reconciler (below) follows the tagged build: success completes the change and queues Development checks for
// the old branch; a failed, rolled-back or superseded build flips `data.branch` back (Production still runs the old
// revision on its own data) and rebuilds the old branch if it moved meanwhile; recovery_required stops for an
// administrator.
export const BRANCH_CHANGE_BACKUP_DAYS = 90;
export const BRANCH_CHANGE_BACKUP_TYPE = 'branch-change';
const terminal = new Set(['succeeded', 'failed', 'superseded', 'skipped', 'rolled_back', 'recovery_required']);
const short = sha => String(sha || '').slice(0, 7);
const firstLine = text => String(text || '').split('\n')[0].trim().slice(0, 200);
const fail = (message, status = 409) => { const error = Error(message); error.status = status; throw error; };
const validBranch = name => typeof name === 'string' && name.length > 0 && name.length <= 255 && !['.', '..'].includes(name);
const parse = (value, fallback) => { try { return value ? JSON.parse(value) : fallback; } catch { return fallback; } };

// Branches that fed Production before (newest first). Their backups stay listed and restorable.
export function formerProductionBranches(data) {
  const list = parse(data?.formerProductionBranches, []);
  return Array.isArray(list) ? list.filter(validBranch).slice(0, 20) : [];
}
export function productionBranches(data) { return [data?.branch, ...formerProductionBranches(data)].filter(validBranch); }
export function productionChange(data) {
  const change = parse(data?.productionChange, null);
  return change && typeof change === 'object' && typeof change.id === 'string' && validBranch(change.from) && validBranch(change.to) ? change : null;
}
export const changeRunning = data => productionChange(data)?.phase === 'building';
// What the portal shows: the running change, or a finished one for a week.
export function changeView(data, now = Date.now()) {
  const change = productionChange(data);
  if (!change) return null;
  if (change.phase !== 'building' && !(Date.parse(change.finishedAt || '') > now - 7 * 86400000)) return null;
  return { id: change.id, from: change.from, to: change.to, phase: change.phase, message: change.message || '', by: change.by || '',
    startedAt: change.startedAt, ...(change.finishedAt && { finishedAt: change.finishedAt }) };
}
export function changeBackupComment(change) { return ('Before Production branch change from ' + change.from + ' to ' + change.to).slice(0, 200); }

// Read-only preview with every gate, or (with confirm) the reviewed SHAs to change to.
export async function productionBranchPreview({ pilot, target, stages, expired, buildLock, kubernetes, apiRequest, installationToken,
  listBuilds, hasActive, backupsReady, pendingDeletion = () => false, confirm, provisioning }) {
  const data = pilot.record.data, current = data.branch;
  if (data.saasOrderId || data.saasWorkspaceOrderId || data.saasDemo === 'true') fail('SaaS subscriptions always build from PRD; their Production branch cannot change.', 400);
  if (!data.provisioned || data.deleting || expired(data)) fail('This project is suspended, deleting, or not provisioned.');
  if (changeRunning(data)) fail('A Production branch change is already running. Wait for it to finish.');
  if (!validBranch(target) || target === current) fail('Choose a Development branch other than the current Production branch.', 400);
  if (stages.some(s => s.branch === target))
    fail(target + ' is a Staging branch. Delete its Staging environment first (Branch Settings, Delete Staging keeps the Git branch); it then becomes a Development branch you can make Production.', 400);
  // Production keeps its database, so the new branch must run Production's Odoo version (branch-releases.mjs).
  // Moving Production to another version is an upgrade, which is a separate operation.
  const targetVersion = branchVersion(provisioning, data, target, 'development');
  if (targetVersion !== (data.odooVersion || '20.0'))
    fail(target + ' runs Odoo ' + targetVersion + ' but Production runs Odoo ' + (data.odooVersion || '20.0') + '. Set ' + target + ' to Odoo ' + (data.odooVersion || '20.0') +
      ' in its Branch Settings and let its checks pass on that version. Moving Production to another version is an upgrade, not a branch change.', 409);
  if (pendingDeletion(target) || pendingDeletion(current)) fail('A branch deletion is pending for ' + (pendingDeletion(target) ? target : current) + '. Wait for it to finish.');
  if (!backupsReady) fail('Off-site backups must be enabled (with the pre-update backup) before the Production branch can change, because the change always takes a Before Production branch change backup.');
  const token = await installationToken(data.fullName), repo = '/repos/' + data.fullName;
  const head = async branch => {
    try { return (await apiRequest(repo + '/branches/' + encodeURIComponent(branch), token)).commit.sha; }
    catch (error) { if (error.status === 404) fail('Branch ' + branch + ' no longer exists on GitHub.', 404); throw error; }
  };
  const currentSha = await head(current), targetSha = await head(target);
  if (confirm && (confirm.project !== data.name || confirm.currentSha !== currentSha || confirm.targetSha !== targetSha))
    fail('Branches changed since the preview. Close this dialog and review the change again.');
  const builds = async branch => (await listBuilds(data.name, branch)) || [];
  const live = await kubernetes('/apis/apps/v1/namespaces/' + pilot.workloadNamespace + '/deployments/' + pilot.workloadDeployment);
  const reason = await notReadyReason({ label: 'Production', branch: current, sha: currentSha, result: live, buildLock, builds: () => builds(current) });
  if (reason) fail(reason);
  if (await hasActive(data.name)) fail('A build, import or restore is running in this project. Wait for it to finish.');
  const checksPassed = (await builds(target)).some(b => b.sha === targetSha && b.branch === target && b.phase === 'succeeded' &&
    (b.development || b.environmentType === 'development'));
  const comparison = await apiRequest(repo + '/compare/' + currentSha + '...' + targetSha, token);
  const preview = { project: data.name, current, currentSha, target, targetSha, checksPassed, status: comparison.status,
    ahead: comparison.ahead_by, behind: comparison.behind_by,
    files: (comparison.files || []).length, filesMayBeTruncated: (comparison.files || []).length >= 300,
    host: pilot.host || '', backupDays: BRANCH_CHANGE_BACKUP_DAYS };
  if (confirm && !checksPassed)
    fail('Development checks must pass for the exact latest commit of ' + target + ' (' + short(targetSha) + '). Push to it and wait for its build to pass.');
  return preview;
}

// Saves the flipped record, then queues the tagged Production build; a failed enqueue flips the record back.
// `save(fields)` patches the project record (fresh resourceVersion each time); `enqueue(change)` queues the build.
export async function startProductionChange({ data, preview, by, save, enqueue, now = () => new Date().toISOString(), id = () => 'chg-' + randomBytes(6).toString('hex') }) {
  const before = { branch: data.branch, formerProductionBranches: data.formerProductionBranches || '[]' };
  const change = { id: id(), from: preview.current, to: preview.target, fromSha: preview.currentSha, toSha: preview.targetSha,
    by: typeof by === 'string' ? by.slice(0, 100) : '', startedAt: now(), phase: 'building',
    message: 'Checking ' + preview.target + ' against a copy of Production' };
  const former = [preview.current, ...formerProductionBranches(data)].filter((b, i, all) => b !== preview.target && all.indexOf(b) === i).slice(0, 20);
  await save({ branch: change.to, productionChange: JSON.stringify(change), formerProductionBranches: JSON.stringify(former) });
  try {
    const queued = await enqueue(change);
    return { ...preview, changing: true, change: { ...change, build: queued?.build } };
  } catch (error) {
    await save({ ...before, productionChange: JSON.stringify({ ...change, phase: 'failed', finishedAt: now(), message: 'The Production build could not be queued; nothing was changed.' }) });
    throw error;
  }
}

// What the reconciler does next for a running change, from the builds tagged with it (any order).
export function changeOutcome(change, builds, now = Date.now()) {
  const tagged = builds.filter(b => b.branchChange?.id === change.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (!tagged.length) return now - Date.parse(change.startedAt) > 180000
    ? { action: 'revert', message: 'The Production build was not queued; ' + change.from + ' stays the Production branch.' } : { action: 'wait' };
  const active = tagged.find(b => !terminal.has(b.phase));
  if (active) return { action: 'wait', build: active, message: firstLine(active.message) };
  const latest = tagged[0];
  if (latest.phase === 'succeeded') return { action: 'complete', build: latest,
    message: change.to + ' is now the Production branch (' + short(latest.sha) + '). Production kept its data.' };
  if (latest.phase === 'recovery_required') return { action: 'recovery', build: latest,
    message: 'Production needs recovery before anything else can change. See Builds. ' + firstLine(latest.message) };
  return { action: 'revert', build: latest,
    message: 'Production was not changed: ' + (firstLine(latest.message) || latest.phase) + '. ' + change.from + ' stays the Production branch.' };
}

// Record fields for each outcome; `data` is the current project record data.
export function changeFields(data, change, outcome, now = new Date().toISOString()) {
  if (outcome.action === 'wait') return outcome.message && outcome.message !== change.message
    ? { productionChange: JSON.stringify({ ...change, message: outcome.message }) } : null;
  const finished = { ...change, message: outcome.message, finishedAt: now, ...(outcome.build && { build: outcome.build.id }) };
  if (outcome.action === 'complete') return { productionChange: JSON.stringify({ ...finished, phase: 'completed' }) };
  if (outcome.action === 'recovery') return { productionChange: JSON.stringify({ ...finished, phase: 'recovery_required' }) };
  // Revert only what this change did, and only while the record still says so.
  if (data.branch !== change.to) return { productionChange: JSON.stringify({ ...finished, phase: 'failed' }) };
  return { branch: change.from, formerProductionBranches: JSON.stringify(formerProductionBranches(data).filter(b => b !== change.from)),
    productionChange: JSON.stringify({ ...finished, phase: 'failed' }) };
}

// The salted build id keeps these builds apart from earlier builds of the same branch and commit.
export const changeBuildSalt = (change, kind) => kind + ':' + change.id;
export { terminal as terminalBuildPhases, short as shortSha };
export const rollbackBlocked = update => update?.branchChange
  ? 'This update changed the Production branch from ' + update.branchChange.from + ' to ' + update.branchChange.to +
    '. To go back, make ' + update.branchChange.from + ' the Production branch again, or restore its Before Production branch change backup.' : '';
