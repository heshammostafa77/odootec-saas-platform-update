import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { storeApp } from '../server/app.mjs';
import { connect } from '../server/db.mjs';
import { failureSummary, workOnce } from '../server/jobs.mjs';
import { email as mailFor } from '../server/mail.mjs';
import { hashPassword } from '../server/security.mjs';
import { codeFor, enrollAdmin, testMfaKey } from './mfa-helper.mjs';

test('failure summaries keep error codes and drop anything else', () => {
  assert.equal(failureSummary(Object.assign(new Error('421 Try again later for someone@example.test'),
    { code: 'ECONNECTION', responseCode: 421, response: '421 someone@example.test' })), 'ECONNECTION 421');
  assert.equal(failureSummary({ status: 502 }), '502');
  assert.equal(failureSummary({ code: 'bad value with spaces <a@b.c>' }), 'unknown');
  assert.equal(failureSummary(new TypeError('x')), 'TypeError');
  assert.equal(failureSummary(undefined), 'unknown');
});

test('invitation and alert emails link to the right pages', () => {
  const invite = mailFor('invite', { token: 't'.repeat(43), invitedBy: 'boss@example.test' }, 'https://store.example');
  assert.match(invite.text, /https:\/\/store\.example\/accept-invitation#t{43}/);
  assert.match(invite.text, /boss@example\.test invited you/);
  const joined = mailFor('admin-alert', { action: 'joined', actorEmail: 'boss@example.test', subjectEmail: 'new@example.test' }, 'https://store.example');
  assert.equal(joined.subject, 'A new OdooTec Store administrator joined');
  assert.match(joined.text, /https:\/\/store\.example\/admin\/administrators/);
  assert.equal(mailFor('admin-alert', { action: 'removed', subjectEmail: 'x@example.test' }, 'https://store.example').subject,
    'OdooTec Store administrator removed');
});

test('administrators invite, accept, revoke and remove other administrators', { skip: !process.env.STORE_TEST_DATABASE_URL }, async t => {
  // Its own database: test files run in parallel, and this test drains the email queue.
  const base = new URL(process.env.STORE_TEST_DATABASE_URL);
  const name = base.pathname.slice(1) + '_invitations';
  assert.match(name, /^[a-z0-9_]+$/);
  const setup = connect({ DATABASE_URL: base.href });
  await setup.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await setup.query(`CREATE DATABASE "${name}"`);
  await setup.end();
  const db = connect({ DATABASE_URL: Object.assign(new URL(base), { pathname: '/' + name }).href });
  t.after(() => db.end());
  await db.query(await readFile(new URL('../db/schema.psql', import.meta.url), 'utf8'));
  const env = { STORE_ORIGIN: 'http://127.0.0.1:4173', STORE_TRUST_PROXY: 'loopback', STORE_MFA_KEY: testMfaKey };
  const server = storeApp({ db, env }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  if (!server.listening) await once(server, 'listening');
  let ip = 0;
  const call = async (path, { method = 'GET', body, cookie } = {}) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      method, headers: { 'Content-Type': 'application/json', 'X-Store-Request': '1', 'X-Forwarded-For': '192.0.2.' + (++ip % 250),
        ...(cookie && { Cookie: cookie }) }, body: body && JSON.stringify(body) });
    return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0], body: await response.json().catch(() => null) };
  };
  const sent = [];
  const deliver = async (to, message) => sent.push({ to, subject: message.subject, text: message.text });
  const drain = async () => { while (await workOnce({ db, deliver, origin: env.STORE_ORIGIN, tenantAccessKey: 'local' })) {} };
  await drain();
  sent.length = 0;

  const run = randomUUID().slice(0, 8);
  const password = 'local-invite-test-password';
  const ownerEmail = 'owner-' + run + '@example.test', customerEmail = 'customer-' + run + '@example.test';
  const inviteeEmail = 'invitee-' + run + '@example.test', otherEmail = 'other-' + run + '@example.test';
  await db.query("INSERT INTO accounts(email,company,password_hash,role) VALUES ($1,'OdooTec',$2,'admin'),($3,'Customer Co',$2,'customer')",
    [ownerEmail, await hashPassword(password), customerEmail]);
  const signIn = async email => (await call('/session', { method: 'POST', body: { email, password } })).cookie;
  const owner = await signIn(ownerEmail);
  const { secret } = await enrollAdmin((path, body) => call(path, { method: 'POST', body, cookie: owner }));
  const post = (path, body, cookie = owner) => call(path, { method: 'POST', body, cookie });
  const anonymous = (path, body) => call(path, { method: 'POST', body });

  // Only verified administrators may invite, and inviting needs a current code.
  const customer = await signIn(customerEmail);
  assert.equal((await post('/admin/invitations', { email: inviteeEmail, code: '123456' }, customer)).status, 403);
  assert.equal((await post('/admin/invitations', { email: inviteeEmail })).status, 422);
  assert.equal((await post('/admin/invitations', { email: inviteeEmail, code: '000000' })).status, 422);
  assert.equal((await post('/admin/invitations', { email: 'not-an-email', code: codeFor(secret, 1) })).status, 422);
  // Customer and administrator accounts stay separate; existing administrators cannot be invited.
  const code = codeFor(secret, 1);
  const customerInvite = await post('/admin/invitations', { email: customerEmail, code });
  assert.equal(customerInvite.status, 409);
  assert.match(customerInvite.body.error, /customer account/);
  // A code works once: reusing it is refused. The test then resets last_step so each later
  // step-up can use the current code without waiting 30 seconds.
  const resetStep = () => db.query("UPDATE admin_mfa SET last_step=0,failed_attempts=0 WHERE account_id=(SELECT id FROM accounts WHERE email=$1)", [ownerEmail]);
  assert.equal((await post('/admin/invitations', { email: inviteeEmail, code })).status, 422);
  await resetStep();
  assert.equal((await post('/admin/invitations', { email: ownerEmail, code: codeFor(secret) })).status, 409);
  await resetStep();

  const invited = await post('/admin/invitations', { email: inviteeEmail.toUpperCase(), fullName: 'Ivy Invitee', code: codeFor(secret) });
  assert.equal(invited.status, 201, JSON.stringify(invited.body));
  assert.equal(invited.body.invitation.email, inviteeEmail);
  await drain();
  const inviteMail = sent.find(mail => mail.to === inviteeEmail);
  assert.equal(inviteMail.subject, 'You are invited to administer the OdooTec Store');
  const token = decodeURIComponent(inviteMail.text.match(/accept-invitation#([^\s]+)/)[1]);
  const { rows: [stored] } = await db.query('SELECT token_hash FROM admin_invitations WHERE email=$1', [inviteeEmail]);
  assert.notEqual(stored.token_hash, token);
  assert.equal((await db.query("SELECT payload FROM jobs WHERE kind='invite' AND payload::text LIKE $1", ['%' + token + '%'])).rowCount, 0);

  // The list shows the pending invitation; the history shows who invited whom.
  let team = await call('/admin/administrators', { cookie: owner });
  assert.equal(team.status, 200);
  assert.ok(team.body.administrators.some(row => row.email === ownerEmail && row.self && row.mfa_enrolled));
  const pending = team.body.invitations.find(row => row.email === inviteeEmail);
  assert.equal(pending.invited_by, ownerEmail);
  assert.ok(team.body.events.some(row => row.action === 'invited' && row.subject_email === inviteeEmail && row.actor_email === ownerEmail));
  assert.equal((await call('/admin/administrators', { cookie: customer })).status, 403);

  // Resending replaces the link: the first one stops working.
  const resent = await post('/admin/invitations/' + pending.id + '/resend', {});
  assert.equal(resent.status, 200);
  await drain();
  const newToken = decodeURIComponent(sent.filter(mail => mail.to === inviteeEmail).at(-1).text.match(/accept-invitation#([^\s]+)/)[1]);
  assert.notEqual(newToken, token);
  assert.equal((await anonymous('/invitations/lookup', { token })).status, 410);
  const lookup = await anonymous('/invitations/lookup', { token: newToken });
  assert.equal(lookup.status, 200);
  assert.deepEqual(lookup.body.invitation, { email: inviteeEmail, fullName: 'Ivy Invitee', invitedBy: ownerEmail });

  // Accepting creates an administrator who must set up an authenticator before any admin page opens.
  assert.equal((await anonymous('/invitations/accept', { token: newToken, fullName: 'Ivy', password: 'short' })).status, 422);
  assert.equal((await anonymous('/invitations/accept', { token: newToken, fullName: '', password })).status, 422);
  const accepted = await anonymous('/invitations/accept', { token: newToken, fullName: 'Ivy Invitee', password });
  assert.equal(accepted.status, 201);
  assert.equal(accepted.body.account.role, 'admin');
  assert.equal(accepted.body.mfa, 'required');
  const invitee = accepted.cookie;
  assert.equal((await call('/admin/requests', { cookie: invitee })).body.mfa, 'required');
  assert.equal((await call('/session', { cookie: invitee })).body.mfa.pending, true);
  assert.equal((await anonymous('/invitations/accept', { token: newToken, fullName: 'Again', password })).status, 410);
  const { secret: inviteeSecret } = await enrollAdmin((path, body) => post(path, body, invitee));
  assert.equal((await call('/admin/requests', { cookie: invitee })).status, 200);
  await drain();
  const joined = sent.filter(mail => mail.subject === 'A new OdooTec Store administrator joined');
  assert.deepEqual(joined.map(mail => mail.to).filter(to => [ownerEmail, inviteeEmail].includes(to)), [ownerEmail]);
  team = await call('/admin/administrators', { cookie: invitee });
  assert.ok(team.body.events.some(row => row.action === 'joined' && row.subject_email === inviteeEmail));
  assert.equal(team.body.invitations.filter(row => row.email === inviteeEmail).length, 0);

  // Revoked invitations no longer work.
  await resetStep();
  const second = await post('/admin/invitations', { email: otherEmail, code: codeFor(secret) });
  assert.equal(second.status, 201, JSON.stringify(second.body));
  await drain();
  const otherToken = decodeURIComponent(sent.filter(mail => mail.to === otherEmail).at(-1).text.match(/accept-invitation#([^\s]+)/)[1]);
  assert.equal((await call('/admin/invitations/' + second.body.invitation.id, { method: 'DELETE', cookie: owner })).status, 204);
  assert.equal((await anonymous('/invitations/accept', { token: otherToken, fullName: 'Other', password })).status, 410);

  // An invitation sent by an administrator who is later removed stops working (security audit run 5).
  const staleEmail = 'stale-' + run + '@example.test';
  await db.query('UPDATE admin_mfa SET last_step=0,failed_attempts=0 WHERE account_id=(SELECT id FROM accounts WHERE email=$1)', [inviteeEmail]);
  const stale = await post('/admin/invitations', { email: staleEmail, code: codeFor(inviteeSecret) }, invitee);
  assert.equal(stale.status, 201, JSON.stringify(stale.body));
  await drain();
  const staleToken = decodeURIComponent(sent.filter(mail => mail.to === staleEmail).at(-1).text.match(/accept-invitation#([^\s]+)/)[1]);
  assert.equal((await anonymous('/invitations/lookup', { token: staleToken })).status, 200, 'valid while the inviter is an administrator');

  // Removing: never yourself, needs a code, ends the sessions, and alerts the others and the person removed.
  const inviteeId = team.body.administrators.find(row => row.email === inviteeEmail).id;
  const ownerId = team.body.administrators.find(row => row.email === ownerEmail).id;
  assert.equal((await post('/admin/administrators/' + ownerId + '/remove', { code: codeFor(secret) })).status, 409);
  assert.equal((await post('/admin/administrators/' + inviteeId + '/remove', {})).status, 422);
  await resetStep();
  const removed = await post('/admin/administrators/' + inviteeId + '/remove', { code: codeFor(secret) });
  assert.equal(removed.status, 200);
  assert.equal((await call('/session', { cookie: invitee })).body.account, null);
  assert.equal((await call('/admin/requests', { cookie: invitee })).status, 403);
  assert.equal((await db.query('SELECT role FROM accounts WHERE id=$1', [inviteeId])).rows[0].role, 'customer');
  assert.equal((await anonymous('/invitations/lookup', { token: staleToken })).status, 410);
  assert.equal((await anonymous('/invitations/accept', { token: staleToken, fullName: 'Stale', password })).status, 410);
  assert.equal((await db.query('SELECT 1 FROM accounts WHERE email=$1', [staleEmail])).rowCount, 0);
  assert.ok((await db.query('SELECT revoked_at FROM admin_invitations WHERE email=$1', [staleEmail])).rows[0].revoked_at, 'revoked on removal');
  await drain();
  const removedMail = sent.filter(mail => mail.subject === 'OdooTec Store administrator removed').map(mail => mail.to);
  assert.ok(removedMail.includes(inviteeEmail));
  assert.ok(!removedMail.includes(ownerEmail));
  // The removed person keeps a customer account; their authenticator still guards it.
  const again = await signIn(inviteeEmail);
  assert.equal((await call('/subscriptions', { cookie: again })).status, 403);
  assert.equal((await post('/mfa/verify', { code: codeFor(inviteeSecret, 1) }, again)).status, 200);
  assert.equal((await call('/subscriptions', { cookie: again })).status, 200);
  assert.equal((await call('/admin/requests', { cookie: again })).status, 403);

  // A failing relay: the job keeps only the error code, admins see a banner, and giving up is reported.
  const pendingInvite = await post('/admin/invitations/' + (await (async () => {
    await resetStep();
    const made = await post('/admin/invitations', { email: 'mailfail-' + run + '@example.test', code: codeFor(secret) });
    assert.equal(made.status, 201);
    return made.body.invitation.id;
  })()) + '/resend', {});
  assert.equal(pendingInvite.status, 200);
  const failing = async () => { throw Object.assign(new Error('421 for mailfail@example.test'), { code: 'ECONNECTION', responseCode: 421 }); };
  const logged = [];
  const originalError = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  try { while (await workOnce({ db, deliver: failing, origin: env.STORE_ORIGIN, tenantAccessKey: 'local' })) {} }
  finally { console.error = originalError; }
  assert.ok(logged.some(line => line === 'Store job failed invite attempt 1 Email delivery failed: ECONNECTION 421'), logged.join('\n'));
  assert.ok(logged.every(line => !line.includes('@')));
  const { rows: failedJobs } = await db.query("SELECT error FROM jobs WHERE kind='invite' AND completed_at IS NULL");
  assert.deepEqual(failedJobs.map(row => row.error), ['Email delivery failed: ECONNECTION 421']);
  let health = (await call('/admin/requests', { cookie: owner })).body.mail;
  assert.deepEqual(health, { retrying: 1, failed: 0, lastError: 'Email delivery failed: ECONNECTION 421' });
  // After the last attempt the worker gives up and the banner counts it for 24 hours.
  await db.query("UPDATE jobs SET attempts=15,available_at=now() WHERE kind='invite' AND completed_at IS NULL");
  console.error = (...args) => logged.push(args.join(' '));
  try { while (await workOnce({ db, deliver: failing, origin: env.STORE_ORIGIN, tenantAccessKey: 'local' })) {} }
  finally { console.error = originalError; }
  assert.ok(logged.includes('Store job gave up invite after 16 attempts'));
  health = (await call('/admin/requests', { cookie: owner })).body.mail;
  assert.deepEqual(health, { retrying: 0, failed: 1, lastError: 'Email delivery failed: ECONNECTION 421' });
  assert.equal((await db.query("SELECT payload FROM jobs WHERE kind='invite' AND error IS NOT NULL")).rows[0].payload.token, undefined);
});
