import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { RESET_MAILS_PER_HOUR, SIGNUP_MAILS_PER_HOUR, storeApp } from '../server/app.mjs';
import { connect } from '../server/db.mjs';
import { hashPassword } from '../server/security.mjs';
import { enrollAdmin, testMfaKey } from './mfa-helper.mjs';

const sessionKey = 'local-test-session-key-'.padEnd(40, 'x');

test('STORE_SESSION_KEY must be long enough when set', () => {
  assert.throws(() => storeApp({ env: { STORE_SESSION_KEY: 'short' } }), /32 or more/);
  assert.doesNotThrow(() => storeApp({ env: { STORE_SESSION_KEY: sessionKey } }));
});

test('Store sign-in protections: session HMAC, mail caps and blocking a customer',
  { skip: !process.env.STORE_TEST_DATABASE_URL }, async t => {
  const db = connect({ DATABASE_URL: process.env.STORE_TEST_DATABASE_URL });
  t.after(() => db.end());
  await db.query(await readFile(new URL('../db/schema.psql', import.meta.url), 'utf8'));
  const env = { STORE_ORIGIN: 'http://127.0.0.1:4173', STORE_TRUST_PROXY: 'loopback', STORE_PREVIEW: 'false', STORE_ACCEPT_REQUESTS: 'true',
    STORE_MFA_KEY: testMfaKey, STORE_SESSION_KEY: sessionKey };
  const server = storeApp({ db, env }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  if (!server.listening) await once(server, 'listening');
  let ip = 0;
  const call = async (path, { method = 'POST', body, cookie } = {}) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      method, headers: { 'Content-Type': 'application/json', 'X-Store-Request': '1', 'X-Forwarded-For': '192.0.2.' + (++ip % 250),
        ...(cookie && { Cookie: cookie }) }, body: body && JSON.stringify(body) });
    return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0], body: await response.json().catch(() => null) };
  };
  const run = randomUUID().slice(0, 8);
  const password = 'local-protections-password';
  const adminEmail = 'admin-' + run + '@example.test', customerEmail = 'customer-' + run + '@example.test';
  await db.query("INSERT INTO accounts(email,company,password_hash,role) VALUES ($1,'OdooTec',$2,'admin'),($3,'Customer Co',$2,'customer')",
    [adminEmail, await hashPassword(password), customerEmail]);
  const { rows: [{ id: customerId }] } = await db.query('SELECT id FROM accounts WHERE email=$1', [customerEmail]);
  const signIn = email => call('/session', { body: { email, password } });

  // Sessions are stored as HMACs of the cookie token, not its plain SHA-256.
  const customer = await signIn(customerEmail);
  assert.equal(customer.status, 200);
  const token = customer.cookie.split('=')[1];
  const stored = (await db.query('SELECT token_hash FROM sessions WHERE account_id=$1', [customerId])).rows.map(row => row.token_hash);
  assert.deepEqual(stored, [createHmac('sha256', sessionKey).update('session:' + token).digest('hex')]);
  assert.ok(!stored.includes(createHash('sha256').update(token).digest('hex')));
  assert.equal((await call('/profile', { method: 'GET', cookie: customer.cookie })).status, 200);

  // Reset mails: at most RESET_MAILS_PER_HOUR per account per hour; extra requests answer the same with no mail.
  const resets = () => db.query("SELECT count(*)::int AS n FROM jobs WHERE kind='reset' AND payload->>'email'=$1", [customerEmail]).then(r => r.rows[0].n);
  for (let attempt = 0; attempt < RESET_MAILS_PER_HOUR + 2; attempt++)
    assert.equal((await call('/password/request', { body: { email: customerEmail } })).status, 202);
  assert.equal(await resets(), RESET_MAILS_PER_HOUR);

  // The admin Reset password button shares the cap and says so.
  const owner = (await signIn(adminEmail)).cookie;
  await enrollAdmin((path, body) => call(path, { body, cookie: owner }));
  const adminReset = await call('/admin/customers/' + customerId + '/password-reset', { body: {}, cookie: owner });
  assert.equal(adminReset.status, 429);
  assert.match(adminReset.body.error, /already got 3 reset links/);
  assert.equal(await resets(), RESET_MAILS_PER_HOUR);

  // Sign-up mails: at most SIGNUP_MAILS_PER_HOUR per address per hour; the newest request's password still wins.
  const fresh = 'fresh-' + run + '@example.test';
  for (let attempt = 0; attempt < SIGNUP_MAILS_PER_HOUR + 2; attempt++)
    assert.equal((await call('/accounts', { body: { email: fresh, company: 'Fresh Co', password: 'local-signup-password-' + attempt } })).status, 202);
  const { rows: verifyJobs } = await db.query("SELECT payload->>'token' AS token FROM jobs WHERE kind='verify' AND payload->>'email'=$1", [fresh]);
  assert.equal(verifyJobs.length, SIGNUP_MAILS_PER_HOUR);
  const newest = 'local-signup-password-' + (SIGNUP_MAILS_PER_HOUR + 1);
  assert.equal((await call('/accounts/verify', { body: { token: verifyJobs[0].token, password: 'local-signup-password-0' } })).status, 401);
  assert.equal((await call('/accounts/verify', { body: { token: verifyJobs[0].token, password: newest } })).status, 201);

  // Blocking: signed out everywhere, reset links voided, sign-in and Forgot password refused.
  assert.equal((await call('/admin/customers/' + customerId + '/access', { body: { blocked: 'yes' }, cookie: owner })).status, 422);
  assert.equal((await call('/admin/customers/' + customerId + '/access', { body: { blocked: true }, cookie: customer.cookie })).status, 403,
    'customers cannot use it');
  const blocked = await call('/admin/customers/' + customerId + '/access', { body: { blocked: true }, cookie: owner });
  assert.equal(blocked.status, 200);
  assert.ok(blocked.body.customer.blocked_at);
  assert.equal((await call('/profile', { method: 'GET', cookie: customer.cookie })).status, 401);
  assert.equal((await db.query('SELECT 1 FROM sessions WHERE account_id=$1', [customerId])).rowCount, 0);
  assert.equal((await db.query('SELECT 1 FROM password_resets WHERE account_id=$1', [customerId])).rowCount, 0);
  const refused = await signIn(customerEmail);
  assert.equal(refused.status, 403);
  assert.match(refused.body.error, /blocked/);
  assert.equal(refused.cookie, undefined);
  // A wrong password still looks like any wrong password.
  assert.equal((await call('/session', { body: { email: customerEmail, password: 'wrong-password-123' } })).status, 401);
  await db.query('DELETE FROM password_resets WHERE account_id=$1', [customerId]);
  await call('/password/request', { body: { email: customerEmail } });
  assert.equal((await db.query('SELECT 1 FROM password_resets WHERE account_id=$1', [customerId])).rowCount, 0, 'no reset mail while blocked');
  assert.equal((await call('/admin/customers/' + customerId + '/password-reset', { body: {}, cookie: owner })).status, 409);
  const detail = await call('/admin/customers/' + customerId, { method: 'GET', cookie: owner });
  assert.ok(detail.body.customer.blocked_at);
  const list = await call('/admin/customers?status=all&q=' + encodeURIComponent(customerEmail), { method: 'GET', cookie: owner });
  assert.ok(list.body.customers.find(row => row.id === customerId).blocked_at);

  // Allowing sign-in again restores access.
  const allowed = await call('/admin/customers/' + customerId + '/access', { body: { blocked: false }, cookie: owner });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.customer.blocked_at, null);
  assert.equal((await signIn(customerEmail)).status, 200);
});
