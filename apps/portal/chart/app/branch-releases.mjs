// Odoo version per Development branch (Odoo.sh: the Settings tab of a development branch picks the Odoo version).
//
// Production's release is the project's own (`odooRelease`, set at creation). Staging holds a copy of Production's
// database, so it always runs Production's release. Only a Development branch has a throwaway database, so only
// it may choose another release: the project record's `branchReleases` (JSON, branch → release id). A branch with
// no entry follows Production. Images are never accepted from a request: a release id must be in the
// administrator catalog (odoo-releases.mjs), have the project's edition, and not be restricted (Odoo 10).
import { releaseCatalog, restrictedRelease } from './odoo-releases.mjs';

export class BranchReleaseError extends Error {}

const RELEASE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

export function branchReleases(data = {}) {
  let stored = {};
  try { stored = JSON.parse(data.branchReleases || '{}'); } catch { /* invalid: none */ }
  const result = {};
  for (const [branch, id] of Object.entries(stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {})) {
    if (typeof id === 'string' && RELEASE_ID.test(id)) result[branch] = id;
  }
  return result;
}

// Releases a Development branch of this project may use: the project's edition, newest first, never restricted
// or legacy (Odoo 10 stays project-wide: its runners differ and it has no Development instances).
export function choosableReleases(provisioning, data = {}) {
  return releaseCatalog(provisioning)
    .filter(item => item.edition === (data.odooEdition || 'Community') && item.version !== '10.0' && !restrictedRelease(item))
    .sort((a, b) => parseFloat(b.version) - parseFloat(a.version));
}

// The release a Development branch builds with and whether it differs from Production's. A stored id that is
// no longer offered (catalog changed) falls back to Production's release.
export function developmentRelease(provisioning, data = {}, branch) {
  const production = releaseCatalog(provisioning).find(item => item.id === (data.odooRelease || '20-community'));
  const id = branchReleases(data)[branch];
  const own = id && id !== production?.id ? choosableReleases(provisioning, data).find(item => item.id === id) : undefined;
  return { release: own || production, own: Boolean(own) };
}

// The Odoo version label of a branch of this project (Production, Staging or Development).
export function branchVersion(provisioning, data = {}, branch, kind) {
  if (kind === 'development') return developmentRelease(provisioning, data, branch).release?.version || data.odooVersion || '20.0';
  if (kind === 'staging') {
    let stages = [];
    try { stages = JSON.parse(data.stagingEnvironments || '[]'); } catch { /* none */ }
    const rehearsal = stageRelease(provisioning, data, stages.find(stage => stage.branch === branch));
    if (rehearsal) return rehearsal.version;
  }
  return data.odooVersion || '20.0';
}

// The record's new `branchReleases` after a branch chooses `id`, or follows Production again (null).
export function withBranchRelease(provisioning, data = {}, branch, id) {
  const all = branchReleases(data);
  if (id === null || id === data.odooRelease) delete all[branch];
  else {
    if (!choosableReleases(provisioning, data).some(item => item.id === id))
      throw new BranchReleaseError('Choose one of the Odoo versions offered for this project.');
    all[branch] = id;
  }
  const text = JSON.stringify(all);
  if (text.length > 100000) throw new BranchReleaseError('Too many branches with their own Odoo version. Return some to Production\'s version first.');
  return text;
}

// A merge into Staging or Production (or Make Production) must keep one Odoo version: their databases hold
// Production's data. Development into Development only warns. Returns { error } | { warning } | {}.
export function mergeVersionCheck(provisioning, data, { source, sourceType, target, targetType }) {
  const of = (branch, type) => branchVersion(provisioning, data, branch, type);
  const from = of(source, sourceType), to = of(target, targetType);
  if (from === to) return {};
  if (targetType === 'development')
    return { warning: source + ' runs Odoo ' + from + ' and ' + target + ' runs Odoo ' + to + '. Module versions and code may not match; the target\'s checks decide.' };
  return { error: source + ' runs Odoo ' + from + ' but ' + (targetType === 'production' ? 'Production' : 'Staging ' + target) + ' runs Odoo ' + to +
    '. Set ' + source + ' to Odoo ' + to + ' in its Branch Settings, let its checks pass on that version, then merge again. Moving Production to another version is an upgrade, not a merge.' };
}

// An upgrade rehearsal Staging (project-upgrade.mjs) runs a newer release than Production: its own `release` in the
// project's stagingEnvironments entry. Any other Staging keeps Production's version (it holds a copy of its data).
// An id the catalog no longer offers returns null and the Staging falls back to Production's release.
export function stageRelease(provisioning, data = {}, stage = {}) {
  if (!stage?.rehearsal || typeof stage.release !== 'string') return null;
  return choosableReleases(provisioning, data).find(item => item.id === stage.release && parseFloat(item.version) > parseFloat(data.odooVersion || '20.0')) || null;
}
