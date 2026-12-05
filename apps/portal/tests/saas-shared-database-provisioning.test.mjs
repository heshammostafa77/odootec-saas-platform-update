// New SaaS clients on a shared PostgreSQL server (docs/SAAS-SHARED-DATABASE.md, PR 3): login and database names,
// the per-client access rule, and the jobs (backups, Shell) that must use the client's database, not <env>-db / odoo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { databaseTarget, saasSharedServer, sharedAccessPolicyName, sharedAccessPolicySpec, sharedDatabaseRole }
  from '../chart/app/shared-database.mjs';
import { projectBackups } from '../chart/app/project-backups.mjs';
import { shellCommand } from '../chart/app/project-shell.mjs';
import { databaseImportPolicySpec } from '../chart/app/database-policy.mjs';

test('SaaS servers are recognised by name; demos keep their demo_ logins', () => {
  for (const name of ['saas-db-1', 'saas-db-12', 'saas-staging-db-1']) assert.equal(saasSharedServer(name), true);
  for (const name of ['saas-db-0', 'saas-db', 'demos-shared-db', 'saas-x-db-1', undefined]) assert.equal(saasSharedServer(name), false);
  assert.equal(sharedDatabaseRole('saas-abc123', 'saas-db-1'), 'saas_abc123');
  assert.equal(sharedDatabaseRole('kfc', 'demos-shared-db'), 'demo_kfc');
  assert.throws(() => sharedDatabaseRole('kfc', 'saas-db-1'), /SaaS environment name/);
});

test('a SaaS Production on a shared server connects with its own login and database', () => {
  const target = databaseTarget('saas-abc123', { sharedDatabase: 'saas-db-1' });
  assert.deepEqual(target, { shared: true, cluster: 'saas-db-1', host: 'saas-db-1-rw', name: 'saas_abc123', user: 'saas_abc123',
    secret: 'saas-abc123-shared-db', resource: 'saas-abc123-db' });
  // Staging of the same client keeps an own cluster (the shared staging server comes in a later step).
  assert.equal(databaseTarget('saas-abc123-stg', { sharedDatabase: 'saas-db-1' }, 'saas-abc123').shared, false);
  assert.equal(databaseTarget('saas-abc123', {}).host, 'saas-abc123-db-rw');
});

test('the access rule admits only the client\'s own pods and jobs to the server', () => {
  assert.equal(sharedAccessPolicyName('saas-abc123'), 'saas-abc123-shared-db-access');
  const spec = sharedAccessPolicySpec('saas-abc123', 'saas-db-1');
  assert.deepEqual(spec.podSelector, { matchLabels: { 'cnpg.io/cluster': 'saas-db-1' } });
  assert.deepEqual(spec.ingress[0].from, [{ podSelector: { matchLabels: { 'hmlab.io/project': 'saas-abc123' } } },
    { podSelector: { matchLabels: { 'hmlab.io/job-database': 'saas-abc123' } } }]);
  assert.deepEqual(spec.ingress[0].ports, [{ port: 5432, protocol: 'TCP' }]);
});

test('a Staging copy of a shared Production may reach the shared server, not the client\'s own cluster name', () => {
  const own = databaseImportPolicySpec('saas-abc123-stg', 'saas-abc123');
  const shared = databaseImportPolicySpec('saas-abc123-stg', 'saas-abc123', 'saas-db-1');
  assert.match(JSON.stringify(own), /saas-abc123-db/);
  assert.match(JSON.stringify(shared), /"saas-db-1"/);
  assert.doesNotMatch(JSON.stringify(shared), /saas-abc123-db/);
});

const config = { provisioning: { namespace: 'test', postgresImage: 'postgres', backups: { enabled: true, endpoint: 'https://s3.example.com',
  bucket: 'backups', prefix: 'portal', existingSecret: 'backup-key', schedule: '0 1 * * *' } } };
function backups(data) {
  const writes = [], reads = [];
  const pilot = { project: 'saas-abc123', workloadDeployment: 'saas-abc123-odoo',
    record: { data: { name: 'saas-abc123', branch: 'PRD', provisioned: 'true', odooVersion: '20.0', ...data } } };
  const k = async (path, body, method) => {
    if (body) { writes.push({ path, body, method }); return { status: method === 'PATCH' ? 200 : 201, data: body }; }
    reads.push(path);
    if (path.includes('/deployments/')) return { status: 200, data: { spec: { template: { metadata: { annotations: { 'hmlab.io/git-revision': 'a'.repeat(40) } } } } } };
    if (path.includes('/clusters/')) return { status: 200, data: { status: { image: 'postgres18' } } };
    return { status: 200, data: { items: [] } };
  };
  const entries = [];
  const store = { list: async () => entries, json: async () => null, get: async () => null };
  return { writes, reads, entries, pilot, service: projectBackups({ kubernetes: k, config, projects: async () => [pilot], hasBuild: async () => false, store }) };
}

test('backups of a shared client dump its own database with its own login', async () => {
  const f = backups({ sharedDatabase: 'saas-db-1' });
  await f.service.create('saas-abc123', 'PRD', 'Before changes');
  const [policy, job] = f.writes;
  assert.ok(f.reads.some(path => path.endsWith('/clusters/saas-db-1')));
  assert.deepEqual(policy.body.spec.egress[0].to, [{ podSelector: { matchLabels: { 'cnpg.io/cluster': 'saas-db-1' } } }]);
  const env = job.body.spec.template.spec.containers[0].env;
  const value = name => env.find(e => e.name === name);
  assert.equal(value('PGHOST').value, 'saas-db-1-rw');
  assert.equal(value('PGUSER').value, 'saas_abc123');
  assert.equal(value('PGDATABASE').value, 'saas_abc123');
  assert.equal(value('PGPASSWORD').valueFrom.secretKeyRef.name, 'saas-abc123-shared-db');
});

test('a shared client restores backups named after its database and older odoo backups alike', async () => {
  const f = backups({ sharedDatabase: 'saas-db-1' });
  const entry = (id, database) => ({ id, project: 'saas-abc123', branch: 'PRD', database, version: '20.0', format: 'odoo-sql-zip',
    revision: 'a'.repeat(40), sha256: 'b'.repeat(64), key: 'portal/saas-abc123/' + id + '.zip', size: 1024, type: 'manual', createdAt: '2026-12-05T10:00:00Z' });
  f.entries.push(entry('backup-shared', 'saas_abc123'), entry('backup-own', 'odoo'), entry('backup-other', 'saas_other'));
  const rows = (await f.service.subscriptionList(f.pilot, null)).backups;
  assert.deepEqual(Object.fromEntries(rows.map(r => [r.id, r.restorable === true])), { 'backup-shared': true, 'backup-own': true, 'backup-other': false });
});

test('the Shell opens the database Odoo uses (HMLAB_DATABASE on a shared server)', () => {
  const script = shellCommand({ project: 'saas-abc123', branch: 'PRD', production: true, version: '20.0', addons: '/mnt/project-addons' })[2];
  assert.match(script, /odoo shell -d "\$\{HMLAB_DATABASE:-odoo\}"/);
  assert.match(script, /psql -h "\$HOST" -U "\$\{USER:-odoo\}" -d "\$\{HMLAB_DATABASE:-odoo\}"/);
});

// Staging copies on a shared SaaS Staging server (PR 3b).
import { environmentTarget, saasStagingServer } from '../chart/app/shared-database.mjs';
import { stagingImportEgressSpec, stagingImportJob, stagingImportScript, stagingImportSourceSpec, stagingImportState }
  from '../chart/app/saas-shared-database.mjs';

const stg = 'saas-d6ba33f23980410e9dfd55724-stg-0123456789ab';

test('a Staging copy on a Staging server gets its own login there; Development never uses Production\'s server', () => {
  assert.equal(saasStagingServer('saas-staging-db-1'), true);
  assert.equal(saasStagingServer('saas-db-1'), false);
  const staging = environmentTarget({ project: stg, parentStateName: 'p', record: { data: { sharedDatabase: 'saas-staging-db-1' } } });
  assert.deepEqual(staging, { shared: true, cluster: 'saas-staging-db-1', host: 'saas-staging-db-1-rw', name: stg.replaceAll('-', '_'),
    user: stg.replaceAll('-', '_'), secret: stg + '-shared-db', resource: stg + '-db' });
  // Builds pass the Production name as `project`: a Staging server still counts, Production's server does not.
  assert.equal(databaseTarget(stg, { sharedDatabase: 'saas-staging-db-1' }, 'saas-d6ba33f23980410e9dfd55724').cluster, 'saas-staging-db-1');
  assert.equal(databaseTarget('dev-x', { sharedDatabase: 'saas-db-1' }, 'saas-d6ba33f23980410e9dfd55724').shared, false);
  // A Staging pilot without a Staging server (own cluster), or a Development pilot carrying Production's data.
  assert.equal(environmentTarget({ project: stg, parentStateName: 'p', record: { data: { sharedDatabase: '' } } }).cluster, stg + '-db');
  assert.equal(environmentTarget({ project: 'dev-x', parentStateName: 'p', record: { data: { sharedDatabase: 'saas-db-1' } } }).cluster, 'dev-x-db');
  assert.throws(() => sharedDatabaseRole('saas-' + 'a'.repeat(60), 'saas-staging-db-1'), /SaaS environment name/);
});

test('the import Job copies Production with Production\'s login into the Staging login\'s database', () => {
  const source = { host: 'saas-db-1-rw', user: 'saas_abc', name: 'saas_abc', secret: 'saas-abc-shared-db', cluster: 'saas-db-1' };
  const target = databaseTarget(stg, { sharedDatabase: 'saas-staging-db-1' });
  const job = stagingImportJob(stg, source, target, 'postgres:18', 'CLEAR');
  const pod = job.spec.template;
  assert.deepEqual(pod.metadata.labels, { 'hmlab.io/job-database': stg, 'hmlab.io/staging-import': stg });
  assert.equal(pod.metadata.labels['hmlab.io/project'], undefined);
  const env = Object.fromEntries(pod.spec.containers[0].env.map(e => [e.name, e.value ?? e.valueFrom.secretKeyRef.name]));
  assert.deepEqual([env.SOURCE_HOST, env.SOURCE_USER, env.SOURCE_DATABASE, env.SOURCE_PASSWORD], ['saas-db-1-rw', 'saas_abc', 'saas_abc', 'saas-abc-shared-db']);
  assert.deepEqual([env.TARGET_HOST, env.TARGET_USER, env.TARGET_DATABASE, env.TARGET_PASSWORD],
    ['saas-staging-db-1-rw', target.user, target.name, stg + '-shared-db']);
  assert.equal(env.CLEAR_SQL, 'CLEAR');
  assert.match(env.POST_SQL, /TRUNCATE hmlab_http_session/);
  assert.match(env.POST_SQL, /hmlab\.connect_initialized/);
  assert.doesNotMatch(env.POST_SQL + stagingImportScript, /\$\$|\$\(/);
  assert.equal(pod.spec.automountServiceAccountToken, false);
  assert.ok((stg + '-db-import').length <= 63);
});

test('only the import Job reaches Production\'s server, and it reaches nothing but the two servers and DNS', () => {
  assert.deepEqual(stagingImportSourceSpec(stg, 'saas-db-1'), { podSelector: { matchLabels: { 'cnpg.io/cluster': 'saas-db-1' } },
    policyTypes: ['Ingress'], ingress: [{ from: [{ podSelector: { matchLabels: { 'hmlab.io/staging-import': stg } } }], ports: [{ port: 5432, protocol: 'TCP' }] }] });
  const egress = stagingImportEgressSpec(stg, 'saas-db-1', 'saas-staging-db-1');
  assert.deepEqual(egress.podSelector, { matchLabels: { 'hmlab.io/staging-import': stg } });
  assert.deepEqual(egress.egress[0].to.map(t => t.podSelector.matchLabels['cnpg.io/cluster']), ['saas-db-1', 'saas-staging-db-1']);
  assert.deepEqual(egress.egress[1].ports.map(p => p.port), [53, 53]);
});

test('builds read the import Job: none, running, passed or failed', async () => {
  const states = { 404: null, run: { status: {} }, ok: { status: { succeeded: 1 } },
    bad: { status: { conditions: [{ type: 'Failed', status: 'True' }] } } };
  const k = data => async () => data ? { status: 200, data } : { status: 404, data: {} };
  assert.equal(await stagingImportState(k(states[404]), 'ns', stg), 'none');
  assert.equal(await stagingImportState(k(states.run), 'ns', stg), 'running');
  assert.equal(await stagingImportState(k(states.ok), 'ns', stg), 'passed');
  assert.equal(await stagingImportState(k(states.bad), 'ns', stg), 'failed');
});

test('restores skip pg_stat_statements, which only a superuser may create and the Staging server does not load', async () => {
  const { moveScript } = await import('../chart/app/shared-database-move.mjs');
  const builds = (await import('node:fs')).readFileSync(new URL('../chart/app/builds.mjs', import.meta.url), 'utf8');
  for (const script of [stagingImportScript, moveScript, builds])
    assert.match(script, /-e '\/ COMMENT - EXTENSION \/d' -e '\/ EXTENSION - pg_stat_statements\/d'/);
  // pg_restore --list writes the extension as "<id>; 3079 <oid> EXTENSION - pg_stat_statements"; other extensions stay.
  const { execFileSync } = await import('node:child_process');
  const list = '213; 3079 16385 EXTENSION - pg_stat_statements \n214; 0 0 COMMENT - EXTENSION pg_stat_statements \n215; 3079 16400 EXTENSION - unaccent \n';
  const kept = execFileSync('sh', ['-c', "sed -e '/ SCHEMA - public /d' -e '/ COMMENT - EXTENSION /d' -e '/ EXTENSION - pg_stat_statements/d'"], { input: list }).toString();
  assert.equal(kept, '215; 3079 16400 EXTENSION - unaccent \n');
});

test('rollback snapshots of a client on a shared server go to the backup bucket, not a volume of its own (PR 4)', async () => {
  const { objectStoreSnapshots } = await import('../chart/app/shared-database.mjs');
  const backups = { enabled: true, endpoint: 'https://s3.example.com', bucket: 'backups', existingSecret: 'backup-key' };
  const shared = databaseTarget('saas-abc123', { sharedDatabase: 'saas-db-1' });
  const staging = databaseTarget('saas-abc123-stg-1', { sharedDatabase: 'saas-staging-db-1' }, 'saas-abc123');
  assert.equal(objectStoreSnapshots({ backups }, shared), true);
  assert.equal(objectStoreSnapshots({ backups }, staging), true);
  // Own clusters and demos on the shared demo database keep the volume; so does a platform without bucket storage.
  assert.equal(objectStoreSnapshots({ backups }, databaseTarget('saas-abc123', {})), false);
  assert.equal(objectStoreSnapshots({ backups }, databaseTarget('kfc', { sharedDatabase: 'demos-shared-db' })), false);
  assert.equal(objectStoreSnapshots({ backups: { ...backups, enabled: false } }, shared), false);
  assert.equal(objectStoreSnapshots({ backups: { enabled: true } }, shared), false);
  // The platform-wide setting still moves every environment.
  assert.equal(objectStoreSnapshots({ buildBackups: { target: 'objectStore' }, backups }, databaseTarget('x', {})), true);
});
