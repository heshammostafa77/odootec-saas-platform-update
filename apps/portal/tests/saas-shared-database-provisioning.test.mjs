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
