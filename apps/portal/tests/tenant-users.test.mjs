import test from 'node:test';
import assert from 'node:assert/strict';
import { activeUsersQuery, parseActiveUsers, tenantUsers } from '../chart/app/tenant-users.mjs';
import { managedSaasRoutes } from '../chart/app/managed-saas.mjs';

test('the billable user query counts active internal users and excludes Odoo service records', () => {
  assert.match(activeUsersQuery, /u\.active AND NOT coalesce\(u\.share, false\)/);
  for (const name of ['user_root', 'public_user', 'default_user', 'template_portal_user']) assert.match(activeUsersQuery, new RegExp("'" + name + "'"));
  assert.match(activeUsersQuery, /__system__/);
  assert.doesNotMatch(activeUsersQuery, /user_admin/, 'the customer administrator is a billable user');
});

test('only a plain count is accepted from psql', () => {
  assert.equal(parseActiveUsers('7\n'), 7);
  assert.equal(parseActiveUsers('0'), 0);
  for (const bad of ['', 'ERROR: x', '7|8', '-1', '12345678']) assert.equal(parseActiveUsers(bad), null);
});

test('the count runs in the CNPG primary of the tenant database', async () => {
  const calls = [];
  const kubernetes = async path => path.endsWith('/namespaces/saas-ns/clusters/saas-one-db')
    ? { status: 200, data: { status: { currentPrimary: 'saas-one-db-2' } } } : { status: 404 };
  const users = tenantUsers({ kubernetes, now: () => new Date('2026-11-18T00:00:00Z'),
    count: async (namespace, pod) => { calls.push([namespace, pod]); return 6; } });
  assert.deepEqual(await users({ workloadNamespace: 'saas-ns', project: 'saas-one' }),
    { status: 200, body: { activeUsers: 6, checkedAt: '2026-11-18T00:00:00.000Z' } });
  assert.deepEqual(calls, [['saas-ns', 'saas-one-db-2']]);
  assert.equal((await users({ workloadNamespace: 'saas-ns', project: 'missing' })).status, 409);
  const failing = tenantUsers({ kubernetes, count: async () => null });
  assert.equal((await failing({ workloadNamespace: 'saas-ns', project: 'saas-one' })).status, 502);
});

test('the internal users route requires the token and GET', async () => {
  const id = '2f1db241-4a04-4689-93a1-d17b94ac2360';
  const seen = [];
  const handler = managedSaasRoutes({ token: 'fixture', users: async order => { seen.push(order); return { status: 200, body: { activeUsers: 3 } }; } });
  const call = async (method, authorization) => {
    let status, body;
    await handler({ method, headers: { authorization } }, new URL('http://fixture/api/internal/managed-saas/managed-' + id + '/users'),
      (code, value) => { status = code; body = value; });
    return { status, body };
  };
  assert.equal((await call('GET', 'Bearer wrong')).status, 403);
  assert.equal((await call('POST', 'Bearer fixture')).status, 405);
  assert.deepEqual(await call('GET', 'Bearer fixture'), { status: 200, body: { activeUsers: 3 } });
  assert.deepEqual(seen, [id]);
});
