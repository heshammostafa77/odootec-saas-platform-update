// Production upgrade (docs/BRANCH-ODOO-VERSIONS.md, Upgrade tab step 4): moves Production to the newer Odoo version that
// the project's upgrade rehearsal Staging runs, Odoo.sh style, in one guarded operation (project-imports.mjs phases
// upgrade_*):
//
//   maintenance → final Production backup (type `upgrade`, kept 90 days) → that backup goes to Odoo's upgrade service
//   (upgrade-transfer.mjs) → the upgraded database is checked in isolation on the new version with the rehearsal's code
//   → Production's database is replaced → Production's pod template moves to the rehearsal's image and code →
//   readiness → the project record moves to the new release and an upgrade commit puts the rehearsal's tree on the
//   Production branch (GitHub then matches what runs).
//
// Any failure before the database is replaced restarts Production unchanged. A failure after it restores the final
// backup with the previous code (the import rollback path). The request is a TEST request unless the administrator set
// `upgradeService.productionRequests: true` (owner decision 2026-12-02: test requests on platform test projects; the
// production mode is built but off). The request uses the project's own Odoo subscription code (upgrade-transfer.mjs);
// without one the upgrade cannot start.
//
// This file holds the pure parts: the gate and preview, the project record fields after success, and the upgrade commit.
import { stageRelease } from './branch-releases.mjs';
import { upgradeBlocked, upgradeTargets } from './project-upgrade.mjs';
import { productionChange } from './production-branch.mjs';
import { contractStatus, unsupportedMessage } from './upgrade-transfer.mjs';

export const UPGRADE_BACKUP_TYPE = 'upgrade';
export const UPGRADE_BACKUP_DAYS = 90;
const fail = (message, status = 409) => { const error = Error(message); error.status = status; throw error; };
const short = sha => String(sha || '').slice(0, 7);
const SHA = /^[a-f0-9]{40}$/;

// facts: everything the route read (no I/O here). Returns the preview, or throws with a status and the first reason.
//   stage: the rehearsal stagingEnvironments entry; rehearsal: {deployment, head}; production: {deployment, head};
//   load: newest completed load of an upgraded database into the rehearsal ({id, transfer, target, at}) or null;
//   transfers: {enabled, allowed, productionRequests, unsupported}; busy: '' or what runs; template: whether the rehearsal's
//   build can be deployed to Production (its sources are kept).
export function productionUpgradePreview({ provisioning, data, stage, rehearsal, production, load, transfers, busy = '', template = true, buildLock = 'hmlab.io/build-lock' }) {
  const blocked = upgradeBlocked(data);
  if (blocked) fail(blocked, 400);
  if (!transfers?.enabled) fail('Upgrades through Odoo are not enabled on this platform.', 404);
  if (!transfers.allowed) fail('Sending data to Odoo is limited to the platform\'s test projects for now.', 403);
  if (!contractStatus(data).set) fail('Enter this project\'s Odoo subscription code in the Upgrade tab first.');
  if (productionChange(data)?.phase === 'building') fail('A Production branch change is running. Wait for it to finish.');
  if (!stage || stage.deleting || !stage.configured) fail('Create the upgrade rehearsal Staging and load an upgraded database into it first.');
  const release = stageRelease(provisioning, data, stage);
  if (!release || !upgradeTargets(provisioning, data).some(item => item.id === release.id))
    fail('The rehearsal Staging does not run a newer Odoo version that this project can move to.');
  if ((transfers.unsupported || []).includes(release.version)) fail(unsupportedMessage(release.version));
  if (!load || load.target !== release.version)
    fail('Load a database upgraded by Odoo into ' + stage.branch + ' and test it there first (Upgrade tab, Load into rehearsal Staging).');
  const live = rehearsal?.deployment, revision = live?.spec?.template?.metadata?.annotations?.['hmlab.io/git-revision'] || '';
  if (!live || live.metadata?.annotations?.[buildLock] || !live.status?.availableReplicas)
    fail('Wait until the rehearsal Staging ' + stage.branch + ' is Ready.');
  if (!SHA.test(rehearsal.head || '') || revision !== rehearsal.head)
    fail(stage.branch + ' has commits that are not built yet (' + short(rehearsal.head) + '). Wait for its build to pass on Odoo ' + release.version + '.');
  if (!template) fail('The code that ' + stage.branch + ' runs is no longer kept on the platform. Push to ' + stage.branch + ' (or Rebuild it) and wait for its build.');
  const prod = production?.deployment, prodRevision = prod?.spec?.template?.metadata?.annotations?.['hmlab.io/git-revision'] || '';
  if (!prod || prod.metadata?.annotations?.[buildLock] || !prod.status?.availableReplicas) fail('Wait until Production is Ready.');
  if (!SHA.test(production.head || '') || prodRevision !== production.head)
    fail(data.branch + ' has commits that Production does not run yet (' + short(production.head) + '). Wait for its build to finish first.');
  if (busy) fail('Wait for ' + busy + ' to finish.');
  return { project: data.name, productionBranch: data.branch, productionSha: production.head, host: data.host || '',
    current: { release: data.odooRelease || '', version: data.odooVersion || '20.0' }, target: { release: release.id, version: release.version },
    rehearsal: { branch: stage.branch, sha: rehearsal.head, loadedFrom: load.transfer || '', loadedAt: load.at || '' },
    mode: transfers.productionRequests ? 'production' : 'test', backupDays: UPGRADE_BACKUP_DAYS };
}

// Project record fields once Production runs the new release: the release itself, and Development branches whose own
// version is now Production's follow Production again (branch-releases.mjs keeps only differing entries).
export function upgradedRecordFields(data, upgrade, at = new Date().toISOString()) {
  let releases = {};
  try { releases = JSON.parse(data.branchReleases || '{}') || {}; } catch { releases = {}; }
  const kept = Object.fromEntries(Object.entries(releases).filter(([, id]) => id !== upgrade.release));
  return { odooRelease: upgrade.release, odooVersion: upgrade.target, branchReleases: JSON.stringify(kept),
    lastProductionUpgrade: JSON.stringify({ from: upgrade.fromVersion || data.odooVersion || '', to: upgrade.target, at,
      by: String(upgrade.by || '').slice(0, 100), transfer: upgrade.transfer || '', revision: upgrade.sha, mode: upgrade.mode || 'test' }) };
}

export function upgradeCommitMessage({ branch, stage, sha, from, to, by }) {
  return ('Upgrade Production to Odoo ' + to + ' via OdooTec\n\nProduction (' + branch + ') moved from Odoo ' + from + ' to ' + to +
    ' with the code tested on ' + stage + ' (' + short(sha) + ').' + (by ? '\nRequested by ' + by + '.' : '')).slice(0, 2000);
}

// After the cutover, the Production branch gets the code that now runs: a commit with the rehearsal commit's tree whose
// parents are the branch head and the rehearsal commit (so the upgrade branch's history stays reachable). Its build then
// finds nothing to install or upgrade. A branch that moved during the upgrade is reported, not overwritten.
export async function upgradeCommit({ apiRequest, installationToken, fullName, branch, from, to, message }) {
  const token = await installationToken(fullName), repo = '/repos/' + fullName;
  const target = await apiRequest(repo + '/git/commits/' + to, token);
  let head;
  try { head = (await apiRequest(repo + '/branches/' + encodeURIComponent(branch), token)).commit.sha; }
  catch (error) { if (error.status === 404) fail('Branch ' + branch + ' no longer exists on GitHub.', 404); throw error; }
  if (head !== from) {
    const current = await apiRequest(repo + '/git/commits/' + head, token);
    if (current.tree?.sha === target.tree.sha) return head;
    fail(branch + ' received commits during the upgrade (' + short(head) + ').');
  }
  try {
    const commit = await apiRequest(repo + '/git/commits', token, 'POST', { tree: target.tree.sha, parents: [head, to], message });
    await apiRequest(repo + '/git/refs/heads/' + encodeURIComponent(branch), token, 'PATCH', { sha: commit.sha, force: false });
    return commit.sha;
  } catch (error) {
    if (error.status === 422) fail(branch + ' changed on GitHub during the upgrade.');
    if (error.status === 403) fail('GitHub denied the commit. Check branch protection and the app\'s Contents write permission.', 403);
    throw error;
  }
}
