import { publicMessage, publicText } from './public-text.mjs';
import { buildSnapshotPrefix } from './backup-s3.mjs';
import { setEnvironmentBackend, directHealthPath, proxyMode } from './project-envoy.mjs';
import { databaseInstances, growableProvisioning, operatorReady, quantity, stagingStorage, withGrowableStorage } from './staging-capacity.mjs';
import { growableVolume } from './volume-recycling.mjs';
import { saasProvisioningOverrides } from './saas-sizing.mjs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { subscriptionPaused, pausedAnnotation } from './subscriptions.mjs';
import { ensureJobDatabasePolicy, jobDatabaseLabel } from './job-database-policy.mjs';
import { databaseTarget, deploymentDatabase, objectStoreSnapshots } from './shared-database.mjs';
import { stagingImportState } from './saas-shared-database.mjs';
import { hardenOdooPod } from './pod-hardening.mjs';
import { odooRuntime } from './odoo-runtime.mjs';
import { resumeStaging, stoppedAnnotation } from './staging-idle.mjs';
import { DEVELOPMENT_BRANCH, DEVELOPMENT_BUILT_AT, DEVELOPMENT_OF, developmentFailure, developmentResources, developmentSettings } from './development-instances.mjs';
import { effectiveDevelopmentSettings } from './development-settings.mjs';
import { branchVersion, developmentRelease } from './branch-releases.mjs';
import { cacheName, checkRequirements, dependencyJob, dependencyKey, dependencySettings, pipFailure, publishedResult, rootRequirements, unsupportedReason, validImage } from './python-deps.mjs';
import { trimArchive } from './source-archive.mjs';
// Empties the application database as its owner (odoo, or a demo login on the shared demo database). Extensions another role installed in public (vector, for Odoo's ai module) stay:
// odoo cannot create them again. Same text as CLEAR_SCHEMA in import-worker.py; no single quotes (shell) and no $$ (Kubernetes).
export const clearSchema = `DO $hmlab$
DECLARE q text; qs text[]; keep oid[]; me oid := (SELECT oid FROM pg_roles WHERE rolname = current_user);
BEGIN
  SELECT array_agg(format($q$DROP SCHEMA IF EXISTS %I CASCADE$q$, nspname)) INTO qs FROM pg_namespace WHERE nspowner = me AND nspname <> $q$public$q$ AND nspname !~ $q$^pg_$q$;
  FOREACH q IN ARRAY coalesce(qs, ARRAY[]::text[]) LOOP EXECUTE q; END LOOP;
  keep := ARRAY(SELECT e.oid FROM pg_extension e LEFT JOIN pg_available_extension_versions v ON v.name = e.extname AND v.version = e.extversion
    WHERE e.extnamespace = to_regnamespace($q$public$q$) AND (e.extowner <> me OR (v.superuser AND NOT v.trusted)));
  IF cardinality(keep) = 0 THEN
    DROP SCHEMA public CASCADE; CREATE SCHEMA public AUTHORIZATION CURRENT_USER; RETURN;
  END IF;
  SELECT array_agg(format($q$DROP EXTENSION IF EXISTS %I CASCADE$q$, extname)) INTO qs FROM pg_extension WHERE extnamespace = to_regnamespace($q$public$q$) AND NOT oid = ANY(keep);
  FOREACH q IN ARRAY coalesce(qs, ARRAY[]::text[]) LOOP EXECUTE q; END LOOP;
  SELECT array_agg(format($q$DROP %s IF EXISTS public.%I CASCADE$q$, CASE relkind WHEN $q$v$q$ THEN $q$VIEW$q$ WHEN $q$m$q$ THEN $q$MATERIALIZED VIEW$q$ WHEN $q$S$q$ THEN $q$SEQUENCE$q$ WHEN $q$f$q$ THEN $q$FOREIGN TABLE$q$ ELSE $q$TABLE$q$ END, relname) ORDER BY relkind = $q$S$q$) INTO qs
    FROM pg_class c WHERE relnamespace = to_regnamespace($q$public$q$) AND relkind IN ($q$r$q$, $q$p$q$, $q$v$q$, $q$m$q$, $q$S$q$, $q$f$q$)
    AND NOT EXISTS (SELECT 1 FROM pg_depend WHERE classid = to_regclass($q$pg_class$q$) AND objid = c.oid AND deptype = $q$e$q$);
  FOREACH q IN ARRAY coalesce(qs, ARRAY[]::text[]) LOOP EXECUTE q; END LOOP;
  SELECT array_agg(format($q$DROP ROUTINE IF EXISTS %s CASCADE$q$, p.oid::regprocedure)) INTO qs FROM pg_proc p WHERE pronamespace = to_regnamespace($q$public$q$)
    AND NOT EXISTS (SELECT 1 FROM pg_depend WHERE classid = to_regclass($q$pg_proc$q$) AND objid = p.oid AND deptype = $q$e$q$);
  FOREACH q IN ARRAY coalesce(qs, ARRAY[]::text[]) LOOP EXECUTE q; END LOOP;
  SELECT array_agg(format($q$DROP TYPE IF EXISTS public.%I CASCADE$q$, typname)) INTO qs FROM pg_type t WHERE typnamespace = to_regnamespace($q$public$q$) AND typtype IN ($q$e$q$, $q$d$q$)
    AND NOT EXISTS (SELECT 1 FROM pg_depend WHERE classid = to_regclass($q$pg_type$q$) AND objid = t.oid AND deptype = $q$e$q$);
  FOREACH q IN ARRAY coalesce(qs, ARRAY[]::text[]) LOOP EXECUTE q; END LOOP;
END $hmlab$;
`;

export const buildLock = 'hmlab.io/build-lock';
export const buildJobRetention = settings => {
  const value = settings?.buildJobRetentionSeconds ?? 604800;
  if (!Number.isInteger(value) || value < 3600) throw Error('buildJobRetentionSeconds must be at least 3600');
  return value;
};
const terminal = new Set(['succeeded', 'failed', 'superseded', 'skipped', 'rolled_back', 'recovery_required']);
const networkRetryMs = 15 * 60000;
const transientCodes = new Set(['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN', 'ENOTFOUND', 'ENETUNREACH', 'EHOSTUNREACH', 'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT', 'UND_ERR_SOCKET', 'UND_ERR_CLOSED']);
// Network failures and GitHub's own outages (5xx, rate limiting) are worth retrying; anything else is a real error.
export function transientNetworkError(error) {
  const code = error?.cause?.code || error?.code;
  return error?.message === 'fetch failed' || ['TimeoutError', 'AbortError'].includes(error?.name) || transientCodes.has(code) ||
    error?.status === 429 || (error?.status >= 500 && error?.status < 600);
}
const readmeSkipMessage = 'README-only push; Odoo checks skipped';
// Build sources (`<build>-src-N`, `<build>-runner`) live in etcd. Once a build is finished and no
// project Deployment or running pod mounts them, they are pruned so etcd does not fill up.
const sourceConfigMap = /^(build-[a-f0-9]{32})-(?:src-\d+|runner)$/;
const sourcePruneGraceMs = 15 * 60 * 1000;
const sourcePruneIntervalMs = 10 * 60 * 1000;
const sourcePruneBatch = 200;
function mountedBuilds(spec, into) {
  for (const volume of spec?.volumes ?? []) {
    for (const name of [volume.configMap?.name, ...(volume.projected?.sources ?? []).map(source => source.configMap?.name)]) {
      const match = /^(build-[a-f0-9]{32})-/.exec(name || '');
      if (match) into.add(match[1]);
    }
  }
  return into;
}
const clone = object => JSON.parse(JSON.stringify(object));
const hash = value => createHash('sha256').update(value).digest('hex');
const snapshotGuard=readFileSync(new URL('./snapshot-guard.py',import.meta.url),'utf8');
const runner = readFileSync(new URL('./build-runner.py', import.meta.url), 'utf8');
// Python 2.7 runner for the Odoo 10 image (odoo-runtime.mjs).
const runner10 = readFileSync(new URL('./build-runner-10.py', import.meta.url), 'utf8');

const requirementsMessages = {
  blocked: 'requirements.txt contains Python dependencies. Automatic pip installation is disabled. Use an administrator-built Odoo image.',
  empty: 'requirements.txt is empty. No packages were installed.',
  absent: 'No requirements.txt was found at the repository root. No packages were installed.',
  installed: 'requirements.txt packages were installed and added to this build\'s Odoo image.',
  cached: 'requirements.txt is unchanged; the Odoo image with its packages was reused.',
  failed: 'requirements.txt packages could not be installed.',
  invalid: 'requirements.txt was refused.'
};
function requirementsOutcome(output) {
  if (output.includes('Python requirements need an administrator-built base image; automatic pip installation is not enabled')) return 'blocked';
  return /^HMLAB_REQUIREMENTS:(blocked|empty|absent|installed)\s*$/m.exec(output)?.[1];
}
// The pod template annotation that names the platform Odoo image a project's Python package image was built on,
// so a later build starts again from the platform image instead of stacking package layers.
export const baseImageAnnotation = 'hmlab.io/base-image';
const tailText = (text, limit) => text.length > limit ? '[earlier lines omitted]\n' + text.slice(-limit) : text;

// One readable line for the build card: failed test names, else the real exception (not the runner's
// CalledProcessError wrapper), else the last Odoo ERROR line. Secrets never reach build records.
const secretLine = /password|passwd|secret|token|PGPASSWORD|BEGIN [A-Z ]*PRIVATE KEY/i;
export const redactLog = text => String(text || '').split('\n').filter(line => !secretLine.test(line)).join('\n');
export function failureReason(log) {
  const lines = redactLog(log).split('\n').map(line => line.trimEnd());
  const odooLine = /^\d{4}-\d{2}-\d{2}[ T][\d:,.]+\s+\d+\s+(ERROR|CRITICAL|WARNING|INFO)\s+\S+\s+([\w.]+):\s?(.*)$/;
  const tests = [];
  let summary = '';
  for (const [index, line] of lines.entries()) {
    const entry = odooLine.exec(line);
    if (!entry) continue;
    const test = /^(FAIL|ERROR): (\S+)/.exec(entry[3]);
    if (entry[1] === 'ERROR' && test && /\.tests?\b/.test(entry[2])) {
      const module = /odoo\.addons\.(\w+)\./.exec(entry[2])?.[1];
      const detail = lines.slice(index + 1, index + 40).find(next => /^[\w.]*(Error|Exception)\b/.test(next));
      tests.push(test[2] + (module ? ' (' + module + ')' : '') + (detail ? ': ' + detail : ''));
    }
    if (entry[2] === 'odoo.tests.result' && /failed|error/.test(entry[3])) summary = entry[3].replace(/ when loading database.*$/, '');
  }
  if (tests.length) return ('Tests failed' + (summary ? ' (' + summary + ')' : '') + ': ' + tests.slice(0, 3).join('; ') + (tests.length > 3 ? '; …' : '')).slice(0, 600);
  const wrapper = /^(subprocess\.)?CalledProcessError\b|^SystemExit\b/;
  let exceptionAt = -1;
  for (let index = lines.length - 1; index >= 0; index--) {
    if (/^(?:[A-Za-z_][\w.]*)?(Error|Exception|Exit|Interrupt|Warning)\b(:|$)/.test(lines[index]) && !wrapper.test(lines[index])) { exceptionAt = index; break; }
  }
  if (exceptionAt >= 0) {
    let reason = lines[exceptionAt];
    // Odoo ends some messages with a colon and puts the cause on the next line ("file … could not be processed:").
    if (reason.endsWith(':') && lines[exceptionAt + 1]?.trim()) reason += ' ' + lines[exceptionAt + 1].trim();
    // Only this exception's own traceback: an earlier, unrelated traceback must not name the file.
    const before = lines.slice(Math.max(0, exceptionAt - 40), exceptionAt);
    const start = before.findLastIndex(line => /^Traceback \(most recent call last\)/.test(line));
    const file = [...before.slice(start + 1)].reverse().find(line => /^\s*File "\/work\/addons\/[^"]+", line \d+/.test(line));
    const loading = [...lines.slice(0, exceptionAt)].reverse().map(line => /odoo\.modules\.loading: loading (\S+)/.exec(line)?.[1]).find(Boolean);
    // Repository code in the traceback (a migration, a model, a syntax error) is where to look; otherwise the data file
    // Odoo was loading (an XML or CSV error raised inside Odoo itself).
    if (file) reason += ' in ' + /"\/work\/addons\/([^"]+)", line (\d+)/.exec(file).slice(1).join(' line ');
    else if (loading && /\//.test(loading) && !reason.includes(loading)) reason += ' while loading ' + loading;
    return reason.slice(0, 600);
  }
  const error = [...lines].reverse().map(line => odooLine.exec(line)).find(entry => entry && ['ERROR', 'CRITICAL'].includes(entry[1]));
  if (error) return (error[3] || error[2]).slice(0, 600);
  return lines.filter(line => line.trim() && !/^\s*[\^~]+\s*$/.test(line)).slice(-1)[0]?.slice(0, 600) || '';
}

export function buildDiagnostics(logs) {
  const results = []; let type = 'build', active = null, traceback = [];
  for (const line of logs.split('\n')) {
    const section = /^\[([^\]]+)\]$/.exec(line);
    if (section) { type = section[1]; active = null; traceback = []; continue; }
    const entry = /^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?)\s+\d+\s+(DEBUG|INFO|WARNING|ERROR|CRITICAL)\s+(.*)$/.exec(line);
    if (entry) {
      active = null; traceback = [];
      if (['WARNING', 'ERROR', 'CRITICAL'].includes(entry[2])) {
        active = { date: entry[1], level: entry[2], type, message: entry[3] }; results.push(active);
      }
      continue;
    }
    if (/^Traceback/.test(line)) traceback = [line];
    else if (traceback.length) traceback.push(line);
    if (active && line.trim()) active.message = (active.message + '\n' + line).slice(0, 12000);
    else if (/^(?:[\w.]*Error|[\w.]*Exception):/.test(line)) {
      results.push({ date: null, level: 'ERROR', type, message: (traceback.length ? traceback.join('\n') : line).slice(-12000) });
      traceback = [];
    }
  }
  return results.slice(-200);
}

// Production rollouts also write an off-node "update" backup (like Odoo.sh's pre-update backup) to the
// project's backup storage while Odoo is stopped. The local dump stays the fast rollback source.
export const updateBackupName = state => 'update-' + state.id.slice('build-'.length);
// startDevelopment(state, environment) → {name, host} or null (development-instances.mjs): provisions the
// Development instance of a branch whose checks passed; null keeps the build check-only.
export function buildPipeline({ kubernetes: k, config, installationToken, apiRequest, resolveEnvironment, backupTemplate, guard, startDevelopment }) {
  const settings = config.provisioning;
  if (!settings) return null;
  const ns = settings.namespace;
  const developmentInstances = developmentSettings(settings);
  // Odoo.sh-style requirements.txt (python-deps.mjs); null when disabled.
  const pythonDeps = dependencySettings(settings);
  const depsJobs = pythonDeps && '/apis/batch/v1/namespaces/' + pythonDeps.namespace + '/jobs';
  const depsMaps = pythonDeps && '/api/v1/namespaces/' + pythonDeps.namespace + '/configmaps';
  const depsPods = pythonDeps && '/api/v1/namespaces/' + pythonDeps.namespace + '/pods';
  // Validated at startup so a bad value can never stop a rollout that is already in maintenance.
  const localSnapshots = settings.buildLocalSnapshots ?? 2;
  // Odoo.sh-style Staging data: 'rebuild' copies Production only on Rebuild, 'always' on every Staging build.
  const stagingFreshData = settings.stagingFreshData ?? 'rebuild';
  // Odoo.sh-style code-only rollouts: when the check finds nothing to install or upgrade, Odoo keeps serving
  // (no maintenance window, no backups: the database does not change) and the new revision rolls out pod by pod.
  // Odoo.sh-style yellow builds: the check also tries to install addons that are not installed yet (on its copy).
  const installCheck = settings.buildInstallCheck ?? true;
  if (typeof installCheck !== 'boolean') throw Error('buildInstallCheck must be true or false');
  const liveRollouts = settings.buildLiveRollouts ?? true;
  if (typeof liveRollouts !== 'boolean') throw Error('buildLiveRollouts must be true or false');
  if (!['rebuild', 'always'].includes(stagingFreshData)) throw Error("stagingFreshData must be 'rebuild' or 'always'");
  if (!Number.isInteger(localSnapshots) || localSnapshots < 1 || localSnapshots > 10) throw Error('buildLocalSnapshots must be between 1 and 10');
  // Where rollback snapshots and fresh Staging copies live between build Jobs (docs/PORTAL-PROVIDERS.md, phase 5):
  // 'volume' (default) on each environment's -build-backups claim; 'objectStore' in the backup bucket under
  // <backups.prefix>/build-snapshots/<environment>/, with only a scratch emptyDir in each Job.
  const snapshotTarget = settings.buildBackups?.target ?? 'volume';
  if (!['volume', 'objectStore'].includes(snapshotTarget)) throw Error("buildBackups.target must be 'volume' or 'objectStore'");
  const objectSnapshots = snapshotTarget === 'objectStore';
  if (objectSnapshots && !(settings.backups?.enabled && settings.backups.endpoint && settings.backups.bucket && settings.backups.existingSecret))
    throw Error('buildBackups.target objectStore needs backups.enabled with endpoint, bucket and existingSecret');
  const core = '/api/v1/namespaces/' + ns;
  const maps = core + '/configmaps';
  const jobs = '/apis/batch/v1/namespaces/' + ns + '/jobs';
  const deployments = '/apis/apps/v1/namespaces/' + ns + '/deployments';
  const routes = '/apis/gateway.networking.k8s.io/v1/namespaces/' + ns + '/httproutes';
  const selector = '?labelSelector=hmlab.io%2Fbuild-record%3Dtrue';
  let running = false;
  const labels = state => ({ 'hmlab.io/project': state.environment, 'hmlab.io/build': 'true' });
  const checked = async (path, body, method, allowed = [200]) => {
    const result = await k(path, body, method);
    if (!allowed.includes(result.status)) throw Error('Build operation failed (' + result.status + '): ' + path.split('?')[0]);
    return result.data;
  };
  const create = (path, kind, name, state, fields, apiVersion = 'v1') => checked(path, {
    apiVersion, kind, metadata: { name, labels: labels(state) }, ...fields
  }, 'POST', [201, 409]);
  async function save(record, state, phase = state.phase, message = '') {
    const now = new Date().toISOString();
    // A short phase history (phase and entry time only) backs the Store's provisioning step log.
    const history = phase === state.phase ? state.history :
      [...(Array.isArray(state.history) ? state.history : [{ phase: state.phase, at: state.enteredAt || state.createdAt }]), { phase, at: now }].slice(-24);
    state = { ...state, phase, ...(message && { message }), updatedAt: now, enteredAt: phase === state.phase ? (state.enteredAt || state.updatedAt) : now, ...(history && { history }) };
    await checked(maps + '/' + record.metadata.name, {
      metadata: { resourceVersion: record.metadata.resourceVersion }, data: { state: JSON.stringify(state) }
    }, 'PATCH');
  }
  const all = async () => (await checked(maps + selector)).items;
  async function list(project, branch) {
    return (await all()).map(item => JSON.parse(item.data.state)).filter(s => s.project === project && (!branch || s.branch === branch))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 50)
      .map(({ id, sha, branch, phase, message, createdAt, updatedAt, enteredAt, history, environment, backup, development, commitMessage, author, version, commits, environmentType, project: projectName, freshData, warnings, trimmed, modulePlan, fresh, previous, updateBackup, branchChange }) =>
        ({ id, sha, branch, phase, message: publicMessage(message), createdAt, updatedAt, enteredAt, history: Array.isArray(history) ? history : undefined, environment, backup: Boolean(backup), development, commitMessage, author, version, commits, freshData: Boolean(freshData),
          // Builds before the note existed stored it as a warning.
          warnings: Array.isArray(warnings) ? warnings.map(publicText).filter(text => !String(text).startsWith('The repository is over the build size limit')) : [],
          notes: trimmed?.files ? [trimmed.files + ' large store images and videos (' + Math.round(trimmed.bytes / 1024 ** 2) + ' MiB in static/description) were left out, because the repository is over the build size limit. Odoo does not normally need them.'] : [],
          environmentType: environmentType || (development ? 'development' : environment === projectName ? 'production' : 'staging'),
          // Production rollback (project-rollback.mjs): what served before this build, and whether it changed modules.
          previousSha: previous?.template?.metadata?.annotations?.['hmlab.io/git-revision'] || undefined,
          ...(typeof updateBackup === 'string' && { updateBackup }),
          ...(branchChange && { branchChange: { id: branchChange.id, from: branchChange.from, to: branchChange.to } }),
          codeOnly: !fresh && Array.isArray(modulePlan?.install) && Array.isArray(modulePlan?.upgrade) && !modulePlan.install.length && !modulePlan.upgrade.length }));
  }
  async function enqueue(pilot, event, live, development = false, options = {}) {
    const sha = event.after;
    const branch = event.ref.slice('refs/heads/'.length);
    // idSalt (Production branch change): a build distinct from an earlier build of the same branch and commit,
    // for example the Development check of the branch that now becomes Production.
    const id = 'build-' + hash(pilot.stateName + ':' + branch + ':' + sha + (options.idSalt ? ':' + options.idSalt : '')).slice(0, 32);
    const now = new Date().toISOString();
    const change = !development && !pilot.parentStateName && options.branchChange;
    const state = { id, project: pilot.record.data.name, environment: pilot.project, parentStateName: pilot.parentStateName || pilot.stateName,
      branch, sha, fullName: pilot.record.data.fullName, repositoryId: pilot.record.data.repositoryId,
      ...(change && { branchChange: { id: change.id, from: change.from, to: change.to } }),
      phase: 'queued', message: pilot.stagingPending ? 'Waiting for Staging provisioning; retry the fork if provisioning was interrupted' : 'Push queued for isolated checks', createdAt: now, updatedAt: now, development,
      ...(development && event.forced === false && event.created === false && /^[a-f0-9]{40}$/.test(event.before || '') && !/^0+$/.test(event.before) && { before: event.before }),
      commitMessage: (event.head_commit?.message || 'GitHub push').slice(0, 300),
      author: String(event.head_commit?.author?.username || event.head_commit?.author?.name || event.pusher?.name || '').slice(0, 100),
      commits: (event.commits || []).slice(-100).map(c => ({ id: c.id, message: String(c.message || '').slice(0, 300), date: c.timestamp, author: String(c.author?.username || c.author?.name || '').slice(0, 100) })),
      version: branchVersion(settings, pilot.record.data, branch, development ? 'development' : 'production'),
      // Demo engine: the exact pinned template commit is built; the template branch may move on.
      ...(pilot.record.data.saasDemo === 'true' && !development && !pilot.parentStateName && { pinned: true }),
      environmentType: development ? 'development' : pilot.parentStateName ? 'staging' : 'production',
      ...(!development && pilot.parentStateName && !pilot.stagingPending && !pilot.stagingRehearsal && (options.freshData || stagingFreshData === 'always') && { freshData: true }) };
    const result = await k(maps, { apiVersion: 'v1', kind: 'ConfigMap', metadata: {
      name: id, labels: { ...labels(state), 'hmlab.io/build-record': 'true' }
    }, data: { state: JSON.stringify(state) } });
    if (![201, 409].includes(result.status)) throw Error('Could not persist the push. GitHub may retry delivery.');
    return { message: 'Build queued.', build: id, commit: sha };
  }
  // Records a push that was not built, so the branch history explains why.
  async function refuse(pilot, event, message) {
    const sha = event.after;
    const branch = event.ref.slice('refs/heads/'.length);
    const id = 'build-' + hash(pilot.stateName + ':' + branch + ':' + sha).slice(0, 32);
    const now = new Date().toISOString();
    const state = { id, project: pilot.record.data.name, environment: pilot.project, parentStateName: pilot.parentStateName || pilot.stateName,
      branch, sha, fullName: pilot.record.data.fullName, repositoryId: pilot.record.data.repositoryId,
      phase: 'failed', message: String(message).slice(0, 600), createdAt: now, updatedAt: now, development: true, refused: true,
      commitMessage: (event.head_commit?.message || 'GitHub push').slice(0, 300),
      author: String(event.head_commit?.author?.username || event.head_commit?.author?.name || event.pusher?.name || '').slice(0, 100),
      commits: [], version: branchVersion(settings, pilot.record.data, branch, 'development'), environmentType: 'development' };
    const result = await k(maps, { apiVersion: 'v1', kind: 'ConfigMap', metadata: {
      name: id, labels: { ...labels(state), 'hmlab.io/build-record': 'true' }
    }, data: { state: JSON.stringify(state) } });
    if (![201, 409].includes(result.status)) throw Error('Could not record the refused push.');
    return { message, build: id, commit: sha, refused: true };
  }
  async function readmeOnly(state, access) {
    if (!state.development || !/^[a-f0-9]{40}$/.test(state.before || '')) return false;
    try {
      const comparison = await apiRequest('/repos/' + state.fullName + '/compare/' + state.before + '...' + state.sha + '?per_page=1', access);
      return comparison.status === 'ahead' && comparison.merge_base_commit?.sha === state.before &&
        Array.isArray(comparison.files) && comparison.files.length === 1 &&
        comparison.files[0].filename === 'README.md' && comparison.files[0].status === 'modified' &&
        !comparison.files[0].previous_filename && typeof comparison.files[0].patch === 'string';
    } catch {
      return false;
    }
  }
  // Modules whose files changed since the deployed revision: their tests run in the check even without a version bump
  // (a code-only push used to run no tests at all). ['*'] when the list cannot be trusted: test every repository module.
  async function changedModules(state, base, access) {
    if (!/^[a-f0-9]{40}$/.test(base || '') || base === state.sha) return [];
    try {
      const comparison = await apiRequest('/repos/' + state.fullName + '/compare/' + base + '...' + state.sha, access);
      const files = Array.isArray(comparison.files) ? comparison.files : [];
      if (files.length >= 300) return ['*'];
      const names = new Set();
      for (const file of files) for (const path of [file.filename, file.previous_filename].filter(Boolean)) {
        const parts = String(path).split('/');
        const name = parts[0] === 'addons' && parts.length > 2 ? parts[1] : parts.length > 1 ? parts[0] : null;
        if (name && /^[A-Za-z0-9_]{1,128}$/.test(name)) names.add(name);
      }
      return [...names].sort();
    } catch {
      return ['*'];
    }
  }
  async function packageSource(state) {
    const access = await installationToken(state.fullName);
    const download = async timeout => {
      const response = await fetch('https://api.github.com/repos/' + state.fullName + '/tarball/' + state.sha, {
        headers: { Authorization: 'Bearer ' + access, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(timeout)
      });
      if (!response.ok) throw Error('Could not download the exact commit archive (' + response.status + ').');
      return response.body;
    };
    const maxMiB = Math.max(1, Math.min(64, Number(settings.buildSourceArchiveMaxMiB) || 8));
    const chunks = []; let size = 0, trimmed;
    for await (const chunk of await download(45000)) {
      size += chunk.length;
      if (size > maxMiB * 1024 * 1024) break;
      chunks.push(chunk);
    }
    let archive = Buffer.concat(chunks);
    // Over the limit: download again without the modules' store videos and screenshots (source-archive.mjs).
    if (size > maxMiB * 1024 * 1024) {
      const result = await trimArchive(await download(300000), maxMiB * 1024 * 1024);
      if (!result.archive) throw Error('Compressed repository exceeds the ' + maxMiB + ' MiB build limit, even without the large files in static/description.');
      archive = result.archive; trimmed = { files: result.files, bytes: result.bytes };
    }
    let requirements = null;
    try { requirements = rootRequirements(archive); } catch { /* The build runner reports an unreadable archive. */ }
    const parts = [];
    for (let offset = 0, index = 0; offset < archive.length; offset += 384 * 1024, index++) {
      const part = 'part-' + String(index).padStart(3, '0');
      const name = state.id + '-src-' + index;
      parts.push({ part, name });
      await create(maps, 'ConfigMap', name, state, { immutable: true, binaryData: {
        [part]: archive.subarray(offset, offset + 384 * 1024).toString('base64')
      } });
    }
    await create(maps, 'ConfigMap', state.id + '-runner', state, { immutable: true, data: {
      'runner.py': runner, ...(odooRuntime(state.version).legacy && { 'runner10.py': runner10 }), 'archive.json': JSON.stringify({ sha256: hash(archive), parts: parts.map(p => p.part) })
    } });
    return { parts, requirements, trimmed };
  }
  function sourceSpec(state) {
    return {
      volumes: [
        { name: 'runner', configMap: { name: state.id + '-runner' } },
        { name: 'bundle', projected: { sources: state.parts.map(p => ({ configMap: { name: p.name } })) } },
        { name: 'source', emptyDir: { sizeLimit: '128Mi' } }
      ],
      mounts: [{ name: 'runner', mountPath: '/runner', readOnly: true }, { name: 'bundle', mountPath: '/bundle', readOnly: true },
        { name: 'source', mountPath: '/work' }]
    };
  }
  const secretEnv = (name, secret, key) => ({ name, valueFrom: { secretKeyRef: { name: secret, key } } });
  // HA databases (docs/PORTAL-PROVIDERS.md, phase 4): record the primary before the rollback snapshot and
  // stop if a failover happens before the upgrade is verified. Single-instance databases are unaffected.
  async function primaryEpoch(state) {
    if (databaseInstances(settings, state.environment === state.project) < 2) return null;
    const cluster = await checked('/apis/postgresql.cnpg.io/v1/namespaces/' + ns + '/clusters/' + state.environment + '-db');
    if ((cluster.spec?.instances || 1) < 2) return null;
    const pod = cluster.status?.currentPrimary, timeline = cluster.status?.timelineID;
    if (!pod || cluster.status?.targetPrimary !== pod || !Number.isInteger(timeline))
      throw Error('The database is switching to another primary');
    return { pod, timeline };
  }
  async function samePrimary(state) {
    if (!state.primaryEpoch) return true;
    try { return JSON.stringify(await primaryEpoch(state)) === JSON.stringify(state.primaryEpoch); }
    catch { return false; }
  }
  async function checkWorkerDisk(state, allowUnbound = false) {
    if (!settings.checkLocalCapacity) return;
    const claim = await checked(core + '/persistentvolumeclaims/' + state.environment + '-build-backups');
    if (allowUnbound && claim.status?.phase !== 'Bound') return;
    const volume = claim.status?.phase === 'Bound' && await checked('/api/v1/persistentvolumes/' + claim.spec.volumeName);
    // A growable volume has its own logical volume; the backup job checks its free space itself.
    if (growableVolume(volume, settings)) return;
    const terms = volume?.spec?.nodeAffinity?.required?.nodeSelectorTerms;
    const [placement] = terms ?? [];
    const [hostname] = placement?.matchExpressions ?? [];
    if (!volume?.spec?.local || terms.length !== 1 || placement.matchFields?.length ||
        placement.matchExpressions.length !== 1 || hostname.key !== 'kubernetes.io/hostname' ||
        hostname.operator !== 'In' || hostname.values?.length !== 1)
      throw Error('Could not verify the worker for the rollback volume.');
    const policy = settings.stagingCapacity || {};
    const filesystem = 'node_filesystem_avail_bytes{mountpoint=' + JSON.stringify(policy.diskMountpoint || '/') + '}';
    const query = '(' + filesystem + ' and (time() - timestamp(' + filesystem + ') < 120)) * on(instance) group_left(nodename) node_uname_info{nodename=' + JSON.stringify(hostname.values[0]) + '}';
    let samples;
    try {
      const url = new URL('/api/v1/query', config.prometheusUrl);
      url.searchParams.set('query', query);
      const response = await fetch(url,{signal:AbortSignal.timeout(6500)});
      const body = await response.json();
      if (response.ok && body.status === 'success' && body.data.resultType === 'vector')
        samples = body.data.result.map(sample => Number(sample.value[1]));
    } catch { /* Report unavailable telemetry below. */ }
    if (!samples?.length || samples.some(sample => !Number.isFinite(sample) || sample < 0))
      throw Error('Worker disk monitoring is unavailable or stale.');
    if (Math.min(...samples) < quantity(policy.diskReserve || '20Gi'))
      throw Error('Worker disk headroom is below the required reserve.');
  }
  // Build snapshot transfer, run with the PostgreSQL image's python3/boto3 (CloudNativePG system images ship
  // barman-cloud and boto3). An upload is verified by size before the local copy may be removed.
  const snapshotStore = "import os,sys,boto3\nfrom botocore.config import Config\n" +
    "s3=boto3.client('s3',endpoint_url=os.environ['BACKUP_ENDPOINT'],region_name=os.environ.get('BACKUP_REGION','us-east-1')," +
    "aws_access_key_id=os.environ['ACCESS_KEY_ID'],aws_secret_access_key=os.environ['ACCESS_SECRET_KEY']," +
    "verify='/cert/ca.crt' if os.path.exists('/cert/ca.crt') else True," +
    "config=Config(signature_version='s3v4',s3={'addressing_style':'path'},connect_timeout=15,read_timeout=300,retries={'max_attempts':4}))\n" +
    "b,p=os.environ['BACKUP_BUCKET'],os.environ['SNAPSHOT_PREFIX']\nop,a=sys.argv[1],sys.argv[2:]\n" +
    "if op=='put':\n s3.upload_file(a[0],b,p+a[1])\n if s3.head_object(Bucket=b,Key=p+a[1])['ContentLength']!=os.path.getsize(a[0]): sys.exit('Snapshot upload size mismatch')\n" +
    "elif op=='get': s3.download_file(b,p+a[0],a[1])\n" +
    "elif op=='delete': s3.delete_object(Bucket=b,Key=p+a[0])\n" +
    "elif op=='prune':\n" +
    " found=sorted((o for page in s3.get_paginator('list_objects_v2').paginate(Bucket=b,Prefix=p) for o in page.get('Contents',[]) if o['Key'].endswith(a[0])),key=lambda o:o['LastModified'])\n" +
    " old=found[:max(0,len(found)-int(a[1]))]\n for o in old: s3.delete_object(Bucket=b,Key=o['Key'])\n print('Pruned build snapshots:',len(old))\n" +
    "else: sys.exit('Unknown snapshot operation')";
  const store = (...args) => 'python3 -c "$SNAPSHOT_STORE" ' + args.join(' ');
  // Per build: state.objectSnapshots is fixed when the build starts (a SaaS client on a shared server always uses the
  // bucket); builds started before it was recorded follow the platform setting.
  const inBucket = state => !state.development && (objectSnapshots || state.objectSnapshots === true);
  const keep = (state, file, after = '') => inBucket(state) ? '; ' + store('put', '/backups/' + file, file) + after : '';
  const fetch_ = (state, file) => inBucket(state) ? store('get', file, '/backups/' + file) + '; ' : '';
  function withSnapshotStore(spec, state) {
    if (!inBucket(state)) return spec;
    const backups = settings.backups;
    const secret = key => ({ valueFrom: { secretKeyRef: { name: backups.existingSecret, key } } });
    const env = [{ name: 'SNAPSHOT_STORE', value: snapshotStore }, { name: 'BACKUP_ENDPOINT', value: backups.endpoint },
      { name: 'BACKUP_BUCKET', value: backups.bucket }, { name: 'BACKUP_REGION', value: backups.region || 'us-east-1' },
      { name: 'SNAPSHOT_PREFIX', value: buildSnapshotPrefix(backups, state.environment) },
      { name: 'AWS_EC2_METADATA_DISABLED', value: 'true' },
      { name: 'ACCESS_KEY_ID', ...secret(backups.accessKeyIdKey || 'ACCESS_KEY_ID') },
      { name: 'ACCESS_SECRET_KEY', ...secret(backups.secretAccessKeyKey || 'ACCESS_SECRET_KEY') }];
    for (const c of [...(spec.initContainers || []), ...spec.containers])
      if (c.volumeMounts?.some(m => m.name === 'backups')) {
        c.env = [...(c.env || []), ...env];
        if (backups.caSecret) c.volumeMounts = [...c.volumeMounts, { name: 'snapshot-ca', mountPath: '/cert', readOnly: true }];
      }
    if (backups.caSecret) spec.volumes.push({ name: 'snapshot-ca', secret: { secretName: backups.caSecret, items: [{ key: backups.caKey || 'ca.crt', path: 'ca.crt' }] } });
    return spec;
  }
  // Production's connection as its Odoo container has it: a demo on the shared demo database
  // (shared-database.mjs) uses its own login and database there instead of <environment>-db / odoo.
  function productionDatabase(state) {
    const env = state.previous?.template?.spec?.containers?.find(c => c.name === 'odoo')?.env;
    const live = deploymentDatabase(env);
    return live.shared ? { ...live, cluster: live.host.replace(/-rw$/, ''), secret: live.secret || state.environment + '-shared-db' }
      : { host: state.environment + '-db-rw', user: 'odoo', name: 'odoo', shared: false, cluster: state.environment + '-db', secret: state.environment + '-db-app' };
  }
  function pg(state, command, production = false) {
    const locked = production && settings.backups?.enabled;
    const guarded=production&&command.includes('pg_dump');
    // With an off-node pre-update backup, the rollback volume keeps only recent dumps (buildLocalSnapshots, default 2).
    const prune=guarded&&command.includes('-production.tmp')&&settings.backups?.enabled&&settings.backups.preUpdateBackup!==false?"print('Pruned rollback files:',prune('/backups',"+localSnapshots+"))\n":'';
    const guard=guarded?snapshotGuard+"\n"+prune+"cur=c.cursor()\ncur.execute('SELECT pg_database_size(current_database())')\ncheck_space('/backups',cur.fetchone()[0],"+quantity(state.backupVolumeSize || settings.buildBackupSize || '10Gi')+")\n":'';
    const script = "import psycopg2,subprocess\nc=psycopg2.connect(connect_timeout=15)\nc.autocommit=True\n"+(locked?"c.cursor().execute('SELECT pg_advisory_lock(704821914241)')\n":'')+guard+"try: subprocess.run(['sh','-ec'," + JSON.stringify(command) + "],check=True)\nfinally: c.close()";
    return { name: 'database', image: state.postgresImage || settings.postgresImage, command: locked || guarded ? ['python3', '-c', script] : ['sh', '-ec', command],
      // runAsNonRoot is required by Pod Security `restricted` (security review N8).
      securityContext: { runAsNonRoot: true, runAsUser: 26, runAsGroup: 26, allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } },
      env: [{ name: 'PGHOST', value: production ? productionDatabase(state).host : '127.0.0.1' },
        { name: 'PGUSER', value: production ? productionDatabase(state).user : 'odoo' }, { name: 'PGDATABASE', value: production ? productionDatabase(state).name : 'odoo' },
        ...(production ? [secretEnv('PGPASSWORD', productionDatabase(state).secret, 'password')] : [])],
      resources: { requests: { cpu: '50m', memory: '64Mi' }, limits: { cpu: '1', memory: '512Mi' } },
      volumeMounts: [{ name: 'backups', mountPath: '/backups' }] };
  }
  const updateBackupRequired = state => Boolean(backupTemplate && settings.backups?.enabled && settings.backups.preUpdateBackup !== false &&
    !state.development && !state.fresh && state.environment === state.project);
  // A Production branch change keeps its off-site backup 90 days (type branch-change), labelled with the branch that
  // served the data it holds (docs/PRODUCTION-BRANCH-CHANGE.md).
  const updateBackupTemplate = (environment, state) => state.branchChange
    ? backupTemplate({ ...environment, record: { ...environment.record, data: { ...environment.record.data, branch: state.branchChange.from } } },
      'branch-change', ('Before Production branch change from ' + state.branchChange.from + ' to ' + state.branchChange.to).slice(0, 200))
    : backupTemplate(environment, 'update', 'Before update to ' + state.sha.slice(0, 8));
  // Fresh Staging data: a dump of the Production database, written to Staging's rollback volume.
  const sourceDump = state => '/backups/' + state.id + '-source.dump';
  // Dumping and restoring a large database takes longer: two more minutes per GiB of a database disk above the default.
  const largeDatabaseSeconds = state => state.checkDatabaseSize ? Math.ceil(quantity(state.checkDatabaseSize) / 2 ** 30) * 120 : 0;
  function copySource(state) {
    // Builds started before shared SaaS databases recorded no source: Production then has its own cluster.
    const source = state.sourceDatabase || { host: state.project + '-db-rw', user: 'odoo', name: 'odoo', secret: state.project + '-db-app' };
    // Shared backup lock: waits for a running Production upgrade, never blocks daily backups.
    const command = "find /backups -maxdepth 1 -name '*-source.dump' ! -name '" + state.id + "-source.dump' -delete; " +
      'pg_dump --format=custom --no-owner --no-acl --file=/backups/' + state.id + '-source.tmp; mv /backups/' + state.id + '-source.tmp ' + sourceDump(state) +
      keep(state, state.id + '-source.dump', '; ' + store('prune', '-source.dump', 1));
    const script = "import psycopg2,subprocess\nc=psycopg2.connect(connect_timeout=15)\nc.autocommit=True\nc.cursor().execute('SELECT pg_advisory_lock_shared(704821914241)')\n" +
      snapshotGuard + "\ncur=c.cursor()\ncur.execute('SELECT pg_database_size(current_database())')\ncheck_space('/backups',cur.fetchone()[0]," +
      quantity(state.backupVolumeSize || settings.buildBackupSize || '10Gi') + ")\ntry: subprocess.run(['sh','-ec'," + JSON.stringify(command) + "],check=True)\nfinally: c.close()";
    return { ...pg(state, command, true), command: ['python3', '-c', script],
      env: [{ name: 'PGHOST', value: source.host }, { name: 'PGUSER', value: source.user }, { name: 'PGDATABASE', value: source.name },
        secretEnv('PGPASSWORD', source.secret, 'password')] };
  }
  // One transaction instead of one commit per object: on HMLAB volumes every commit waits for a disk flush,
  // so an Odoo dump (thousands of tables, indexes and constraints) restored in 86-183 s object by object and in
  // 1-3 s as one transaction (measured 2026-11-17). A transaction that exceeds PostgreSQL's lock table
  // (very large databases) rolls back completely; `reset` empties the target again and the restore retries
  // object by object.
  const restoreCommand = (options, file, reset) =>
    '{ pg_restore --exit-on-error --single-transaction ' + options + ' ' + file + ' || { echo "Single-transaction restore failed; retrying object by object" >&2; ' +
    reset + '; pg_restore --exit-on-error ' + options + ' ' + file + '; }; }';
  const resetPublic = "psql -v ON_ERROR_STOP=1 -c '" + clearSchema + "'";
  // Replace the public schema from a custom-format dump and restore the metrics grants.
  const restoreFrom = (state, file, after = '', database = productionDatabase(state).name) =>
    'test -s ' + file + '; pg_restore --list ' + file + " | sed -e '/ SCHEMA - public /d' -e '/ COMMENT - EXTENSION /d' -e '/ EXTENSION - pg_stat_statements/d' > /backups/" + state.id + '-restore.list; ' + resetPublic + '; ' +
    restoreCommand('--no-owner --no-acl --use-list=/backups/' + state.id + '-restore.list --dbname=' + database, file, resetPublic) + '; ' +
    "psql -v ON_ERROR_STOP=1 <<'HMLAB_RESTORE_ACL'\n" +
    "SELECT 'GRANT USAGE ON SCHEMA public TO cnpg_metrics_exporter; " +
    "GRANT SELECT ON public.hmlab_filestore_metrics TO cnpg_metrics_exporter;' " +
    "WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cnpg_metrics_exporter') " +
    "AND to_regclass('public.hmlab_filestore_metrics') IS NOT NULL\n" +
    "\\gexec\n" + after + "HMLAB_RESTORE_ACL";
  // Same clean-up as the Staging fork import: Production sessions, Connect tickets and host do not carry over.
  // Kubernetes turns "$$" in a container command into "$", so use a named dollar-quote tag.
  const stagingImportSql = "DO $hmlab$ BEGIN IF to_regclass('public.hmlab_http_session') IS NOT NULL THEN TRUNCATE hmlab_http_session; END IF; " +
    "IF to_regclass('public.hmlab_connect_ticket') IS NOT NULL THEN TRUNCATE hmlab_connect_ticket; END IF; END $hmlab$;\n" +
    "DELETE FROM ir_config_parameter WHERE key IN ('hmlab.connect_initialized', 'web.base.url');\n";
  function extraction(state) {
    const spec = sourceSpec(state);
    const runtime = odooRuntime(state.version);
    return { name: 'source', image: state.image, command: [runtime.python, '/runner/' + runtime.buildRunner, 'extract'], volumeMounts: spec.mounts,
      env: [{ name: 'PREVIOUS_MODULES', value: JSON.stringify(state.previousModules) },
        // The runner accepts requirements.txt only when this build's image has exactly these packages installed.
        ...(state.requirementsSha256 && state.baseImage && state.image !== state.baseImage ? [{ name: 'BUILD_REQUIREMENTS_SHA256', value: state.requirementsSha256 }] : [])],
      resources: { requests: { cpu: '50m', memory: '64Mi' }, limits: { cpu: '1', memory: '256Mi' } },
      securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } } };
  }
  // mode 'develop': the install step of a live Development instance, with that instance's own Odoo container
  // (local database, Connect identity) as `platform`.
  function odoo(state, mode, platform = state.previous.template.spec.containers.find(c => c.name === 'odoo')) {
    const mounts = (platform.volumeMounts ?? []).filter(m => !['custom-addon', 'source', 'runner', 'bundle'].includes(m.name));
    const seed = state.saasSeed;
    const env = mode === 'check' ? [
      { name: 'HOST', value: '127.0.0.1' }, { name: 'USER', value: 'odoo' }, { name: 'PASSWORD', value: 'unused-local-trust' },
      { name: 'HMLAB_SESSION_DSN', value: 'postgresql://odoo@127.0.0.1:5432/odoo' }
    ] : platform.env;
    const runtime = odooRuntime(state.version);
    return { name: 'odoo', image: state.image, command: [runtime.python, '/runner/' + runtime.buildRunner, mode],
      volumeMounts: [...mounts, ...sourceSpec(state).mounts, ...(seed ? [{name:'saas-seed',mountPath:'/seed',readOnly:true}] : [])],
      env: [...env, { name: 'HMLAB_NEUTRALIZE_DATABASE', value: mode === 'check' || mode === 'develop' || (!state.development && state.environment !== state.project) ? 'true' : 'false' },
        { name: 'BUILD_ADDONS_PATH', value: state.addonsPath },
        { name: 'BUILD_REVISION', value: state.sha },
        { name: 'BACKUP_LOCK_ENABLED', value: settings.backups?.enabled ? 'true' : 'false' },
        { name: 'PREVIOUS_MODULES', value: JSON.stringify(state.previousModules || []) },
        { name: 'BUILD_DEVELOPMENT', value: state.development ? 'true' : 'false' },
        { name: 'DEVELOPMENT_MODULE_POLICY', value: state.developmentModulePolicy || 'all' },
        { name: 'DEVELOPMENT_MODULES', value: JSON.stringify(state.developmentModules || []) },
        // Branch Settings test suite (development-settings.mjs): 'modules', 'off' or 'tags' with BUILD_TEST_TAGS.
        ...(state.development ? [{ name: 'BUILD_TESTS', value: state.developmentTests || 'modules' },
          { name: 'BUILD_TEST_TAGS', value: state.developmentTestTags || '' }] : []),
        { name: 'FRESH_DATABASE', value: state.fresh ? 'true' : 'false' },
        ...(mode === 'check' && !state.development ? [{ name: 'BUILD_TEST_MODULES', value: JSON.stringify(state.changedModules || []) }] : []),
        { name: 'BUILD_DEMO_DATA', value: state.development && state.fresh && state.developmentDemoData ? 'true' : 'false' },
        ...(mode === 'upgrade' && state.live ? [{ name: 'BUILD_REQUIRE_NO_CHANGES', value: 'true' }] : []),
        { name: 'BUILD_INSTALL_CHECK', value: installCheck ? 'true' : 'false' },
        ...(mode === 'check' && state.branchChange ? [{ name: 'BUILD_REFUSE_OLDER_MODULES', value: 'true' }] : []),
        { name: 'BUILD_WEB_MODULE', value: state.webModule },
        ...(seed ? [{name:'SAAS_SEED_SHA256',value:seed.seedSha256}] : []),
        ...(state.saasBootstrap ? [{name:'SAAS_BOOTSTRAP_MODULE',value:state.saasBootstrap}] : []),
        ...((seed || state.saasBootstrap) && mode === 'upgrade' ? ['LOGIN','COMPANY','PASSWORD'].map(key =>
          secretEnv('SAAS_' + key,state.environment + '-connect','saas-' + key.toLowerCase())) : []),
        // Demo engine: the prospect name becomes the Odoo company name on the first build.
        ...((seed || state.saasBootstrap) && mode === 'upgrade' && state.pinned ? [{name:'SAAS_RENAME_COMPANY',value:'true'}] : [])],
      resources: { requests: { cpu: '100m', memory: '256Mi' }, limits: { cpu: '1', memory: standardBuild(state) ? developmentInstances.standardMemory : '2Gi' } },
      securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } } };
  }
  // A Development build with Branch Settings "All standard Odoo and repository modules" (longer limits, more memory).
  const standardBuild = state => Boolean(state.development) && state.developmentModulePolicy === 'standard';
  async function job(state, type) {
    state.jobType = type;
    const name = state.id + '-' + type;
    let spec = { restartPolicy: 'Never', automountServiceAccountToken: false,
      securityContext: { fsGroup: 26, seccompProfile: { type: 'RuntimeDefault' } },
      imagePullSecrets: state.previous.template.spec.imagePullSecrets || [],
      volumes: [{ name: 'backups', ...(state.development ? { emptyDir: { sizeLimit: '2Gi' } } :
        inBucket(state) ? { emptyDir: { sizeLimit: state.backupVolumeSize || settings.buildBackupSize || '10Gi' } } :
        { persistentVolumeClaim: { claimName: state.environment + '-build-backups' } }) }] };
    if (type === 'check' || type === 'upgrade') {
      const platformVolumes = (state.previous.template.spec.volumes ?? []).filter(v => !['custom-addon', 'runner', 'bundle', 'source'].includes(v.name));
      spec.volumes.push(...platformVolumes, ...sourceSpec(state).volumes);
      if (state.saasSeed) spec.volumes.push({name:'saas-seed',projected:{sources:state.saasSeed.seedSecrets.map((name,index) => (
        {secret:{name,items:[{key:'part',path:'part-' + String(index).padStart(3,'0')} ]}}
      ))}});
      spec.initContainers = [extraction(state)];
      if (type === 'check') {
        if (!state.development && !state.freshData && !state.emptyDatabase) spec.initContainers.push({ ...pg(state,
          'until pg_isready -h "$PGHOST" -U ' + productionDatabase(state).user + ' -d ' + productionDatabase(state).name + '; do sleep 2; done; pg_dump --format=custom --no-owner --no-acl --file=/backups/' + state.id + '-check.tmp; mv /backups/' + state.id + '-check.tmp /backups/' + state.id + '-check.dump', true), name: 'snapshot' });
        spec.volumes.push({ name: 'checkdb', emptyDir: { sizeLimit: state.checkDatabaseSize || settings.buildTestDatabaseSize || '4Gi' } });
        const postgres = pg(state, 'if ! test -s /checkdb/data/PG_VERSION; then initdb -D /checkdb/data -U odoo -A trust --encoding=UTF8 --locale=C.UTF-8; fi; exec postgres -D /checkdb/data -h 127.0.0.1 -k /checkdb -c shared_buffers=64MB -c max_connections=50');
        spec.initContainers.push({ ...postgres, name: 'postgres', restartPolicy: 'Always',
          volumeMounts: [{ name: 'checkdb', mountPath: '/checkdb' }],
          startupProbe: { exec: { command: ['pg_isready', '-h', '127.0.0.1', '-U', 'odoo', '-d', 'postgres'] }, periodSeconds: 2, failureThreshold: 40 } });
        // The check dump is only needed to seed this pod's database; never leave it on the rollback volume.
        const restore = state.development || state.emptyDatabase ? 'createdb odoo' : state.freshData ?
          fetch_(state, state.id + '-source.dump') + 'createdb odoo; ' + restoreCommand('--no-owner --no-acl --dbname=odoo', sourceDump(state), 'dropdb odoo; createdb odoo') :
          "trap 'rm -f /backups/" + state.id + "-check.dump' EXIT; createdb odoo; " + restoreCommand('--no-owner --no-acl --dbname=odoo', '/backups/' + state.id + '-check.dump', 'dropdb odoo; createdb odoo');
        spec.initContainers.push({ ...pg(state, restore), name: 'restore' });
      }
      spec.containers = [odoo(state, type === 'check' ? 'check' : 'upgrade')];
    } else if (type === 'copy') {
      spec.containers = [copySource(state)];
    } else {
      let command = 'pg_dump --format=custom --no-owner --no-acl --file=/backups/' + state.id + '-production.tmp; mv /backups/' + state.id + '-production.tmp /backups/' + state.id + '-production.dump' +
        keep(state, state.id + '-production.dump', '; ' + store('prune', '-production.dump', localSnapshots));
      if (type === 'restore') command = fetch_(state, state.id + '-production.dump') + restoreFrom(state, '/backups/' + state.id + '-production.dump');
      // The Production dump is only needed for this restore; the rollback dump stays for recovery.
      if (type === 'refresh') command = "trap 'rm -f " + sourceDump(state) + (inBucket(state) ? '; ' + store('delete', state.id + '-source.dump') : '') + "' EXIT; " +
        fetch_(state, state.id + '-source.dump') + restoreFrom(state, sourceDump(state), stagingImportSql);
      spec.containers = [pg(state, command, true)];
    }
    const podLabels = labels(state);
    spec = withSnapshotStore(spec, state);
    if (inBucket(state)) podLabels['hmlab.io/build-snapshot'] = 'true';
    if (!state.development) {
      // The copy Job reads Production only; every other Job uses its own environment's database.
      const database = type === 'copy' ? state.project : state.environment;
      // The copy Job reaches the cluster Production's data is on (state.sourceDatabase), the others their own.
      const cluster = type === 'copy' ? state.sourceDatabase?.cluster : productionDatabase(state).shared ? productionDatabase(state).cluster : undefined;
      await ensureJobDatabasePolicy(k, ns, database, cluster);
      podLabels[jobDatabaseLabel] = database;
    }
    // Finished build Jobs (and the pod logs the portal shows) are kept for buildJobRetentionSeconds
    // (default 7 days), so failed builds stop alerting once they age out (L4).
    await create(jobs, 'Job', name, state, { spec: { backoffLimit: 0, activeDeadlineSeconds: standardBuild(state) && type === 'check' ? developmentInstances.standardSeconds : (settings.buildTimeoutSeconds || 900) + largeDatabaseSeconds(state),
      ttlSecondsAfterFinished: buildJobRetention(settings),
      template: { metadata: { labels: podLabels }, spec: hardenOdooPod(spec, state.version) } } }, 'batch/v1');
    return name;
  }
  async function jobStatus(name, { allowMissing = false } = {}) {
    // A check or copy Job that no longer exists (deleted by hand, or by Cancel) must fail its build instead of
    // stopping the reconcile loop on every pass: the build queue is serial for the whole platform.
    if (allowMissing && (await k(jobs + '/' + name)).status === 404) return 'missing';
    const result = await checked(jobs + '/' + name);
    if (result.status?.succeeded) return 'passed';
    if (result.status?.conditions?.some(c => c.type === 'Failed' && c.status === 'True')) return 'failed';
    return 'running';
  }
  async function jobError(name, excerpt) {
    const pods = await checked(core + '/pods?labelSelector=' + encodeURIComponent('job-name=' + name));
    const pod = pods.items[0];
    if (!pod) {
      const job=await checked(jobs+'/'+name);
      const failure=job.status?.conditions?.find(c=>['Failed','FailureTarget'].includes(c.type)&&c.status==='True');
      return failure?.reason==='DeadlineExceeded' ? 'Build exceeded its time limit. Verify database readiness, eligible volumes and worker capacity before retrying.' : 'Build failed ('+(failure?.reason||'pod unavailable')+'). Retained pod logs are unavailable.';
    }
    if ([...(pod.status.initContainerStatuses||[]),...(pod.status.containerStatuses||[])].some(c=>c.state?.terminated?.reason==='OOMKilled')) return 'Build container exceeded its memory limit. Increase its memory budget before retrying.';
    // The scheduler's own reason names nodes and resources; it goes to the portal log, not to users.
    if (pod.status?.conditions?.some(c=>c.type==='PodScheduled'&&c.status==='False')) { console.error('Build not scheduled:',pod.metadata.name,pod.status.conditions.find(c=>c.type==='PodScheduled').message); return 'The build could not start: the platform has no room for it right now. Retry in a few minutes; if it keeps happening, contact support.'; }
    const statuses = [...(pod.status.initContainerStatuses || []), ...(pod.status.containerStatuses || [])];
    const failed = statuses.find(c => c.state?.terminated?.exitCode && c.name !== 'postgres');
    if (!failed) return 'The build stopped before reporting a result (it may have timed out). Retry; if it keeps happening, contact support.';
    const log = await k(core + '/pods/' + pod.metadata.name + '/log?container=' + failed.name + '&tailLines=400', undefined, 'GET', { plainText: true });
    const text = redactLog(log.data);
    const tail = text.split('\n').filter(Boolean).slice(-6).join('\n');
    if (excerpt) excerpt.log = ('[' + failed.name + ']\n' + text.split('\n').slice(-80).join('\n')).slice(-12000);
    const reason = failureReason(text) || failed.state.terminated.reason;
    return (reason + (tail && !tail.includes(reason) ? '\n' + tail : '')).slice(0, 2000);
  }
  // Same as jobError, and keeps the failed step's log in the build record: pods can disappear before the
  // Job's retention ends, and the reason must outlive a rollback's final message.
  async function explain(state, phase) {
    const excerpt = {};
    const message = await jobError(state.id + '-' + phase, excerpt);
    if (excerpt.log) state.failureLogs = { ...(state.failureLogs || {}), [phase]: excerpt.log };
    state.failureReason = message.split('\n')[0];
    return message;
  }
  // Odoo.sh-style requirements.txt (python-deps.mjs). Returns { stopped } when it saved a new phase, or undefined to go on
  // with the checks on state.image: the platform image, or the project's image with its packages (cached per file).
  async function pythonPackages(record, state, content, data) {
    delete state.requirementsSha256;
    const file = content && checkRequirements(content); 
    if (!file || (!file.error && !file.packages.length)) return;
    const at = new Date().toISOString();
    const unsupported = unsupportedReason(pythonDeps, data, state.version, state.baseImage);
    // Not available here: the build runner refuses requirements.txt as before ("administrator-built image").
    if (unsupported) {
      if (pythonDeps) state.dependencyCheck = { outcome: 'blocked', at, detail: unsupported };
      return;
    }
    if (file.error) {
      state.dependencyCheck = { outcome: 'invalid', at, detail: file.error };
      await save(record, state, 'failed', file.error);
      return { stopped: true };
    }
    const key = dependencyKey(state.baseImage, file.sha256);
    state.requirementsSha256 = file.sha256;
    const cached = await k(maps + '/' + cacheName(key));
    if (cached.status === 200 && cached.data?.data?.key === key && validImage(pythonDeps, state.project, cached.data.data.image)) {
      state.image = cached.data.data.image;
      // Back from 'installing': keep this build's own pip log.
      if (!(state.dependencyCheck?.outcome === 'installed' && state.dependencyCheck.key === key)) {
        let packages = [];
        try { packages = JSON.parse(cached.data.data.packages || '[]'); } catch { /* shown without the list */ }
        state.dependencyCheck = { outcome: 'cached', at, key, packages: Array.isArray(packages) ? packages.slice(0, 200) : [] };
      }
      return;
    }
    // An entry that does not match (another builder version, edited by hand) is replaced by this build's result.
    if (cached.status === 200) await checked(maps + '/' + cacheName(key), undefined, 'DELETE', [200, 404]);
    else if (cached.status !== 404) throw Error('Could not read the Python package cache (' + cached.status + ')');
    const name = state.id + '-deps';
    const labels = { 'hmlab.io/project': state.environment, 'hmlab.io/python-deps': 'true' };
    let created = await k(depsJobs, dependencyJob(pythonDeps, { name, labels, baseImage: state.baseImage, project: state.project, key,
      requirementsSha256: file.sha256 }), 'POST');
    if (created.status === 409) created = await k(depsJobs + '/' + name);
    if (![200, 201].includes(created.status) || !created.data?.metadata?.uid) throw Error('Could not start the Python package installation (' + created.status + ')');
    // Owned by the Job, so it is removed with it (the Job's pod waits until it exists).
    await checked(depsMaps, { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name, labels,
      ownerReferences: [{ apiVersion: 'batch/v1', kind: 'Job', name, uid: created.data.metadata.uid }] }, immutable: true,
      data: { 'requirements.txt': content.toString('utf8') } }, 'POST', [201, 409]);
    state.dependencyKey = key;
    delete state.dependencyCheck;
    await save(record, state, 'installing', 'Installing Python packages from requirements.txt');
    return { stopped: true };
  }
  async function installing(record, state) {
    if (!pythonDeps || !state.dependencyKey) return save(record, state, 'failed', 'Python package installation is no longer enabled. Retry the build.');
    const name = state.id + '-deps';
    const job = await k(depsJobs + '/' + name);
    if (job.status === 404) return save(record, state, 'failed', 'The Python package installation was removed before it finished. Retry the build.');
    if (job.status !== 200) throw Error('Could not read the Python package installation (' + job.status + ')');
    const failed = job.data.status?.conditions?.some(c => c.type === 'Failed' && c.status === 'True');
    if (!job.data.status?.succeeded && !failed) return;
    const pods = await checked(depsPods + '?labelSelector=' + encodeURIComponent('job-name=' + name));
    const pod = pods.items.find(item => item.metadata.ownerReferences?.some(owner => owner.kind === 'Job' && owner.uid === job.data.metadata?.uid)) || null;
    const read = async (container, lines) => {
      if (!pod) return '';
      const result = await k(depsPods + '/' + encodeURIComponent(pod.metadata.name) + '/log?' + new URLSearchParams({ container, tailLines: String(lines), limitBytes: '65536' }),
        undefined, 'GET', { plainText: true, maxResponseBytes: 70000 });
      return result.status === 200 && typeof result.data === 'string' ? redactLog(result.data) : '';
    };
    const pip = await read('install', 300);
    const at = new Date().toISOString();
    if (failed) {
      const statuses = [...(pod?.status?.initContainerStatuses || []), ...(pod?.status?.containerStatuses || [])];
      const install = statuses.find(c => c.name === 'install')?.state?.terminated;
      const publish = await read('publish', 40);
      const deadline = job.data.status.conditions.find(c => c.type === 'Failed' && c.status === 'True')?.reason === 'DeadlineExceeded';
      const reason = statuses.some(c => c.state?.terminated?.reason === 'OOMKilled') ? 'pip ran out of memory. Remove large packages or contact support.'
        : deadline ? 'the installation took longer than ' + Math.round(pythonDeps.timeoutSeconds / 60) + ' minutes.'
        : !pod ? 'the installation could not start. Retry in a few minutes.'
        : install?.exitCode ? (pipFailure(pip) || 'pip failed.')
        : (pipFailure(publish) || 'the packages could not be added to the Odoo image.');
      const log = tailText([pip && '[pip]\n' + pip, publish && '[publish]\n' + publish].filter(Boolean).join('\n'), 12000);
      state.dependencyCheck = { outcome: 'failed', at, detail: reason, log };
      state.failureLogs = { ...(state.failureLogs || {}), deps: log };
      state.failureReason = 'Python packages could not be installed';
      return save(record, state, 'failed', 'Python packages could not be installed: ' + reason);
    }
    const result = publishedResult(await read('publish', 20));
    if (!result || !validImage(pythonDeps, state.project, result.image))
      return save(record, state, 'failed', 'The Odoo image with the Python packages could not be verified. Retry the build.');
    await checked(maps, { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: cacheName(state.dependencyKey),
      labels: { 'hmlab.io/project': state.project, 'hmlab.io/python-deps-cache': 'true' } }, immutable: true,
      data: { key: state.dependencyKey, image: result.image, base: state.baseImage, requirementsSha256: state.requirementsSha256 || '',
        packages: JSON.stringify(result.packages), createdAt: at } }, 'POST', [201, 409]);
    state.dependencyCheck = { outcome: 'installed', at, key: state.dependencyKey, packages: result.packages, log: tailText(pip, 12000) };
    // Back to the start: the queued step finds the image in the cache and runs the checks on it.
    return save(record, state, 'queued', 'Python packages installed; starting checks');
  }
  async function route(state, maintenance, suspended = false) {
    const target = suspended ? 'subscription-expired' : (maintenance || state.restoreBootstrap) ? 'build-maintenance' : state.environment + '-odoo';
    await setEnvironmentBackend(k,ns,state.environment,target);
  }

  const rolling = { type: 'RollingUpdate', rollingUpdate: { maxSurge: 1, maxUnavailable: 0 } };
  const recreate = { type: 'Recreate', rollingUpdate: null };
  const liveRollout = state => liveRollouts && !state.development && !state.fresh && !state.freshData && !state.saasSeed && !state.branchChange &&
    !state.saasBootstrap && !state.restoreBootstrap && Array.isArray(state.modulePlan?.install) && Array.isArray(state.modulePlan?.upgrade) &&
    !state.modulePlan.install.length && !state.modulePlan.upgrade.length;
  async function surgeUnschedulable(state) {
    const pods = await checked(core + '/pods?labelSelector=' + encodeURIComponent('hmlab.io/project=' + state.environment));
    return pods.items.some(pod => !pod.metadata.labels?.['hmlab.io/build'] && pod.metadata.annotations?.['hmlab.io/build-id'] === state.id &&
      pod.status?.conditions?.some(c => c.type === 'PodScheduled' && c.status === 'False'));
  }
  async function setDeployment(state, spec, lock = state.id, suspended = false) {
    const path = deployments + '/' + state.environment + '-odoo';
    const current = await checked(path);
    if (current.metadata.annotations?.[buildLock] && current.metadata.annotations[buildLock] !== state.id) throw Error('Another build owns the rollout lock');
    await checked(path, { metadata: { resourceVersion: current.metadata.resourceVersion, annotations: { [buildLock]: lock, ...(lock === null && { [pausedAnnotation]: suspended ? 'true' : 'false' }) } }, spec }, 'PATCH');
  }
  async function stopped(state) {
    const pods = await checked(core + '/pods?labelSelector=' + encodeURIComponent('hmlab.io/project=' + state.environment));
    return !pods.items.some(pod => !pod.metadata.labels['hmlab.io/build'] && !['Succeeded', 'Failed'].includes(pod.status.phase));
  }
  function candidate(state) {
    const template = clone(state.previous.template);
    const spec = template.spec;
    spec.volumes = (spec.volumes ?? []).filter(v => !['custom-addon', 'source', 'runner', 'bundle'].includes(v.name));
    spec.volumes.push(...sourceSpec(state).volumes);
    spec.initContainers = [extraction(state)];
    // A kept database volume is mounted again on every update: with the default fsGroupChangePolicy the kubelet makes the
    // data directory group-writable on each mount, and PostgreSQL then refuses to start (it needs 0700 or 0750).
    spec.securityContext = { ...spec.securityContext, fsGroup: 26, fsGroupChangePolicy: 'OnRootMismatch' };
    const app = spec.containers.find(c => c.name === 'odoo');
    if (state.image) app.image = state.image;
    app.volumeMounts = (app.volumeMounts ?? []).filter(v => !['custom-addon', 'source', 'runner', 'bundle'].includes(v.name));
    app.volumeMounts.push({ name: 'source', mountPath: '/mnt/project-addons', subPath: 'addons', readOnly: true });
    app.args = app.args.filter(arg => !arg.startsWith('--addons-path='));
    app.args.push('--addons-path=' + state.addonsPath + ',/mnt/project-addons');
    // Keep serving while the pod is removed from Service and Envoy endpoints: without it the old pod of a
    // rolling update refuses connections for about a second (live check 2026-11-17).
    app.lifecycle = { ...app.lifecycle, preStop: { sleep: { seconds: 5 } } };
    if (app.readinessProbe?.httpGet?.path === '/web/login?db=odoo') app.readinessProbe = { tcpSocket: { port: 8069 }, periodSeconds: 5 };
    hardenOdooPod(spec, state.version);
    template.metadata.annotations = { ...template.metadata.annotations, 'hmlab.io/git-revision': state.sha,
      'hmlab.io/git-message': state.commitMessage, 'hmlab.io/build-id': state.id, [baseImageAnnotation]: state.baseImage || state.image };
    return template;
  }
  // A live Development instance (development-instances.mjs): the instance's own Deployment frame with this build's
  // code, an in-pod PostgreSQL on scratch space, and an install step that creates the new database once
  // (demo data and the Development module policy, like the check) before Odoo starts.
  function developmentTemplate(state, frame) {
    const template = clone(frame);
    const spec = template.spec;
    const budget = developmentResources(settings);
    spec.volumes = (spec.volumes ?? []).filter(v => !['custom-addon', 'source', 'runner', 'bundle', 'devdb'].includes(v.name));
    // "Update the existing build" keeps the database on the instance's own volume (<name>-devdb); otherwise it lives in
    // the pod's scratch space and every build starts on a new one.
    const instanceName = template.metadata?.labels?.['hmlab.io/project'];
    spec.volumes.push(...sourceSpec(state).volumes, state.developmentOnCommit === 'update'
      ? { name: 'devdb', persistentVolumeClaim: { claimName: instanceName + '-devdb' } }
      : { name: 'devdb', emptyDir: { sizeLimit: developmentInstances.databaseSize } });
    // A kept database volume is mounted again on every update: with the default fsGroupChangePolicy the kubelet makes the
    // data directory group-writable on each mount, and PostgreSQL then refuses to start (it needs 0700 or 0750).
    spec.securityContext = { ...spec.securityContext, fsGroup: 26, fsGroupChangePolicy: 'OnRootMismatch' };
    const app = spec.containers.find(c => c.name === 'odoo');
    app.image = state.image;
    app.volumeMounts = (app.volumeMounts ?? []).filter(v => !['custom-addon', 'source', 'runner', 'bundle'].includes(v.name));
    const install = { ...odoo(state, 'develop', app), name: 'install', resources: standardBuild(state)
      ? { ...budget.install, limits: { ...budget.install.limits, memory: developmentInstances.standardMemory } } : budget.install };
    if (state.developmentOnCommit === 'update') install.env = [...(install.env || []), { name: 'BUILD_DEVELOPMENT_UPDATE', value: 'true' }];
    app.volumeMounts.push({ name: 'source', mountPath: '/mnt/project-addons', subPath: 'addons', readOnly: true });
    app.args = app.args.filter(arg => !arg.startsWith('--addons-path='));
    app.args.push('--addons-path=' + state.addonsPath + ',/mnt/project-addons');
    const local = command => ({ ...pg(state, command), volumeMounts: [{ name: 'devdb', mountPath: '/devdb' }] });
    spec.initContainers = [extraction(state),
      { ...local('if ! test -s /devdb/data/PG_VERSION; then initdb -D /devdb/data -U odoo -A trust --encoding=UTF8 --locale=C.UTF-8; fi; chmod 0700 /devdb/data; exec postgres -D /devdb/data -h 127.0.0.1 -k /devdb -c shared_buffers=64MB -c max_connections=50'),
        name: 'postgres', restartPolicy: 'Always', resources: budget.postgres,
        startupProbe: { exec: { command: ['pg_isready', '-h', '127.0.0.1', '-U', 'odoo', '-d', 'postgres'] }, periodSeconds: 2, failureThreshold: 60 } },
      // A Rebuild of an instance with a kept database drops it once (a marker on the volume), not on every pod restart.
      { ...local((state.developmentReset && state.developmentOnCommit === 'update'
        ? 'if ! test -e /devdb/reset-' + state.id + '; then dropdb --if-exists odoo && touch /devdb/reset-' + state.id + '; fi; ' : '') +
        "psql -d postgres -tAc \"SELECT 1 FROM pg_database WHERE datname = 'odoo'\" | grep -q 1 || createdb odoo"), name: 'database' },
      install];
    hardenOdooPod(spec, state.version);
    template.metadata.annotations = { ...template.metadata.annotations, 'hmlab.io/git-revision': state.sha,
      'hmlab.io/git-message': state.commitMessage, 'hmlab.io/build-id': state.id, [baseImageAnnotation]: state.baseImage || state.image };
    return template;
  }
  async function deployDevelopment(record, state, environment) {
    let instance;
    try {
      instance = await startDevelopment(state, environment);
      if (!instance) return save(record, state, 'succeeded', 'Development checks passed; production was not changed');
      const path = deployments + '/' + instance.name + '-odoo';
      const frame = await checked(path);
      // The portal's readiness check reaches the instance like a Production rollout's (same policy, own label).
      await checked('/apis/networking.k8s.io/v1/namespaces/' + ns + '/networkpolicies', { apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy',
        metadata: { name: instance.name + '-build-health', labels: { 'hmlab.io/project': instance.name } },
        spec: { podSelector: { matchLabels: { 'hmlab.io/project': instance.name } }, policyTypes: ['Ingress'], ingress: [{
          from: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': process.env.NAMESPACE } } }], ports: [{ port: proxyMode(frame) === 'envoy-only' ? 8069 : 8080 }] }] }
      }, 'POST', [201, 409]);
      const claim = core + '/persistentvolumeclaims/' + instance.name + '-devdb';
      // Update mode: the kept database's volume (labelled with the instance, so removal takes it along).
      // A Rebuild copies the previous build's state, so the flag is always decided again here.
      state.developmentKept = false;
      if (state.developmentOnCommit === 'update') {
        const existing = await k(claim);
        if (![200, 404].includes(existing.status)) throw Error('Could not check the Development database volume.');
        state.developmentKept = existing.status === 200 && !state.developmentReset;
        if (!state.developmentKept) await checked(core + '/persistentvolumeclaims', { apiVersion: 'v1', kind: 'PersistentVolumeClaim',
          metadata: { name: instance.name + '-devdb', labels: { 'hmlab.io/project': instance.name } },
          spec: { accessModes: ['ReadWriteOnce'], storageClassName: settings.storageClass,
            resources: { requests: { storage: developmentInstances.databaseSize } } } }, 'POST', [201, 409]);
      }
      await checked(path, { metadata: { resourceVersion: frame.metadata.resourceVersion, labels: { [DEVELOPMENT_OF]: state.project },
        annotations: { [DEVELOPMENT_BRANCH]: state.branch, [DEVELOPMENT_BUILT_AT]: new Date().toISOString() } },
        spec: { replicas: 1, strategy: { type: 'Recreate', rollingUpdate: null }, template: developmentTemplate(state, frame.spec.template) } }, 'PATCH');
      // Back to new builds: the kept database goes (Kubernetes deletes it once the old pod has stopped).
      if (state.developmentOnCommit !== 'update') {
        // The storage class retains released volumes, so a growable (CSI) volume is first switched to
        // Delete: its driver then removes the logical volume with the claim instead of leaving it Released.
        const kept = await checked(claim, undefined, 'GET', [200, 404]);
        const volumePath = kept?.spec?.volumeName && '/api/v1/persistentvolumes/' + kept.spec.volumeName;
        const volume = volumePath && await checked(volumePath, undefined, 'GET', [200, 404]);
        if (volume && growableVolume(volume, settings) && volume.spec.persistentVolumeReclaimPolicy === 'Retain')
          await checked(volumePath, { metadata: { resourceVersion: volume.metadata.resourceVersion },
            spec: { persistentVolumeReclaimPolicy: 'Delete' } }, 'PATCH', [200, 404]);
        await checked(claim, { propagationPolicy: 'Foreground' }, 'DELETE', [200, 202, 404]);
      }
    } catch (error) {
      return save(record, state, 'failed', 'Checks passed, but the Development instance could not start: ' + error.message);
    }
    state.developmentInstance = { name: instance.name, host: instance.host };
    return save(record, state, 'deploying', 'Checks passed; ' + (state.developmentKept
      ? 'updating the Development instance on its kept database'
      : 'starting the Development instance on a new database' + (state.developmentDemoData ? ' with demo data' : '')));
  }
  // Waits without holding the build queue: the instance has its own database, so other builds go on meanwhile.
  async function watchDevelopment(record, state) {
    const { name, host } = state.developmentInstance;
    const path = deployments + '/' + name + '-odoo';
    const live = await checked(path, undefined, 'GET', [200, 404]);
    if (live?.spec?.template?.metadata?.annotations?.['hmlab.io/build-id'] !== state.id)
      return save(record, state, 'superseded', 'A newer build replaced this Development instance');
    const pods = (await checked(core + '/pods?labelSelector=' + encodeURIComponent('hmlab.io/project=' + name))).items
      .filter(pod => !pod.metadata.deletionTimestamp && pod.metadata.annotations?.['hmlab.io/build-id'] === state.id);
    const waited = Date.now() - Date.parse(state.enteredAt || state.updatedAt);
    const failure = pods.map(developmentFailure).find(Boolean);
    const stop = async () => { await checked(path, { spec: { replicas: 0 } }, 'PATCH'); };
    if (failure && !(failure.unschedulable && waited < 120000)) {
      let log = '';
      if (failure.container) {
        // A restarted step keeps the failed run's log as its previous log.
        const pod = pods.find(item => developmentFailure(item)?.container === failure.container);
        const current = [...(pod.status?.initContainerStatuses || []), ...(pod.status?.containerStatuses || [])].find(c => c.name === failure.container);
        const result = await k(core + '/pods/' + pod.metadata.name + '/log?container=' + failure.container + '&previous=' +
          (current?.state?.terminated ? 'false' : 'true') + '&tailLines=400', undefined, 'GET', { plainText: true });
        log = result.status === 200 ? redactLog(String(result.data || '')) : '';
        if (log) state.failureLogs = { ...(state.failureLogs || {}), develop: ('[' + failure.container + ']\n' + log.split('\n').slice(-80).join('\n')).slice(-12000) };
      }
      const reason = failureReason(log) || failure.reason;
      state.failureReason = reason.split('\n')[0];
      await stop();
      return save(record, state, 'failed', 'Checks passed, but the Development instance could not start: ' + reason.slice(0, 1500));
    }
    if (await healthy({ ...state, environment: name })) return save(record, state, 'succeeded', 'Development instance ready at https://' + host +
      (state.developmentKept ? ' on its kept database' : ' on a new database' + (state.developmentDemoData ? ' with demo data' : '')));
    const startupSeconds = standardBuild(state) ? Math.max(developmentInstances.standardSeconds, developmentInstances.startupSeconds) : developmentInstances.startupSeconds;
    if (waited > startupSeconds * 1000) {
      await stop();
      return save(record, state, 'failed', 'Checks passed, but the Development instance did not become ready within ' +
        Math.round(startupSeconds / 60) + ' minutes. Rebuild the branch to try again.');
    }
    return { deferred: true };
  }
  async function healthy(state) {
    const live = await checked(deployments + '/' + state.environment + '-odoo');
    // status.replicas also counts the previous ReplicaSet's pods: during a rolling update the old pod is
    // "available" and the new, not yet ready pod "updated", so all four must match before the rollout is done.
    if (live.status?.observedGeneration !== live.metadata.generation || live.status?.availableReplicas !== live.spec.replicas ||
        live.status?.updatedReplicas !== live.spec.replicas || (live.status?.replicas ?? live.spec.replicas) !== live.spec.replicas) return false;
    // A real HTTP readiness check, not just an open TCP socket.
    try {
      const response = await fetch('http://' + state.environment + '-odoo.' + ns + '.svc'+directHealthPath(live), { signal: AbortSignal.timeout(8000), redirect: 'manual' });
      return response.status === 200;
    } catch { return false; }
  }
  async function step(record) {
    let state = JSON.parse(record.data.state);
    if (terminal.has(state.phase)) return;
    const environment = await resolveEnvironment(state);
    if (!environment || environment.record.data.deleting) {
      if (['queued', 'installing', 'checking', 'checked'].includes(state.phase)) return save(record, state, 'superseded', 'Project removed or branch no longer configured');
      throw Error('Project disappeared during rollout; manual recovery required');
    }
    if(environment.branchDeleted&&(['queued','installing','checking','checked'].includes(state.phase)||state.development&&state.phase==='deploying'))return save(record,state,'superseded','Branch deleted; checks stopped before live database changes');
    const inactive = subscriptionPaused(environment.record.data);
    // Production builds only for the branch that feeds Production now (a Production branch change moves it).
    if (!state.development && !state.pinned && state.environment === state.project && environment.record.data.branch && environment.record.data.branch !== state.branch &&
        ['queued', 'installing', 'checking', 'checked'].includes(state.phase))
      return save(record, state, 'superseded', state.branch + ' is no longer the Production branch; Production was not changed');
    if (state.phase === 'queued') {
      if (state.branchChange && !updateBackupRequired({ ...state, fresh: false }))
        return save(record, state, 'failed', 'Off-site backups with the pre-update backup must be enabled to change the Production branch; Production was not changed');
      if (inactive) return save(record, state, 'failed', 'Subscription access is paused; build not started');
      if (state.development && environment.reservedStaging) {
        return save(record, state, 'superseded', 'Branch is reserved for Staging; duplicate Development checks skipped');
      }
      if (environment.stagingPending) {
        const message = 'Waiting for Staging provisioning; retry the fork if provisioning was interrupted';
        if (state.message !== message) await save(record, state, 'queued', message);
        return {deferred: true};
      }
      // A Staging copy on a shared SaaS Staging server gets Production's data from an import Job
      // (saas-shared-database.mjs); checks and rollout wait for it, as they wait for an own cluster's import.
      if (!state.development && state.environment !== state.project &&
          databaseTarget(state.environment, environment.record.data, state.project).shared) {
        const copy = await stagingImportState(k, ns, state.environment);
        if (copy === 'failed') return save(record, state, 'failed', 'Copying the Production database into this Staging environment failed. Delete the Staging environment and create it again.');
        if (copy === 'running') {
          const message = 'Waiting for the copy of the Production database into Staging';
          if (state.message !== message) await save(record, state, 'queued', message);
          return {deferred: true};
        }
      }
      const access = await installationToken(state.fullName);
      if (!state.pinned) {
        const head = await apiRequest('/repos/' + state.fullName + '/branches/' + encodeURIComponent(state.branch), access);
        if (head.commit.sha !== state.sha) return save(record, state, 'superseded', 'A newer branch head exists');
      }
      if (await readmeOnly(state, access)) return save(record, state, 'skipped', readmeSkipMessage);
      const deployment = await checked(deployments + '/' + state.environment + '-odoo');
      if (!state.development) state.changedModules = await changedModules(state, deployment.spec.template.metadata.annotations?.['hmlab.io/git-revision'], access);
      // A push to a Staging stopped for inactivity starts it again before the checks; the rollout then
      // captures the running workload as its rollback target.
      if (!state.development && state.environment !== state.project && deployment.metadata.annotations?.[stoppedAnnotation]) {
        await resumeStaging(k, ns, state.environment);
        return save(record, state, 'queued', 'Starting the stopped Staging environment, then running checks');
      }
      if (deployment.metadata.annotations?.[buildLock] && deployment.metadata.annotations[buildLock] !== state.id) {
        return save(record, state, 'failed', 'A previous rollout needs recovery before another deployment can start');
      }
      const database = await checked('/apis/postgresql.cnpg.io/v1/namespaces/' + ns + '/clusters/' +
        databaseTarget(state.environment, environment.record.data, state.project).cluster);
      state.postgresImage = database.status?.image || database.spec.imageName || settings.postgresImage;
      if (!state.development && (state.environment !== state.project ? settings.stagingCapacity?.enabled : settings.projectCapacity?.enabled)) {
        await operatorReady(k,settings.stagingCapacity);
        // A brand-new Production project (no revision deployed, not a SaaS seed or restore) whose cluster is still
        // being created has an empty database: run the check on an empty local database now, in parallel with
        // PostgreSQL creation, and wait for readiness only before the real rollout.
        const firstEmpty = state.environment === state.project && !deployment.spec.template.metadata.annotations?.['hmlab.io/git-revision'] &&
          !environment.record.data.saasOrderId && !environment.record.data.saasRestore;
        if (!database.status?.conditions?.some(c=>c.type==='Ready'&&c.status==='True') && firstEmpty) {
          state.emptyDatabase = true;
          state.databaseWaitStartedAt = state.databaseWaitStartedAt || new Date().toISOString();
        } else if (!database.status?.conditions?.some(c=>c.type==='Ready'&&c.status==='True')) {
          // A new Staging environment first copies Production's database, which takes longer when it is large.
          const copying=database.spec.bootstrap?.initdb?.import&&!deployment.spec.template.metadata?.annotations?.['hmlab.io/git-revision'];
          if(state.databaseWaitStartedAt && Date.now()-Date.parse(state.databaseWaitStartedAt)>(copying?2700000:300000)) return save(record,state,'failed','PostgreSQL did not become ready within '+(copying?'45':'five')+' minutes. Check database health and volume availability, then retry.');
          return save(record,{...state,databaseWaitStartedAt:state.databaseWaitStartedAt || new Date().toISOString()},'queued','Waiting for PostgreSQL readiness before starting checks');
        }
      }
      if (!state.postgresImage) throw Error('Could not identify the project PostgreSQL image');
      const app = deployment.spec.template.spec.containers.find(c => c.name === 'odoo');
      // The platform image this environment runs on, without any Python package layer of an earlier build.
      const baseImage = deployment.spec.template.metadata.annotations?.[baseImageAnnotation] || app.image;
      state = { ...state, fresh: state.development || !deployment.spec.template.metadata.annotations?.['hmlab.io/git-revision'], previous: clone(deployment.spec), image: baseImage, baseImage,
        previousModules: state.development ? [] : ['hmlab_build_probe'],
        // The branch's own Settings, or the project defaults (development-settings.mjs).
        ...(() => { const own = effectiveDevelopmentSettings(environment.record.data, state.branch);
          return { developmentModulePolicy: own.modulePolicy, developmentModules: own.modules,
            developmentTests: own.tests, developmentTestTags: own.testTags, developmentOnCommit: own.onCommit }; })(),
        // Odoo.sh-style demo data on Development builds; on unless the project switched it off.
        developmentDemoData: environment.record.data.developmentDemoData !== 'false',
        addonsPath: (app.args.find(a => a.startsWith('--addons-path='))?.split('=')[1] || '/mnt/extra-addons')
          .split(',').filter(p => p !== '/mnt/project-addons').join(','),
        webModule: environment.record.data.odooEdition === 'Enterprise' ? 'web_enterprise' : 'web' };
      delete state.saasSeed;
      delete state.saasBootstrap;
      delete state.restoreBootstrap;
      delete state.imageFrom;
      // Staging mirrors Production: when Production runs another pinned Odoo platform image (for example one with a
      // newer platform module), this build checks and rolls out on Production's image. The old image stays in
      // state.previous, so a failed rollout restores it.
      // An upgrade rehearsal Staging (stage.release) runs a newer release than Production and keeps its own image.
      if (!state.development && state.environment !== state.project && !environment.stagingRehearsal) {
        const production = await k(deployments + '/' + state.project + '-odoo');
        const template = production.status === 200 && production.data?.spec?.template;
        const image = template && (template.metadata?.annotations?.[baseImageAnnotation] || template.spec?.containers?.find(c => c.name === 'odoo')?.image);
        if (image && image !== baseImage && /@sha256:[a-f0-9]{64}$/.test(image)) state = { ...state, image, baseImage: image };
      }
      // A Development branch with its own Odoo version (branch-releases.mjs) builds on that catalog release: its
      // image, addons path, shared-state module and pull secret replace Production's in this build's template.
      if (state.development) {
        const { release, own } = developmentRelease(settings, environment.record.data, state.branch);
        if (own) {
          const spec = state.previous.template.spec;
          const module = spec.volumes?.find(v => v.name === 'module');
          if (release.sharedStateConfigMap && module?.configMap) module.configMap.name = release.sharedStateConfigMap;
          spec.imagePullSecrets = release.imagePullSecret ? [{ name: release.imagePullSecret }] : [];
          state = { ...state, image: release.image, baseImage: release.image, version: release.version,
            addonsPath: (release.addonsPath || '/mnt/extra-addons').split(',').filter(p => p !== '/mnt/project-addons').join(',') };
        }
      }
      const sizing = state.environment === state.project && environment.record.data.saasSizing;
      const storage = withGrowableStorage(state.environment !== state.project ? {...settings,...stagingStorage(settings)} : sizing
        ? {...settings,...saasProvisioningOverrides(JSON.parse(sizing),settings)} : settings);
      if (!state.development && sizing) state.backupVolumeSize = storage.buildBackupSize;
      const data = environment.record.data;
      if (data.saasRestore && data.saasPhase !== 'ready' &&
          (!state.fresh || state.development || state.environment !== state.project || state.sha !== data.saasRevision))
        return save(record,state,'failed','The restore must finish before running another build.');
      if (data.saasOrderId && state.fresh && !state.development && state.environment === state.project) {
        if (data.saasPhase !== 'provisioning' || state.sha !== data.saasRevision || !data.saasSeed)
          return save(record,state,'failed','The initial SaaS build must use its approved release.');
        const {seedSha256,seedSecrets,bootstrapModule,image} = JSON.parse(data.saasSeed);
        if (app.image !== image) return save(record,state,'failed','The initial Odoo image differs from the approved SaaS release.');
        if (data.saasRestore) state.restoreBootstrap = true;
        else if (bootstrapModule === 'initial_database') state.saasBootstrap = bootstrapModule;
        else if (seedSha256 && seedSecrets?.length) state.saasSeed = {seedSha256,seedSecrets};
        else return save(record,state,'failed','The approved SaaS release is missing its database initialization settings.');
      }
      const deployedBuild = deployment.spec.template.metadata.annotations?.['hmlab.io/build-id'];
      if (deployedBuild && !state.development) {
        const prior = await checked(maps + '/' + deployedBuild);
        state.previousModules = JSON.parse(prior.data.state).modules || state.previousModules;
      }
      if (!state.development && settings.checkLocalCapacity && !growableProvisioning(settings)) {
        const ownClaim = await k(core + '/persistentvolumeclaims/' + state.environment + '-build-backups');
        if (ownClaim.status === 404) {
          if (state.environment !== state.project) throw Error('The Staging rollback claim is missing. Restore its local volume binding before retrying.');
          const [volumes, claims] = await Promise.all([checked('/api/v1/persistentvolumes'), checked(core + '/persistentvolumeclaims')]);
          const free = volumes.items.filter(v => v.spec.storageClassName === storage.storageClass && v.status.phase === 'Available' && !v.spec.claimRef && quantity(v.spec.capacity.storage) >= quantity(state.backupVolumeSize || storage.buildBackupSize || '10Gi')).length;
          const reserved = claims.items.filter(c => c.spec.storageClassName === storage.storageClass && c.metadata.name.endsWith('-build-backups') && c.status.phase !== 'Bound').length;
          if (free <= reserved) throw Error('No free PostgreSQL rollout-backup volume is available. Add storage, then retry checks; production has not been changed.');
        } else if (ownClaim.status !== 200) throw Error('Could not verify rollout backup storage');
        else if (ownClaim.data.spec?.resources?.requests?.storage)
          state.backupVolumeSize = ownClaim.data.spec.resources.requests.storage;
        if (ownClaim.status === 200) await checkWorkerDisk(state, true);
      }
      // A first Staging build already runs on the fork's fresh import.
      // Never copy Production's data into an upgrade rehearsal: it runs a newer Odoo version.
      if (state.freshData && (state.fresh || state.environment === state.project || environment.stagingRehearsal)) delete state.freshData;
      if (state.freshData) {
        // Production's database as its Odoo container connects to it: its own cluster, or its login on a shared
        // SaaS server (docs/SAAS-SHARED-DATABASE.md). The copy job dumps it with that login.
        const live = deploymentDatabase((await checked('/apis/apps/v1/namespaces/' + ns + '/deployments/' + state.project + '-odoo'))
          .spec?.template?.spec?.containers?.find(c => c.name === 'odoo')?.env);
        if (live.shared && (!live.host?.endsWith('-rw') || !live.secret))
          return save(record, state, 'failed', 'Could not determine the Production database, so no fresh copy was taken.');
        state.sourceDatabase = live.shared ? { host: live.host, user: live.user, name: live.name, secret: live.secret, cluster: live.host.slice(0, -3), shared: true }
          : { host: state.project + '-db-rw', user: 'odoo', name: 'odoo', secret: state.project + '-db-app', cluster: state.project + '-db', shared: false };
        const production = await checked('/apis/postgresql.cnpg.io/v1/namespaces/' + ns + '/clusters/' + state.sourceDatabase.cluster);
        if (!production.status?.conditions?.some(c => c.type === 'Ready' && c.status === 'True'))
          return save(record, state, 'failed', 'Production PostgreSQL is not ready, so no fresh copy was taken. Retry when Production is healthy.');
      }
      const source = await packageSource(state);
      state.parts = source.parts;
      state.trimmed = source.trimmed;
      const packages = await pythonPackages(record, state, source.requirements, environment.record.data);
      if (packages?.stopped) return;
      await create('/apis/networking.k8s.io/v1/namespaces/' + ns + '/networkpolicies', 'NetworkPolicy', state.environment + '-build-health', state, {
        spec: { podSelector: { matchLabels: { 'hmlab.io/project': state.environment } }, policyTypes: ['Ingress'], ingress: [{
          from: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': process.env.NAMESPACE } } }], ports: [{ port: proxyMode(deployment)==='envoy-only'?8069:8080 }]
        }] }
      }, 'networking.k8s.io/v1');
      if (!state.development) state.objectSnapshots = objectStoreSnapshots(settings,
        databaseTarget(state.environment, environment.record.data, state.project));
      if (!inBucket(state)) {
        await create(core + '/persistentvolumeclaims', 'PersistentVolumeClaim', state.environment + '-build-backups', state, {
          spec: { accessModes: ['ReadWriteOnce'], storageClassName: storage.storageClass,
            resources: { requests: { storage: state.backupVolumeSize || storage.buildBackupSize || '10Gi' } } }
        });
      }
      if (!state.development) {
        // Disks that grew (a database import, Production size) raise the snapshot budget and the check database's room.
        const larger = (size, limit) => size && quantity(size) > quantity(limit) ? size : undefined;
        // Without an answer the configured sizes stay.
        const read = path => k(path).catch(() => null);
        // A demo on the shared demo database has no disk of its own: the configured check size stays.
        const own = state.freshData ? !state.sourceDatabase?.shared : !databaseTarget(state.environment, environment.record.data, state.project).shared;
        const [claim, cluster] = await Promise.all([inBucket(state) ? null : read(core + '/persistentvolumeclaims/' + state.environment + '-build-backups'),
          own ? read('/apis/postgresql.cnpg.io/v1/namespaces/' + ns + '/clusters/' + (state.freshData ? state.project : state.environment) + '-db') : null]);
        state.backupVolumeSize = larger(claim?.status === 200 && claim.data?.spec?.resources?.requests?.storage,
          state.backupVolumeSize || storage.buildBackupSize || '10Gi') || state.backupVolumeSize;
        state.checkDatabaseSize = larger(cluster?.status === 200 && cluster.data?.spec?.storage?.size, settings.buildTestDatabaseSize || '4Gi');
      }
      if (state.freshData) {
        await job(state, 'copy');
        return save(record, state, 'copying', 'Copying the Production database for a fresh Staging build');
      }
      await job(state, 'check');
      return save(record, state, 'checking', 'Checking syntax, modules and tests against an isolated database');
    }
    if (state.phase === 'installing') return installing(record, state);
    if (state.phase === 'copying') {
      const status = await jobStatus(state.id + '-copy', { allowMissing: true });
      if (status === 'missing') return save(record, state, 'failed', missingJob('copy'));
      if (status === 'failed') return save(record, state, 'failed', 'Could not copy the Production database; Staging was not changed. ' + await explain(state, 'copy'));
      if (status !== 'passed') return;
      await job(state, 'check');
      return save(record, state, 'checking', 'Checking syntax, modules and tests against a neutralized copy of Production');
    }
    if (state.phase === 'checking') {
      const status = await jobStatus(state.id + '-check', { allowMissing: true });
      if (status === 'missing') return save(record, state, 'failed', missingJob('check'));
      if (status === 'failed') return save(record, state, 'failed', 'Checks failed: ' + await explain(state, 'check'));
      if (status !== 'passed') return;
      const pods = await checked(core + '/pods?labelSelector=' + encodeURIComponent('job-name=' + state.id + '-check'));
      const log = await k(core + '/pods/' + pods.items[0].metadata.name + '/log?container=source&tailLines=5', undefined, 'GET', { plainText: true });
      const requirements = requirementsOutcome(String(log.data));
      if (requirements && !(requirements === 'installed' && ['installed', 'cached'].includes(state.dependencyCheck?.outcome)))
        state.dependencyCheck = { outcome: requirements, at: new Date().toISOString() };
      state.modules = JSON.parse(String(log.data).split('\n').find(line => line.startsWith('BUILD_MODULES:')).slice(14));
      if (!state.development) {
        // Unreadable or missing plan: no live rollout, the full maintenance path runs.
        try {
          const head = await k(core + '/pods/' + pods.items[0].metadata.name + '/log?container=odoo&limitBytes=262144', undefined, 'GET', { plainText: true });
          const line = String(head.data || '').split('\n').find(entry => entry.startsWith('BUILD_MODULE_PLAN:'));
          if (head.status === 200 && line) { const plan = JSON.parse(line.slice(18)); state.modulePlan = { install: plan.install, upgrade: plan.upgrade }; }
        } catch { /* keep the full path */ }
        try {
          const tail = await k(core + '/pods/' + pods.items[0].metadata.name + '/log?container=odoo&tailLines=40', undefined, 'GET', { plainText: true });
          const lines = String(tail.data || '').split('\n');
          const warnings = [
            ...lines.filter(entry => entry.startsWith('BUILD_WARNING:')).map(entry => JSON.parse(entry.slice(14)))
              .filter(entry => typeof entry === 'string').map(entry => redactLog(entry).slice(0, 500)),
            ...lines.filter(entry => entry.startsWith('BUILD_INSTALL_WARNING:'))
              .map(entry => JSON.parse(entry.slice(22))).filter(entry => Array.isArray(entry.modules) && typeof entry.reason === 'string')
              .map(entry => 'Cannot install ' + entry.modules.join(', ') + ': ' + redactLog(entry.reason).slice(0, 500))].filter(Boolean);
          if (warnings.length) state.warnings = warnings.slice(0, 5);
        } catch { /* warnings are advisory */ }
        // A Production branch change never runs older module code on the Production database (Odoo does not downgrade).
        const older = (state.warnings || []).find(warning => warning.includes('(older). Odoo does not downgrade'));
        if (state.branchChange && older) return save(record, state, 'failed', 'Checks failed: ' + older.replace('merge Production into this branch.', 'merge ' + state.branchChange.from + ' into ' + state.branchChange.to + ' first.'));
      }
      if (state.development) return developmentInstances.enabled && startDevelopment && !odooRuntime(state.version).legacy
        ? deployDevelopment(record, state, environment) : save(record, state, 'succeeded', 'Development checks passed; production was not changed');
      return save(record, state, 'checked', 'Checks passed; preparing automatic rollout');
    }
    if (state.phase === 'deploying' && state.development) {
      if (!state.developmentInstance) return save(record, state, 'failed', 'The Development instance record is incomplete. Rebuild the branch.');
      return watchDevelopment(record, state);
    }
    if (state.phase === 'checked') {
      if (inactive) return save(record, state, 'failed', 'Subscription access is paused before rollout');
      if (state.emptyDatabase) {
        const database = await checked('/apis/postgresql.cnpg.io/v1/namespaces/' + ns + '/clusters/' +
          databaseTarget(state.environment, environment.record.data, state.project).cluster);
        if (!database.status?.conditions?.some(c => c.type === 'Ready' && c.status === 'True')) {
          if (Date.now() - Date.parse(state.databaseWaitStartedAt || state.updatedAt) > 300000)
            return save(record, state, 'failed', 'PostgreSQL did not become ready within five minutes. Check database health and volume availability, then retry.');
          const waiting = 'Checks passed; waiting for PostgreSQL readiness before the first rollout';
          return state.message === waiting ? undefined : save(record, state, 'checked', waiting);
        }
      }
      if (!state.pinned) {
        const head = await apiRequest('/repos/' + state.fullName + '/branches/' + encodeURIComponent(state.branch), await installationToken(state.fullName));
        if (head.commit.sha !== state.sha) return save(record, state, 'superseded', 'Newer commit arrived before production was changed');
      }
      if (liveRollout(state)) {
        state.live = true;
        // Odoo.sh style: every Production update gets the off-site pre-update backup, here taken online
        // (Odoo keeps serving). Production is not touched until it passes.
        if (updateBackupRequired(state)) {
          try {
            const template = await updateBackupTemplate(environment, state);
            if (!template) throw Error('backup storage is not configured');
            await checked(jobs, { apiVersion: 'batch/v1', kind: 'Job', metadata: { ...template.metadata, name: updateBackupName(state) }, spec: template.spec }, 'POST', [201, 409]);
          } catch (error) {
            return save(record, state, 'failed', 'Could not start the pre-update backup; Production kept serving the previous revision. ' + error.message);
          }
          state.updateBackup = updateBackupName(state);
          return save(record, state, 'backing_up', 'Taking an off-site pre-update backup while Odoo keeps serving');
        }
        await setDeployment(state, {});
        await job(state, 'upgrade');
        return save(record, state, 'upgrading', 'No module installs or upgrades: Odoo keeps serving while the new revision is prepared');
      }
      try { await checkWorkerDisk(state); }
      catch (error) { return save(record, state, 'failed', error.message); }
      // Persist intent before any production mutation; restart/retry resumes this phase.
      return save(record, state, 'quiescing', 'Maintenance: stopping Odoo before the database snapshot and upgrade');
    }
    if (state.phase === 'quiescing') {
      await setDeployment(state, {});
      await route(state, true);
      await setDeployment(state, { replicas: 0 });
      if (!await stopped(state)) return;
      try { state.primaryEpoch = await primaryEpoch(state); }
      catch (error) {
        state.noDatabaseChange = true;
        state.failureMessage = error.message + '; previous code retained. Retry the build once the database is healthy.';
        await setDeployment(state, { replicas: inactive ? 0 : state.previous.replicas });
        return save(record, state, 'recovering', 'Database failover in progress; restarting the unchanged previous revision');
      }
      await job(state, 'backup');
      if (updateBackupRequired(state)) {
        try {
          const template = await updateBackupTemplate(environment, state);
          if (!template) throw Error('backup storage is not configured');
          // Backup-job labels (not build labels): it is listed with the project's backups and kept by their retention.
          await checked(jobs, { apiVersion: 'batch/v1', kind: 'Job', metadata: { ...template.metadata, name: updateBackupName(state) }, spec: template.spec }, 'POST', [201, 409]);
        } catch (error) {
          // Do not stay in maintenance: restart the unchanged revision and report why.
          state.noDatabaseChange = true;
          state.failureMessage = 'Could not start the pre-update backup; previous code retained. ' + error.message;
          await setDeployment(state, { replicas: inactive ? 0 : state.previous.replicas });
          return save(record, state, 'recovering', 'Pre-update backup could not start; restarting the unchanged previous revision');
        }
        state.updateBackup = updateBackupName(state);
      }
      return save(record, state, 'backing_up', state.updateBackup ? 'Taking a rollback snapshot and an off-site pre-update backup with application writes stopped' :
        'Taking a fresh rollback snapshot with application writes stopped');
    }
    if (state.phase === 'backing_up' && state.live) {
      const status = await jobStatus(state.updateBackup);
      if (status === 'failed') return save(record, state, 'failed', 'Pre-update backup to backup storage failed; Production kept serving the previous revision. ' + await jobError(state.updateBackup));
      if (status !== 'passed') return;
      await setDeployment(state, {});
      await job(state, 'upgrade');
      return save(record, state, 'upgrading', 'Pre-update backup complete; Odoo keeps serving while the new revision is prepared');
    }
    if (state.phase === 'backing_up') {
      const backups = [[state.id + '-backup', 'Backup failed'], ...(state.updateBackup ? [[state.updateBackup, 'Pre-update backup to backup storage failed']] : [])];
      const statuses = await Promise.all(backups.map(([name]) => jobStatus(name)));
      const failed = backups.find((_, index) => statuses[index] === 'failed');
      if (failed) {
        // Never upgrade without both backups: keep the running database unchanged.
        if (statuses.includes('running')) return;
        state.noDatabaseChange = true;
        state.failureMessage = failed[1] + '; previous code retained. ' + await jobError(failed[0]);
        await setDeployment(state, { replicas: inactive ? 0 : state.previous.replicas });
        return save(record, state, 'recovering', failed[1] + '; restarting the unchanged previous revision');
      }
      if (statuses.some(status => status !== 'passed')) return;
      if (!await samePrimary(state)) {
        // The snapshot may come from the old primary: never upgrade on top of it.
        state.noDatabaseChange = true;
        state.failureMessage = 'The database primary changed during the rollback snapshot; previous code retained. Retry the build.';
        await setDeployment(state, { replicas: inactive ? 0 : state.previous.replicas });
        return save(record, state, 'recovering', 'Database failover during the rollback snapshot; restarting the unchanged previous revision');
      }
      state.backup = state.id + '-production.dump';
      if (state.freshData) {
        await job(state, 'refresh');
        return save(record, state, 'refreshing', 'Backup complete; replacing Staging data with the fresh Production copy');
      }
      await job(state, 'upgrade');
      return save(record, state, 'upgrading', 'Backup complete; applying the tested addon upgrade');
    }
    if (state.phase === 'refreshing') {
      const status = await jobStatus(state.id + '-refresh');
      if (status === 'failed') {
        await job(state, 'restore');
        return save(record, state, 'restoring', 'Loading the fresh Production copy failed; restoring the previous Staging database. ' + await explain(state, 'refresh'));
      }
      if (status !== 'passed') return;
      await job(state, 'upgrade');
      return save(record, state, 'upgrading', 'Fresh Production data in place; neutralizing it and applying the tested addon upgrade');
    }
    if (state.phase === 'upgrading') {
      const status = await jobStatus(state.id + '-upgrade');
      if (status === 'failed' && state.live) {
        const reason = await explain(state, 'upgrade');
        await setDeployment(state, {}, null, inactive);
        return save(record, state, 'failed', 'Preparing the new revision failed: ' + reason + '\nProduction kept serving the previous revision without interruption');
      }
      if (status === 'passed' && state.live) {
        await setDeployment(state, { replicas: Math.max(1, state.previous.replicas || 1), strategy: rolling, template: candidate(state) });
        return save(record, state, 'deploying', 'Rolling out the new revision; the previous one keeps serving until it is ready');
      }
      if (status === 'failed') {
        await job(state, 'restore');
        return save(record, state, 'restoring', 'Upgrade failed; restoring the pre-upgrade database. ' + await explain(state, 'upgrade'));
      }
      if (status !== 'passed') return;
      if (!await samePrimary(state)) {
        // A failover during the upgrade: restore the pre-upgrade snapshot on the current primary.
        await job(state, 'restore');
        return save(record, state, 'restoring', 'The database primary changed during the upgrade; restoring the pre-upgrade database');
      }
      await setDeployment(state, { replicas: inactive ? 0 : Math.max(1, state.previous.replicas || 1), template: candidate(state) });
      return save(record, state, 'deploying', 'Starting the new revision and checking HTTP readiness');
    }
    if (state.phase === 'deploying' && state.live) {
      if (!await healthy(state)) {
        const waited = Date.now() - Date.parse(state.enteredAt || state.updatedAt);
        if (!state.restartedInPlace && waited > 30000 && await surgeUnschedulable(state)) {
          // No room for a second Odoo pod: finish as an in-place restart (a short interruption) rather than fail.
          state.restartedInPlace = true;
          await setDeployment(state, { strategy: recreate });
          return save(record, state, 'deploying', 'No capacity for a second Odoo pod; restarting in place');
        }
        if (waited < 180000) return;
        state.failureReason = 'The new revision did not pass the HTTP readiness check within 3 minutes';
        await setDeployment(state, { ...state.previous, replicas: Math.max(1, state.previous.replicas || 1), strategy: rolling });
        return save(record, state, 'recovering', 'New revision failed readiness; returning to the previous revision');
      }
      await setDeployment(state, { strategy: recreate }, null, inactive);
      return save(record, state, 'succeeded', state.restartedInPlace ? 'Checks passed and revision deployed with an in-place restart (no module changes)' :
        'Checks passed and revision deployed without downtime (no module changes, no maintenance)');
    }
    if (state.phase === 'deploying') {
      if (!inactive && !await healthy(state)) {
        if (Date.now() - Date.parse(state.enteredAt || state.updatedAt) < 180000) return;
        await setDeployment(state, { replicas: 0 });
        state.failureReason = 'The new revision did not pass the HTTP readiness check within 3 minutes';
        return save(record, state, 'rollback_stopping', 'New revision failed readiness; stopping it before database restore');
      }
      await route(state, false, inactive);
      await setDeployment(state, {}, null, inactive);
      return save(record, state, 'succeeded', 'Checks passed and revision deployed; rollback snapshot retained');
    }
    if (state.phase === 'rollback_stopping') {
      await setDeployment(state, { replicas: 0 });
      if (!await stopped(state)) return;
      await job(state, 'restore');
      return save(record, state, 'restoring', 'Restoring the database before restarting the previous code');
    }
    if (state.phase === 'restoring') {
      const status = await jobStatus(state.id + '-restore');
      if (status === 'failed') return save(record, state, 'recovery_required', 'Database restore failed; maintenance remains enabled. ' + await explain(state, 'restore'));
      if (status !== 'passed') return;
      await setDeployment(state, { ...state.previous, replicas: inactive ? 0 : state.previous.replicas });
      return save(record, state, 'recovering', 'Previous database restored; checking the previous code');
    }
    if (state.phase === 'recovering') {
      if (!state.previous.replicas && !state.previous.template.metadata.annotations?.['hmlab.io/git-revision']) {
        await setDeployment(state, {}, null, inactive);
        return save(record, state, 'failed', state.failureMessage || ((state.failureReason ? 'Initial deployment failed: ' + state.failureReason + '\n' : 'Initial deployment failed; ') + 'database snapshot restored. Push a corrected commit or retry checks.'));
      }
      if (!inactive && !await healthy(state)) {
        if (Date.now() - Date.parse(state.enteredAt || state.updatedAt) > 180000) return save(record, state, 'recovery_required', 'Previous revision failed readiness; maintenance remains enabled');
        return;
      }
      await route(state, false, inactive);
      if (state.live) {
        await setDeployment(state, { strategy: recreate }, null, inactive);
        return save(record, state, 'rolled_back', 'Rolled back: ' + (state.failureReason || 'unsuccessful rollout') +
          '\nThe previous revision kept serving; the database was not changed');
      }
      await setDeployment(state, {}, null, inactive);
      return save(record, state, state.noDatabaseChange ? 'failed' : 'rolled_back', state.failureMessage ||
        ('Rolled back: ' + (state.failureReason || 'unsuccessful rollout') + '\nPrevious database and code restored'));
    }
  }
  let lastSourcePrune = 0;
  async function pruneSources(now = Date.now()) {
    if (now - lastSourcePrune < sourcePruneIntervalMs) return 0;
    lastSourcePrune = now;
    const records = new Map((await all()).map(item => [item.metadata.name, JSON.parse(item.data.state)]));
    // Sources hold the source archives (~0.5 MB each): list names only, never their data.
    const listing = await k(maps + '?labelSelector=' + encodeURIComponent('hmlab.io/build=true,!hmlab.io/build-record'), undefined, 'GET', { metadataOnly: true });
    if (listing.status !== 200) throw Error('Could not list build sources (' + listing.status + ')');
    const sources = new Map();
    for (const item of listing.data.items ?? []) {
      const match = sourceConfigMap.exec(item.metadata.name);
      if (match) sources.set(match[1], [...(sources.get(match[1]) ?? []), item.metadata.name]);
    }
    // Only while the queue is idle: active builds and rollbacks still need their sources.
    if (!sources.size || [...records.values()].some(state => !terminal.has(state.phase))) return 0;
    const keep = new Set();
    for (const environment of new Set([...records.values()].map(state => state.environment).filter(Boolean))) {
      const live = await checked(deployments + '/' + environment + '-odoo', undefined, 'GET', [200, 404]);
      mountedBuilds(live?.spec?.template?.spec, keep);
    }
    for (const pod of (await checked(core + '/pods')).items)
      if (!['Succeeded', 'Failed'].includes(pod.status?.phase)) mountedBuilds(pod.spec, keep);
    // A live Development instance restarts from its build's sources (a pod restart installs again).
    for (const instance of (await checked(deployments + '?labelSelector=' + encodeURIComponent(DEVELOPMENT_OF))).items ?? [])
      mountedBuilds(instance.spec?.template?.spec, keep);
    // Production rollback "Code and data" deploys the code that served before the newest successful Production
    // update (project-rollback.mjs): keep that revision's sources while the update is the newest one.
    const newest = new Map();
    for (const state of records.values())
      if (state.phase === 'succeeded' && !state.development && state.environment && state.environment === state.project &&
          (!newest.has(state.environment) || newest.get(state.environment).createdAt < state.createdAt)) newest.set(state.environment, state);
    for (const state of newest.values()) mountedBuilds(state.previous?.template?.spec, keep);
    let deleted = 0;
    for (const [id, names] of sources) {
      const state = records.get(id);
      // Sources without a build record are left alone; only finished, settled builds are pruned.
      if (!state || keep.has(id) || !terminal.has(state.phase) || !(now - Date.parse(state.updatedAt || state.createdAt) > sourcePruneGraceMs)) continue;
      for (const name of names) {
        if (deleted >= sourcePruneBatch) break;
        await checked(maps + '/' + name, undefined, 'DELETE', [200, 202, 404]);
        deleted++;
      }
    }
    if (deleted) console.log('Build sources pruned:', deleted, 'ConfigMaps');
    return deleted;
  }
  async function refresh() {
    if (running) return;
    running = true;
    try {
      const records = (await all()).filter(r => !terminal.has(JSON.parse(r.data.state).phase))
        .sort((a, b) => JSON.parse(a.data.state).createdAt.localeCompare(JSON.parse(b.data.state).createdAt));
      // One durable worker limits lab load and serializes all database migrations.
      if (!records.length) {
        try { await pruneSources(); } catch (error) { console.error('Build source pruning:', error.message); }
        return;
      }
      for (const record of records) {
        try {
          // Incomplete provisioning cannot monopolize the global build queue.
          // Keep its durable intent and let another ready environment progress.
          // guard(state, step) runs the step under its environment's lock, or defers it while busy.
          const outcome = guard ? await guard(JSON.parse(record.data.state), () => step(record)) : await step(record);
          if (outcome?.deferred) continue;
        } catch (error) {
          const state = JSON.parse(record.data.state);
          console.error('Build reconciliation:', state.id, error.message);
          if (state.phase === 'queued') {
            // A short internet drop (GitHub unreachable) must not fail a build that has not started:
            // keep it queued and retry for a while, then report the real error.
            const since = state.networkErrorSince || new Date().toISOString();
            if (transientNetworkError(error) && Date.now() - Date.parse(since) < networkRetryMs)
              await save(record, { ...state, networkErrorSince: since }, 'queued', 'GitHub is unreachable; retrying automatically');
            else await save(record, state, 'failed', error.message);
          }
          // During rollout retain the phase; never run old code on a partially upgraded DB.
        }
        break;
      }
    } finally { running = false; }
  }
  // development: the branch's own Development builds (they run in the Production environment's name, so the branch alone tells them apart).
  async function dependencyLog(project, branch, environment, development = false) {
    const state = (await all()).map(record => JSON.parse(record.data.state))
      .filter(build => build.project === project && build.branch === branch && (development ? build.development === true : build.environment === environment && !build.development))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    if (!state) return { pod: null, logs: '', message: 'No dependency checks have been recorded for this branch.' };
    const context = 'Build ' + state.id;
    const unavailable = { pod: null, logs: '', context, message: 'No dependency check output is available for this build. The check may be pending or its logs may have expired.' };
    if (!/^build-[a-f0-9]{32}$/.test(state.id)) return unavailable;
    const format = (outcome, at, check = {}) => {
      if (!Object.hasOwn(requirementsMessages, outcome) || !Number.isFinite(Date.parse(at))) return unavailable;
      const level = ['blocked', 'failed', 'invalid'].includes(outcome) ? 'ERROR' : 'INFO';
      const stamp = new Date(at).toISOString() + ' ' + level + ' ';
      const lines = [stamp + (outcome === 'blocked' && check.detail ? 'requirements.txt contains Python dependencies. ' + check.detail : requirementsMessages[outcome])];
      if (check.detail && outcome !== 'blocked') lines.push(stamp + String(check.detail).slice(0, 500));
      if (Array.isArray(check.packages) && check.packages.length) lines.push(stamp + 'Packages added to the Odoo image: ' + check.packages.join(', '));
      if (typeof check.log === 'string' && check.log) lines.push('', publicText(check.log));
      return { pod: null, context, logs: lines.join('\n') };
    };
    if (state.phase === 'installing') return { pod: null, context, logs: '', message: 'Python packages from requirements.txt are being installed.' };
    if (state.dependencyCheck) return format(state.dependencyCheck.outcome, state.dependencyCheck.at, state.dependencyCheck);
    if (state.phase === 'failed' && requirementsOutcome(state.message || '') === 'blocked') {
      return format('blocked', state.updatedAt || state.createdAt);
    }
    const jobName = state.id + '-check';
    const job = await checked(jobs + '/' + jobName, undefined, 'GET', [200, 404]);
    if (!job?.metadata?.uid || job.metadata.labels?.['hmlab.io/project'] !== environment || job.metadata.labels?.['hmlab.io/build'] !== 'true') return unavailable;
    const listing = await checked(core + '/pods?' + new URLSearchParams({ labelSelector: 'job-name=' + jobName }));
    const pod = listing.items.find(item => item.metadata.labels?.['hmlab.io/project'] === environment &&
      item.metadata.ownerReferences?.some(owner => owner.kind === 'Job' && owner.name === jobName && owner.uid === job.metadata.uid) &&
      item.status?.initContainerStatuses?.some(container => container.name === 'source' && !container.state?.waiting));
    if (!pod) return unavailable;
    const result = await k(core + '/pods/' + encodeURIComponent(pod.metadata.name) + '/log?' +
      new URLSearchParams({ container: 'source', tailLines: '60', limitBytes: '8192' }),
      undefined, 'GET', { plainText: true, maxResponseBytes: 16384 });
    if (result.status !== 200 || typeof result.data !== 'string') return unavailable;
    return format(requirementsOutcome(result.data), state.updatedAt || state.createdAt);
  }
  async function logs(id) {
    if (!/^build-[a-f0-9]{32}$/.test(id || '')) throw Error('Invalid build identifier');
    const record = await checked(maps + '/' + id);
    if (record.metadata.labels?.['hmlab.io/build-record'] !== 'true') throw Error('Unknown build');
    const state = JSON.parse(record.data.state);
    if (state.phase === 'skipped') return { phase: state.phase, logs: readmeSkipMessage, diagnostics: [] };
    const phases = ['copy', 'check', 'backup', 'refresh', 'upgrade', 'restore'];
    const last = Math.max(0, phases.indexOf(state.jobType || 'check'));
    const sections = [], diagnostics = [];
    // pip output of this build (its own pod lives in the builder namespace); a cached image has none.
    if (state.dependencyCheck?.log) sections.push('[pip / requirements.txt]\n' + state.dependencyCheck.log);
    else if (state.dependencyCheck?.outcome === 'cached') sections.push('[pip / requirements.txt]\n' + requirementsMessages.cached +
      (state.dependencyCheck.packages?.length ? '\nPackages: ' + state.dependencyCheck.packages.join(', ') : ''));
    for (const phase of phases.slice(0, last + 1)) {
      const pods = await checked(core + '/pods?labelSelector=' + encodeURIComponent('job-name=' + id + '-' + phase));
      if (!pods.items.length) {
        const saved = state.failureLogs?.[phase];
        if (saved) { const prefix = '[' + phase + ' / saved when the step failed]\n'; diagnostics.push(...buildDiagnostics(prefix + saved)); sections.push(prefix + saved); }
        continue;
      }
      const pod = pods.items[0];
      const statuses = [...(pod.status.initContainerStatuses || []), ...(pod.status.containerStatuses || [])];
      for (const status of statuses.filter(s => s.name !== 'postgres' && !s.state.waiting)) {
        // The full log (the Build logs dialog's Full log tab): up to 5,000 lines and 256 KB per step.
        const result = await k(core + '/pods/' + pod.metadata.name + '/log?container=' + status.name + '&tailLines=5000&limitBytes=262144', undefined, 'GET', { plainText: true, maxResponseBytes: 300000 });
        if (result.status === 200 && result.data) {
          const prefix = '[' + phase + ' / ' + status.name + ']\n';
          diagnostics.push(...buildDiagnostics(prefix + result.data));
          const text = String(result.data);
          sections.push(prefix + (text.length > 262144 ? '[earlier lines of this step omitted]\n' + text.slice(-262144) : text));
        }
      }
    }
    // A build refused before any pod was created (a Development or Staging branch limit, for example) has no log:
    // show the full reason the portal recorded instead of an empty log that looks like a crash.
    if (!sections.length && state.phase === 'failed' && state.message)
      sections.push('[build not started]\n' + state.message);
    const all = sections.join('\n'), limit = 1048576;
    const logs = (all.length > limit ? '[earlier lines omitted: the log is longer than 1 MB]\n' + all.slice(-limit) : all) || 'No build pod logs are available yet.';
    // Shown to project members: no internal addresses (public-text.mjs).
    return { phase: state.phase, logs: publicText(logs), truncated: all.length > limit,
      diagnostics: diagnostics.slice(-200).map(row => ({ ...row, message: publicText(row.message) })) };
  }
  // `firstBuild` (managed SaaS recovery): a subscription's first Production build may also be run
  // again after it was rolled back or superseded; the database was restored or never served anyone.
  async function retry(id, { firstBuild = false } = {}) {
    if (!/^build-[a-f0-9]{32}$/.test(id || '')) throw Error('Invalid build identifier');
    const previous = await checked(maps + '/' + id);
    if (previous.metadata.labels?.['hmlab.io/build-record'] !== 'true') throw Error('Unknown build');
    const old = JSON.parse(previous.data.state);
    const allowed = old.phase === 'failed' || (old.development && old.phase === 'skipped') ||
      (firstBuild && !old.development && ['rolled_back', 'superseded'].includes(old.phase));
    if (!allowed) throw Error('Checks can only be run again for failed or skipped builds');
    const now = new Date().toISOString();
    const state = { ...old, id: 'build-' + hash(id + ':' + now).slice(0, 32), phase: 'queued',
      createdAt: now, updatedAt: now, enteredAt: now, message: 'Checks queued for the same immutable commit' };
    for (const key of ['history', 'before', 'failureMessage', 'failureReason', 'failureLogs', 'noDatabaseChange', 'live', 'modulePlan', 'restartedInPlace', 'warnings', 'emptyDatabase', 'dependencyKey', 'requirementsSha256', 'dependencyCheck',
      ...(firstBuild ? ['jobType', 'backup', 'updateBackup', 'databaseWaitStartedAt', 'dependencyCheck'] : [])]) delete state[key];
    await checked(maps, { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: state.id, labels: { ...labels(state), 'hmlab.io/build-record': 'true' } }, data: { state: JSON.stringify(state) } }, 'POST', [201, 409]);
    return { build: state.id };
  }
  // Odoo.sh "Rebuild": the latest Development or Staging build of a branch runs again for the same
  // commit; a Staging rebuild always takes a fresh, neutralized copy of Production first.
  const missingJob = type => 'The ' + type + ' Job of this build no longer exists (it was deleted); nothing was changed. Push or Rebuild to try again.';
  // Cancel a build before it changes anything: while it is queued, copying Production for a Staging check, or running
  // its isolated check. Later phases (backup, upgrade, rollout, recovery) change the environment and run to the end.
  const cancellable = new Set(['queued', 'copying', 'checking']);
  async function cancel(id, by = '') {
    if (!/^build-[a-f0-9]{32}$/.test(id || '')) throw Error('Invalid build identifier');
    const record = await checked(maps + '/' + id);
    if (record.metadata.labels?.['hmlab.io/build-record'] !== 'true') throw Error('Unknown build');
    const state = JSON.parse(record.data.state);
    const fail = (message, status = 409) => { const error = Error(message); error.status = status; throw error; };
    if (terminal.has(state.phase)) fail('This build has already finished.');
    if (!cancellable.has(state.phase)) fail('This build is changing its environment now and cannot be cancelled. Wait for it to finish.');
    const saved = await k(maps + '/' + id, { metadata: { resourceVersion: record.metadata.resourceVersion }, data: { state: JSON.stringify({ ...state,
      phase: 'failed', message: 'Cancelled' + (by ? ' by ' + String(by).slice(0, 100) : '') + '; nothing was changed.', updatedAt: new Date().toISOString(),
      enteredAt: new Date().toISOString(), cancelled: true,
      history: [...(Array.isArray(state.history) ? state.history : []), { phase: 'failed', at: new Date().toISOString() }].slice(-24) }) } }, 'PATCH');
    if (saved.status === 409) fail('The build moved on while cancelling. Refresh and try again.');
    if (saved.status !== 200) throw Error('Could not cancel the build (' + saved.status + ')');
    for (const type of ['check', 'copy']) await k(jobs + '/' + id + '-' + type, { propagationPolicy: 'Background' }, 'DELETE');
    return { build: id, phase: 'failed' };
  }
  async function rebuild(id) {
    if (!/^build-[a-f0-9]{32}$/.test(id || '')) throw Error('Invalid build identifier');
    const previous = await checked(maps + '/' + id);
    if (previous.metadata.labels?.['hmlab.io/build-record'] !== 'true') throw Error('Unknown build');
    const old = JSON.parse(previous.data.state);
    const type = old.environmentType || (old.development ? 'development' : old.environment === old.project ? 'production' : 'staging');
    const fail = (message, status = 409) => { const error = Error(message); error.status = status; throw error; };
    if (type === 'production') fail('Production cannot be rebuilt. Push a commit or retry a failed build.');
    const same = (await all()).map(item => JSON.parse(item.data.state)).filter(s => s.environment === old.environment && s.branch === old.branch && Boolean(s.development) === Boolean(old.development));
    if (same.some(s => !terminal.has(s.phase))) fail('A build for this branch is still running.');
    if (same.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.id !== old.id) fail('Only the latest build of a branch can be rebuilt.');
    const now = new Date().toISOString();
    const state = { ...old, id: 'build-' + hash(id + ':rebuild:' + now).slice(0, 32), phase: 'queued', createdAt: now, updatedAt: now, enteredAt: now,
      message: type === 'staging' ? 'Rebuild queued with a fresh copy of Production data' : 'Rebuild queued for the same commit',
      ...(type === 'staging' && { freshData: true }),
      // A Development Rebuild starts on a new database, also for "Update the existing build" (Odoo.sh).
      ...(type === 'development' && { developmentReset: true }) };
    // A Development Rebuild builds the branch head, as on Odoo.sh. With "Do nothing" on new commits, pushes leave no build
    // record, so the latest build is often of an older commit; rebuilding that commit would only be superseded.
    if (type === 'development' && !old.pinned) {
      const head = await apiRequest('/repos/' + old.fullName + '/branches/' + encodeURIComponent(old.branch), await installationToken(old.fullName));
      const sha = head?.commit?.sha;
      if (/^[a-f0-9]{40}$/.test(sha || '') && sha !== old.sha) {
        const commit = head.commit.commit || {};
        Object.assign(state, { sha, message: 'Rebuild queued for the latest commit of the branch',
          commitMessage: String(commit.message || 'GitHub push').slice(0, 300),
          author: String(head.commit.author?.login || commit.author?.name || '').slice(0, 100),
          commits: [{ id: sha, message: String(commit.message || '').slice(0, 300), date: commit.author?.date, author: String(head.commit.author?.login || commit.author?.name || '').slice(0, 100) }] });
      }
    }
    for (const key of ['history', 'before', 'jobType', 'backup', 'updateBackup', 'noDatabaseChange', 'failureMessage', 'failureReason', 'failureLogs', 'live', 'modulePlan', 'restartedInPlace', 'warnings', 'emptyDatabase', 'databaseWaitStartedAt', 'dependencyCheck', 'dependencyKey', 'requirementsSha256']) delete state[key];
    await checked(maps, { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: state.id, labels: { ...labels(state), 'hmlab.io/build-record': 'true' } }, data: { state: JSON.stringify(state) } }, 'POST', [201, 409]);
    return { build: state.id, freshData: Boolean(state.freshData) };
  }
  // Production upgrade (production-upgrade.mjs): Production's own pod template with the code, image and Odoo release
  // of the build that the rehearsal Staging runs now (candidate() over Production's spec). The release parts come from
  // that Staging's template: the platform module volume and the pull secrets. Its sources stay kept while the Staging
  // (and later Production) mounts them. Returns null when that build or its sources are gone.
  async function upgradeTemplate(stagingEnvironment, productionEnvironment) {
    const staging = await checked(deployments + '/' + stagingEnvironment + '-odoo');
    const id = staging.spec.template.metadata?.annotations?.['hmlab.io/build-id'];
    if (!/^build-[a-f0-9]{32}$/.test(id || '')) return null;
    const record = await k(maps + '/' + id);
    if (record.status === 404) return null;
    if (record.status !== 200 || record.data.metadata.labels?.['hmlab.io/build-record'] !== 'true') throw Error('Could not read the rehearsal build');
    const state = JSON.parse(record.data.data.state);
    if (state.phase !== 'succeeded' || state.development || state.environment !== stagingEnvironment || !state.parts?.length ||
        state.sha !== staging.spec.template.metadata.annotations['hmlab.io/git-revision']) return null;
    for (const name of [id + '-runner', ...state.parts.map(part => part.name)]) {
      const source = await k(maps + '/' + name);
      if (source.status === 404) return null;
      if (source.status !== 200) throw Error('Could not check the rehearsal build\'s sources (' + source.status + ')');
    }
    const production = await checked(deployments + '/' + productionEnvironment + '-odoo');
    const previous = clone(production.spec), spec = previous.template.spec, from = staging.spec.template.spec;
    spec.imagePullSecrets = clone(from.imagePullSecrets || []);
    const module = from.volumes?.find(v => v.name === 'module');
    spec.volumes = (spec.volumes || []).filter(v => v.name !== 'module');
    if (module) {
      spec.volumes.push(clone(module));
      const mount = from.containers?.find(c => c.name === 'odoo')?.volumeMounts?.find(m => m.name === 'module');
      const app = spec.containers?.find(c => c.name === 'odoo');
      if (app && mount && !app.volumeMounts?.some(m => m.name === 'module')) app.volumeMounts = [...(app.volumeMounts || []), clone(mount)];
    } else for (const container of spec.containers || []) container.volumeMounts = (container.volumeMounts || []).filter(m => m.name !== 'module');
    return { sha: state.sha, build: id, version: state.version, template: candidate({ ...state, previous }) };
  }
  // Code and data rollback (project-rollback.mjs): the pod template that served before a successful Production update.
  async function rollbackTemplate(id) {
    if (!/^build-[a-f0-9]{32}$/.test(id || '')) throw Error('Invalid build identifier');
    const record = await checked(maps + '/' + id);
    if (record.metadata.labels?.['hmlab.io/build-record'] !== 'true') throw Error('Unknown build');
    const state = JSON.parse(record.data.state);
    if (state.phase !== 'succeeded' || state.environment !== state.project || state.development || !state.previous?.template) return null;
    // The template mounts the previous build's source ConfigMaps; without them that code cannot start.
    for (const id of mountedBuilds(state.previous.template.spec, new Set())) {
      for (const name of [id + '-runner', id + '-src-0']) {
        const source = await k(maps + '/' + name);
        if (source.status === 404) return null;
        if (source.status !== 200) throw Error('Could not check the previous revision\'s sources (' + source.status + ')');
      }
    }
    return clone(state.previous.template);
  }
  const hasActive = async project => {
    for (const record of await all()) {
      const state = JSON.parse(record.data.state);
      if (state.project !== project || terminal.has(state.phase)) continue;
      // Pending intents have not touched workloads. Allow confirmed cleanup of a
      // failed reservation; once configured, normal active-build protection applies.
      if (state.phase === 'queued' && (await resolveEnvironment(state))?.stagingPending) continue;
      return true;
    }
    return false;
  };
  // Development branches that were actually built (refused pushes do not count toward the limit).
  // With `sinceMs`, only branches whose latest Development build is newer than that age count (Odoo.sh-style expiry:
  // a branch with no build for the retention window stops counting toward the limit; a new push counts it again).
  const builtDevelopmentBranches=async(project,sinceMs=0,now=Date.now())=>{
    const newest=new Map();
    for(const r of await all()){const s=JSON.parse(r.data.state);if(s.project!==project||!s.development||s.refused)continue;const at=Date.parse(s.createdAt)||0;if(at>(newest.get(s.branch)||0))newest.set(s.branch,at);}
    return [...newest].filter(([,at])=>!sinceMs||now-at<=sinceMs).map(([branch])=>branch);
  };
  const developmentBranches=async project=>[...new Set((await all()).map(r=>JSON.parse(r.data.state)).filter(s=>s.project===project&&s.development).map(s=>s.branch))];
  // Newest non-Development build per environment, for the Staging idle stop.
  async function latestByEnvironment() {
    const latest = new Map();
    for (const item of await all()) {
      const s = JSON.parse(item.data.state);
      if (!s.development && s.environment && !(latest.get(s.environment) >= s.createdAt)) latest.set(s.environment, s.createdAt);
    }
    return latest;
  }
  return { identity:async id=>{if(!/^build-[a-f0-9]{32}$/.test(id||''))throw Error('Invalid build identifier');const r=await checked(maps+'/'+id);if(r.metadata.labels?.['hmlab.io/build-record']!=='true')throw Error('Unknown build');const s=JSON.parse(r.data.state);return {project:s.project,branch:s.branch,environment:s.environment,development:s.development,environmentType:s.environmentType||(s.development?"development":s.environment===s.project?"production":"staging")};}, enqueue, refuse, builtDevelopmentBranches, list, logs, dependencyLog, retry, rebuild, cancel, refresh, pruneSources, hasActive, rollbackTemplate, upgradeTemplate, step, sourceSpec, candidate, developmentBranches, latestByEnvironment };
}
