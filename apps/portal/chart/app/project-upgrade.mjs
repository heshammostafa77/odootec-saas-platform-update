// Upgrade tab (Production Branch Settings): what must be ready before Production moves to a newer Odoo version with
// Odoo's own upgrade service (upgrade.odoo.com, owner decision 2026-12-01). This is the read-only readiness view:
// it never changes data. The upgrade itself is a guided flow, because Odoo documents no API and the person who
// submits the request is the only one who can download the result.
import { branchReleases, developmentRelease } from './branch-releases.mjs';
import { releaseCatalog, restrictedRelease } from './odoo-releases.mjs';

const number = version => parseFloat(version);
const MAX_BRANCHES = 20;

// Newer releases of the project's edition, nearest first. Odoo 10 and restricted releases are never offered.
export function upgradeTargets(provisioning, data = {}) {
  const current = number(data.odooVersion || '20.0');
  return releaseCatalog(provisioning)
    .filter(item => item.edition === (data.odooEdition || 'Community') && !restrictedRelease(item) && item.version !== '10.0' && number(item.version) > current)
    .sort((a, b) => number(a.version) - number(b.version));
}

// Why this project has no upgrade path at all, or ''.
export function upgradeBlocked(data = {}) {
  if (data.saasOrderId || data.saasWorkspaceOrderId || data.saasDemo === 'true') return 'SaaS subscriptions and demos are upgraded by the platform, not here.';
  if (!data.provisioned || data.deleting) return 'This project is not provisioned or is being deleted.';
  if (String(data.odooVersion) === '10.0') return 'Odoo 10 projects are upgraded by the platform administrator.';
  return '';
}

// Development branches that already chose a newer version than Production's: the code that would go live.
export function upgradeCandidates(provisioning, data = {}) {
  const targets = new Set(upgradeTargets(provisioning, data).map(item => item.id));
  return Object.keys(branchReleases(data)).filter(branch => targets.has(developmentRelease(provisioning, data, branch).release?.id)
    && branch !== data.branch).slice(0, MAX_BRANCHES);
}

// Development checks that count for an upgrade: a succeeded Development build of `branch` at `sha` that ran on `version`
// (the build record's `version`). A check that passed before the branch moved to the newer version does not count
// (2026-12-02: DEV-UPGRADE moved 19.0 → 20.0 and its 19.0 pass was offered for 20.0).
export const checksPassedOn = (builds, branch, sha, version) => Boolean(sha) && builds.some(b => b.sha === sha && b.branch === branch &&
  b.phase === 'succeeded' && (b.development || b.environmentType === 'development') && b.version === version);

// heads: { branch: sha }, builds: { branch: [build] } (newest first), backups: the project's backup list entries.
export function upgradeReadiness({ provisioning, data, heads = {}, builds = {}, backups = [], now = Date.now() }) {
  const blocked = upgradeBlocked(data);
  const current = { release: data.odooRelease || '20-community', version: data.odooVersion || '20.0', edition: data.odooEdition || 'Community' };
  if (blocked) return { project: data.name, current, productionBranch: data.branch, eligible: false, reason: blocked, targets: [], backup: null };
  const targets = upgradeTargets(provisioning, data).map(({ id, version }) => ({ id, version, branches: [] }));
  const byId = new Map(targets.map(item => [item.id, item]));
  for (const branch of upgradeCandidates(provisioning, data)) {
    const release = developmentRelease(provisioning, data, branch).release;
    const sha = heads[branch] || '';
    const checksPassed = checksPassedOn(builds[branch] || [], branch, sha, release.version);
    byId.get(release.id)?.branches.push({ branch, sha, checksPassed });
  }
  const done = backups.filter(entry => entry.status === 'completed' && entry.createdAt && Number.isFinite(Date.parse(entry.createdAt)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const backup = done ? { id: done.id, createdAt: done.createdAt, type: done.type || '', size: done.size || 0,
    ageHours: Math.max(0, Math.round((now - Date.parse(done.createdAt)) / 3600000)) } : null;
  return { project: data.name, current, productionBranch: data.branch, eligible: targets.length > 0,
    reason: targets.length ? '' : 'No newer Odoo version of this edition is offered by the platform yet.', targets, backup,
    // Odoo's documentation covers Enterprise; Community is not mentioned, so the page says so.
    communityNote: current.edition !== 'Enterprise' };
}


// Gate for an upgrade rehearsal: a Staging at the newer release on an EMPTY database (the upgraded dump from Odoo is then
// loaded with Import Database), built from a Development branch that already runs that release and passed its checks.
// Returns { release } or { error }. Never copies Production data.
export function rehearsalGate({ provisioning, data, source, head, builds = [], stages = [] }) {
  const blocked = upgradeBlocked(data);
  if (blocked) return { error: blocked };
  if (!upgradeCandidates(provisioning, data).includes(source))
    return { error: 'Choose a Development branch that is set to a newer Odoo version in its Branch Settings.' };
  const release = developmentRelease(provisioning, data, source).release;
  if (!checksPassedOn(builds, source, head, release.version))
    return { error: 'Development checks must pass on Odoo ' + release.version + ' on the latest commit of ' + source + ' first. Rebuild it after changing its Odoo version.' };
  if (stages.some(stage => stage.rehearsal && !stage.deleting))
    return { error: 'This project already has an upgrade rehearsal Staging. Delete it first.' };
  return { release };
}
