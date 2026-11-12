import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
import { saasPackageCatalog, saasPackageRoutes } from '../chart/app/saas-packages.mjs';

test('SaaS mappings require platform ownership and the resolver uses its own read-only token', async () => {
  const origin = 'https://portal.example.test';
  const catalog = {
    list: async () => ({ packages: [], projects: [] }),
    resolve: async () => 'project:example',
    save: async () => assert.fail('Unauthorized mutation')
  };
  const handle = saasPackageRoutes({ catalog, isOwner: req => req.owner, origin, token: 'test-reader' });
  async function request(path, { method = 'GET', owner = false, headers = {} } = {}) {
    let result;
    await handle({ method, owner, headers }, new URL(path, origin), (status, body) => { result = { status, body }; });
    return result;
  }
  const admin = '/api/admin/saas-packages';
  const source = '/api/saas-packages/source?package=construction';
  const reader = { authorization: 'Bearer test-reader' };
  assert.equal((await request(admin, { headers: reader })).status, 403);
  assert.equal((await request(admin, { owner: true })).status, 200);
  assert.equal((await request(admin, { owner: true, method: 'PATCH' })).status, 403);
  assert.equal((await request(source, { owner: true })).status, 403);
  assert.deepEqual(await request(source, { headers: reader }), { status: 200, body: { template: 'project:example' } });
  assert.equal((await request(source, { headers: reader, method: 'PATCH' })).status, 405);
});

test('PostgreSQL mappings reject stale edits, stop resolving during deletion, and never follow a reused project name',
  { skip: !process.env.HMLAB_SAAS_TEST_DATABASE_URL }, async t => {
    const require = createRequire(new URL('../store/package.json', import.meta.url));
    const { Pool } = require('pg');
    const pool = new Pool({ connectionString: process.env.HMLAB_SAAS_TEST_DATABASE_URL });
    t.after(() => pool.end());
    const query = pool.query.bind(pool);
    const catalog = saasPackageCatalog(query);
    const uid = randomUUID(), second = randomUUID(), pending = randomUUID();
    const insert = (name, uid, provisioned) => query('INSERT INTO portal_catalog.records (name, uid, data) VALUES ($1, $2, $3)',
      ['project-' + name, uid, { name, provisioned }]);
    await insert('saas-master', uid, 'true');
    await insert('saas-other', second, 'true');
    await insert('saas-pending', pending, '');
    assert.equal(await catalog.resolve('construction'), null);
    assert.equal(await catalog.save('construction', pending, null), false);
    assert.deepEqual((await Promise.all([
      catalog.save('construction', uid, null),
      catalog.save('construction', uid, null)
    ])).sort(), [false, true]);
    const mapping = (await catalog.list()).packages.find(p => p.id === 'construction');
    assert.equal(mapping.projectUid, uid);
    assert.equal(await catalog.resolve('construction'), 'project:' + uid);
    assert.equal(await catalog.save('construction', second, mapping.revision), true);
    assert.equal(await catalog.save('construction', null, mapping.revision), false);
    await query("UPDATE portal_catalog.records SET data = data || '{\"deleting\":\"true\"}' WHERE uid = $1", [second]);
    assert.equal(await catalog.resolve('construction'), null);
    const unavailable = (await catalog.list()).packages.find(p => p.id === 'construction');
    assert.equal(unavailable.projectUid, null);
    assert.ok(unavailable.revision);
    assert.equal(await catalog.save('construction', null, unavailable.revision), true);
    assert.equal(await catalog.save('construction', uid, null), true);
    await query('DELETE FROM portal_catalog.records WHERE uid = $1', [uid]);
    await insert('saas-master', randomUUID(), 'true');
    assert.equal(await catalog.resolve('construction'), null);
    assert.equal((await catalog.list()).packages.find(p => p.id === 'construction').revision, null);
  });
