import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { presignS3 } from '../chart/app/backup-s3.mjs';
import { contractSecretName, contractStatus, friendlyError, transferJob, transferPrefix, transferSettings, upgradeTransfer } from '../chart/app/upgrade-transfer.mjs';

const rel = (version, edition = 'Enterprise') => ({ id: version.slice(0, 2) + '-' + edition.toLowerCase(), version, edition, image: 'registry.example/odoo@sha256:' + version.slice(0, 2).repeat(32) });
const service = { enabled: true, namespace: 'odoo-upgrade', toolSha256: 'f'.repeat(64), image: 'registry.example/upgrade@sha256:' + 'b'.repeat(64), allowedProjects: ['sample'] };
const storage = { enabled: true, endpoint: 'https://10.0.0.54:9000', allowedCIDR: '10.0.0.54/32', bucket: 'hmlab-postgres', prefix: 'portal-project-backups', caSecret: 'hmlab-rustfs' };
const config = (extra = {}) => ({ provisioning: { odooImage: 'c', odooReleases: [rel('18.0'), rel('19.0'), rel('20.0')], backups: storage, upgradeService: { ...service, ...extra } } });
const pilot = (data = {}) => ({ project: 'sample', record: { data: { name: 'sample', branch: 'PRD', provisioned: 'true', odooRelease: '18-enterprise', odooVersion: '18.0', odooEdition: 'Enterprise', odooUpgradeCodeAt: '2026-12-02T08:00:00Z', odooUpgradeCodeBy: 'owner', ...data } } });

function harness({ jobs = [], extra = {}, backupList = [{ id: 'b1', status: 'completed' }] } = {}) {
  const calls = [], removed = [];
  const kubernetes = async (path, body, method) => {
    calls.push({ path, body, method });
    if (method === 'POST' && path.endsWith('/jobs')) return { status: 201, data: { ...body, metadata: { ...body.metadata, uid: 'u1' } } };
    if (method === 'POST') return { status: 201, data: body };
    return { status: 200, data: { items: jobs } };
  };
  const backups = { list: async () => ({ backups: backupList }),
    restoreSource: async (p, r, id) => { if (id !== 'b1') { const e = Error('This backup is unavailable for restore.'); e.status = 422; throw e; } return { id, key: 'portal-project-backups/sample/b1.zip', sha256: 'a'.repeat(64), size: 1000, revision: 'c'.repeat(40) }; } };
  const store = { presign: (key, method, seconds) => 'https://s3/' + method + '/' + key + '?t=' + seconds, json: async () => ({ status: 'succeeded', size: 9, file: 'upgraded.dump' }),
    keys: async () => ['portal-project-backups/odoo-upgrades/sample/up-' + (Date.parse('2026-11-01T00:00:00Z')).toString(36) + '-00000000/report.json'], remove: async key => removed.push(key) };
  const transfers = upgradeTransfer({ kubernetes, config: config(extra), backups, store, readCa: () => 'PEM', now: () => Date.parse('2026-12-01T12:00:00Z') });
  return { transfers, calls, removed };
}

test('settings refuse an unpinned image or tool and default to no allowed projects', () => {
  assert.equal(transferSettings({}), null);
  assert.throws(() => transferSettings({ upgradeService: { ...service, toolSha256: '' } }), /toolSha256/);
  assert.throws(() => transferSettings({ upgradeService: { ...service, image: 'python:3' } }), /digest/);
  assert.deepEqual(transferSettings({ upgradeService: { ...service, allowedProjects: undefined } }).allowedProjects, []);
});

test('the Job is locked down: no service account, no retries, read-only root, contract from a Secret, test mode only', () => {
  const job = transferJob({ settings: transferSettings({ upgradeService: service }), backups: storage, project: 'sample', id: 'up-x-1',
    target: '19.0', source: { size: 5, sha256: 'a'.repeat(64) }, urls: { source: 's', result: 'r', report: 'p' }, backupId: 'b1' });
  const pod = job.spec.template.spec, container = pod.containers[0];
  assert.equal(job.metadata.namespace, 'odoo-upgrade');
  assert.equal(job.spec.backoffLimit, 0);
  assert.equal(pod.automountServiceAccountToken, false);
  assert.equal(pod.enableServiceLinks, false);
  assert.equal(pod.securityContext.runAsNonRoot, true);
  assert.deepEqual(container.securityContext, { readOnlyRootFilesystem: true, allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } });
  assert.equal(pod.template, undefined);
  assert.equal(job.spec.template.metadata.labels['hmlab.io/odoo-upgrade-transfer'], 'true');
  // The project's own Odoo subscription code, never a platform-wide one.
  assert.deepEqual(container.env.find(e => e.name === 'ODOO_CONTRACT').valueFrom, { secretKeyRef: { name: 'odoo-upgrade-contract-sample', key: 'contract' } });
  assert.ok(!JSON.stringify(container.env).includes('ACCESS'), 'no storage keys reach the Job');
  assert.ok(pod.volumes.some(v => v.name === 'ca' && v.configMap.name === 'up-x-1-ca'));
  assert.equal(pod.imagePullSecrets, undefined);
  const pulled = transferJob({ settings: { ...transferSettings({ upgradeService: service }), pullSecret: 'hmlab-registry-pull' }, backups: storage, project: 'sample', id: 'up-x-2',
    target: '19.0', source: { size: 5, sha256: 'a'.repeat(64) }, urls: { source: 's', result: 'r', report: 'p' }, backupId: 'b1' });
  assert.deepEqual(pulled.spec.template.spec.imagePullSecrets, [{ name: 'hmlab-registry-pull' }]);
  const runner = readFileSync(new URL('../chart/app/upgrade-runner.py', import.meta.url), 'utf8');
  assert.match(runner, /tool, mode, '--dump'/);
  assert.equal(container.env.find(e => e.name === 'UPGRADE_MODE').value, 'test');
  assert.equal(job.metadata.annotations['hmlab.io/mode'], 'test');
  // Production requests are built but off (owner decision 2026-12-02).
  assert.throws(() => transferJob({ settings: transferSettings({ upgradeService: service }), backups: storage, project: 'sample', id: 'up-x-3',
    target: '19.0', source: { size: 5, sha256: 'a'.repeat(64) }, urls: { source: 's', result: 'r', report: 'p' }, backupId: 'b1', mode: 'production' }), /switched off/);
  assert.equal(transferSettings({ upgradeService: service }).productionRequests, false);
  const on = transferJob({ settings: transferSettings({ upgradeService: { ...service, productionRequests: true } }), backups: storage, project: 'sample', id: 'up-x-4',
    target: '19.0', source: { size: 5, sha256: 'a'.repeat(64) }, urls: { source: 's', result: 'r', report: 'p' }, backupId: 'b1', mode: 'production' });
  assert.equal(on.spec.template.spec.containers[0].env.find(e => e.name === 'UPGRADE_MODE').value, 'production');
  assert.match(runner, /stdin=subprocess\.DEVNULL/);
});

test('only allowed projects may send data to Odoo, only to an offered newer version, one at a time', async () => {
  await assert.rejects(upgradeTransfer({ kubernetes: async () => ({ status: 200, data: { items: [] } }), config: config({ allowedProjects: [] }),
    backups: {}, store: { presign: () => '' } }).start(pilot(), { version: '19.0' }), e => e.status === 403);
  await assert.rejects(harness().transfers.start(pilot({ odooUpgradeCodeAt: '' }), { version: '19.0' }), e => e.status === 409 && /Odoo subscription code/.test(e.message));
  assert.equal(harness({ extra: { allowedProjects: ['*'] } }).transfers.allowed('another'), true);
  assert.equal(harness().transfers.allowed('another'), false);
  await assert.rejects(harness().transfers.start(pilot(), { version: '17.0' }), e => e.status === 422);
  await assert.rejects(harness().transfers.start(pilot({ saasOrderId: 'o' }), { version: '19.0' }), /SaaS/);
  await assert.rejects(harness({ jobs: [{ metadata: { name: 'up-a', annotations: {} }, status: { active: 1 } }] }).transfers.start(pilot(), { version: '19.0' }), /already running/);
  await assert.rejects(harness({ backupList: [] }).transfers.start(pilot(), { version: '19.0' }), /backup first/);
  await assert.rejects(harness().transfers.start(pilot(), { version: '19.0', backupId: 'other' }), e => e.status === 422);
  await assert.rejects(harness().transfers.start(pilot(), { version: '19.0', mode: 'production' }), e => e.status === 403 && /switched off/.test(e.message));
  assert.equal((await harness({ extra: { productionRequests: true } }).transfers.start(pilot(), { version: '19.0', mode: 'production' })).mode, 'production');
});

test('start creates the Job with one-object signed URLs and the storage CA', async () => {
  const { transfers, calls } = harness();
  const result = await transfers.start(pilot(), { version: '19.0', by: 'owner' });
  assert.equal(result.backup, 'b1');
  const job = calls.find(c => c.method === 'POST' && c.path.endsWith('/jobs')).body;
  const env = Object.fromEntries(job.spec.template.spec.containers[0].env.filter(e => e.value).map(e => [e.name, e.value]));
  assert.equal(env.SOURCE_URL, 'https://s3/GET/portal-project-backups/sample/b1.zip?t=900');
  assert.ok(env.RESULT_URL.startsWith('https://s3/PUT/' + transferPrefix(storage, 'sample') + result.id + '/upgraded.tar.gz'));
  assert.equal(env.TARGET_VERSION, '19.0');
  const ca = calls.find(c => c.path.endsWith('/configmaps')).body;
  assert.equal(ca.data['ca.crt'], 'PEM');
  assert.deepEqual(ca.metadata.ownerReferences[0], { apiVersion: 'batch/v1', kind: 'Job', name: result.id, uid: 'u1' });
});

test('list reports finished transfers and removes stored results older than 7 days', async () => {
  const { transfers, removed } = harness({ jobs: [{ metadata: { name: 'up-a', creationTimestamp: '2026-12-01T10:00:00Z', annotations: { 'hmlab.io/target': '19.0', 'hmlab.io/backup': 'b1' } }, status: { succeeded: 1 } }] });
  const listed = await transfers.list(pilot());
  assert.equal(listed.allowed, true);
  assert.deepEqual(listed.transfers.map(t => [t.status, t.target, t.file]), [['succeeded', '19.0', 'upgraded.dump']]);
  assert.ok(!('requestId' in listed.transfers[0]), 'the secret request token is never listed');
  assert.equal(removed.length, 1);
});

test('presigned URLs follow AWS SigV4 query signing', () => {
  // Regression value. The signer was checked by hand on 2026-12-01 against AWS's "Using Query Parameters" example
  // (virtual-hosted /test.txt, 2013-05-24, 86400 s) and returned AWS's documented signature aeeed9bb...d404. The example's
  // key is not stored here because the repository guard blocks AWS-shaped keys.
  const url = presignS3({ endpoint: 'https://s3.example.test', bucket: 'examplebucket', accessKey: 'TESTKEYID',
    secretKey: 'test-secret-key' }, 'test.txt', 'GET', 86400, new Date('2013-05-24T00:00:00Z'));
  assert.equal(url, 'https://s3.example.test/examplebucket/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=TESTKEYID%2F20130524%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host&X-Amz-Signature=95446728a3aa868445d859580dbe96bc0597049045d762cd37b94a5e12a6a699');
  assert.throws(() => presignS3({ endpoint: 'http://x', bucket: 'b', accessKey: 'a', secretKey: 's' }, 'k'), /HTTPS/);
});

test('the chart limits the transfer namespace to DNS, backup storage and Odoo hosts on the approved ports', () => {
  const chart = readFileSync(new URL('../chart/templates/upgrade-transfer.yaml', import.meta.url), 'utf8');
  assert.match(chart, /pod-security\.kubernetes\.io\/enforce: restricted/);
  assert.match(chart, /name: default-deny/);
  assert.match(chart, /\{port: 32768, endPort: 60999, protocol: TCP\}/);
  assert.match(chart, /must be \/16 or narrower/);
  // Any public address only with publicEgress, and never private, CGNAT or link-local ranges.
  assert.match(chart, /\{\{- if \.publicEgress \}\}\n\s+- ipBlock: \{cidr: 0\.0\.0\.0\/0, except: \[10\.0\.0\.0\/8, 172\.16\.0\.0\/12, 192\.168\.0\.0\/16, 100\.64\.0\.0\/10, 169\.254\.0\.0\/16, 127\.0\.0\.0\/8\]\}/);
  assert.equal((chart.match(/0\.0\.0\.0\/0/g) || []).length, 1);
  // Projects' codes are write-only for the portal: no get, list or watch on Secrets.
  assert.match(chart, /resources: \["secrets"\]\n\s+verbs: \["create", "update", "delete"\]/);
  assert.equal((chart.match(/resources: \["secrets"\]/g) || []).length, 2, 'the Role and the code admission policy only');
  assert.match(chart, /e\.valueFrom\.secretKeyRef\.name == 'odoo-upgrade-contract-' \+ object\.metadata\.labels\['hmlab\.io\/project'\]/);
  assert.match(chart, /object\.metadata\.name == 'odoo-upgrade-contract-' \+ object\.metadata\.labels\['hmlab\.io\/project'\]/);
  const setup = readFileSync(new URL('../chart/templates/setup.yaml', import.meta.url), 'utf8');
  assert.match(setup, /upgrade-transfer\.mjs/);
});

test('result names the stored tar.gz, its checksum and the dump inside, only for a succeeded run kept 7 days', async () => {
  const id = 'up-' + Date.parse('2026-12-01T10:00:00Z').toString(36) + '-0000abcd';
  const done = { metadata: { name: id, annotations: { 'hmlab.io/target': '19.0' } }, status: { succeeded: 1 } };
  const report = { status: 'succeeded', size: 638599, sha256: 'd'.repeat(64), file: 'upgraded.zip' };
  const make = (jobs, json = report) => upgradeTransfer({ kubernetes: async () => ({ status: 200, data: { items: jobs } }),
    config: config(), backups: {}, store: { presign: () => '', json: async () => json, keys: async () => [], remove: async () => {} }, now: () => Date.parse('2026-12-01T12:00:00Z') });
  assert.deepEqual(await make([done]).result(pilot(), id), { id, key: 'portal-project-backups/odoo-upgrades/sample/' + id + '/upgraded.tar.gz',
    sha256: 'd'.repeat(64), size: 638599, member: 'upgraded.zip', target: '19.0' });
  await assert.rejects(make([done]).result(pilot(), 'up-../x'), /Choose a test upgrade/);
  await assert.rejects(make([{ ...done, status: { failed: 1 } }]).result(pilot(), id), /succeeded/);
  await assert.rejects(make([done], { ...report, file: 'upgraded.dump' }).result(pilot(), id), /Odoo ZIP/);
  await assert.rejects(make([done], { ...report, file: '../x.zip' }).result(pilot(), id), /Odoo ZIP/);
  const old = 'up-' + Date.parse('2026-11-20T10:00:00Z').toString(36) + '-0000abcd';
  await assert.rejects(make([{ ...done, metadata: { ...done.metadata, name: old } }]).result(pilot(), old), /7 days/);
});

test('each project stores its own Odoo subscription code write-only, and the portal never reads it back', async () => {
  assert.equal(contractSecretName('odoo18ee-test'), 'odoo-upgrade-contract-odoo18ee-test');
  assert.throws(() => contractSecretName('../x'), /Invalid project/);
  assert.deepEqual(contractStatus({ odooUpgradeCodeAt: '2026-12-02T08:00:00Z', odooUpgradeCodeBy: 'owner' }), { set: true, setAt: '2026-12-02T08:00:00Z', setBy: 'owner' });
  assert.deepEqual(contractStatus({}), { set: false, setAt: '', setBy: '' });
  const calls = [];
  let exists = false, running = false;
  const kubernetes = async (path, body, method = 'GET') => {
    calls.push({ path, body, method });
    if (method === 'PUT') return { status: exists ? 200 : 404 };
    if (method === 'POST') { exists = true; return { status: 201 }; }
    if (method === 'DELETE') return { status: exists ? 200 : 404 };
    return { status: 200, data: { items: running ? [{ metadata: { name: 'up-a' }, status: { active: 1 } }] : [] } };
  };
  const transfers = upgradeTransfer({ kubernetes, config: config(), backups: {}, store: { presign: () => '' } });
  await transfers.saveContract('sample', '  M2104ABCDEF  ');
  assert.deepEqual(calls.map(c => [c.method, c.path]), [['PUT', '/api/v1/namespaces/odoo-upgrade/secrets/odoo-upgrade-contract-sample'],
    ['POST', '/api/v1/namespaces/odoo-upgrade/secrets']]);
  const secret = calls[1].body;
  assert.deepEqual(secret.metadata.labels, { 'hmlab.io/odoo-upgrade-contract': 'true', 'hmlab.io/project': 'sample' });
  assert.equal(Buffer.from(secret.data.contract, 'base64').toString(), 'M2104ABCDEF');
  assert.equal(secret.type, 'Opaque');
  calls.length = 0;
  await transfers.saveContract('sample', 'M2104NEWCODE');
  assert.deepEqual(calls.map(c => c.method), ['PUT'], 'a replaced code is overwritten without reading the old one');
  // Every refusal names the problem, never the value.
  await assert.rejects(transfers.saveContract('sample', 'bad code<>'), e => e.status === 400 && !e.message.includes('bad code'));
  await assert.rejects(transfers.saveContract('sample', ''), e => e.status === 400);
  assert.ok(!calls.some(c => c.method === 'GET' && c.path.includes('/secrets')), 'the portal never reads a code');
  running = true;
  await assert.rejects(transfers.removeContract('sample'), /running/);
  await transfers.removeContract('sample', { force: true });
  running = false;
  await transfers.removeContract('sample');
  assert.equal(calls.filter(c => c.method === 'DELETE').length, 2);
  const listed = await upgradeTransfer({ kubernetes: async () => ({ status: 200, data: { items: [] } }), config: config(), backups: {},
    store: { presign: () => '', keys: async () => [] } }).list(pilot());
  assert.deepEqual(listed.contract, { set: true, setAt: '2026-12-02T08:00:00Z', setBy: 'owner' });
});

test('the portal route takes the code from the body only, audits without it, and project deletion removes it', () => {
  const github = readFileSync(new URL('../chart/app/github.mjs', import.meta.url), 'utf8');
  const route = github.slice(github.indexOf("path === '/api/project-upgrade-contract'"), github.indexOf("path === '/api/project-upgrade-import'"));
  assert.match(route, /projectAdministrator/);
  assert.match(route, /JSON\.parse\(raw\)\.code/);
  assert.doesNotMatch(route, /searchParams\.get\('code'\)/);
  assert.match(route, /odooUpgradeCodeAt: null/);
  assert.match(github, /await cleanup\(pilot\);\n.*\n\s+if \(transfers\) await transfers\.removeContract\(pilot\.project, \{ force: true \}\);/);
  const audit = readFileSync(new URL('../chart/app/project-audit.mjs', import.meta.url), 'utf8');
  assert.match(audit, /Set Odoo subscription code/);
});

test('versions Odoo does not support yet are refused before anything is sent, and Odoo\'s own refusal reads plainly', async () => {
  assert.deepEqual(transferSettings({ upgradeService: { ...service, unsupportedVersions: ['20.0', 20, 'x', '../1'] } }).unsupportedVersions, ['20.0', '20.0']);
  const { transfers, calls } = harness({ extra: { unsupportedVersions: ['19.0'] } });
  await assert.rejects(transfers.start(pilot(), { version: '19.0' }), e => e.status === 409 && /does not support upgrades to Odoo 19\.0 yet/.test(e.message));
  assert.ok(!calls.some(c => c.method === 'POST'), 'nothing is created or sent');
  assert.deepEqual((await transfers.list(pilot())).unsupported, ['19.0']);
  const raw = "Odoo's tool reported: 500 Internal Server Error: Invalid upgrade target version 20.0 for aim 'test' and hosting 'paas'";
  assert.match(friendlyError(raw), /^Odoo's upgrade service does not support upgrades to Odoo 20\.0 yet\. Try again when Odoo opens it\. \(Odoo: .*hosting 'paas'\)$/);
  assert.equal(friendlyError('other'), 'other');
});
