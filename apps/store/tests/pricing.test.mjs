import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { storeApp } from '../server/app.mjs';
import { billingClient } from '../server/billing.mjs';
import { connect } from '../server/db.mjs';
import { hashPassword } from '../server/security.mjs';
import { enrollAdmin, testMfaKey } from './mfa-helper.mjs';

const quiet = { warn() {} };
async function listen(t, app) {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  if (!server.listening) await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}
const saasPrices = { products: [
  { code: 'saas-construction', name: 'Odoo Construction SaaS Kit', current: { id: 'v1', sar: '150.00', usd: '40.00', termDiscounts: { 1: 0, 3: 5, 6: 10, 12: 15, 24: 20 } }, scheduled: [] },
  { code: 'saas-fund', name: 'Odoo Fund Management Kit', current: null, scheduled: [] }
] };

test('billing client needs a token and an HTTPS or in-cluster URL', () => {
  assert.equal(billingClient({}), null);
  assert.equal(billingClient({ BILLING_API_URL: 'http://odootec-billing.odootec-billing.svc' }), null);
  const token = 't'.repeat(40);
  assert.ok(billingClient({ NODE_ENV: 'production', BILLING_API_URL: 'http://odootec-billing.odootec-billing.svc', BILLING_STORE_TOKEN: token }));
  assert.throws(() => billingClient({ NODE_ENV: 'production', BILLING_API_URL: 'http://billing.example.com', BILLING_STORE_TOKEN: token }), /HTTPS or an in-cluster/);
});

test('public prices come from the billing service, with estimates only when none is configured', async t => {
  const db = { query: async () => ({ rows: [] }) };
  const local = await listen(t, storeApp({ db, env: {}, billing: null }));
  const estimate = await (await fetch(local + '/api/prices')).json();
  assert.equal(estimate.source, 'estimate');
  assert.deepEqual(estimate.kits.map(k => [k.solution, k.sar, k.usd]), [['construction', '145.00', '39.00'], ['property', '110.00', '29.00'], ['fund', '185.00', '49.00']]);

  let calls = 0, fail = true;
  const billing = { prices: async () => { calls++; if (fail) throw Object.assign(new Error('down'), { status: 503 }); return saasPrices; } };
  const connected = await listen(t, storeApp({ db, env: {}, billing }));
  // Configured but unreachable with nothing cached: no invented prices.
  assert.equal((await fetch(connected + '/api/prices')).status, 503);
  fail = false;
  const live = await (await fetch(connected + '/api/prices')).json();
  assert.equal(live.source, 'billing');
  assert.deepEqual(live.kits, [{ solution: 'construction', code: 'saas-construction', name: 'Odoo Construction SaaS Kit', sar: '150.00', usd: '40.00',
    termDiscounts: { 1: 0, 3: 5, 6: 10, 12: 15, 24: 20 } }]);
  fail = true;
  assert.equal((await (await fetch(connected + '/api/prices')).json()).kits[0].sar, '150.00'); // cached
  assert.equal(calls, 2);
});

test('only verified administrators change prices, and their email is recorded', { skip: !process.env.STORE_TEST_DATABASE_URL }, async t => {
  // Its own database, so its schema run cannot deadlock with requests in the shared test database.
  const base = new URL(process.env.STORE_TEST_DATABASE_URL);
  const name = base.pathname.slice(1) + '_pricing';
  assert.match(name, /^[a-z0-9_]+$/);
  const setup = connect({ DATABASE_URL: base.href });
  await setup.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await setup.query(`CREATE DATABASE "${name}"`);
  await setup.end();
  const db = connect({ DATABASE_URL: Object.assign(new URL(base), { pathname: '/' + name }).href });
  t.after(() => db.end());
  await db.query(await readFile(new URL('../db/schema.psql', import.meta.url), 'utf8'));

  const sent = [];
  const billing = {
    prices: async () => saasPrices,
    versions: async code => ({ versions: [{ id: 'v1', code }] }),
    addVersion: async (code, body) => {
      sent.push({ code, body });
      if (body.sar === '1500' && !body.confirmLargeChange)
        throw Object.assign(new Error('409'), { status: 409, detail: { error: 'This changes the price by more than 25%. Confirm to save it.', needsConfirmation: true, changePercent: 900 } });
      return { version: { id: randomUUID(), sar: body.sar } };
    },
    cancelVersion: async id => { sent.push({ cancel: id }); }
  };
  const env = { STORE_ORIGIN: 'http://127.0.0.1:4173', STORE_TRUST_PROXY: 'loopback', STORE_MFA_KEY: testMfaKey };
  const url = await listen(t, storeApp({ db, env, billing }));
  let ip = 0;
  const call = async (path, { method = 'GET', body, cookie } = {}) => {
    const response = await fetch(url + '/api' + path, { method, headers: { 'Content-Type': 'application/json', 'X-Store-Request': '1',
      'X-Forwarded-For': '198.51.100.' + (++ip % 250), ...(cookie && { Cookie: cookie }) }, body: body && JSON.stringify(body) });
    return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0], body: await response.json().catch(() => null) };
  };
  const run = randomUUID().slice(0, 8), password = 'local-pricing-test-password';
  const adminEmail = 'pricing-admin-' + run + '@example.test', customerEmail = 'pricing-customer-' + run + '@example.test';
  await db.query("INSERT INTO accounts(email,company,password_hash,role) VALUES ($1,'OdooTec',$2,'admin'),($3,'Customer Co',$2,'customer')",
    [adminEmail, await hashPassword(password), customerEmail]);
  const signIn = async email => (await call('/session', { method: 'POST', body: { email, password } })).cookie;

  const admin = await signIn(adminEmail);
  assert.equal((await call('/admin/pricing', { cookie: admin })).status, 403); // second factor not verified yet
  await enrollAdmin((path, body) => call(path, { method: 'POST', body, cookie: admin }));
  const customer = await signIn(customerEmail);
  assert.equal((await call('/admin/pricing', { cookie: customer })).status, 403);
  assert.equal((await call('/admin/pricing')).status, 403);

  const listed = await call('/admin/pricing', { cookie: admin });
  assert.equal(listed.status, 200);
  assert.equal(listed.body.products[0].current.sar, '150.00');
  assert.equal((await call('/admin/pricing/saas-construction/versions', { cookie: admin })).body.versions[0].code, 'saas-construction');
  assert.equal((await call('/admin/pricing/projects-small/versions', { cookie: admin })).status, 404);

  const change = { sar: '155', usd: '41', termDiscounts: { 1: 0, 3: 5, 6: 10, 12: 15, 24: 20 }, actor: 'someone-else@example.test' };
  assert.equal((await call('/admin/pricing/saas-construction/versions', { method: 'POST', body: change, cookie: customer })).status, 403);
  const saved = await call('/admin/pricing/saas-construction/versions', { method: 'POST', body: change, cookie: admin });
  assert.equal(saved.status, 201);
  assert.equal(sent.at(-1).body.actor, adminEmail); // the signed-in administrator, never the body's actor
  const big = await call('/admin/pricing/saas-construction/versions', { method: 'POST', body: { ...change, sar: '1500' }, cookie: admin });
  assert.equal(big.status, 409);
  assert.equal(big.body.needsConfirmation, true);
  assert.equal((await call('/admin/pricing/saas-construction/versions', { method: 'POST', body: { ...change, sar: '1500', confirmLargeChange: true }, cookie: admin })).status, 201);

  const id = randomUUID();
  assert.equal((await call('/admin/pricing/versions/' + id, { method: 'DELETE', cookie: admin })).status, 204);
  assert.deepEqual(sent.at(-1), { cancel: id });
  assert.equal((await call('/admin/pricing/versions/not-a-uuid', { method: 'DELETE', cookie: admin })).status, 404);

});
