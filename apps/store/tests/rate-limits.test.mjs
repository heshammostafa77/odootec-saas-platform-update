import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { LOGIN_FAILURE_LIMIT, storeApp, trustProxySetting } from '../server/app.mjs';
import { connect } from '../server/db.mjs';
import { hashPassword } from '../server/security.mjs';

async function listen(t, app) {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  if (!server.listening) await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port + '/api';
}
const post = (base, path, body, forwardedFor, cookie) => fetch(base + path, { method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Store-Request': '1', ...(forwardedFor && { 'X-Forwarded-For': forwardedFor }), ...(cookie && { Cookie: cookie }) },
  body: JSON.stringify(body) });

test('STORE_TRUST_PROXY accepts hop counts and addresses but refuses trust-everything', () => {
  assert.equal(trustProxySetting(undefined), undefined);
  assert.equal(trustProxySetting(''), undefined);
  assert.equal(trustProxySetting('1'), 1);
  assert.equal(trustProxySetting(' 2 '), 2);
  assert.equal(trustProxySetting('loopback'), 'loopback');
  assert.equal(trustProxySetting('10.0.0.0/8, loopback'), '10.0.0.0/8, loopback');
  assert.throws(() => trustProxySetting('true'), /hop count/);
  assert.throws(() => trustProxySetting('FALSE'), /hop count/);
  assert.throws(() => storeApp({ env: { STORE_TRUST_PROXY: 'true' } }), /hop count/);
});

// /api/password/reset rejects a malformed token before any database query, so it isolates the IP limiter.
const reset = { token: 'short', password: 'x' };

test('with one trusted hop each client gets its own sign-in limit and cannot forge another address', async t => {
  const base = await listen(t, storeApp({ env: { STORE_TRUST_PROXY: '1' } }));
  for (let attempt = 0; attempt < 12; attempt++)
    assert.equal((await post(base, '/password/reset', reset, '198.51.100.7')).status, 422);
  assert.equal((await post(base, '/password/reset', reset, '198.51.100.7')).status, 429);
  // Envoy appends the real address; a forged earlier entry does not move the client to a fresh bucket.
  assert.equal((await post(base, '/password/reset', reset, '203.0.113.99, 198.51.100.7')).status, 429);
  // A different visitor is unaffected.
  assert.equal((await post(base, '/password/reset', reset, '198.51.100.8')).status, 422);
});

test('without a trusted proxy every request shares one bucket (the previous behavior)', async t => {
  const base = await listen(t, storeApp({ env: {} }));
  for (let attempt = 0; attempt < 12; attempt++) await post(base, '/password/reset', reset, '198.51.100.' + attempt);
  assert.equal((await post(base, '/password/reset', reset, '198.51.100.200')).status, 429);
});

test('ten failed sign-ins lock only that account until it waits or resets its password', { skip: !process.env.STORE_TEST_DATABASE_URL }, async t => {
  const db = connect({ DATABASE_URL: process.env.STORE_TEST_DATABASE_URL });
  t.after(() => db.end());
  await db.query(await readFile(new URL('../db/schema.psql', import.meta.url), 'utf8'));
  const env = { STORE_ORIGIN: 'http://127.0.0.1:4173', STORE_TRUST_PROXY: 'loopback', STORE_PREVIEW: 'false', STORE_ACCEPT_REQUESTS: 'true' };
  const base = await listen(t, storeApp({ db, env }));
  let ip = 0;
  const from = () => '192.0.2.' + (++ip % 250);
  const password = 'local-rate-limit-password';
  const [target, other] = ['lock-' + randomUUID() + '@example.test', 'other-' + randomUUID() + '@example.test'];
  await db.query("INSERT INTO accounts(email,company,password_hash) VALUES($1,'Target',$3),($2,'Other',$3)", [target, other, await hashPassword(password)]);
  const signIn = (email, secret) => post(base, '/session', { email, password: secret }, from());

  // A success resets the count, so nine failures, a success and nine more do not lock.
  for (let attempt = 0; attempt < LOGIN_FAILURE_LIMIT - 1; attempt++) assert.equal((await signIn(target, 'wrong-password-123')).status, 401);
  assert.equal((await signIn(target, password)).status, 200);
  for (let attempt = 0; attempt < LOGIN_FAILURE_LIMIT; attempt++) assert.equal((await signIn(target, 'wrong-password-123')).status, 401);
  // Now locked, even with the right password and from a new address.
  const locked = await signIn(target, password);
  assert.equal(locked.status, 429);
  assert.match((await locked.json()).error, /Try again in 15 minutes/);
  assert.equal((await signIn(other, password)).status, 200);
  // Unknown emails never lock and still answer like a wrong password.
  for (let attempt = 0; attempt < LOGIN_FAILURE_LIMIT + 1; attempt++) assert.equal((await signIn('nobody-' + randomUUID() + '@example.test', password)).status, 401);

  // A password reset clears the lock.
  assert.equal((await post(base, '/password/request', { email: target }, from())).status, 202);
  const { rows: [job] } = await db.query("SELECT payload FROM jobs WHERE kind='reset' AND payload->>'email'=$1 ORDER BY available_at DESC LIMIT 1", [target]);
  const newPassword = 'local-rate-limit-new-password';
  assert.equal((await post(base, '/password/reset', { token: job.payload.token, password: newPassword }, from())).status, 204);
  assert.equal((await signIn(target, newPassword)).status, 200);
});
