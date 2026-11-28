import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { storeApp } from '../server/app.mjs';
import { connect } from '../server/db.mjs';
import { workOnce } from '../server/jobs.mjs';
import { email } from '../server/mail.mjs';
import { hashPassword } from '../server/security.mjs';

test('sign-up answers the same for new and existing emails and only the emailed link creates the account (L5)',
  { skip: !process.env.STORE_TEST_DATABASE_URL }, async t => {
  const db = connect({ DATABASE_URL: process.env.STORE_TEST_DATABASE_URL });
  t.after(() => db.end());
  await db.query(await readFile(new URL('../db/schema.psql', import.meta.url), 'utf8'));
  const env = { STORE_ORIGIN: 'http://127.0.0.1:4173', STORE_TRUST_PROXY: 'loopback', STORE_PREVIEW: 'false', STORE_ACCEPT_REQUESTS: 'true' };
  const server = storeApp({ db, env }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  let ip = 0;
  const post = async (path, body) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Store-Request': '1', 'X-Forwarded-For': '192.0.2.' + (++ip % 250) },
      body: JSON.stringify(body) });
    return { status: response.status, cookie: response.headers.get('set-cookie'), body: await response.json().catch(() => null) };
  };
  const tokenFor = async address => (await db.query(
    "SELECT payload->>'token' AS token FROM jobs WHERE kind='verify' AND payload->>'email'=$1 ORDER BY available_at DESC LIMIT 1", [address])).rows[0]?.token;
  const password = 'local-signup-password-1', other = 'local-signup-password-2';

  // An existing account and a fresh address get byte-identical answers and no session.
  const existing = 'existing-' + randomUUID() + '@example.test', fresh = 'fresh-' + randomUUID() + '@example.test';
  await db.query("INSERT INTO accounts(email,company,password_hash) VALUES($1,'Existing',$2)", [existing, await hashPassword(password)]);
  const a = await post('/accounts', { email: existing, company: 'Probe', password: other });
  const b = await post('/accounts', { email: fresh, company: 'Fresh Co', password });
  for (const r of [a, b]) { assert.equal(r.status, 202); assert.deepEqual(r.body, { status: 'verify' }); assert.equal(r.cookie, null); }
  assert.equal((await db.query('SELECT 1 FROM accounts WHERE email=$1', [fresh])).rowCount, 0, 'no account before the link is used');
  // The existing account is untouched and its owner gets one notice per hour, not a token.
  assert.equal((await db.query('SELECT 1 FROM pending_signups WHERE email=$1', [existing])).rowCount, 0);
  await post('/accounts', { email: existing, company: 'Probe', password: other });
  assert.equal((await db.query("SELECT 1 FROM jobs WHERE kind='exists' AND payload->>'email'=$1", [existing])).rowCount, 1);
  assert.equal((await post('/session', { email: existing, password })).status, 200);

  // The link plus the chosen password creates the account, signs in once, and cannot be reused.
  const token = await tokenFor(fresh);
  assert.equal((await post('/accounts/verify', { token: 'x', password })).status, 422);
  assert.equal((await post('/accounts/verify', { token: 'A'.repeat(43), password })).status, 410);
  assert.equal((await post('/accounts/verify', { token })).status, 422, 'the password is required');
  const wrong = await post('/accounts/verify', { token, password: other });
  assert.equal(wrong.status, 401); assert.equal(wrong.cookie, null);
  assert.equal((await db.query('SELECT 1 FROM accounts WHERE email=$1', [fresh])).rowCount, 0, 'a wrong password creates nothing');
  const verified = await post('/accounts/verify', { token, password });
  assert.equal(verified.status, 201, 'a wrong attempt leaves the link usable');
  assert.match(verified.cookie, /odootec-store=/);
  assert.deepEqual({ email: verified.body.account.email, company: verified.body.account.company, role: verified.body.account.role },
    { email: fresh, company: 'Fresh Co', role: 'customer' });
  assert.equal((await post('/accounts/verify', { token, password })).status, 410);

  // Pre-hijack (audit run 5): a stranger signs up with the victim's address and a password the stranger chose. The
  // victim opens the mailed link but does not know that password, so no account exists that the stranger can use.
  const victim = 'victim-' + randomUUID() + '@example.test';
  await post('/accounts', { email: victim, company: 'Attacker', password: other });
  const attackerToken = await tokenFor(victim);
  assert.equal((await post('/accounts/verify', { token: attackerToken, password })).status, 401);
  assert.equal((await db.query('SELECT 1 FROM accounts WHERE email=$1', [victim])).rowCount, 0);
  assert.equal((await post('/session', { email: victim, password: other })).status, 401, 'the stranger cannot sign in');
  // The victim's own request still works, and drops the stranger's pending request.
  await post('/accounts', { email: victim, company: 'Victim', password });
  const victimToken = await tokenFor(victim);
  assert.notEqual(attackerToken, victimToken);
  assert.equal((await post('/accounts/verify', { token: victimToken, password })).status, 201);
  assert.equal((await post('/accounts/verify', { token: attackerToken, password: other })).status, 410, 'other pending sign-ups for the address are dropped');
  assert.equal((await post('/session', { email: victim, password })).status, 200);
  assert.equal((await post('/session', { email: victim, password: other })).status, 401);

  // Expired links stop working, and the worker does not mail a link that can no longer be used.
  const late = 'late-' + randomUUID() + '@example.test';
  await post('/accounts', { email: late, company: 'Late', password });
  const lateToken = await tokenFor(late);
  await db.query("UPDATE pending_signups SET expires_at=now()-interval '1 second' WHERE email=$1", [late]);
  assert.equal((await post('/accounts/verify', { token: lateToken, password })).status, 410);
  const sent = [];
  const deliver = async (to, message) => sent.push({ to, subject: message.subject });
  while (await workOnce({ db, deliver, origin: env.STORE_ORIGIN, tenantAccessKey: 'local' })) {}
  assert.ok(sent.some(m => m.to === existing && /Someone tried/.test(m.subject)));
  assert.ok(!sent.some(m => m.to === late), 'expired verification is not mailed');
  assert.ok(!sent.some(m => m.to === fresh), 'a used verification link is not mailed afterwards');
  assert.equal((await db.query("SELECT count(*)::int AS n FROM jobs WHERE kind IN ('verify','exists') AND payload<>'{}'")).rows[0].n, 0,
    'tokens are cleared from the queue after handling');
});

test('verification and notice emails point to the right pages', () => {
  const verify = email('verify', { token: 't'.repeat(43) }, 'https://store.example');
  assert.match(verify.text, /https:\/\/store\.example\/verify-email#t{43}/);
  const notice = email('exists', {}, 'https://store.example');
  assert.match(notice.text, /forgot-password/);
  assert.match(notice.html, />Sign in</);
  assert.doesNotMatch(notice.text, /verify-email/);
});

test('the SMTP transport greets with the Store hostname and requires TLS in production', async () => {
  const { default: nodemailer } = await import('nodemailer');
  const { smtpOptions } = await import('../server/mail.mjs');
  const env = { SMTP_URL:'smtp://smtp-relay.example:587', STORE_ORIGIN:'https://store.example.com', NODE_ENV:'production' };
  const transport = nodemailer.createTransport(smtpOptions(env));
  assert.equal(transport.transporter.options.host, 'smtp-relay.example');
  assert.equal(transport.transporter.options.port, 587);
  assert.equal(transport.transporter.options.name, 'store.example.com');
  assert.equal(transport.transporter.options.requireTLS, true);
  assert.equal(transport.transporter.options.connectionTimeout, 10000);
});
