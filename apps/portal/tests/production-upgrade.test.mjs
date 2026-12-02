import test from 'node:test';
import assert from 'node:assert/strict';
import { productionUpgradePreview, upgradeCommit, upgradedRecordFields, upgradeCommitMessage } from '../chart/app/production-upgrade.mjs';
import { projectImports } from '../chart/app/project-imports.mjs';
import { buildPipeline } from '../chart/app/builds.mjs';

const rel = (version, edition = 'Enterprise') => ({ id: version.slice(0, 2) + '-' + edition.toLowerCase(), version, edition, image: 'registry.example/odoo@sha256:' + version.slice(0, 2).repeat(32) });
const provisioning = { odooImage: 'c', odooReleases: [rel('18.0'), rel('19.0'), rel('20.0')] };
const A = 'a'.repeat(40), B = 'b'.repeat(40);
const ready = (revision, extra = {}) => ({ metadata: { annotations: {} }, spec: { template: { metadata: { annotations: { 'hmlab.io/git-revision': revision } } } }, status: { availableReplicas: 1 }, ...extra });
const stage = { name: 'sample-stg-1', branch: 'upgrade-19-0', rehearsal: true, release: '19-enterprise', configured: true };
const data = (extra = {}) => ({ name: 'sample', branch: 'PRD', provisioned: 'true', odooRelease: '18-enterprise', odooVersion: '18.0', odooEdition: 'Enterprise', host: 'sample.example.com', odooUpgradeCodeAt: '2026-12-02T08:00:00Z', ...extra });
const facts = (extra = {}) => ({ provisioning, data: data(), stage, rehearsal: { deployment: ready(B), head: B }, production: { deployment: ready(A), head: A },
  load: { id: 'import-x', transfer: 'up-abc-12345678', target: '19.0', at: '2026-12-01T10:00:00Z' }, transfers: { enabled: true, allowed: true, productionRequests: false }, ...extra });

test('the preview names what moves, sends a test request, and keeps the final backup 90 days', () => {
  const preview = productionUpgradePreview(facts());
  assert.deepEqual(preview.current, { release: '18-enterprise', version: '18.0' });
  assert.deepEqual(preview.target, { release: '19-enterprise', version: '19.0' });
  assert.equal(preview.productionSha, A);
  assert.equal(preview.rehearsal.sha, B);
  assert.equal(preview.rehearsal.loadedFrom, 'up-abc-12345678');
  assert.equal(preview.mode, 'test');
  assert.equal(preview.backupDays, 90);
  assert.equal(productionUpgradePreview(facts({ transfers: { enabled: true, allowed: true, productionRequests: true } })).mode, 'production');
});

test('the preview refuses until every gate holds', () => {
  const refused = (extra, pattern) => assert.throws(() => productionUpgradePreview(facts(extra)), pattern);
  refused({ data: data({ saasOrderId: 'o1' }) }, /SaaS/);
  refused({ transfers: { enabled: false } }, /not enabled/);
  refused({ transfers: { enabled: true, allowed: false } }, /test projects/);
  refused({ data: data({ odooUpgradeCodeAt: '' }) }, /Odoo subscription code/);
  refused({ transfers: { enabled: true, allowed: true, unsupported: ['19.0'] } }, /does not support upgrades to Odoo 19\.0 yet/);
  refused({ data: data({ productionChange: JSON.stringify({ id: 'c', from: 'PRD', to: 'x', phase: 'building' }) }) }, /branch change is running/);
  refused({ stage: undefined }, /rehearsal Staging/);
  refused({ stage: { ...stage, configured: false } }, /rehearsal Staging/);
  refused({ data: data({ odooRelease: '19-enterprise', odooVersion: '19.0' }) }, /newer Odoo version/);
  refused({ load: null }, /Load a database upgraded by Odoo/);
  refused({ load: { transfer: 'up-x', target: '20.0' } }, /Load a database upgraded by Odoo/);
  refused({ rehearsal: { deployment: ready(B, { status: {} }), head: B } }, /rehearsal Staging upgrade-19-0 is Ready/);
  refused({ rehearsal: { deployment: ready(B), head: 'c'.repeat(40) } }, /not built yet/);
  refused({ template: false }, /no longer kept/);
  refused({ production: { deployment: ready(A, { metadata: { annotations: { 'hmlab.io/build-lock': 'x' } } }), head: A } }, /Production is Ready/);
  refused({ production: { deployment: ready(A), head: 'c'.repeat(40) } }, /does not run yet/);
  refused({ busy: 'a build of this project' }, /Wait for a build/);
});

test('after the upgrade the record runs the new release and branches on it follow Production again', () => {
  const fields = upgradedRecordFields(data({ branchReleases: JSON.stringify({ 'dev-upgrade': '19-enterprise', other: '20-enterprise' }) }),
    { release: '19-enterprise', target: '19.0', fromVersion: '18.0', by: 'owner', transfer: 'up-1', sha: B, mode: 'test' }, '2026-12-02T00:00:00Z');
  assert.equal(fields.odooRelease, '19-enterprise');
  assert.equal(fields.odooVersion, '19.0');
  assert.deepEqual(JSON.parse(fields.branchReleases), { other: '20-enterprise' });
  assert.deepEqual(JSON.parse(fields.lastProductionUpgrade), { from: '18.0', to: '19.0', at: '2026-12-02T00:00:00Z', by: 'owner', transfer: 'up-1', revision: B, mode: 'test' });
  assert.match(upgradeCommitMessage({ branch: 'PRD', stage: 'upgrade-19-0', sha: B, from: '18.0', to: '19.0', by: 'owner' }), /^Upgrade Production to Odoo 19.0 via OdooTec\n\nProduction \(PRD\) moved from Odoo 18.0 to 19.0 with the code tested on upgrade-19-0 \(bbbbbbb\)/);
});

test('the upgrade commit puts the tested tree on the Production branch and never overwrites newer commits', async () => {
  const calls = [];
  const github = (head, headTree = 't-old') => async (path, token, method, body) => {
    calls.push({ path, method, body });
    if (path.endsWith('/git/commits/' + B)) return { tree: { sha: 't-new' } };
    if (path.includes('/branches/')) return { commit: { sha: head } };
    if (path.endsWith('/git/commits/' + head)) return { tree: { sha: headTree } };
    if (method === 'POST') return { sha: 'd'.repeat(40) };
    if (method === 'PATCH') return {};
    throw Error('Unexpected ' + path);
  };
  const args = { installationToken: async () => 't', fullName: 'o/r', branch: 'PRD', from: A, to: B, message: 'm' };
  assert.equal(await upgradeCommit({ ...args, apiRequest: github(A) }), 'd'.repeat(40));
  const created = calls.find(c => c.method === 'POST');
  assert.deepEqual(created.body, { tree: 't-new', parents: [A, B], message: 'm' });
  assert.deepEqual(calls.find(c => c.method === 'PATCH').body, { sha: 'd'.repeat(40), force: false });
  // Already done (a retried step): the head has the tested tree.
  assert.equal(await upgradeCommit({ ...args, apiRequest: github('e'.repeat(40), 't-new') }), 'e'.repeat(40));
  await assert.rejects(upgradeCommit({ ...args, apiRequest: github('e'.repeat(40)) }), /received commits during the upgrade/);
});

// One Production upgrade record driven through the import reconciler with an in-memory cluster.
function cluster(phase, extra = {}) {
  const oldTemplate = { metadata: { annotations: { 'hmlab.io/git-revision': A } }, spec: { volumes: [{ name: 'module', configMap: { name: 'shared-18' } }], containers: [
    { name: 'odoo', image: 'odoo:18', env: [{ name: 'HOST', value: 'sample-db-rw' }], volumeMounts: [], args: ['--addons-path=/mnt/extra-addons'] }] } };
  const newTemplate = { metadata: { annotations: { 'hmlab.io/git-revision': B } }, spec: { volumes: [{ name: 'module', configMap: { name: 'shared-19' } }], containers: [
    { name: 'odoo', image: 'odoo:19', env: [{ name: 'HOST', value: 'sample-db-rw' }], volumeMounts: [], args: ['--addons-path=/mnt/extra-addons'] }] } };
  const s = { id: 'import-sample-up', project: 'sample', branch: 'PRD', environment: 'sample', staging: false, version: '18.0', revision: A, phase,
    prefix: 'backups-imports/sample/import-sample-up', sourceKey: 'backups-imports/sample/import-sample-up/source.zip', previous: { replicas: 1, template: oldTemplate },
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    productionUpgrade: { target: '19.0', release: '19-enterprise', sha: B, stage: 'upgrade-19-0', template: newTemplate, mode: 'test', by: 'owner', fullName: 'o/r', fromVersion: '18.0' }, ...extra };
  const writes = [], jobs = { ...(extra.jobs || {}) }, sent = [];
  let live = { replicas: 1, template: oldTemplate, lock: null }, route = 'sample-odoo';
  const record = () => ({ metadata: { name: s.id, resourceVersion: '1', labels: { 'hmlab.io/import-record': 'true', 'hmlab.io/project': 'sample' } }, data: { state: JSON.stringify(s) } });
  const k = async (path, body, method) => {
    if (method && method !== 'GET') {
      writes.push({ path, body, method });
      if (path.includes('/configmaps/' + s.id)) Object.assign(s, JSON.parse(body.data.state));
      if (path.includes('/deployments/') && method === 'PATCH') {
        if (body.spec?.replicas !== undefined) live.replicas = body.spec.replicas;
        if (body.spec?.template) live.template = body.spec.template;
        live.lock = body.metadata.annotations['hmlab.io/build-lock'];
      }
      if (path.includes('/httproutes/')) route = body.spec.rules[0].backendRefs[0].name;
      return { status: method === 'POST' ? 201 : 200, data: body };
    }
    if (path.includes('/configmaps?')) return { status: 200, data: { items: [record(), ...(extra.others || [])] } };
    if (path.includes('/configmaps/')) return { status: 200, data: record() };
    if (path.includes('/deployments/')) return { status: 200, data: { metadata: { resourceVersion: '1', generation: 1, annotations: { ...(live.lock && { 'hmlab.io/build-lock': live.lock }) } },
      spec: { replicas: live.replicas, template: live.template }, status: { observedGeneration: 1, availableReplicas: live.replicas, updatedReplicas: live.replicas } } };
    if (path.includes('/clusters/')) return { status: 200, data: { spec: { imageName: 'postgres:16' } } };
    if (path.includes('/pods?')) return { status: 200, data: { items: [] } };
    if (path.includes('/jobs/')) { const name = path.split('/jobs/')[1]; return { status: 200, data: { status: jobs[name] === 'failed' ? { conditions: [{ type: 'Failed', status: 'True' }] } : jobs[name] === 'passed' ? { succeeded: 1 } : { active: 1 } } }; }
    if (path.includes('/networkpolicies')) return { status: 200, data: {} };
    if (path.includes('/httproutes/')) return { status: 200, data: { metadata: { name: 'sample-odoo', labels: { 'hmlab.io/proxy-mode': 'nginx' } },
      spec: { rules: [{ backendRefs: [{ name: route, port: 80 }] }] } } };
    throw Error('Unexpected request ' + path);
  };
  const transfers = { list: async () => ({ transfers: extra.listed || [] }), start: async (p, options) => { sent.push(options); return { id: 'up-new-12345678' }; },
    result: async () => ({ id: 'up-new-12345678', key: 'backups/odoo-upgrades/sample/up-new-12345678/upgraded.tar.gz', sha256: 'c'.repeat(64), size: 99, member: 'upgraded.zip', target: extra.resultTarget || '19.0' }) };
  const finished = [];
  const api = projectImports({ kubernetes: k, config: { provisioning: { namespace: 'projects', backups: { enabled: true, prefix: 'backups', existingSecret: 'b' } } },
    store: { json: async key => key.endsWith('-final.json') ? { key: 'backups/sample/import-sample-up-final.zip', sha256: 'f'.repeat(64) } : { sha256: 'e'.repeat(64) } },
    resolve: async () => ({ project: 'sample', record: { data: { provisioned: 'true', branch: 'PRD', odooEdition: 'Enterprise' } } }), hasBuild: async () => false,
    backups: { list: async () => ({ running: false }), template: async (p, type, comment, by) => ({ metadata: { labels: { type, comment, by } }, spec: {} }) },
    transfers, finishUpgrade: async state => { finished.push(state); if (extra.finishError) throw extra.finishError; return 'd'.repeat(40); } });
  return { api, s, writes, jobs, sent, finished, live: () => live, route: () => route };
}

test('the upgrade stops Production, takes the final backup and sends that backup as a test request', async () => {
  const f = cluster('upgrade_quiescing');
  await f.api.reconcile();
  assert.equal(f.s.phase, 'upgrade_backup');
  assert.equal(f.live().replicas, 0);
  assert.equal(f.route(), 'build-maintenance');
  assert.equal(f.s.safetyBackupId, 'import-sample-up-final');
  await f.api.reconcile();
  const backup = f.writes.find(w => w.body?.kind === 'Job');
  assert.equal(backup.body.metadata.name, 'import-sample-up-final');
  assert.deepEqual(backup.body.metadata.labels, { type: 'upgrade', comment: 'Before upgrade to Odoo 19.0', by: 'owner' });
  assert.equal(f.s.phase, 'upgrade_backup');
  f.jobs['import-sample-up-final'] = 'passed';
  await f.api.reconcile();
  assert.equal(f.s.phase, 'upgrade_sending');
  assert.equal(f.s.rollbackKey, 'backups/sample/import-sample-up-final.zip');
  await f.api.reconcile();
  assert.deepEqual(f.sent, [{ version: '19.0', backupId: 'import-sample-up-final', by: 'owner', mode: 'test' }]);
  assert.equal(f.s.phase, 'upgrade_waiting');
  assert.equal(f.s.productionUpgrade.transfer, 'up-new-12345678');
});

test('a request already made from the final backup is reused, not sent twice', async () => {
  const f = cluster('upgrade_sending', { safetyBackupId: 'import-sample-up-final', listed: [{ id: 'up-old-12345678', backup: 'import-sample-up-final', status: 'running' }] });
  await f.api.reconcile();
  assert.deepEqual(f.sent, []);
  assert.equal(f.s.productionUpgrade.transfer, 'up-old-12345678');
});

test('an Odoo failure, a backup failure or a failed check restarts Production unchanged', async () => {
  for (const [phase, extra] of [['upgrade_waiting', { safetyBackupId: 'x', listed: [{ id: 'up-new-12345678', status: 'failed', error: 'Odoo said no' }] }],
    ['upgrade_backup', { safetyBackupId: 'import-sample-up-final', jobs: { 'import-sample-up-final': 'failed' } }],
    ['validating', { jobs: { 'import-sample-up-validate': 'failed' } }],
    ['upgrade_waiting', { listed: [{ id: 'up-new-12345678', status: 'succeeded' }], resultTarget: '20.0' }]]) {
    const f = cluster(phase, { ...extra, productionUpgrade: undefined });
    f.s.productionUpgrade = { target: '19.0', release: '19-enterprise', sha: B, stage: 'upgrade-19-0', template: { metadata: { annotations: {} }, spec: { containers: [] } }, mode: 'test', transfer: 'up-new-12345678', by: 'owner' };
    await f.api.reconcile();
    assert.equal(f.s.phase, 'recovering', phase);
    assert.equal(f.s.noDatabaseChange, true);
    assert.equal(f.live().replicas, 1);
    assert.equal(f.live().template.metadata.annotations['hmlab.io/git-revision'], A, 'old code stays');
    assert.ok(!f.writes.some(w => /-(apply|rollback)$/.test(w.body?.metadata?.name || '')), phase + ' never touches the database');
  }
});

test('the upgraded database is checked on the new version and code, then applied without a second confirmation', async () => {
  const f = cluster('upgrade_waiting', { safetyBackupId: 'import-sample-up-final', listed: [{ id: 'up-new-12345678', status: 'succeeded' }] });
  f.s.productionUpgrade.transfer = 'up-new-12345678';
  await f.api.reconcile();
  assert.equal(f.s.phase, 'validating');
  const validate = f.writes.find(w => w.body?.metadata?.name === 'import-sample-up-validate').body.spec.template.spec;
  const check = validate.initContainers.find(c => c.name === 'validate');
  assert.equal(check.image, 'odoo:19');
  assert.equal(check.env.find(e => e.name === 'ODOO_VERSION').value, '19.0');
  assert.equal(check.env.find(e => e.name === 'IMPORT_REVISION').value, B);
  assert.equal(check.env.find(e => e.name === 'IMPORT_SOURCE_MEMBER').value, 'upgraded.zip');
  assert.ok(validate.volumes.some(v => v.configMap?.name === 'shared-19'));
  f.jobs['import-sample-up-validate'] = 'passed';
  await f.api.reconcile();
  assert.equal(f.s.phase, 'applying');
  f.jobs['import-sample-up-apply'] = 'passed';
  await f.api.reconcile();
  const apply = f.writes.find(w => w.body?.metadata?.name === 'import-sample-up-apply').body.spec.template.spec;
  assert.equal(apply.containers[0].image, 'odoo:19');
  assert.equal(f.s.phase, 'starting');
  assert.equal(f.live().template.metadata.annotations['hmlab.io/git-revision'], B);
});

test('an upgrade waiting for Odoo does not hold back other imports', async () => {
  const other = { id: 'import-other-1', project: 'other', branch: 'PRD', environment: 'other', phase: 'uploading', createdAt: new Date(0).toISOString() };
  const f = cluster('upgrade_waiting', { listed: [{ id: 'up-new-12345678', status: 'running' }],
    others: [{ metadata: { name: other.id, resourceVersion: '1' }, data: { state: JSON.stringify(other) } }] });
  f.s.productionUpgrade.transfer = 'up-new-12345678';
  await f.api.reconcile();
  assert.equal(f.s.phase, 'upgrade_waiting');
  // The uploading record was the one picked (it expired and failed); the waiting upgrade was polled as well.
  assert.ok(f.writes.some(w => w.path.endsWith('/configmaps/' + other.id)));
});

test('a readiness failure restores the final backup with the previous code', async () => {
  const f = cluster('rolling_back', { safetyBackupId: 'import-sample-up-final', rollbackKey: 'k', rollbackSha: 'f'.repeat(64), jobs: { 'import-sample-up-rollback': 'passed' } });
  await f.api.reconcile();
  const rollback = f.writes.find(w => w.body?.metadata?.name === 'import-sample-up-rollback').body.spec.template.spec;
  assert.equal(rollback.containers[0].image, 'odoo:18');
  assert.equal(f.live().template.metadata.annotations['hmlab.io/git-revision'], A);
  assert.equal(f.s.phase, 'recovering');
});

test('the upgrade completes by recording the version and committing; a GitHub refusal is reported, a record failure retried', async () => {
  let f = cluster('committing');
  await f.api.reconcile();
  assert.equal(f.finished.length, 1);
  assert.equal(f.s.phase, 'completed');
  assert.match(f.s.message, /upgraded to Odoo 19.0. Upgrade commit ddddddd added to PRD/);
  f = cluster('committing', { finishError: Object.assign(Error('GitHub denied the commit.'), { status: 403 }) });
  await f.api.reconcile();
  assert.equal(f.s.phase, 'completed');
  assert.match(f.s.productionUpgrade.gitWarning, /Merge upgrade-19-0 into PRD/);
  f = cluster('committing', { finishError: Error('Could not record the new Odoo version yet') });
  await f.api.reconcile();
  assert.equal(f.s.phase, 'committing');
});

test('upgradeProduction only accepts Production and the prepared template of the tested commit', async () => {
  const f = cluster('completed');
  await assert.rejects(f.api.upgradeProduction('sample', 'PRD', { target: '19.0', release: '19-enterprise', sha: A, template: f.s.productionUpgrade.template }), /could not be prepared/);
});

test('upgradeTemplate gives Production the rehearsal build\'s image, code and platform module, keeping Production\'s own settings', async () => {
  const build = 'build-' + '1'.repeat(32);
  const state = { id: build, phase: 'succeeded', environment: 'sample-stg-1', project: 'sample', sha: B, version: '19.0', image: 'odoo:19', baseImage: 'odoo:19',
    addonsPath: '/mnt/extra-addons,/opt/enterprise', parts: [{ part: 'part-000', name: build + '-src-0' }], previousModules: ['hmlab_build_probe'], commitMessage: 'm' };
  const staging = { metadata: {}, spec: { template: { metadata: { annotations: { 'hmlab.io/git-revision': B, 'hmlab.io/build-id': build } }, spec: {
    imagePullSecrets: [{ name: 'enterprise-pull' }], volumes: [{ name: 'module', configMap: { name: 'shared-19' } }],
    containers: [{ name: 'odoo', image: 'odoo:19', volumeMounts: [{ name: 'module', mountPath: '/mnt/extra-addons/hmlab_shared_state', readOnly: true }], args: [] }] } } } };
  const production = { metadata: {}, spec: { replicas: 1, template: { metadata: { annotations: { 'hmlab.io/git-revision': A } }, spec: {
    imagePullSecrets: [], volumes: [{ name: 'module', configMap: { name: 'shared-18' } }, { name: 'filestore', persistentVolumeClaim: { claimName: 'sample-filestore' } }],
    containers: [{ name: 'odoo', image: 'odoo:18', env: [{ name: 'HOST', value: 'sample-db-rw' }],
      volumeMounts: [{ name: 'module', mountPath: '/mnt/extra-addons/hmlab_shared_state', readOnly: true }], args: ['--addons-path=/mnt/extra-addons,/mnt/project-addons', '--db-filter=^odoo$'] }] } } } };
  const missing = new Set();
  const k = async path => {
    if (path.endsWith('/deployments/sample-stg-1-odoo')) return { status: 200, data: staging };
    if (path.endsWith('/deployments/sample-odoo')) return { status: 200, data: production };
    if (path.endsWith('/configmaps/' + build)) return { status: 200, data: { metadata: { labels: { 'hmlab.io/build-record': 'true' } }, data: { state: JSON.stringify(state) } } };
    if (path.includes('/configmaps/' + build + '-')) return missing.has(path.split('/').pop()) ? { status: 404 } : { status: 200, data: {} };
    throw Error('Unexpected ' + path);
  };
  const pipeline = buildPipeline({ kubernetes: k, config: { provisioning: { namespace: 'projects' } }, resolveEnvironment: async () => null });
  const prepared = await pipeline.upgradeTemplate('sample-stg-1', 'sample');
  assert.equal(prepared.sha, B);
  const template = prepared.template, app = template.spec.containers.find(c => c.name === 'odoo');
  assert.equal(template.metadata.annotations['hmlab.io/git-revision'], B);
  assert.equal(template.metadata.annotations['hmlab.io/build-id'], build);
  assert.equal(app.image, 'odoo:19');
  assert.deepEqual(app.env, [{ name: 'HOST', value: 'sample-db-rw' }]);
  assert.ok(app.args.includes('--db-filter=^odoo$'));
  assert.ok(app.args.includes('--addons-path=/mnt/extra-addons,/opt/enterprise,/mnt/project-addons'));
  assert.deepEqual(template.spec.imagePullSecrets, [{ name: 'enterprise-pull' }]);
  assert.deepEqual(template.spec.volumes.filter(v => v.name === 'module'), [{ name: 'module', configMap: { name: 'shared-19' } }]);
  assert.ok(template.spec.volumes.some(v => v.name === 'filestore'));
  assert.ok(template.spec.volumes.some(v => v.projected?.sources?.[0]?.configMap?.name === build + '-src-0'));
  missing.add(build + '-src-0');
  assert.equal(await pipeline.upgradeTemplate('sample-stg-1', 'sample'), null);
});
