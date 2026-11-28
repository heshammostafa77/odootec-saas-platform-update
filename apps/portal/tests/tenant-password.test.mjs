import test from 'node:test';
import assert from 'node:assert/strict';
import { pbkdf2Sync } from 'node:crypto';
import { adminHashCheckSql, adminPasswordSql, odooHashPattern, odooPasswordHash, tenantPassword } from '../chart/app/tenant-password.mjs';
import { managedSaasRoutes } from '../chart/app/managed-saas.mjs';

test('the Odoo hash is passlib pbkdf2_sha512 with Odoo\'s 600 000 rounds', () => {
  const salt = Buffer.alloc(16, 7);
  const hash = odooPasswordHash('example-only', { salt });
  assert.match(hash, odooHashPattern);
  const [, scheme, rounds, saltPart, checksum] = hash.split('$');
  assert.equal(scheme, 'pbkdf2-sha512');
  assert.equal(rounds, '600000');
  const ab64 = value => Buffer.from(value.replaceAll('.', '+'), 'base64');
  assert.deepEqual(ab64(saltPart), salt);
  assert.deepEqual(ab64(checksum), pbkdf2Sync('example-only', salt, 600000, 64, 'sha512'));
  assert.notEqual(odooPasswordHash('example-only'), odooPasswordHash('example-only'), 'a new salt each time');
});

test('the SQL only targets base.user_admin and refuses anything but a hash', () => {
  const sql = adminPasswordSql(odooPasswordHash('example-only'));
  assert.match(sql, /^UPDATE res_users SET password='\$pbkdf2-sha512\$600000\$/);
  assert.match(sql, /module='base' AND name='user_admin'\) RETURNING login;\n$/);
  assert.throws(() => adminPasswordSql("x'; DROP TABLE res_users; --"), /Invalid Odoo password hash/);
  assert.throws(() => adminPasswordSql('plain-password'), /Invalid Odoo password hash/);
});

function harness({ secret = 200, label = 'saas-x', primary = 'saas-x-db-1', patch = 200, login = 'owner@example.test', applied = '' } = {}) {
  const calls = [], set = [];
  const kubernetes = async (path, body, method) => {
    calls.push([method ?? 'GET', path, body]);
    if (path.endsWith('/secrets/saas-x-connect') && !method)
      return secret === 200 ? { status: 200, data: { metadata: { labels: { 'hmlab.io/project': label } }, data: { 'saas-password': 'b2xk' } } } : { status: secret };
    if (path.includes('/clusters/saas-x-db')) return { status: 200, data: { status: { currentPrimary: primary } } };
    if (method === 'PATCH') return { status: patch, data: { metadata: { resourceVersion: '41' } } };
    return { status: 404 };
  };
  const reset = tenantPassword({ kubernetes, credential: () => 'n'.repeat(43), hashApplied: async () => applied,
    setPassword: async (namespace, pod, hash) => { set.push([namespace, pod, hash]); return login; } });
  return { run: () => reset({ project: 'saas-x', workloadNamespace: 'hmlab-projects' }, 'hmlab-projects'), calls, set };
}

test('a reset stores the new password in the Secret, then writes its hash to Odoo', async () => {
  const h = harness();
  assert.deepEqual(await h.run(), { status: 200, body: { login: 'owner@example.test' } });
  const patch = h.calls.find(([method]) => method === 'PATCH');
  assert.equal(patch[1], '/api/v1/namespaces/hmlab-projects/secrets/saas-x-connect');
  assert.deepEqual(patch[2], { data: { 'saas-password': Buffer.from('n'.repeat(43)).toString('base64') } });
  assert.equal(h.set.length, 1);
  assert.deepEqual(h.set[0].slice(0, 2), ['hmlab-projects', 'saas-x-db-1']);
  assert.match(h.set[0][2], odooHashPattern);
  assert.ok(!JSON.stringify(h.set).includes('n'.repeat(43)), 'only the hash reaches the database');
});

test('nothing changes without the tenant Secret, a matching label or a database primary', async () => {
  for (const options of [{ secret: 404 }, { label: 'other' }, { primary: '' }, { primary: 'bad name' }]) {
    const h = harness(options);
    assert.ok([404, 409].includes((await h.run()).status));
    assert.ok(!h.calls.some(([method]) => method === 'PATCH'));
    assert.equal(h.set.length, 0);
  }
});

test('a failed Secret update leaves Odoo alone; a failed Odoo update says the old password still works', async () => {
  let h = harness({ patch: 403 });
  assert.equal((await h.run()).status, 502);
  assert.equal(h.set.length, 0);
  h = harness({ login: null });
  const failed = await h.run();
  assert.equal(failed.status, 502);
  assert.match(failed.body.error, /current password still works/);
  // The Secret is put back to the previous value, conditional on this reset's own write.
  const patches = h.calls.filter(([method]) => method === 'PATCH');
  assert.equal(patches.length, 2);
  assert.deepEqual(patches[1][2], { metadata: { resourceVersion: '41' }, data: { 'saas-password': 'b2xk' } });
});

test('a successful reset does not touch the Secret again', async () => {
  const h = harness();
  await h.run();
  assert.equal(h.calls.filter(([method]) => method === 'PATCH').length, 1);
});

test('the internal route is POST only and needs the integration token', async () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const seen = [];
  const route = managedSaasRoutes({ token: 'integration-token', releases: {}, password: async order => { seen.push(order); return { status: 200, body: { login: 'a@example.test' } }; } });
  const call = async (method, auth) => {
    let reply;
    const path = '/api/internal/managed-saas/managed-' + id + '/password';
    await route({ method, headers: { authorization: auth } }, new URL('http://portal' + path), (status, body) => { reply = { status, body }; });
    return reply;
  };
  assert.equal((await call('POST', 'Bearer wrong')).status, 403);
  assert.equal((await call('GET', 'Bearer integration-token')).status, 405);
  assert.deepEqual(await call('POST', 'Bearer integration-token'), { status: 200, body: { login: 'a@example.test' } });
  assert.deepEqual(seen, [id]);
});

test('a lost confirmation is checked in the database before any rollback (audit run 3)', async () => {
  let h = harness({ login: null, applied: 'owner@example.test' });
  assert.deepEqual(await h.run(), { status: 200, body: { login: 'owner@example.test' } });
  assert.equal(h.calls.filter(([method]) => method === 'PATCH').length, 1, 'the new password stays: Odoo has it');
  h = harness({ login: null, applied: null });
  const unknown = await h.run();
  assert.equal(unknown.status, 502);
  assert.match(unknown.body.error, /could not be checked/);
  assert.equal(h.calls.filter(([method]) => method === 'PATCH').length, 1, 'no rollback when the outcome is unknown');
  assert.match(adminHashCheckSql(odooPasswordHash('example-only')), /^SELECT coalesce\(\(SELECT login FROM res_users WHERE password='\$pbkdf2-sha512\$/);
  assert.throws(() => adminHashCheckSql("x' OR '1'='1"), /Invalid Odoo password hash/);
});
