// QA report v2.0 (2026-12-07): D-03 reset mails are capped per account, D-04 an unknown address gets
// no reset link, D-01 the app page is never stored by the browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { RESET_MAILS_PER_HOUR } from '../server/app.mjs';
import { digest } from '../server/security.mjs';
import { client, createAdmin, databaseUrl, password, startPortal, testDb } from './helpers.mjs';

test('password reset mails are capped per account and unknown addresses get none', { skip:!databaseUrl }, async t => {
  const db = await testDb('password_reset_test');
  const portal = await startPortal({ db });
  t.after(async () => { await portal.close(); await db.end(); });
  const id = await createAdmin(db, 'reset@odootec.com');
  const visitor = client(portal);
  // The request answers 202 with a plain-text body, so it is sent without the JSON client.
  const ask = email => fetch(portal.url + '/api/password/request', { method:'POST',
    headers:{ 'X-Demos-Request':'1', Origin:portal.origin, 'Content-Type':'application/json' }, body:JSON.stringify({ email }) });
  const mails = async email => (await db.query("SELECT count(*)::int AS n FROM jobs WHERE kind='reset' AND payload->>'email'=$1", [email])).rows[0].n;

  // Unknown address: the same answer, but no link and no mail.
  assert.equal((await ask('nobody@odootec.com')).status, 202);
  assert.equal(await mails('nobody@odootec.com'), 0);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM password_resets')).rows[0].n, 0);

  // Known address: the same answer every time, but only RESET_MAILS_PER_HOUR mails an hour, even all at once.
  const answers = await Promise.all(Array.from({ length:RESET_MAILS_PER_HOUR + 5 }, () => ask('Reset@OdooTec.com')));
  assert.deepEqual(answers.map(answer => answer.status), Array(RESET_MAILS_PER_HOUR + 5).fill(202));
  assert.equal(await mails('reset@odootec.com'), RESET_MAILS_PER_HOUR);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM password_resets WHERE account_id=$1', [id])).rows[0].n, RESET_MAILS_PER_HOUR);

  // An hour later a new mail can be sent again.
  await db.query("UPDATE password_resets SET created_at=now()-interval '61 minutes'");
  assert.equal((await ask('reset@odootec.com')).status, 202);
  assert.equal(await mails('reset@odootec.com'), RESET_MAILS_PER_HOUR + 1);

  // The newest link still works, and using it signs in with the new password.
  const { rows:[newest] } = await db.query('SELECT token_hash FROM password_resets ORDER BY created_at DESC LIMIT 1');
  const { rows:links } = await db.query("SELECT payload->>'token' AS token FROM jobs WHERE kind='reset'");
  const latest = links.find(link => digest(link.token) === newest.token_hash);
  assert.equal((await visitor.post('/password/reset', { token:latest.token, password:password + ' new' })).status, 204);
  assert.equal((await visitor.post('/session', { email:'reset@odootec.com', password:password + ' new' })).status, 200);
});

test('the app page is never stored by the browser', { skip:!databaseUrl }, async t => {
  const db = await testDb('page_cache_test');
  const portal = await startPortal({ db });
  t.after(async () => { await portal.close(); await db.end(); });
  for (const path of ['/', '/admin/demos', '/index.html']) {
    const response = await fetch(portal.url + path);
    if (response.status === 404) continue; // no built dist/ in this checkout
    assert.equal(response.headers.get('cache-control'), 'no-store', path);
  }
});
