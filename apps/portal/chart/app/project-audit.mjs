// Project Audit Logs (Odoo.sh style): who did what, when and where, one append-only list per project.
// Rows live in the platform PostgreSQL (table: scripts/audit-log.psql) and are kept for 90 days.
// The portal writes a row when an action is requested: done (2xx), refused (4xx, with the reason) or failed (5xx).
// Rows never hold passwords, tokens, subscription codes or Odoo data: details come from an allow-list below.
// Until the table exists nothing is recorded and the page says the log is not set up (fail closed).

const table = 'portal_catalog.audit_log';
export const auditRetentionDays = 90;
export const auditScreenDays = 30;
const missingTable = error => error?.code === '42P01';
const clip = (value, max) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const columns = 'id::text AS id, at, project, environment, branch, github_id::text AS "githubId", login, action, result, detail';

export function auditStore(query, { now = () => Date.now() } = {}) {
  let lastPrune = 0;
  const prune = async () => {
    lastPrune = now();
    await query('DELETE FROM ' + table + " WHERE at < now() - make_interval(days => $1)", [auditRetentionDays]);
  };
  return {
    // Never throws: an audit outage must not break the action itself (it is logged to the container log).
    async append(entry) {
      try {
        await query('INSERT INTO ' + table + ' (project, environment, branch, github_id, login, action, result, detail) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', [
          clip(entry.project, 128), clip(entry.environment, 32), clip(entry.branch, 255),
          Number.isSafeInteger(entry.githubId) && entry.githubId > 0 ? entry.githubId : null,
          clip(entry.login, 64), clip(entry.action, 64), ['done', 'refused', 'failed'].includes(entry.result) ? entry.result : 'done',
          clip(entry.detail, 300)]);
        if (now() - lastPrune > 3600000) await prune();
        return true;
      } catch (error) {
        if (!missingTable(error)) console.error('Audit log:', error.message);
        return false;
      }
    },
    // Newest first. githubId limits the rows to one person's own actions (Developers).
    async list({ project, since, until = new Date(now()), githubId = null, limit = 5000 }) {
      try {
        const rows = (await query('SELECT ' + columns + ' FROM ' + table +
          ' WHERE project = $1 AND at >= $2 AND at <= $3 AND ($4::bigint IS NULL OR github_id = $4) ORDER BY at DESC, id DESC LIMIT $5',
          [project, since, until, githubId, Math.min(Math.max(1, limit), 50000)])).rows;
        return { ready: true, rows: rows.map(r => ({ ...r, at: new Date(r.at).toISOString() })) };
      } catch (error) {
        if (missingTable(error)) return { ready: false, rows: [] };
        throw error;
      }
    },
    prune,
    // Delete Project: a later project with the same name must not inherit these rows.
    async removeProject(project) {
      try { await query('DELETE FROM ' + table + ' WHERE project = $1', [project]); }
      catch (error) { if (!missingTable(error)) throw error; }
    }
  };
}

// Which requests are audited, and the safe detail of each. Returns null for reads and unknown routes.
// p: URL search params; input: the parsed JSON body (when the route read one).
export function auditAction(method, path, p, input) {
  const get = name => p.get(name) || '';
  const env = name => ({ branch: get(name) });
  if (method === 'GET') {
    if (path === '/github/connect') return { action: p.has('as') ? 'Connect as' : 'Connect', ...env('environment'),
      detail: p.has('as') ? 'Odoo user #' + clip(get('as'), 12) : 'Opened Odoo as the administrator' };
    if (path === '/api/project-logs') return { action: 'Open logs', ...env('branch'), detail: ({ pip: 'Dependency log', import: 'Database import log' })[get('source')] || 'Odoo log', repeat: true };
    if (path === '/api/project-backups/download') return { action: 'Download backup', ...env('branch'), detail: 'Backup ' + clip(get('id'), 80) };
    return null;
  }
  if (path === '/api/project-merge' && method === 'POST') return { action: 'Merge', ...env('target'), detail: clip(get('source'), 120) + ' into ' + (clip(get('target'), 120) || 'Production') };
  if (path === '/api/project-upgrade-import' && method === 'POST') return { action: 'Load upgraded database into rehearsal Staging', ...env('branch'), detail: 'From test upgrade ' + clip(get('transfer'), 40) };
  if (path === '/api/project-upgrade-contract' && method === 'POST') return { action: 'Set Odoo subscription code', environment: 'production', detail: 'For upgrades through Odoo (the code is not recorded)' };
  if (path === '/api/project-upgrade-contract' && method === 'DELETE') return { action: 'Remove Odoo subscription code', environment: 'production', detail: '' };
  if (path === '/api/project-upgrade-test' && method === 'POST') return { action: 'Send test upgrade to Odoo', environment: 'production', detail: 'To Odoo ' + clip(get('version'), 8) + (get('backup') ? ', backup ' + clip(get('backup'), 80) : '') };
  if (path === '/api/project-upgrade-production' && method === 'POST') return { action: 'Upgrade Production', environment: 'production', detail: 'With the code of ' + clip(get('rehearsalSha'), 12) };
  if (path === '/api/project-upgrade-rehearsal' && method === 'POST') return { action: 'Create rehearsal Staging', ...env('branch'), detail: 'From ' + clip(get('source'), 120) };
  if (path === '/api/project-production-branch' && method === 'POST') return { action: 'Change Production branch', environment: 'production', detail: 'Make ' + clip(get('branch'), 120) + ' the Production branch' };
  if (path === '/api/project-rollback' && method === 'POST') return { action: 'Roll back', environment: 'production', detail: (get('mode') === 'data' ? 'Code and data, from ' : 'Code only, from ') + clip(get('from'), 12) + ' to ' + clip(get('to'), 12) };
  if (path === '/api/project-builds' && method === 'POST') {
    // On Staging a rebuild always starts from a fresh copy of Production; the recorder names it so.
    if (p.has('rebuild')) return { action: 'Rebuild', ...env('branch'), detail: 'Build ' + clip(get('rebuild'), 80) };
    if (p.has('retry')) return { action: 'Retry build', ...env('branch'), detail: 'Build ' + clip(get('retry'), 80) };
    if (p.has('cancel')) return { action: 'Cancel build', ...env('branch'), detail: 'Build ' + clip(get('cancel'), 80) };
    return null;
  }
  if (path === '/api/development-branch' && method === 'POST') return { action: 'Create Development branch', ...env('branch'), detail: 'From ' + (clip(get('source'), 120) || 'Production') };
  if (path === '/api/staging-fork' && method === 'POST') return { action: 'Create Staging', ...env('branch'), detail: 'From ' + (clip(get('source'), 120) || 'Production') };
  if (path === '/api/staging-environment' && method === 'DELETE') return { action: 'Delete Staging', ...env('branch'), detail: '' };
  if (path === '/api/staging-environment' && method === 'POST' && get('action') === 'resume') return { action: 'Resume Staging', ...env('branch'), detail: '' };
  if (path === '/api/staging-environment' && method === 'POST' && get('action') === 'stop') return { action: 'Stop Staging', ...env('branch'), detail: '' };
  if (path === '/api/project-branch' && method === 'DELETE') return { action: 'Delete branch', ...env('branch'), detail: '' };
  if (path === '/api/project-backups' && method === 'POST') return { action: 'Create backup', ...env('branch'), detail: clip(get('comment'), 200) };
  if (path === '/api/project-imports' && method === 'POST') return { action: 'Import backup', ...env('branch'), detail: 'Upload' };
  if (path === '/api/project-imports/confirm' && method === 'POST') return { action: 'Load imported backup', ...env('branch'), detail: 'Import ' + clip(get('id'), 80) };
  if (path === '/api/project-imports/restore' && method === 'POST') return { action: 'Restore backup', ...env('branch'), detail: 'Backup ' + clip(get('backup'), 80) };
  if (path === '/api/project-imports/ssh' && method === 'POST') return { action: 'SFTP import', ...env('branch'), detail: clip(input?.action, 40) };
  if (path === '/api/projects' && method === 'DELETE') return { action: 'Delete project', environment: 'production', detail: '' };
  if (path === '/api/projects' && method === 'PATCH') {
    if (p.has('rename')) return { action: 'Rename project', environment: 'production', detail: 'To ' + clip(get('rename'), 120) };
    if (p.has('branchRelease')) return { action: 'Change branch Odoo version', environment: 'development', branch: clip(get('branch'), 200), detail: 'Release: ' + clip(get('branchRelease'), 64) };
    if (p.has('developmentModulePolicy')) return { action: 'Change Development settings', environment: 'development', detail: 'Modules: ' + clip(get('developmentModulePolicy'), 20) };
    const keys = [...p.keys()].filter(k => k !== 'project').map(k => clip(k, 40));
    return { action: 'Change Production settings', environment: 'production', detail: keys.length ? keys.join(', ') : '' };
  }
  if (path === '/api/project-size' && method === 'POST') {
    const where = p.has('environment') ? { environment: 'staging', branch: '', detail: 'Staging ' + clip(get('environment'), 80) + ': ' } : { environment: 'production', detail: '' };
    if (typeof input?.size === 'string') return { action: 'Change size', ...where, detail: where.detail + 'size ' + clip(input.size, 40) };
    return { action: 'Grow disk', ...where, detail: where.detail + clip(input?.disk, 20) + ' disk to ' + (Number.isFinite(input?.sizeGiB) ? input.sizeGiB : '?') + ' GiB' };
  }
  if (path === '/api/project-runtime' && method === 'POST') {
    const parts = [];
    if (Number.isInteger(input?.cronThreads)) parts.push('scheduled-action threads ' + input.cronThreads);
    if (typeof input?.smtpEgress === 'boolean') parts.push('outgoing mail ' + (input.smtpEgress ? 'on' : 'off'));
    return { action: 'Change Production runtime', environment: 'production', detail: parts.join(', ') };
  }
  if (path === '/api/project-ssh-access' && method === 'PATCH') return { action: 'Change SSH access', environment: 'production', detail: '' };
  if (path === '/api/project-subscription' && method === 'POST') return { action: 'Apply subscription code', environment: 'production', detail: '' };
  if (path === '/api/project-collaborators' && ['POST', 'PATCH', 'DELETE'].includes(method)) {
    const who = clip(input?.login || input?.username || get('login'), 64);
    const role = clip(input?.role, 20);
    return { action: ({ POST: 'Add collaborator', PATCH: 'Change collaborator', DELETE: 'Remove collaborator' })[method], environment: '',
      detail: [who, role && 'as ' + role].filter(Boolean).join(' ') };
  }
  return null;
}

// The outcome of a finished request: done, refused (with the reason) or failed. Null means: do not record.
export function auditResult(status, body) {
  if (status >= 200 && status < 400) return { result: 'done', reason: '' };
  if (status === 401 || status === 405) return null;
  const reason = typeof body?.error === 'string' ? clip(body.error, 160) : '';
  return status >= 500 ? { result: 'failed', reason } : { result: 'refused', reason };
}

// Repeated reads (opening logs) are recorded once per person, environment and kind every 10 minutes.
export function repeatFilter(windowMs = 600000, now = () => Date.now()) {
  const seen = new Map();
  return key => {
    const t = now();
    if (seen.size > 5000) for (const [k, at] of seen) if (t - at > windowMs) seen.delete(k);
    if (t - (seen.get(key) ?? -Infinity) < windowMs) return false;
    seen.set(key, t);
    return true;
  };
}

const csvCell = value => {
  const text = String(value ?? '');
  // Leading = + - @ would run as a formula in a spreadsheet: prefix them with an apostrophe.
  const safe = /^[=+\-@\t\r]/.test(text) ? "'" + text : text;
  return /[",\n\r]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
};
export const environmentLabel = (environment, branch) => environment === 'production' ? 'Production'
  : environment === 'staging' ? 'Staging' + (branch ? ' (' + branch + ')' : '')
  : environment === 'development' ? 'Development' + (branch ? ' (' + branch + ')' : '') : 'Project';
// UTF-8 with a byte-order mark so Excel shows Arabic names correctly.
export function auditCsv(rows) {
  const lines = [['Date (UTC)', 'User', 'Stage', 'Action', 'Result', 'Extra information'].join(',')];
  for (const r of rows) lines.push([r.at.replace('T', ' ').replace(/\.\d+Z$/, ''), r.login, environmentLabel(r.environment, r.branch), r.action, r.result, r.detail].map(csvCell).join(','));
  return '﻿' + lines.join('\r\n') + '\r\n';
}
