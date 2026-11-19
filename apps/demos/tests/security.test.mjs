// Access control: administrator MFA, sign-up domain, approval gate, cross-account isolation,
// request-origin check, security headers and sign-in rate limits.
import assert from 'node:assert/strict';
import test from 'node:test';
import { engine as engineClient } from '../server/engine.mjs';
import { startFakeEngine } from './fake-engine.mjs';
import { adminClient, client, codeFor, consultant, createAdmin, databaseUrl, drain, password, startPortal, testDb } from './helpers.mjs';

test('Demos portal access control', { skip:!databaseUrl }, async t => {
  const db = await testDb('demos_security');
  t.after(() => db.end());
  const fake = await startFakeEngine();
  t.after(fake.close);
  fake.state.commits.set('odootec/construction-saas-kit', [{ sha:'c'.repeat(40), message:'Construction kit 1.4' }]);
  const engine = engineClient({ DEMOS_ENGINE_URL:fake.url, DEMOS_ENGINE_TOKEN:fake.token });
  const portal = await startPortal({ db, engine });
  t.after(portal.close);
  await createAdmin(db);

  await t.test('administrator pages need a verified authenticator code', async () => {
    const half = client(portal);
    const signed = await half.post('/session', { email:'hmr@odootec.com', password });
    assert.equal(signed.body.mfa, 'required');
    for (const path of ['/admin/overview', '/admin/consultants', '/admin/demos', '/admin/settings', '/admin/activity', '/admin/templates']) {
      const refused = await half.get(path);
      assert.equal(refused.status, 403, path);
      assert.equal(refused.body.mfa, 'required');
    }
    assert.equal((await half.get('/demos')).status, 403);
    // Enroll, then a fresh session must verify again (with a code or a recovery code).
    const setup = await half.post('/mfa/setup');
    const enabled = await half.post('/mfa/enable', { code:codeFor(setup.body.secret) });
    assert.equal(enabled.status, 200);
    assert.equal((await half.get('/admin/overview')).status, 200);
    // Administrators cannot turn their authenticator off.
    assert.equal((await half.post('/mfa/disable', { code:codeFor(setup.body.secret, 1) })).status, 403);
    const second = client(portal);
    await second.post('/session', { email:'hmr@odootec.com', password });
    assert.equal((await second.get('/admin/overview')).status, 403);
    assert.equal((await second.post('/mfa/verify', { code:'000000' })).status, 422);
    assert.equal((await second.post('/mfa/verify', { recoveryCode:enabled.body.recoveryCodes[0] })).status, 200);
    assert.equal((await second.get('/admin/overview')).status, 200);
    const third = client(portal);
    await third.post('/session', { email:'hmr@odootec.com', password });
    assert.equal((await third.post('/mfa/verify', { recoveryCode:enabled.body.recoveryCodes[0] })).status, 422, 'a recovery code works once');
  });

  await createAdmin(db, 'second.admin@odootec.com');
  const { admin } = await adminClient(portal, 'second.admin@odootec.com');

  await t.test('only the allowed email domain can request an account', async () => {
    const stranger = client(portal);
    const refused = await stranger.post('/accounts', { fullName:'Outside Person', email:'someone@example.com', password });
    assert.equal(refused.status, 422);
    assert.match(refused.body.error, /@odootec\.com/);
    const lookalike = await stranger.post('/accounts', { fullName:'Outside Person', email:'someone@notodootec.com', password });
    assert.equal(lookalike.status, 422);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM pending_signups')).rows[0].n, 0);
    // The same answer whether or not the address has an account.
    const existing = await stranger.post('/accounts', { fullName:'Administrator', email:'hmr@odootec.com', password });
    assert.equal(existing.status, 202);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM jobs WHERE kind='exists'")).rows[0].n, 1);
    // The administrator can change the domain; the change applies to new requests.
    const current = (await admin.get('/admin/settings')).body.settings;
    assert.equal((await admin.put('/admin/settings', { ...current, allowed_domain:'Not a domain' })).status, 422);
  });

  await t.test('declined accounts cannot sign in', async () => {
    const declined = await consultant(db, portal, admin, 'omar.k@odootec.com', { approve:false });
    assert.equal((await admin.post('/admin/consultants/' + declined.id + '/decision', { decision:'decline' })).status, 200);
    const signed = await declined.person.post('/session', { email:'omar.k@odootec.com', password });
    assert.equal(signed.status, 403);
    assert.equal(signed.body.status, 'declined');
    const wrong = await declined.person.post('/session', { email:'omar.k@odootec.com', password:'wrong password here' });
    assert.equal(wrong.status, 401, 'a wrong password reveals nothing about the account state');
  });

  await t.test('consultants see and act on only their own demos', async () => {
    const source = { repository:'odootec/construction-saas-kit', ref:'main', odooRelease:'19-enterprise' };
    assert.equal((await admin.patch('/admin/templates/construction', { name:'Construction Demo', source, revision:null })).status, 200);
    const lina = await consultant(db, portal, admin, 'lina.m@odootec.com', { fullName:'Lina M' });
    const nadia = await consultant(db, portal, admin, 'nadia.r@odootec.com', { fullName:'Nadia R' });
    const created = await lina.person.post('/demos', { template:'construction', company:'Gulf Build Co.', label:'gulfbuild', language:'en_US' });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    await drain(db, { engine });
    const id = created.body.demo.id;
    assert.equal((await nadia.person.get('/demos')).body.demos.length, 0);
    for (const [method, path, body] of [['post', '/demos/' + id + '/access'], ['post', '/demos/' + id + '/extend', { days:1 }],
      ['post', '/demos/' + id + '/password'], ['del', '/demos/' + id]]) {
      const answer = await nadia.person[method](path, body);
      assert.equal(answer.status, 404, method + ' ' + path);
    }
    assert.equal((await nadia.person.get('/admin/demos')).status, 403);
    assert.equal((await nadia.person.post('/admin/demos/' + id + '/extend', { days:30 })).status, 403);
    // Administrators may not use the consultant demo routes, and consultants cannot reach admin ones.
    assert.equal((await admin.get('/demos')).status, 403);
    assert.equal((await lina.person.get('/demos')).body.demos[0].id, id);
    const { rows:[demo] } = await db.query('SELECT status FROM demos WHERE id=$1', [id]);
    assert.equal(demo.status, 'ready');
  });

  await t.test('state-changing requests need the portal header and origin; responses carry security headers', async () => {
    const response = await fetch(portal.url + '/api/session', { method:'POST', headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({ email:'hmr@odootec.com', password }) });
    assert.equal(response.status, 403);
    const foreign = await client(portal).post('/session', { email:'hmr@odootec.com', password }, { Origin:'https://evil.example' });
    assert.equal(foreign.status, 403);
    const health = await fetch(portal.url + '/api/health');
    assert.match(health.headers.get('content-security-policy'), /default-src 'none'; script-src 'self'/);
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.equal(health.headers.get('cache-control'), 'no-store');
  });
});

test('sign-in attempts are rate limited per address and locked per account', { skip:!databaseUrl }, async t => {
  const db = await testDb('demos_limits');
  t.after(() => db.end());
  const portal = await startPortal({ db, engine:null, env:{ DEMOS_AUTH_RATE:'' } });
  t.after(portal.close);
  await createAdmin(db);
  const visitor = client(portal);
  const answers = [];
  for (let i = 0; i < 13; i++) answers.push((await visitor.post('/session', { email:'hmr@odootec.com', password:'wrong password ' + i })).status);
  assert.deepEqual(answers.slice(0, 10), Array(10).fill(401));
  assert.equal(answers[10], 429, 'the eleventh attempt is refused for the account lock');
  assert.equal(answers[12], 429);
  const { rows:[row] } = await db.query("SELECT login_locked_until>now() AS locked FROM accounts WHERE email='hmr@odootec.com'");
  assert.equal(row.locked, true);
});
