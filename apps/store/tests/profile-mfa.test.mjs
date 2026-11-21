import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { storeApp } from '../server/app.mjs';
import { connect } from '../server/db.mjs';
import { hashPassword } from '../server/security.mjs';
import { codeFor, enrollAdmin, testMfaKey } from './mfa-helper.mjs';

test('profile edits and optional customer sign-in codes; administrators keep theirs', { skip: !process.env.STORE_TEST_DATABASE_URL }, async t => {
  const db = connect({ DATABASE_URL: process.env.STORE_TEST_DATABASE_URL });
  t.after(() => db.end());
  await db.query(await readFile(new URL('../db/schema.psql', import.meta.url), 'utf8'));
  const env = { STORE_ORIGIN: 'http://127.0.0.1:4173', STORE_TRUST_PROXY: 'loopback', STORE_MFA_KEY: testMfaKey };
  const server = storeApp({ db, env }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  if (!server.listening) await once(server, 'listening');
  let ip = 0;
  const call = async (path, { method = 'GET', body, cookie } = {}) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      method, headers: { 'Content-Type': 'application/json', 'X-Store-Request': '1', 'X-Forwarded-For': '203.0.113.' + (++ip % 250),
        ...(cookie && { Cookie: cookie }) }, body: body && JSON.stringify(body) });
    return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0], body: await response.json().catch(() => null) };
  };
  const password = 'local-profile-test-password';
  const email = 'profile-' + randomUUID() + '@example.test';
  const adminEmail = 'profile-admin-' + randomUUID() + '@example.test';
  await db.query("INSERT INTO accounts(email,company,password_hash,role,full_name) VALUES($1,'Profile Co',$2,'customer','Pat Example'),($3,'Store',$2,'admin',NULL)",
    [email, await hashPassword(password), adminEmail]);
  const signIn = async (who = email) => call('/session', { method: 'POST', body: { email: who, password } });
  const post = cookie => (path, body) => call(path, { method: 'POST', body, cookie });

  // Profile: read-only email and role, created date, and the previous sign-in once there is one.
  const first = (await signIn()).cookie;
  let profile = await call('/profile', { cookie: first });
  assert.equal(profile.status, 200);
  assert.equal(profile.body.profile.email, email);
  assert.equal(profile.body.profile.role, 'customer');
  assert.equal(profile.body.profile.fullName, 'Pat Example');
  assert.ok(Date.parse(profile.body.profile.createdAt));
  assert.equal(profile.body.profile.previousSignInAt, null);
  assert.deepEqual(profile.body.mfa, { configured: true, required: false, enrolled: false, verified: false, pending: false });
  assert.equal((await call('/profile')).status, 401);

  // Only name and company change; the email and role in the body are ignored.
  const patch = body => call('/profile', { method: 'PATCH', body, cookie: first });
  assert.equal((await patch({ fullName: 'x'.repeat(101), company: 'Profile Co' })).status, 422);
  assert.equal((await patch({ fullName: 'Pat', company: 'P' })).status, 422);
  assert.equal((await patch({ fullName: 'Pat', company: 'Bad\nName' })).status, 422);
  assert.equal((await patch({ company: 'Profile Co' })).status, 422);
  const saved = await patch({ fullName: '  Pat Renamed ', company: ' Renamed Co ', email: 'other@example.test', role: 'admin' });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.profile, { fullName: 'Pat Renamed', company: 'Renamed Co' });
  const { rows: [row] } = await db.query('SELECT email,role,full_name,company FROM accounts WHERE email=$1', [email]);
  assert.deepEqual(row, { email, role: 'customer', full_name: 'Pat Renamed', company: 'Renamed Co' });
  assert.equal((await patch({ fullName: '', company: 'Renamed Co' })).body.profile.fullName, null);

  // Turning sign-in codes on: a wrong code enables nothing; the right one returns recovery codes.
  const setup = await post(first)('/mfa/setup', {});
  assert.equal(setup.status, 200);
  assert.match(setup.body.uri, /^otpauth:\/\/totp\/OdooTec%20Store%3Aprofile-/);
  assert.match(setup.body.qr, /^data:image\/svg\+xml;base64,/);
  assert.match(setup.body.secret, /^[A-Z2-7]{32}$/);
  assert.equal((await post(first)('/mfa/enable', { code: codeFor(setup.body.secret, 5) })).status, 422);
  assert.equal((await call('/profile', { cookie: first })).body.mfa.enrolled, false);
  // Keep the exact string: recomputing it later gives a new, unused code once the 30-second window rolls over.
  const enrollmentCode = codeFor(setup.body.secret);
  const enabled = await post(first)('/mfa/enable', { code: enrollmentCode });
  assert.equal(enabled.status, 200);
  assert.equal(enabled.body.recoveryCodes.length, 10);
  const { secret } = setup.body;
  const stored = (await db.query('SELECT secret_enc FROM admin_mfa WHERE account_id=(SELECT id FROM accounts WHERE email=$1)', [email])).rows[0];
  assert.match(stored.secret_enc, /^v1:/);
  assert.ok(!stored.secret_enc.includes(secret));
  profile = await call('/profile', { cookie: first });
  assert.equal(profile.body.mfa.enrolled, true);
  assert.equal(profile.body.mfa.recoveryCodesRemaining, 10);

  // The next sign-in asks for a code before any customer API answers.
  const second = await signIn();
  assert.equal(second.body.mfa, 'required');
  assert.equal((await call('/session', { cookie: second.cookie })).body.mfa.pending, true);
  for (const path of ['/subscriptions', '/profile']) {
    const blocked = await call(path, { cookie: second.cookie });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.mfa, 'required');
  }
  assert.equal((await post(second.cookie)('/mfa/disable', { code: codeFor(secret, 1) })).status, 403);
  assert.equal((await post(second.cookie)('/mfa/verify', { code: enrollmentCode })).status, 422); // used at enrollment
  assert.equal((await post(second.cookie)('/mfa/verify', { code: codeFor(secret, 1) })).status, 200);
  assert.equal((await call('/subscriptions', { cookie: second.cookie })).status, 200);
  assert.ok(Date.parse((await call('/profile', { cookie: second.cookie })).body.profile.previousSignInAt));

  // Moving to a new device needs a current code; the old one works until the new one is confirmed.
  const replace = post(second.cookie);
  assert.equal((await replace('/mfa/replace', { code: '000000' })).status, 422);
  assert.equal((await replace('/mfa/replace/confirm', { code: '123456' })).status, 409);
  const started = await replace('/mfa/replace', { recoveryCode: enabled.body.recoveryCodes[0] });
  assert.equal(started.status, 200);
  assert.notEqual(started.body.secret, secret);
  assert.equal((await replace('/mfa/replace/confirm', { code: codeFor(secret, -1) })).status, 422);
  const replaced = await replace('/mfa/replace/confirm', { code: codeFor(started.body.secret) });
  assert.equal(replaced.status, 200);
  assert.equal(replaced.body.recoveryCodes.length, 10);
  // Replacing signs out other sessions; the old recovery codes are gone.
  assert.equal((await call('/subscriptions', { cookie: first })).status, 401);
  const newSecret = started.body.secret;

  // Turning codes off needs a current code from the new device.
  const disable = post(second.cookie);
  assert.equal((await disable('/mfa/disable', {})).status, 422);
  assert.equal((await disable('/mfa/disable', { recoveryCode: enabled.body.recoveryCodes[1] })).status, 422);
  assert.equal((await disable('/mfa/disable', { code: codeFor(newSecret, 1) })).status, 200);
  assert.equal((await call('/profile', { cookie: second.cookie })).body.mfa.enrolled, false);
  const third = await signIn();
  assert.equal(third.body.mfa, undefined);
  assert.equal((await call('/subscriptions', { cookie: third.cookie })).status, 200);

  // Five wrong codes lock code attempts for 15 minutes, even a correct one.
  const again = await post(third.cookie)('/mfa/setup', {});
  await post(third.cookie)('/mfa/enable', { code: codeFor(again.body.secret) });
  for (let attempt = 0; attempt < 5; attempt++)
    assert.equal((await post(third.cookie)('/mfa/disable', { code: '000000' })).status, 422);
  assert.equal((await post(third.cookie)('/mfa/disable', { code: codeFor(again.body.secret, 1) })).status, 429);

  // Administrators cannot turn codes off, but can move to a new device and edit their profile.
  const admin = (await signIn(adminEmail)).cookie;
  const { secret: adminSecret } = await enrollAdmin(post(admin));
  const refused = await post(admin)('/mfa/disable', { code: codeFor(adminSecret, 1) });
  assert.equal(refused.status, 403);
  assert.match(refused.body.error, /must keep two-factor/);
  const adminProfile = await call('/profile', { cookie: admin });
  assert.equal(adminProfile.body.profile.role, 'admin');
  assert.equal(adminProfile.body.mfa.required, true);
  assert.equal((await call('/profile', { method: 'PATCH', body: { fullName: 'Store Admin', company: 'OdooTec' }, cookie: admin })).status, 200);
  const moved = await post(admin)('/mfa/replace', { code: codeFor(adminSecret, 1) });
  assert.equal(moved.status, 200);
  assert.equal((await post(admin)('/mfa/replace/confirm', { code: codeFor(moved.body.secret) })).status, 200);
  assert.equal((await call('/admin/requests', { cookie: admin })).status, 200);
});
