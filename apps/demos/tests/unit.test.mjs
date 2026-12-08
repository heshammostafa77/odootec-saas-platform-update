// Checks that need no database: engine client rules, email content, theme assets and the chart.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { engine, engineHost, recentErrors, validLabel } from '../server/engine.mjs';
import { failureSummary } from '../server/jobs.mjs';
import { email } from '../server/mail.mjs';
import { startFakeEngine } from './fake-engine.mjs';

const file = path => fileURLToPath(new URL(path, import.meta.url));

test('address labels follow the engine rule', () => {
  for (const ok of ['emaar-lettings', 'gulfbuild', 'a1b', 'test-hr-1a2b']) assert.ok(validLabel(ok), ok);
  for (const bad of ['ab', 'portal', 'www', 'api', 'admin', 'mail', 'app', 'saas-x1', 'xn--abc', '-abc', 'abc-', 'ABC', 'a'.repeat(31), 'a_b', undefined])
    assert.ok(!validLabel(bad), String(bad));
});

test('engine host and recent errors are read defensively', () => {
  assert.equal(engineHost({ host:'gulfbuild.demos.odootec.com' }), 'gulfbuild.demos.odootec.com');
  assert.equal(engineHost({ url:'https://gulfbuild.demos.odootec.com/web/login' }), 'gulfbuild.demos.odootec.com');
  assert.equal(engineHost({ host:'evil.example/path' }), null);
  assert.equal(engineHost({}), null);
  assert.deepEqual(recentErrors({ logs:'INFO ok\n2026 ERROR db: boom\nWARNING x\nTraceback (most recent call last):' }),
    ['2026 ERROR db: boom', 'Traceback (most recent call last):']);
  assert.deepEqual(recentErrors({ lines:['ERROR a', { message:'CRITICAL b' }, 7] }), ['ERROR a', 'CRITICAL b']);
  assert.deepEqual(recentErrors(null), []);
});

test('the engine client refuses insecure URLs and sends the bearer token and Idempotency-Key', async t => {
  assert.equal(engine({}), null);
  assert.throws(() => engine({ DEMOS_ENGINE_URL:'http://engine.example.com', DEMOS_ENGINE_TOKEN:'x', NODE_ENV:'production' }), /HTTPS or an in-cluster/);
  assert.ok(engine({ DEMOS_ENGINE_URL:'http://demos-engine-internal.demos-engine.svc:8081', DEMOS_ENGINE_TOKEN:'x', NODE_ENV:'production' }));
  const fake = await startFakeEngine();
  t.after(fake.close);
  const wrong = engine({ DEMOS_ENGINE_URL:fake.url, DEMOS_ENGINE_TOKEN:'wrong' });
  await assert.rejects(wrong.packages(), error => error.status === 403);
  const right = engine({ DEMOS_ENGINE_URL:fake.url, DEMOS_ENGINE_TOKEN:fake.token });
  assert.deepEqual((await right.packages()).releases[0].id, '19-enterprise');
  assert.equal(await right.source('hr'), null, '404 from /source means not pinned');
  assert.equal(await right.addressAvailable('taken-name'), false);
  await assert.rejects(right.status('00000000-0000-0000-0000-000000000000'), error => error.status === 404);
  await assert.rejects(right.savePackage('hr', { name:'HR', source:{ repository:'x/y', ref:'main', odooRelease:'19-enterprise' }, revision:null, pad:'x'.repeat(17000) }),
    error => error.status === 413);
});

test('emails link back to the portal and never include the engine', () => {
  const origin = 'https://portal.demos.odootec.com';
  const verify = email('verify', { token:'t'.repeat(43) }, origin);
  assert.match(verify.text, /https:\/\/portal\.demos\.odootec\.com\/verify-email#t{43}/);
  const warning = email('expiry-warning', { company:'Gulf Build Co.', host:'gulfbuild.demos.odootec.com', expiresAt:'2026-11-27T10:00:00Z', graceDays:2 }, origin);
  assert.match(warning.subject, /^Your demo expires on 27 November 2026/);
  assert.match(warning.text, /deleted 2 days later/);
  assert.match(email('approval-request', { subjectEmail:'a@odootec.com', fullName:'<b>A</b>' }, origin).html, /&lt;b&gt;A&lt;\/b&gt;/);
  assert.throws(() => email('nope', {}, origin));
  assert.equal(failureSummary({ status:503, detail:'secret@example.com' }), '503');
});

test('the theme tokens, fonts and logo are identical to the Store console', () => {
  for (const name of ['tokens.css', 'odootec-logo.png', 'fonts/plus-jakarta-sans-latin-wght.woff2', 'fonts/cormorant-garamond-latin-600.woff2'])
    assert.ok(readFileSync(file('../src/console/' + name)).equals(readFileSync(file('../../store/src/console/' + name))), name);
});

test('the chart publishes only the portal host and keeps Secrets as references', () => {
  const values = readFileSync(file('../chart/values.yaml'), 'utf8');
  for (const secret of ['odootec-demos-session', 'odootec-demos-mfa', 'odootec-demos-smtp', 'demos-provider']) assert.match(values, new RegExp(secret));
  assert.match(values, /listener: https-demos/);
  assert.match(values, /host: portal\.demos\.dev\.odootec\.com/);
  assert.doesNotMatch(values, /password:|token:\s*\S{8,}/i);
});

test('demo creation time runs from the request to ready, or counts while creating', async () => {
  const { creationTime, formatDuration } = await import('../src/creation-time.js');
  assert.equal(formatDuration(42_000), '42 s');
  assert.equal(formatDuration(4 * 60_000 + 12_000), '4 min 12 s');
  assert.equal(formatDuration(5 * 60_000), '5 min');
  assert.equal(formatDuration(65 * 60_000), '1 h 5 min');
  assert.equal(formatDuration(-1), '');
  const created_at = '2026-11-23T10:00:00Z';
  assert.deepEqual(creationTime({ status:'ready', created_at, ready_at:'2026-11-23T10:03:40Z' }), { label:'3 min 40 s', pending:false });
  assert.deepEqual(creationTime({ status:'stopped', created_at, ready_at:'2026-11-23T10:03:40Z' }), { label:'3 min 40 s', pending:false }, 'kept after the demo stops');
  assert.deepEqual(creationTime({ status:'provisioning', created_at, ready_at:null }, Date.parse('2026-11-23T10:02:00Z')), { label:'2 min so far', pending:true });
  assert.equal(creationTime({ status:'failed', created_at, ready_at:null }), null, 'a failed demo never became ready');
  assert.equal(creationTime({ status:'ready', created_at:null }), null);
});

test('sign-in returns only to an allowed page of this portal (QA report D-02)', async () => {
  const { afterSignIn } = await import('../src/sign-in-return.js');
  assert.equal(afterSignIn(true, '?next=%2Fadmin%2Fdemos'), '/admin/demos');
  assert.equal(afterSignIn(true, '?next=%2Fprofile'), '/profile');
  assert.equal(afterSignIn(true, '?next=%2Ftemplates'), '/admin', 'consultant pages send an administrator home');
  assert.equal(afterSignIn(false, '?next=%2Ftemplates'), '/templates');
  assert.equal(afterSignIn(false, '?next=%2Fadmin%2Fdemos'), '/', 'admin pages send a consultant home');
  for (const next of ['//evil.example', 'https://evil.example/admin', '/\\evil.example', '/admin?x=1', 'admin', ''])
    assert.equal(afterSignIn(true, '?next=' + encodeURIComponent(next)), '/admin', next);
  assert.equal(afterSignIn(false, ''), '/');
});
