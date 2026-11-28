import assert from 'node:assert/strict';
import test from 'node:test';
import { client, databaseUrl, password, startPortal, testDb } from './helpers.mjs';

// Security audit run 5: a stranger who requests an account with a colleague's address and a password the stranger
// chose must not be able to have the colleague activate it by opening the mailed link.
test('confirming an account request needs the link and the password chosen in the request', { skip:!databaseUrl }, async t => {
  const db = await testDb('demos_signup_verification');
  t.after(() => db.end());
  const portal = await startPortal({ db, engine:null });
  t.after(portal.close);
  const { rows:[{ allowed_domain:domain }] } = await db.query('SELECT allowed_domain FROM settings');
  const victim = 'colleague@' + domain, strangerPassword = 'stranger-chosen-password';
  const tokenFor = async email => (await db.query(
    "SELECT payload->>'token' AS token FROM jobs WHERE kind='verify' AND payload->>'email'=$1 ORDER BY available_at DESC LIMIT 1", [email])).rows[0]?.token;

  const stranger = client(portal);
  assert.equal((await stranger.post('/accounts', { fullName:'Colleague', email:victim, password:strangerPassword })).status, 202);
  const token = await tokenFor(victim);
  const colleague = client(portal);
  assert.equal((await colleague.post('/accounts/verify', { token })).status, 422, 'the password is required');
  assert.equal((await colleague.post('/accounts/verify', { token, password })).status, 401, 'the colleague does not know the stranger\'s password');
  assert.equal((await db.query('SELECT 1 FROM accounts WHERE email=$1', [victim])).rowCount, 0, 'no account is created');

  // The requester's own confirmation still works, once.
  const confirmed = await stranger.post('/accounts/verify', { token, password:strangerPassword });
  assert.equal(confirmed.status, 201, JSON.stringify(confirmed.body));
  assert.equal(confirmed.body.status, 'pending');
  assert.equal((await stranger.post('/accounts/verify', { token, password:strangerPassword })).status, 410);
});

// Security audit run 7: at most 3 confirmation mails per address per hour, with the same answer every time.
test('sign-up sends at most 3 confirmation mails per address per hour', { skip:!databaseUrl }, async t => {
  const db = await testDb('demos_signup_mail_cap');
  t.after(() => db.end());
  const portal = await startPortal({ db, engine:null });
  t.after(portal.close);
  const { rows:[{ allowed_domain:domain }] } = await db.query('SELECT allowed_domain FROM settings');
  const target = 'flooded@' + domain, visitor = client(portal);
  for (let i = 0; i < 5; i++)
    assert.equal((await visitor.post('/accounts', { fullName:'Someone', email:target, password:'stranger-chosen-password' })).status, 202);
  const { rows:[{ n }] } = await db.query("SELECT count(*)::int AS n FROM jobs WHERE kind='verify' AND payload->>'email'=$1", [target]);
  assert.equal(n, 3);
  // An hour later the address can be asked again.
  await db.query("UPDATE pending_signups SET expires_at=expires_at-interval '1 hour' WHERE email=$1", [target]);
  assert.equal((await visitor.post('/accounts', { fullName:'Someone', email:target, password:'stranger-chosen-password' })).status, 202);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM jobs WHERE kind='verify' AND payload->>'email'=$1", [target])).rows[0].n, 4);
});
