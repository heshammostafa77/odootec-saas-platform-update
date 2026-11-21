import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { storeApp } from '../server/app.mjs';
import { connect } from '../server/db.mjs';
import { base32Decode, base32Encode, hotp, newRecoveryCodes, normalizeRecoveryCode, openSecret, sealSecret, verifyTotp } from '../server/mfa.mjs';
import { hashPassword } from '../server/security.mjs';
import { codeFor, enrollAdmin, testMfaKey } from './mfa-helper.mjs';

test('TOTP matches the RFC 6238 SHA-1 test vectors and refuses replays', () => {
  const seed = Buffer.from('12345678901234567890');
  for (const [time, expected] of [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'],
    [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130']])
    assert.equal(hotp(seed, Math.floor(time / 30)), expected.slice(2), String(time));
  assert.equal(base32Encode(Buffer.from('foobar')), 'MZXW6YTBOI');
  assert.deepEqual(base32Decode('MZXW6YTBOI'), Buffer.from('foobar'));
  const now = 59_000;
  assert.equal(verifyTotp(seed, '287082', 0, now), 1);
  assert.equal(verifyTotp(seed, '287 082', 0, now), 1);
  assert.equal(verifyTotp(seed, '287082', 1, now), null);
  assert.equal(verifyTotp(seed, '000000', 0, now), null);
  assert.equal(verifyTotp(seed, '28708', 0, now), null);
});

test('authenticator secrets are sealed per account and recovery codes normalize', () => {
  const key = Buffer.from(testMfaKey, 'base64');
  const secret = Buffer.from('secret-bytes-twenty!');
  const sealed = sealSecret(key, 'account-a', secret);
  assert.match(sealed, /^v1:/);
  assert.deepEqual(openSecret(key, 'account-a', sealed), secret);
  assert.throws(() => openSecret(key, 'account-b', sealed));
  assert.throws(() => openSecret(Buffer.alloc(32, 1), 'account-a', sealed));
  const codes = newRecoveryCodes();
  assert.equal(new Set(codes).size, 10);
  for (const code of codes) assert.match(code, /^[a-z2-7]{5}-[a-z2-7]{5}$/);
  assert.equal(normalizeRecoveryCode(' ABCDE-fghij '), 'abcdefghij');
});

test('Store admin APIs require a verified second factor', { skip: !process.env.STORE_TEST_DATABASE_URL }, async t => {
  const db = connect({ DATABASE_URL: process.env.STORE_TEST_DATABASE_URL });
  t.after(() => db.end());
  await db.query(await readFile(new URL('../db/schema.psql', import.meta.url), 'utf8'));
  // Trust X-Forwarded-For here so each request gets its own rate-limit bucket.
  const env = { STORE_ORIGIN: 'http://127.0.0.1:4173', STORE_TRUST_PROXY: 'loopback', STORE_MFA_KEY: testMfaKey };
  const servers = [storeApp({ db, env }), storeApp({ db, env: { ...env, STORE_MFA_KEY: '' } })].map(app => app.listen(0, '127.0.0.1'));
  for (const server of servers) { t.after(() => server.close()); if (!server.listening) await once(server, 'listening'); }
  let ip = 0;
  const request = (server = servers[0]) => async (path, { method = 'GET', body, cookie } = {}) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      method, headers: { 'Content-Type': 'application/json', 'X-Store-Request': '1', 'X-Forwarded-For': '198.51.100.' + (++ip % 250),
        ...(cookie && { Cookie: cookie }) }, body: body && JSON.stringify(body) });
    return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0], body: await response.json().catch(() => null) };
  };
  const call = request();
  const password = 'local-mfa-test-password';
  const adminEmail = 'mfa-' + randomUUID() + '@example.test';
  const customerEmail = 'mfa-customer-' + randomUUID() + '@example.test';
  await db.query("INSERT INTO accounts(email,company,password_hash,role) VALUES($1,'Store',$2,'admin'),($3,'Customer',$2,'customer')",
    [adminEmail, await hashPassword(password), customerEmail]);
  const signIn = async (email = adminEmail, as = call) => (await as('/session', { method: 'POST', body: { email, password } })).cookie;
  const post = cookie => (path, body) => call(path, { method: 'POST', body, cookie });

  // Signed in with a password only: admin APIs are closed and the session reports setup needed.
  const first = await signIn();
  assert.deepEqual((await call('/session', { cookie: first })).body.mfa, { configured: true, required: true, enrolled: false, verified: false, pending: true });
  // Customer APIs and the profile also wait for the second factor.
  assert.equal((await call('/profile', { cookie: first })).body.mfa, 'required');
  const closed = await call('/admin/requests', { cookie: first });
  assert.equal(closed.status, 403);
  assert.equal(closed.body.mfa, 'required');

  // A wrong first code does not enable anything; a correct one does and verifies this session.
  const setup = await post(first)('/mfa/setup', {});
  assert.equal((await post(first)('/mfa/enable', { code: codeFor(setup.body.secret, 5) })).status, 422);
  await db.query("DELETE FROM admin_mfa WHERE account_id=(SELECT id FROM accounts WHERE email=$1)", [adminEmail]);
  const { secret, recoveryCodes, enrollmentCode } = await enrollAdmin(post(first));
  const status = (await call('/session', { cookie: first })).body.mfa;
  const { enabledAt, ...rest } = status;
  assert.ok(Date.parse(enabledAt));
  assert.deepEqual(rest, { configured: true, required: true, enrolled: true, verified: true, pending: false, recoveryCodesRemaining: 10 });
  assert.equal((await call('/admin/requests', { cookie: first })).status, 200);
  assert.equal((await post(first)('/mfa/setup', {})).status, 409);
  const stored = (await db.query("SELECT secret_enc FROM admin_mfa WHERE account_id=(SELECT id FROM accounts WHERE email=$1)", [adminEmail])).rows[0];
  assert.ok(!stored.secret_enc.includes(secret));

  // A new sign-in must verify again. The code already used at enrollment is refused; the next one works.
  const second = await signIn();
  assert.equal((await call('/admin/requests', { cookie: second })).status, 403);
  assert.equal((await post(second)('/mfa/verify', { code: enrollmentCode })).status, 422);
  const verified = await post(second)('/mfa/verify', { code: codeFor(secret, 1) });
  assert.equal(verified.status, 200);
  assert.equal(verified.body.recoveryCodesRemaining, 10);
  assert.equal((await call('/admin/requests', { cookie: second })).status, 200);

  // Recovery codes work once, in any case or spacing.
  const third = await signIn();
  const recovered = await post(third)('/mfa/verify', { recoveryCode: recoveryCodes[0].toUpperCase() });
  assert.equal(recovered.status, 200);
  assert.equal(recovered.body.recoveryCodesRemaining, 9);
  const fourth = await signIn();
  assert.equal((await post(fourth)('/mfa/verify', { recoveryCode: recoveryCodes[0] })).status, 422);

  // Five failures in a row lock the account for 15 minutes, even for a correct code.
  // The reused recovery code above was the first; three more here, then the fifth.
  for (let attempt = 0; attempt < 3; attempt++)
    assert.equal((await post(fourth)('/mfa/verify', { code: '000000' })).status, 422);
  assert.equal((await post(fourth)('/mfa/verify', { code: '000000' })).status, 422);
  assert.equal((await post(fourth)('/mfa/verify', { recoveryCode: recoveryCodes[1] })).status, 429);
  assert.equal((await call('/admin/requests', { cookie: fourth })).status, 403);

  // A customer without an authenticator is fully signed in; codes are optional for customers.
  const customer = await signIn(customerEmail);
  assert.equal((await call('/session', { cookie: customer })).body.mfa.pending, false);
  assert.equal((await call('/subscriptions', { cookie: customer })).status, 200);
  assert.equal((await call('/admin/requests', { cookie: customer })).status, 403);
  // Without STORE_MFA_KEY admin pages stay locked.
  const noKey = request(servers[1]);
  const unconfigured = await signIn(adminEmail, noKey);
  assert.equal((await noKey('/mfa/verify', { method: 'POST', body: { code: '123456' }, cookie: unconfigured })).status, 503);
  assert.equal((await noKey('/admin/requests', { cookie: unconfigured })).status, 403);
  assert.equal((await noKey('/session', { cookie: unconfigured })).body.mfa.configured, false);
});
