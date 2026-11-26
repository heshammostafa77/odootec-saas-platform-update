// Staging import safety backups and long log tails (found by the browser test run, 2026-11-26).
import test from 'node:test';
import assert from 'node:assert/strict';
import { projectImports } from '../chart/app/project-imports.mjs';
import { logTail } from '../chart/app/saas-subscriptions.mjs';

function fixture({ staging = true, safety = 'passed' } = {}) {
  const env = staging ? 'shop-stg-1' : 'shop';
  let state = { id: 'import-shop-1', project: 'shop', branch: staging ? 'STG' : 'PRD', environment: env, staging, phase: 'backing_up',
    safetyBackupId: 'import-shop-1-safety', revision: 'a'.repeat(40), prefix: 'imports/shop/1', previous: { replicas: 1, template: { spec: {} } },
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  const writes = [], read = [], errors = [];
  const record = () => ({ metadata: { name: state.id, resourceVersion: '1', labels: { 'hmlab.io/import-record': 'true' } }, data: { state: JSON.stringify(state) } });
  const k = async (path, body, method) => {
    if (method && method !== 'GET') { writes.push({ path, body, method }); if (path.includes('/configmaps/')) state = JSON.parse(body.data.state); return { status: method === 'POST' ? 201 : 200, data: body }; }
    if (path.includes('/configmaps?')) return { status: 200, data: { items: [record()] } };
    if (path.includes('/configmaps/')) return { status: 200, data: record() };
    if (path.includes('/jobs/')) return { status: 200, data: { status: safety === 'passed' ? { succeeded: 1 } : { conditions: [{ type: 'Failed', status: 'True' }] } } };
    if (path.includes('/pods?')) return { status: 200, data: { items: [{ metadata: { name: 'p' }, status: { containerStatuses: [{ name: 'backup', state: { terminated: { exitCode: 1 } } }] } }] } };
    if (path.includes('/pods/p/log')) return { status: 200, data: 'Traceback ... S3UploadFailedError: AccessDenied' };
    if (path.includes('/deployments/')) return { status: 200, data: { metadata: { resourceVersion: '1', annotations: {} }, spec: { replicas: 0 } } };
    throw Error('Unexpected request ' + path);
  };
  const template = async () => ({ metadata: { labels: {} }, spec: { template: { spec: { containers: [{ env: [{ name: 'BACKUP_PREFIX', value: 'portal-project-backups' }] }] } } } });
  const api = projectImports({ kubernetes: k, config: { provisioning: { namespace: 'projects', backups: { enabled: true, prefix: 'portal-project-backups' } } },
    store: { json: async key => { read.push(key); return { key: key.replace(/\.json$/, '.zip'), sha256: 's'.repeat(64) }; } },
    resolve: async () => ({ project: env, record: { data: { provisioned: 'true' } } }), hasBuild: async () => false,
    backups: { list: async () => ({ running: false }), template } });
  const saved = console.error; console.error = (...args) => errors.push(args.join(' '));
  return { api, writes, read, errors, restore: () => { console.error = saved; }, get state() { return state; } };
}

test('a Staging safety backup is stored under the normal backup prefix (the storage key allows only that)', async () => {
  const f = fixture();
  try { await f.api.reconcile(); } finally { f.restore(); }
  const job = f.writes.find(w => w.body?.kind === 'Job');
  assert.equal(job.body.spec.template.spec.containers[0].env.find(e => e.name === 'BACKUP_PREFIX').value, 'portal-project-backups');
  assert.deepEqual(f.read, ['portal-project-backups/shop-stg-1/import-shop-1-safety.json']);
  assert.equal(f.state.phase, 'applying');
});

test('a failed safety backup keeps the environment unchanged and says so without a traceback', async () => {
  const f = fixture({ safety: 'failed' });
  try { await f.api.reconcile(); } finally { f.restore(); }
  assert.equal(f.state.phase, 'recovering');
  assert.match(f.state.failure, /^The safety backup could not be stored, so the database was not replaced/);
  assert.doesNotMatch(f.state.failure, /Traceback|AccessDenied/);
  assert.ok(f.errors.some(e => /AccessDenied/.test(e)), 'the detail goes to the portal log: ' + JSON.stringify(f.errors));
});

test('the import list names a safety backup only once it exists', async () => {
  const f = fixture({ safety: 'failed' });
  try { await f.api.reconcile(); } finally { f.restore(); }
  const listed = (await f.api.list('shop', 'STG')).imports[0];
  assert.equal(listed.safetyBackupId, undefined);
});

test('long log tails are trimmed to the newest whole lines instead of failing', () => {
  const lines = Array.from({ length: 4000 }, (_, i) => 'line ' + i + ' ' + 'x'.repeat(100));
  const text = lines.join('\n');
  const tail = logTail(text);
  assert.ok(tail.length <= 300000);
  assert.ok(tail.endsWith(lines.at(-1)));
  assert.ok(tail.startsWith('line '), 'starts at a whole line');
  assert.equal(logTail('short'), 'short');
});
