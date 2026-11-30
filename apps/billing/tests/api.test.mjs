// Integration test against a real, disposable PostgreSQL database (BILLING_TEST_DATABASE_URL).
// It drops and recreates the billing tables, so never point it at a database that matters.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { billingApp } from '../server/app.mjs';
import { connect } from '../server/db.mjs';

const url = process.env.BILLING_TEST_DATABASE_URL;
const storeToken = 'store-test-token-'.padEnd(40, 'x');
const portalToken = 'portal-test-token-'.padEnd(40, 'y');

test('price lists, versions, confirmation, scheduling, quotes and audit', { skip: !url && 'set BILLING_TEST_DATABASE_URL' }, async t => {
  const db = connect({ DATABASE_URL: url });
  t.after(() => db.end());
  const schema = await readFile(new URL('../db/schema.psql', import.meta.url), 'utf8');
  await db.query('DROP TABLE IF EXISTS audit_log, price_versions, products');
  await db.query(schema);
  await db.query(schema); // a second run changes nothing and seeds nothing twice
  assert.equal((await db.query('SELECT count(*)::int AS n FROM price_versions')).rows[0].n, 9);

  const quiet = { error() {} };
  const server = billingApp({ db, env: { BILLING_STORE_TOKEN: storeToken, BILLING_PORTAL_TOKEN: portalToken }, log: quiet }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  if (!server.listening) await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = async (path, { token = storeToken, method = 'GET', body } = {}) => {
    const response = await fetch(base + path, { method, headers: { ...(token && { Authorization: 'Bearer ' + token }),
      ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
    return { status: response.status, body: response.status === 204 ? null : await response.json() };
  };

  assert.equal((await call('/healthz', { token: null })).status, 200);
  // Each token reads only its own catalog.
  assert.equal((await call('/api/catalogs/saas/prices', { token: null })).status, 403);
  assert.equal((await call('/api/catalogs/saas/prices', { token: 'wrong'.padEnd(40, 'z') })).status, 403);
  assert.equal((await call('/api/catalogs/projects/prices')).status, 404);
  assert.equal((await call('/api/catalogs/saas/prices', { token: portalToken })).status, 404);

  const saas = await call('/api/catalogs/saas/prices');
  assert.equal(saas.status, 200);
  assert.deepEqual(saas.body.products.map(p => [p.code, p.current.sar, p.current.usd]),
    [['saas-construction', '145.00', '39.00'], ['saas-property', '110.00', '29.00'], ['saas-fund', '185.00', '49.00']]);
  const projects = await call('/api/catalogs/projects/prices', { token: portalToken });
  assert.deepEqual(projects.body.products.map(p => p.code),
    ['projects-small', 'projects-medium', 'projects-large', 'projects-staging', 'projects-development', 'projects-disk']);
  assert.deepEqual(projects.body.products[0].current.termDiscounts, {});

  const quote = await call('/api/catalogs/saas/quote?product=saas-construction&seats=10&term=12');
  assert.equal(quote.body.sar.totalWithVat, '17008.50');
  assert.equal((await call('/api/catalogs/saas/quote?product=saas-construction&seats=0&term=12')).status, 422);

  const discounts = { 1: 0, 3: 5, 6: 10, 12: 15, 24: 20 };
  const add = (code, body, token = storeToken, catalog = 'saas') =>
    call('/api/catalogs/' + catalog + '/products/' + code + '/versions', { method: 'POST', token, body });

  // Validation and the large-change guard.
  assert.equal((await add('saas-construction', { sar: '150', usd: '40', termDiscounts: discounts })).status, 422); // no actor
  assert.equal((await add('saas-unknown', { actor: 'a@odootec.com', sar: '150', usd: '40', termDiscounts: discounts })).status, 404);
  assert.equal((await add('projects-small', { actor: 'a@odootec.com', sar: '1', usd: '1' })).status, 404); // other catalog
  const big = await add('saas-construction', { actor: 'Admin@OdooTec.com', sar: '1450', usd: '390', termDiscounts: discounts });
  assert.equal(big.status, 409);
  assert.equal(big.body.needsConfirmation, true);
  assert.equal(big.body.changePercent, 900);
  const backdated = await add('saas-construction', { actor: 'admin@odootec.com', sar: '150', usd: '40', termDiscounts: discounts,
    effectiveFrom: '2026-01-01T00:00:00Z' });
  assert.equal(backdated.status, 422);

  // A change now takes effect at once; a scheduled change waits and can be cancelled.
  const now = await add('saas-construction', { actor: 'Admin@OdooTec.com', sar: '150', usd: '40', termDiscounts: discounts, note: 'Real price' });
  assert.equal(now.status, 201);
  assert.equal(now.body.version.createdBy, 'admin@odootec.com');
  const later = new Date(Date.now() + 30 * 86400000).toISOString();
  const scheduled = await add('saas-construction', { actor: 'admin@odootec.com', sar: '160', usd: '43', termDiscounts: discounts, effectiveFrom: later });
  assert.equal(scheduled.status, 201);
  assert.equal((await add('saas-construction', { actor: 'admin@odootec.com', sar: '161', usd: '43', termDiscounts: discounts, effectiveFrom: later })).status, 409);

  const listed = (await call('/api/catalogs/saas/prices')).body.products[0];
  assert.equal(listed.current.sar, '150.00');
  assert.deepEqual(listed.scheduled.map(v => v.sar), ['160.00']);
  const versions = (await call('/api/catalogs/saas/products/saas-construction/versions')).body.versions;
  assert.deepEqual(versions.map(v => v.sar), ['160.00', '150.00', '145.00']);

  assert.equal((await call('/api/catalogs/saas/versions/' + now.body.version.id, { method: 'DELETE', body: { actor: 'a@odootec.com' } })).status, 409);
  assert.equal((await call('/api/catalogs/saas/versions/' + scheduled.body.version.id, { method: 'DELETE', token: portalToken, body: { actor: 'a@odootec.com' } })).status, 404);
  assert.equal((await call('/api/catalogs/projects/versions/' + scheduled.body.version.id, { method: 'DELETE', token: portalToken, body: { actor: 'a@odootec.com' } })).status, 409);
  assert.equal((await call('/api/catalogs/saas/versions/' + scheduled.body.version.id, { method: 'DELETE', body: { actor: 'a@odootec.com' } })).status, 204);
  assert.deepEqual((await call('/api/catalogs/saas/prices')).body.products[0].scheduled, []);

  // Projects prices carry no term discounts and are changed only with the portal token.
  assert.equal((await add('projects-disk', { actor: 'ops@odootec.com', sar: '2.20', usd: '0.59' }, portalToken, 'projects')).status, 201);
  assert.equal((await add('projects-disk', { actor: 'ops@odootec.com', sar: '2.30', usd: '0.61', termDiscounts: discounts }, portalToken, 'projects')).status, 422);

  const audit = (await db.query('SELECT actor, action, subject FROM audit_log ORDER BY id')).rows;
  assert.deepEqual(audit.map(row => row.action), ['price.added', 'price.added', 'price.cancelled', 'price.added']);
  assert.equal(audit[3].subject, 'projects-disk');

  const badJson = await fetch(base + '/api/catalogs/saas/products/saas-fund/versions', { method: 'POST',
    headers: { Authorization: 'Bearer ' + storeToken, 'Content-Type': 'application/json' }, body: '{' });
  assert.equal(badJson.status, 400);
});
