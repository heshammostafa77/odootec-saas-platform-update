import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { storeApp } from '../server/app.mjs';
import { connect } from '../server/db.mjs';
import { workOnce } from '../server/jobs.mjs';
import { clearLicenceSuspension, expiryStage, extendGrace, licenceMode, licenceSweep } from '../server/licence.mjs';
import { email as mailFor } from '../server/mail.mjs';
import { hashPassword } from '../server/security.mjs';
import { enrollAdmin, testMfaKey } from './mfa-helper.mjs';

const day = 86400_000;

test('expiry notices go out at 14, 7 and 1 days before the end date', () => {
  const now = Date.parse('2026-11-18T00:00:00Z');
  const at = days => new Date(now + days * day).toISOString();
  assert.equal(expiryStage(at(30), now), null);
  assert.equal(expiryStage(at(14), now), 14);
  assert.equal(expiryStage(at(10), now), 14);
  assert.equal(expiryStage(at(7), now), 7);
  assert.equal(expiryStage(at(2), now), 7);
  assert.equal(expiryStage(at(0.5), now), 1);
  assert.equal(expiryStage(at(-1), now), null);
  assert.equal(licenceMode('enforce'), 'enforce');
  assert.equal(licenceMode(undefined), 'monitor');
  assert.equal(licenceMode('yes'), 'monitor');
});

test('licence emails state the count, the limit and the deadline, and carry no credentials', () => {
  const origin = 'https://store.example';
  const base = { company: 'Acme', solution: 'construction', deadline: '2026-11-25T10:00:00.000Z', password: 'secret-pass', accessToken: 'tok' };
  const warning = mailFor('licence-warning', { ...base, activeUsers: 7, seats: 5 }, origin);
  assert.match(warning.text, /Acme has 7 active Odoo users, but the Odoo Construction subscription includes 5 users/);
  assert.match(warning.text, /Deactivate 2 users/);
  assert.match(warning.text, /25 November 2026 at 10:00 UTC|25 November 2026, 10:00 UTC/);
  assert.match(warning.text, /https:\/\/store\.example\/account/);
  const expiry = mailFor('licence-expiry', { ...base, days: 7, expiresAt: '2026-11-25T10:00:00.000Z' }, origin);
  assert.equal(expiry.subject, 'Your Odoo subscription expires in 7 days');
  assert.doesNotMatch(expiry.text, /suspended on/, 'no separate suspension date when it equals the end date');
  assert.equal(mailFor('licence-expiry', { ...base, days: 1, expiresAt: base.deadline }, origin).subject, 'Your Odoo subscription expires in 1 day');
  const suspended = mailFor('licence-suspended', { ...base, reason: 'seats', activeUsers: 7, seats: 5 }, origin);
  assert.match(suspended.text, /still had 7 active Odoo users for 5 included users/);
  assert.match(mailFor('licence-suspended', { ...base, reason: 'expiry', expiresAt: base.deadline }, origin).text, /expired on .* and was not renewed/);
  for (const message of [warning, expiry, suspended]) assert.doesNotMatch(message.text + message.html, /secret-pass|tok\b|#access=/);
});

test('licence enforcement warns, clears, suspends after the grace period and respects overrides', { skip: !process.env.STORE_TEST_DATABASE_URL }, async t => {
  // Its own database: test files run in parallel, and this test drains the email queue.
  const base = new URL(process.env.STORE_TEST_DATABASE_URL);
  const name = base.pathname.slice(1) + '_licence';
  assert.match(name, /^[a-z0-9_]+$/);
  const setup = connect({ DATABASE_URL: base.href });
  await setup.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await setup.query(`CREATE DATABASE "${name}"`);
  await setup.end();
  const db = connect({ DATABASE_URL: Object.assign(new URL(base), { pathname: '/' + name }).href });
  t.after(() => db.end());
  await db.query(await readFile(new URL('../db/schema.psql', import.meta.url), 'utf8'));

  const password = 'local-licence-test-password';
  const hash = await hashPassword(password);
  const { rows: [customer] } = await db.query(
    "INSERT INTO accounts(email,company,password_hash) VALUES ('licence-customer@example.test','Acme',$1) RETURNING id", [hash]);
  await db.query("INSERT INTO accounts(email,company,password_hash,role) VALUES ('licence-admin@example.test','OdooTec',$1,'admin')", [hash]);
  const subscription = async (seats, status = 'ready') => {
    const id = randomUUID();
    await db.query(`INSERT INTO subscriptions(id,account_id,solution,term,seats,status,instance_id,instance_url,ready_at,company_name)
      VALUES ($1::uuid,$2,'construction',12,$3,$4,'managed-'||$1::text,'https://acme.example.test/',now(),'Acme')`, [id, customer.id, seats, status]);
    return id;
  };
  const seatsId = await subscription(5);
  const expiryId = await subscription(10);
  const retiredId = await subscription(1, 'retired');

  // Fake HMLAB provider: per-instance users and lifecycle; records actions. Never a real tenant.
  const tenants = new Map([[seatsId, { users: 7 }], [expiryId, { users: 2, expiresAt: Date.now() + 60 * day }], [retiredId, { users: 9 }]]
    .map(([id, value]) => ['managed-' + id, { suspended: false, expired: false, expiresAt: Date.now() + 200 * day, ...value }]));
  const actions = [];
  const provider = {
    users: async instance => {
      const tenant = tenants.get(instance);
      if (tenant.usersFail) throw Object.assign(Error('HMLAB request failed (502).'), { status: 502 });
      return { activeUsers: tenant.users, checkedAt: new Date().toISOString() };
    },
    lifecycle: async (instance, action) => {
      const tenant = tenants.get(instance);
      if (action) { actions.push([instance.slice(8), action]); tenant.suspended = action === 'suspend'; return { suspended: tenant.suspended }; }
      return { suspended: tenant.suspended, expired: tenant.expired, expiresAt: new Date(tenant.expiresAt).toISOString(), ready: !tenant.suspended };
    }
  };
  const sent = [];
  const deliver = async (to, message) => sent.push({ to, subject: message.subject, text: message.text });
  const drain = async () => { while (await workOnce({ db, deliver, origin: 'https://store.example', tenantAccessKey: 'local' })) {} };
  let offset = 0;
  const sweep = mode => licenceSweep({ db, provider, mode, now: () => Date.now() + offset });
  // Every subscription due now; the sweep checks each once, then reports nothing to do.
  const checkAll = async (mode = 'enforce') => {
    offset += 61_000;
    await db.query('UPDATE licence_checks SET checked_at=NULL');
    const run = sweep(mode);
    let count = 0;
    while (await run()) count++;
    await drain();
    return count;
  };
  const violations = async id => (await db.query(
    'SELECT reason,state,closed_reason,deadline,opened_at FROM licence_violations WHERE subscription_id=$1 ORDER BY opened_at', [id])).rows;
  const subjects = () => sent.splice(0).map(message => message.subject);

  // Monitor mode records users and expiry for the admin views but opens nothing and sends nothing.
  assert.equal(await checkAll('monitor'), 2, 'retired subscriptions are never checked');
  const { rows: [observed] } = await db.query('SELECT active_users,expires_at FROM licence_checks WHERE subscription_id=$1', [seatsId]);
  assert.equal(observed.active_users, 7);
  assert.ok(observed.expires_at);
  assert.deepEqual(await violations(seatsId), []);
  assert.deepEqual(subjects(), []);

  // Over the limit: one warning with a 7-day deadline; repeated checks do not repeat it.
  await checkAll();
  let [seats] = await violations(seatsId);
  assert.equal(seats.state, 'open');
  assert.ok(Math.abs(seats.deadline - seats.opened_at - 7 * day) < 5000);
  assert.deepEqual(sent.map(message => message.to), ['licence-customer@example.test']);
  assert.match(sent[0].text, /7 active Odoo users.*includes 5 users/);
  assert.deepEqual(subjects(), ['Your Odoo subscription has more users than it includes']);
  await checkAll();
  assert.deepEqual(subjects(), []);
  assert.deepEqual(await violations(retiredId), []);

  // Reduced to the limit before the deadline: cleared automatically, no suspension.
  tenants.get('managed-' + seatsId).users = 5;
  await checkAll();
  assert.deepEqual((await violations(seatsId)).map(v => [v.state, v.closed_reason]), [['cleared', 'fixed']]);

  // A new breach is a new violation with its own warning. An administrator extends the grace period.
  tenants.get('managed-' + seatsId).users = 8;
  await checkAll();
  assert.deepEqual(subjects(), ['Your Odoo subscription has more users than it includes']);
  await db.query("UPDATE licence_violations SET deadline=now()-interval '1 minute' WHERE subscription_id=$1 AND state='open'", [seatsId]);
  const [extended] = await extendGrace(db, seatsId, null, 3);
  assert.ok(Math.abs(Date.parse(extended.deadline) - Date.now() - 3 * day) < 60_000);
  await checkAll();
  assert.deepEqual(actions, [], 'an extended deadline does not suspend');

  // A failed user count never suspends, even after the deadline.
  await db.query("UPDATE licence_violations SET deadline=now()-interval '1 minute' WHERE subscription_id=$1 AND state='open'", [seatsId]);
  tenants.get('managed-' + seatsId).usersFail = true;
  await checkAll();
  assert.deepEqual(actions, []);
  assert.equal((await db.query('SELECT error FROM licence_checks WHERE subscription_id=$1', [seatsId])).rows[0].error, 'users');

  // Deadline passed and still over: suspended once through the lifecycle API, customer notified once.
  tenants.get('managed-' + seatsId).usersFail = false;
  await checkAll();
  assert.deepEqual(actions, [[seatsId, 'suspend']]);
  assert.equal((await violations(seatsId)).at(-1).state, 'suspended');
  const suspendedMail = sent.find(message => message.subject === 'Your Odoo subscription is suspended');
  assert.match(suspendedMail.text, /still had 8 active Odoo users for 5 included users/);
  subjects();
  await checkAll();
  assert.deepEqual(actions, [[seatsId, 'suspend']]);
  assert.deepEqual(subjects(), []);

  // Customer and administrator views show the counts and the warning state.
  const server = storeApp({ db, provider, env: { STORE_ORIGIN: 'http://127.0.0.1:4173', STORE_MFA_KEY: testMfaKey } }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  if (!server.listening) await once(server, 'listening');
  const call = async (path, { method = 'GET', body, cookie } = {}) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      method, headers: { 'Content-Type': 'application/json', 'X-Store-Request': '1', ...(cookie && { Cookie: cookie }) }, body: body && JSON.stringify(body) });
    return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0], body: await response.json().catch(() => null) };
  };
  const signIn = async email => (await call('/session', { method: 'POST', body: { email, password } })).cookie;
  const customerCookie = await signIn('licence-customer@example.test');
  const mine = (await call('/subscriptions', { cookie: customerCookie })).body.subscriptions;
  const mineSeats = mine.find(row => row.id === seatsId);
  assert.equal(mineSeats.licence.activeUsers, 8);
  assert.deepEqual(mineSeats.licence.violations.map(v => [v.reason, v.state]), [['seats', 'suspended']]);
  assert.equal(mine.find(row => row.id === retiredId).licence, null);
  const admin = await signIn('licence-admin@example.test');
  await enrollAdmin((path, body) => call(path, { method: 'POST', body, cookie: admin }));
  const list = (await call('/admin/customers?status=all', { cookie: admin })).body.customers[0].instances;
  const listed = list.find(row => row.id === seatsId);
  assert.equal(listed.activeUsers, 8);
  assert.equal(listed.seats, 5);
  assert.deepEqual(listed.licence.map(v => [v.reason, v.state]), [['seats', 'suspended']]);
  assert.equal(list.find(row => row.id === retiredId).activeUsers, null);
  const flagged = (await call('/admin/customers?status=licence', { cookie: admin })).body.customers;
  assert.deepEqual(flagged[0].instances.map(row => row.id), [seatsId], 'the Licence issues filter lists only breaching subscriptions');
  const detail = (await call('/admin/customers/' + customer.id, { cookie: admin })).body.subscriptions.find(row => row.id === seatsId);
  assert.equal(detail.licence.violations[0].state, 'suspended');
  assert.equal((await call('/admin/subscriptions/' + seatsId + '/licence', { method: 'POST', cookie: admin, body: { action: 'extend', days: 7 } })).status, 409,
    'a suspended violation is resumed, not extended');
  assert.equal((await call('/admin/subscriptions/' + seatsId + '/licence', { method: 'POST', cookie: admin, body: { action: 'extend', days: 500 } })).status, 422);
  assert.equal((await call('/admin/subscriptions/' + seatsId + '/licence', { method: 'POST', cookie: customerCookie, body: { action: 'extend', days: 7 } })).status, 403);

  // Administrator resumes: the licence suspension is lifted; a persisting breach starts a new warning.
  const resumed = await call('/admin/subscriptions/' + seatsId + '/lifecycle', { method: 'POST', cookie: admin, body: { action: 'resume' } });
  assert.equal(resumed.status, 202);
  assert.deepEqual((await violations(seatsId)).at(-1).closed_reason, 'resumed');
  await checkAll();
  assert.deepEqual(subjects(), ['Your Odoo subscription has more users than it includes']);
  const extendedByAdmin = await call('/admin/subscriptions/' + seatsId + '/licence', { method: 'POST', cookie: admin, body: { action: 'extend', days: 7 } });
  assert.equal(extendedByAdmin.status, 200);
  assert.equal(extendedByAdmin.body.violations[0].reason, 'seats');

  // Expiry: notices at the 14- and 7-day stages, each once; renewal clears the warning.
  const expiry = tenants.get('managed-' + expiryId);
  expiry.expiresAt = Date.now() + 10 * day;
  await checkAll();
  assert.deepEqual(subjects(), ['Your Odoo subscription expires in 14 days']);
  await checkAll();
  assert.deepEqual(subjects(), []);
  expiry.expiresAt = Date.now() + 5 * day;
  await db.query("UPDATE licence_violations SET expires_at=$2 WHERE subscription_id=$1 AND reason='expiry'", [expiryId, new Date(expiry.expiresAt)]);
  await checkAll();
  assert.deepEqual(subjects(), ['Your Odoo subscription expires in 7 days']);
  expiry.expiresAt = Date.now() + 365 * day;
  await checkAll();
  assert.deepEqual((await violations(expiryId)).map(v => [v.state, v.closed_reason]), [['cleared', 'renewed']]);
  assert.deepEqual(subjects(), []);

  // Late first notice: a week of grace even though the end date is tomorrow; then suspension if not renewed.
  expiry.expiresAt = Date.now() + 0.5 * day;
  await checkAll();
  assert.deepEqual(subjects(), ['Your Odoo subscription expires in 1 day']);
  const [, late] = await violations(expiryId);
  assert.ok(Math.abs(late.deadline - late.opened_at - 7 * day) < 5000);
  expiry.expired = true;
  expiry.expiresAt = Date.now() - day;
  await checkAll();
  assert.deepEqual(actions.filter(([id]) => id === expiryId), [], 'no suspension before the grace deadline');
  await db.query("UPDATE licence_violations SET deadline=now()-interval '1 minute' WHERE subscription_id=$1 AND state='open'", [expiryId]);
  await checkAll();
  assert.deepEqual(actions.filter(([id]) => id === expiryId), [[expiryId, 'suspend']]);
  const expired = sent.splice(0);
  assert.deepEqual(expired.map(message => message.subject), ['Your Odoo subscription is suspended']);
  assert.match(expired[0].text, /expired on .* and was not renewed/);

  // Retired subscriptions: open violations close and queued licence emails are never sent.
  await clearLicenceSuspension(db, expiryId);
  expiry.suspended = false;
  await checkAll();
  assert.equal(subjects().length, 0, 'still expired, but the expiry notice stage has passed');
  tenants.get('managed-' + seatsId).users = 9;
  await db.query("INSERT INTO jobs(kind,dedupe_key,payload) SELECT 'licence-warning','licence-warning:test',json_build_object('subscriptionId',subscription_id,'violationId',id) FROM licence_violations WHERE subscription_id=$1 AND state='open'", [seatsId]);
  await db.query("UPDATE subscriptions SET status='retired' WHERE id IN ($1,$2)", [seatsId, expiryId]);
  await checkAll();
  assert.deepEqual(subjects(), []);
  assert.ok((await violations(seatsId)).every(v => v.state === 'cleared'));
  assert.ok((await violations(expiryId)).every(v => v.state === 'cleared'));
  assert.equal((await db.query("SELECT count(*)::int AS n FROM jobs WHERE kind LIKE 'licence-%' AND completed_at IS NULL")).rows[0].n, 0);
});
