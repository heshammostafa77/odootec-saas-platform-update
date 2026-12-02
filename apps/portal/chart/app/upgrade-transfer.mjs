// Odoo upgrade transfer (docs/BRANCH-ODOO-VERSIONS.md, Upgrade tab step 3.1): sends one Production backup of a project to
// Odoo's upgrade service as a TEST request and stores the upgraded dump in backup storage. Never a production request.
//
// The Job runs in its own namespace (templates/upgrade-transfer.yaml): no service account, egress only to DNS, the backup
// storage endpoint and Odoo's upgrade hosts (approved rule 2026-12-01: TCP 443 and 32768-60999). It gets one-object signed
// URLs, not storage keys. Odoo's tool is an administrator-reviewed copy pinned by sha256; the contract number is a Secret
// created by hand in that namespace. Only projects listed in `allowedProjects` may send data to Odoo (owner decision
// 2026-12-01: test requests on platform test projects only).
//
// Production upgrade (production-upgrade.mjs) sends its final backup through `start` too. It stays a TEST request unless
// the administrator sets `productionRequests: true` (owner decision 2026-12-02: built, but off; Odoo counts production
// requests against the contract, which the owner's Odoo.sh project shares).
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { upgradeBlocked, upgradeTargets } from './project-upgrade.mjs';

const fail = (message, status = 409) => { const error = Error(message); error.status = status; throw error; };
const KEEP_MS = 7 * 86400000;
const ID = /^up-([0-9a-z]{8,9})-[0-9a-f]{8}$/;

export function transferSettings(provisioning = {}) {
  const s = provisioning.upgradeService;
  if (!s?.enabled) return null;
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(s.namespace || '')) throw Error('Set github.provisioning.upgradeService.namespace');
  if (!/^[a-f0-9]{64}$/.test(s.toolSha256 || '')) throw Error('Set github.provisioning.upgradeService.toolSha256 to the reviewed tool\'s sha256');
  if (!s.image || !/@sha256:[a-f0-9]{64}$/.test(s.image)) throw Error('Set github.provisioning.upgradeService.image pinned by digest');
  return { ...s, allowedProjects: Array.isArray(s.allowedProjects) ? s.allowedProjects.filter(p => typeof p === 'string') : [],
    productionRequests: s.productionRequests === true };
}

// Object keys of one transfer, beside (not inside) the per-project backup folders.
export const transferPrefix = (backups, project) => backups.prefix.replace(/\/+$/, '') + '/odoo-upgrades/' + project + '/';

export function transferJob({ settings, backups, project, id, target, source, urls, by = '', backupId, mode = 'test', now = new Date() }) {
  if (mode !== 'test' && !(mode === 'production' && settings.productionRequests)) throw Error('Production upgrade requests are switched off.');
  const env = Object.entries({ TARGET_VERSION: target, UPGRADE_MODE: mode, SOURCE_URL: urls.source, SOURCE_SIZE: String(source.size),
    SOURCE_SHA256: source.sha256, RESULT_URL: urls.result, REPORT_URL: urls.report, TOOL_SHA256: settings.toolSha256,
    TOOL_TIMEOUT_SECONDS: String(Math.max(600, (settings.timeoutSeconds || 21600) - 600)),
    ...(backups.caSecret && { CA_FILE: '/cert/ca.crt' }) }).map(([name, value]) => ({ name, value }));
  const user = Number.isInteger(settings.runAsUser) && settings.runAsUser > 0 ? settings.runAsUser : 1000;
  return {
    apiVersion: 'batch/v1', kind: 'Job',
    metadata: { name: id, namespace: settings.namespace, labels: { 'hmlab.io/odoo-upgrade': 'true', 'hmlab.io/project': project },
      annotations: { 'hmlab.io/target': target, 'hmlab.io/backup': backupId, 'hmlab.io/requested-by': String(by).slice(0, 64),
        'hmlab.io/requested-at': now.toISOString(), 'hmlab.io/mode': mode } },
    // backoffLimit 0: a failed run is never sent to Odoo again on its own.
    spec: { backoffLimit: 0, activeDeadlineSeconds: settings.timeoutSeconds || 21600, ttlSecondsAfterFinished: 604800,
      template: { metadata: { labels: { 'hmlab.io/odoo-upgrade-transfer': 'true', 'hmlab.io/project': project } },
        spec: { restartPolicy: 'Never', automountServiceAccountToken: false, enableServiceLinks: false,
          ...(settings.pullSecret && { imagePullSecrets: [{ name: settings.pullSecret }] }),
          securityContext: { runAsNonRoot: true, runAsUser: user, runAsGroup: user, fsGroup: user, seccompProfile: { type: 'RuntimeDefault' } },
          containers: [{ name: 'upgrade', image: settings.image, command: ['python3', '-I', '/runner/upgrade-runner.py'],
            env: [...env, { name: 'ODOO_CONTRACT', valueFrom: { secretKeyRef: { name: settings.contractSecret || 'odoo-upgrade-contract', key: settings.contractKey || 'contract' } } }],
            securityContext: { readOnlyRootFilesystem: true, allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } },
            resources: { requests: { cpu: '100m', memory: '256Mi', 'ephemeral-storage': '256Mi' },
              limits: { cpu: '1', memory: '1Gi', 'ephemeral-storage': settings.scratchSize || '20Gi' } },
            volumeMounts: [{ name: 'runner', mountPath: '/runner', readOnly: true }, { name: 'tool', mountPath: '/tool', readOnly: true },
              { name: 'work', mountPath: '/work' }, ...(backups.caSecret ? [{ name: 'ca', mountPath: '/cert', readOnly: true }] : [])] }],
          volumes: [{ name: 'runner', configMap: { name: 'odoo-upgrade-runner' } },
            { name: 'tool', configMap: { name: 'odoo-upgrade-tool', items: [{ key: 'upgrade.py', path: 'upgrade.py' }] } },
            { name: 'work', emptyDir: { sizeLimit: settings.scratchSize || '20Gi' } },
            ...(backups.caSecret ? [{ name: 'ca', configMap: { name: id + '-ca' } }] : [])] } } },
  };
}

export function upgradeTransfer({ kubernetes: k, config, backups, store, readCa = () => readFileSync('/backup-ca/ca.crt', 'utf8'), now = () => Date.now() }) {
  const settings = transferSettings(config.provisioning);
  const storage = config.provisioning?.backups;
  if (!settings || !storage?.enabled || !backups || !store?.presign) return null;
  const batch = '/apis/batch/v1/namespaces/' + settings.namespace, core = '/api/v1/namespaces/' + settings.namespace;
  const checked = async (path, body, method, allowed = [200, 201]) => {
    const r = await k(path, body, method);
    if (!allowed.includes(r.status)) throw Error('Upgrade transfer Kubernetes operation failed (' + r.status + ')');
    return r.data;
  };
  const jobs = async project => (await checked(batch + '/jobs?labelSelector=' + encodeURIComponent('hmlab.io/odoo-upgrade=true,hmlab.io/project=' + project))).items || [];
  const state = job => job.status?.succeeded ? 'succeeded' : job.status?.failed || job.status?.conditions?.some(c => c.type === 'Failed' && c.status === 'True') ? 'failed' : 'running';
  const allowed = project => settings.allowedProjects.includes(project);

  async function list(pilot) {
    const prefix = transferPrefix(storage, pilot.project);
    const rows = await Promise.all((await jobs(pilot.project)).map(async job => {
      const id = job.metadata.name, status = state(job), a = job.metadata.annotations || {};
      const report = status === 'running' ? null : await store.json(prefix + id + '/report.json').catch(() => null);
      return { id, status: report?.status === 'succeeded' && status === 'succeeded' ? 'succeeded' : status, target: a['hmlab.io/target'] || '', mode: a['hmlab.io/mode'] || 'test',
        backup: a['hmlab.io/backup'] || '', requestedBy: a['hmlab.io/requested-by'] || '', createdAt: job.metadata.creationTimestamp,
        ...(report && { size: Number(report.size) || 0, file: String(report.file || '').slice(0, 200),
          error: report.status === 'succeeded' ? '' : String(report.error || '').slice(0, 500), finishedAt: report.finishedAt || '' }) };
    }));
    // Upgraded dumps are kept 7 days (the Jobs' own TTL); older objects are removed when the list is read.
    for (const key of await store.keys(prefix).catch(() => [])) {
      const match = key.slice(prefix.length).split('/')[0].match(ID);
      if (match && now() - parseInt(match[1], 36) > KEEP_MS) await store.remove(key).catch(() => {});
    }
    return { enabled: true, allowed: allowed(pilot.project), transfers: rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))) };
  }

  // Sends backup `backupId` (default: the newest completed Production backup) for a test upgrade to `version`.
  // mode 'production' (Production upgrade only) needs `productionRequests: true` from the administrator.
  async function start(pilot, { version, backupId, by, mode = 'test' }) {
    const data = pilot.record.data;
    if (mode !== 'test' && !(mode === 'production' && settings.productionRequests)) fail('Production upgrade requests are switched off on this platform.', 403);
    if (pilot.parentStateName) fail('Test upgrades start from Production.', 400);
    if (!allowed(pilot.project)) fail('Sending data to Odoo is limited to the platform\'s test projects for now.', 403);
    const blocked = upgradeBlocked(data);
    if (blocked) fail(blocked);
    const target = upgradeTargets(config.provisioning, data).find(item => item.version === version);
    if (!target) fail('Choose one of the newer Odoo versions offered for this project.', 422);
    if ((await jobs(pilot.project)).some(job => state(job) === 'running')) fail('A test upgrade of this project is already running.');
    let id = backupId;
    if (!id) {
      const listed = await backups.list(pilot.project, data.branch);
      id = listed.backups.find(entry => entry.status === 'completed')?.id;
      if (!id) fail('Create a Production backup first.');
    }
    const source = await backups.restoreSource(pilot, null, id);
    if (source.size > (settings.maxBackupBytes || 5368709120)) fail('This backup is larger than the test upgrade limit.', 413);
    const stamp = now(), name = 'up-' + stamp.toString(36) + '-' + randomBytes(4).toString('hex');
    const prefix = transferPrefix(storage, pilot.project) + name + '/';
    const life = (settings.timeoutSeconds || 21600) + 3600;
    const urls = { source: store.presign(source.key, 'GET', 900), result: store.presign(prefix + 'upgraded.tar.gz', 'PUT', life),
      report: store.presign(prefix + 'report.json', 'PUT', life) };
    const job = await checked(batch + '/jobs', transferJob({ settings, backups: storage, project: pilot.project, id: name,
      target: target.version, source, urls, by, backupId: id, mode, now: new Date(stamp) }), 'POST', [201]);
    if (storage.caSecret) {
      await checked(core + '/configmaps', { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: name + '-ca',
        ownerReferences: [{ apiVersion: 'batch/v1', kind: 'Job', name, uid: job.metadata.uid }] }, data: { 'ca.crt': readCa() } }, 'POST', [201]);
    }
    return { id: name, target: target.version, backup: id, mode };
  }

  // The stored result of one succeeded transfer, for loading into the rehearsal Staging (project-imports.mjs
  // restoreUpgrade): the tar.gz key, its sha256 and size from the runner's report, and the dump's name inside it.
  async function result(pilot, id) {
    const match = ID.exec(id || '');
    if (!match) fail('Choose a test upgrade of this project.', 400);
    if (now() - parseInt(match[1], 36) > KEEP_MS) fail('This upgraded database was removed after 7 days. Send a new test upgrade.', 410);
    const job = (await jobs(pilot.project)).find(item => item.metadata.name === id);
    if (!job || state(job) !== 'succeeded') fail('Choose a test upgrade that succeeded.');
    const prefix = transferPrefix(storage, pilot.project) + id + '/';
    const report = await store.json(prefix + 'report.json').catch(() => null);
    const member = String(report?.file || '');
    if (report?.status !== 'succeeded' || !/^[a-f0-9]{64}$/.test(report.sha256 || '') || !Number.isSafeInteger(report.size) || report.size <= 0 ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(member) || !/\.zip$/i.test(member))
      fail('This test upgrade did not return an Odoo ZIP backup that can be loaded.', 422);
    return { id, key: prefix + 'upgraded.tar.gz', sha256: report.sha256, size: report.size, member,
      target: job.metadata.annotations?.['hmlab.io/target'] || '' };
  }

  return { list, start, result, allowed, productionRequests: settings.productionRequests };
}
