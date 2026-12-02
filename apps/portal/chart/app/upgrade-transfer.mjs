// Odoo upgrade transfer (docs/BRANCH-ODOO-VERSIONS.md, Upgrade tab step 3.1): sends one Production backup of a project to
// Odoo's upgrade service as a TEST request and stores the upgraded dump in backup storage. Never a production request.
//
// The Job runs in its own namespace (templates/upgrade-transfer.yaml): no service account, egress only to DNS, the backup
// storage endpoint and Odoo's upgrade hosts (approved rule 2026-12-01: TCP 443 and 32768-60999). It gets one-object signed
// URLs, not storage keys. Odoo's tool is an administrator-reviewed copy pinned by sha256. Only projects listed in
// `allowedProjects` ('*' for every project) may send data to Odoo (owner decision 2026-12-01: test requests on platform
// test projects only).
//
// Each project uses its OWN Odoo subscription code (owner decision 2026-12-02), never a platform-wide one. A project
// administrator enters it once in the Upgrade tab; it is stored write-only in the Secret `odoo-upgrade-contract-<project>`
// in the transfer namespace. The portal may create, replace and delete those Secrets but never read them (no get/list
// in templates/upgrade-transfer.yaml); whether a code is set, by whom and when, is kept on the project record
// (`odooUpgradeCodeAt`, `odooUpgradeCodeBy`). An admission policy lets a transfer Job read only its own project's
// Secret. Projects without a code cannot send anything to Odoo.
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
const PROJECT = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
// Odoo subscription codes are letters and digits (Enterprise 'M…' codes, Odoo.sh and online subscriptions), sometimes
// with dashes. Never echoed back: every message about a code names the problem, not the value.
const CODE = /^[A-Za-z0-9][A-Za-z0-9._-]{5,127}$/;

// The Secret that holds one project's Odoo subscription code (key `contract`).
export const contractSecretName = project => {
  if (!PROJECT.test(project || '') || ('odoo-upgrade-contract-' + project).length > 253) throw Error('Invalid project name.');
  return 'odoo-upgrade-contract-' + project;
};
// What the portal shows about the code: whether one is set, by whom and when. Never the code.
export const contractStatus = data => data?.odooUpgradeCodeAt ? { set: true, setAt: String(data.odooUpgradeCodeAt).slice(0, 40),
  setBy: String(data.odooUpgradeCodeBy || '').slice(0, 64) } : { set: false, setAt: '', setBy: '' };

export function transferSettings(provisioning = {}) {
  const s = provisioning.upgradeService;
  if (!s?.enabled) return null;
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(s.namespace || '')) throw Error('Set github.provisioning.upgradeService.namespace');
  if (!/^[a-f0-9]{64}$/.test(s.toolSha256 || '')) throw Error('Set github.provisioning.upgradeService.toolSha256 to the reviewed tool\'s sha256');
  if (!s.image || !/@sha256:[a-f0-9]{64}$/.test(s.image)) throw Error('Set github.provisioning.upgradeService.image pinned by digest');
  return { ...s, allowedProjects: Array.isArray(s.allowedProjects) ? s.allowedProjects.filter(p => typeof p === 'string') : [],
    productionRequests: s.productionRequests === true, unsupportedVersions: unsupportedVersions(s.unsupportedVersions) };
}

// Odoo versions that Odoo's upgrade service does not accept as a target yet (administrator list, owner request
// 2026-12-02 after Odoo refused 20.0: "Invalid upgrade target version 20.0 for aim 'test' and hosting 'paas'"). The
// Upgrade tab says so and nothing is sent to Odoo for them. Helm --set may turn "20.0" into the number 20.
export const unsupportedVersions = list => (Array.isArray(list) ? list : [])
  .map(v => typeof v === 'number' && Number.isFinite(v) ? v.toFixed(1) : String(v)).filter(v => /^\d{1,2}\.\d$/.test(v));
export const unsupportedMessage = version => 'Odoo\'s upgrade service does not support upgrades to Odoo ' + version + ' yet.';
// Odoo's own refusal of a target version, in words people understand (the raw message is kept after it).
export const friendlyError = error => {
  const match = /Invalid upgrade target version (\d{1,2}\.\d)/.exec(error || '');
  return match ? unsupportedMessage(match[1]) + ' Try again when Odoo opens it. (Odoo: ' + error + ')' : error;
};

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
            env: [...env, { name: 'ODOO_CONTRACT', valueFrom: { secretKeyRef: { name: contractSecretName(project), key: 'contract' } } }],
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
  const allowed = project => settings.allowedProjects.includes('*') || settings.allowedProjects.includes(project);

  async function list(pilot) {
    const prefix = transferPrefix(storage, pilot.project);
    const rows = await Promise.all((await jobs(pilot.project)).map(async job => {
      const id = job.metadata.name, status = state(job), a = job.metadata.annotations || {};
      const report = status === 'running' ? null : await store.json(prefix + id + '/report.json').catch(() => null);
      return { id, status: report?.status === 'succeeded' && status === 'succeeded' ? 'succeeded' : status, target: a['hmlab.io/target'] || '', mode: a['hmlab.io/mode'] || 'test',
        backup: a['hmlab.io/backup'] || '', requestedBy: a['hmlab.io/requested-by'] || '', createdAt: job.metadata.creationTimestamp,
        ...(report && { size: Number(report.size) || 0, file: String(report.file || '').slice(0, 200),
          error: report.status === 'succeeded' ? '' : friendlyError(String(report.error || '')).slice(0, 600), finishedAt: report.finishedAt || '' }) };
    }));
    // Upgraded dumps are kept 7 days (the Jobs' own TTL); older objects are removed when the list is read.
    for (const key of await store.keys(prefix).catch(() => [])) {
      const match = key.slice(prefix.length).split('/')[0].match(ID);
      if (match && now() - parseInt(match[1], 36) > KEEP_MS) await store.remove(key).catch(() => {});
    }
    return { enabled: true, allowed: allowed(pilot.project), contract: contractStatus(pilot.record.data), unsupported: settings.unsupportedVersions, transfers: rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))) };
  }

  // Sends backup `backupId` (default: the newest completed Production backup) for a test upgrade to `version`.
  // mode 'production' (Production upgrade only) needs `productionRequests: true` from the administrator.
  async function start(pilot, { version, backupId, by, mode = 'test' }) {
    const data = pilot.record.data;
    if (mode !== 'test' && !(mode === 'production' && settings.productionRequests)) fail('Production upgrade requests are switched off on this platform.', 403);
    if (pilot.parentStateName) fail('Test upgrades start from Production.', 400);
    if (!allowed(pilot.project)) fail('Sending data to Odoo is limited to the platform\'s test projects for now.', 403);
    if (!contractStatus(data).set) fail('Enter this project\'s Odoo subscription code in the Upgrade tab first.');
    const blocked = upgradeBlocked(data);
    if (blocked) fail(blocked);
    const target = upgradeTargets(config.provisioning, data).find(item => item.version === version);
    if (!target) fail('Choose one of the newer Odoo versions offered for this project.', 422);
    if (settings.unsupportedVersions.includes(target.version)) fail(unsupportedMessage(target.version) + ' Nothing was sent.');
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

  // Stores (or replaces) the project's Odoo subscription code. Write-only: PUT replaces an existing Secret without
  // reading it, POST creates it when there is none. The caller records who set it on the project record.
  async function saveContract(project, code) {
    const name = contractSecretName(project), value = typeof code === 'string' ? code.trim() : '';
    if (!CODE.test(value)) fail('Enter the Odoo subscription code: 6 to 128 letters, digits, dots, dashes or underscores.', 400);
    const body = { apiVersion: 'v1', kind: 'Secret', type: 'Opaque', metadata: { name, namespace: settings.namespace,
      labels: { 'hmlab.io/odoo-upgrade-contract': 'true', 'hmlab.io/project': project } }, data: { contract: Buffer.from(value).toString('base64') } };
    const replaced = await k(core + '/secrets/' + name, body, 'PUT');
    if (replaced.status === 200) return;
    if (replaced.status !== 404) fail('The Odoo subscription code could not be saved (' + replaced.status + ').', 502);
    const created = await k(core + '/secrets', body, 'POST');
    if (created.status !== 201) fail('The Odoo subscription code could not be saved (' + created.status + ').', 502);
  }
  // Removes the code. Refused while a transfer of the project runs (its Job reads the Secret when it starts).
  async function removeContract(project, { force = false } = {}) {
    const name = contractSecretName(project);
    if (!force && (await jobs(project)).some(job => state(job) === 'running')) fail('A test upgrade of this project is running. Remove the code when it has finished.');
    const removed = await k(core + '/secrets/' + name, undefined, 'DELETE');
    if (![200, 202, 404].includes(removed.status)) fail('The Odoo subscription code could not be removed (' + removed.status + ').', 502);
  }

  return { list, start, result, allowed, saveContract, removeContract, productionRequests: settings.productionRequests,
    unsupportedVersions: settings.unsupportedVersions };
}
