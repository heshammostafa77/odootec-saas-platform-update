import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { postgresCatalog } from '../chart/app/project-catalog.mjs';
import { subscriptions } from '../chart/app/subscriptions.mjs';

const host = process.env.HMLAB_CATALOG_TEST_HOST;

test('PostgreSQL catalog preserves project identity and prevents double subscription claims', { skip: !host }, async t => {
  const require = createRequire('/opt/portal-catalog/package.json');
  const { Pool } = require('pg');
  const pool = new Pool({ host, user: 'portal_catalog_app', database: 'platform' });
  t.after(() => pool.end());
  const catalog = postgresCatalog(pool.query.bind(pool), 'hmlab-projects');
  const maps = '/api/v1/namespaces/hmlab-projects/configmaps';
  const path = maps + '/project-demo';
  const label = 'hmlab.io/project-record';
  const seeded = await catalog(maps + '?labelSelector=' + encodeURIComponent(label + '=true'));
  assert.deepEqual(seeded.data.items.map(item => item.metadata.name), ['project-seed']);
  assert.equal(seeded.data.items[0].metadata.uid, '12cf4d37-b33b-42dd-830a-67cf5f384f66');
  assert.equal(seeded.data.items[0].data.collaborators, '["original"]');

  const record = { metadata: { name: 'project-demo', labels: { [label]: 'true' } }, data: { name: 'demo', provisioned: 'true', odooVersion: '20.0' } };
  const created = await catalog(maps, record);
  assert.equal(created.status, 201);
  assert.equal((await catalog(maps, record)).status, 409);

  const patch = (resourceVersion, data) => catalog(path, { metadata: { resourceVersion }, data }, 'PATCH');
  const edits = await Promise.all([
    patch(created.data.metadata.resourceVersion, { collaborators: '["first"]' }),
    patch(created.data.metadata.resourceVersion, { sftpProductionEligible: 'true' })
  ]);
  assert.deepEqual(edits.map(result => result.status).sort(), [200, 409]);
  let current = await catalog(path);
  assert.equal(current.data.data.odooVersion, '20.0');
  assert.equal((await patch('1234', { branch: 'stale' })).status, 409);
  await patch(current.data.metadata.resourceVersion, { stagingName: 'demo-stage' });
  current = await catalog(path);
  await patch(current.data.metadata.resourceVersion, { stagingName: null });
  assert.equal(Object.hasOwn((await catalog(path)).data.data, 'stagingName'), false);

  const service = subscriptions({ provisioning: { namespace: 'hmlab-projects' } },
    () => assert.fail('Catalog operation called Kubernetes'), catalog);
  const code = await service.issue();
  const claims = await Promise.all([service.claim(code, 'demo', '1'), service.claim(code, 'other', '2')]);
  assert.deepEqual(claims.sort(), [false, true]);
  assert.equal((await service.renew('demo', null)).status, 200);
  assert.ok((await catalog(path)).data.data.expiresAt);
  assert.equal((await catalog(path, { preconditions: { uid: seeded.data.items[0].metadata.uid } }, 'DELETE')).status, 409);
  assert.equal((await catalog(path, { preconditions: { uid: created.data.metadata.uid } }, 'DELETE')).status, 200);
  const replacement = await catalog(maps, record);
  assert.equal((await patch(current.data.metadata.resourceVersion, { branch: 'stale' })).status, 409);
  assert.equal((await catalog(path, { preconditions: { uid: created.data.metadata.uid } }, 'DELETE')).status, 409);
  assert.equal((await catalog(path, { preconditions: { uid: replacement.data.metadata.uid } }, 'DELETE')).status, 200);
  await assert.rejects(() => pool.query('SELECT * FROM portal_catalog_shadow.records'), { code: '42501' });
  await assert.rejects(() => pool.query('TRUNCATE portal_catalog.records'), { code: '42501' });
  await assert.rejects(() => catalog(maps + '/build-demo', { metadata: {} }, 'PATCH'),
    /Unsupported|Invalid portal catalog operation/);
});
