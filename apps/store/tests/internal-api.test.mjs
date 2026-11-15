import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { storeApp, storeInternalApp } from '../server/app.mjs';
import { clusterServiceUrl, hmlab } from '../server/hmlab.mjs';

test('internal report is served only by the internal listener unless the transition flag is set', async t => {
  const db = { query: async () => ({ rows: [] }) };
  const env = { STORE_REPORT_TOKEN: 'local-report-token' };
  const servers = {
    public: storeApp({ db, env }).listen(0, '127.0.0.1'),
    transition: storeApp({ db, env: { ...env, STORE_INTERNAL_PUBLIC: 'true' } }).listen(0, '127.0.0.1'),
    internal: storeInternalApp({ db, env }).listen(0, '127.0.0.1')
  };
  for (const server of Object.values(servers)) { t.after(() => server.close()); if (!server.listening) await once(server, 'listening'); }
  const report = (server, token) => fetch('http://127.0.0.1:' + server.address().port + '/api/internal/saas-subscriptions',
    { headers: token ? { Authorization: 'Bearer ' + token } : {} });
  assert.equal((await report(servers.public, env.STORE_REPORT_TOKEN)).status, 404);
  assert.equal((await report(servers.transition, env.STORE_REPORT_TOKEN)).status, 200);
  assert.equal((await report(servers.internal)).status, 403);
  assert.equal((await report(servers.internal, 'wrong')).status, 403);
  const ok = await report(servers.internal, env.STORE_REPORT_TOKEN);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { subscriptions: [], hasMore: false });
  const other = await fetch('http://127.0.0.1:' + servers.internal.address().port + '/api/session');
  assert.equal(other.status, 404);
});

test('HMLAB client accepts HTTPS or in-cluster Service URLs only', () => {
  for (const value of ['http://platform-setup.hmlab-platform.svc:8081', 'http://construction-provisioner.odootec-construction-pilot.svc.cluster.local'])
    assert.equal(clusterServiceUrl(new URL(value)), true, value);
  for (const value of ['http://portal.dev.odootec.com', 'http://evil.svc.example.com', 'https://a.b.svc', 'http://a.svc'])
    assert.equal(clusterServiceUrl(new URL(value)), false, value);
  const withUserInfo = new URL('http://a.b.svc');
  withUserInfo.username = 'fixture';
  assert.equal(clusterServiceUrl(withUserInfo), false);
  const env = { NODE_ENV: 'production', HMLAB_MANAGED_API_TOKEN: 'x' };
  assert.ok(hmlab({ ...env, HMLAB_MANAGED_API_URL: 'http://platform-setup.hmlab-platform.svc:8081' }));
  assert.ok(hmlab({ ...env, HMLAB_MANAGED_API_URL: 'https://portal.dev.odootec.com' }));
  assert.throws(() => hmlab({ ...env, HMLAB_MANAGED_API_URL: 'http://portal.dev.odootec.com' }), /HTTPS or an in-cluster Service URL/);
});
