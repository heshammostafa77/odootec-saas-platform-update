import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { demosApp } from '../server/app.mjs';
import { workOnce } from '../server/jobs.mjs';
import { base32Decode, currentStep, hotp } from '../server/mfa.mjs';
import { hashPassword } from '../server/security.mjs';

export const databaseUrl = process.env.DEMOS_TEST_DATABASE_URL;
// A fixed key for disposable test databases only.
export const testMfaKey = Buffer.alloc(32, 9).toString('base64');
export const codeFor = (secret, offset = 0) => hotp(base32Decode(secret), currentStep() + offset);
export const password = 'correct horse battery staple';

// Each test file gets its own schema, so files can run in parallel against one database.
export async function testDb(schema) {
  const setup = new pg.Pool({ connectionString:databaseUrl, max:1 });
  await setup.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE; CREATE SCHEMA ${schema}`);
  await setup.end();
  const db = new pg.Pool({ connectionString:databaseUrl, options:'-c search_path=' + schema, max:6 });
  await db.query(await readFile(new URL('../db/schema.psql', import.meta.url), 'utf8'));
  return db;
}

export async function startPortal({ db, engine, env = {} }) {
  const origin = 'http://127.0.0.1:4174';
  const server = demosApp({ db, engine, env:{ DEMOS_ORIGIN:origin, DEMOS_MFA_KEY:testMfaKey, DEMOS_DOMAIN:'demos.example.test', DEMOS_AUTH_RATE:'1000', DEMOS_SESSION_KEY:'test-only-session-key-0123456789abcdef', ...env } }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { url:'http://127.0.0.1:' + server.address().port, origin, close:() => new Promise(resolve => server.close(resolve)) };
}

// A browser-like client with its own cookie jar.
export function client(portal) {
  let cookie = '';
  async function call(method, path, body, headers = {}) {
    const response = await fetch(portal.url + '/api' + path, {
      method, headers:{ 'X-Demos-Request':'1', Origin:portal.origin, ...(body !== undefined && { 'Content-Type':'application/json' }),
        ...(cookie && { Cookie:cookie }), ...headers },
      body:body === undefined ? undefined : JSON.stringify(body)
    });
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    const text = await response.text();
    // JSON answers are parsed; anything else (a CSV export, a plain 202) is returned as text.
    const json = (response.headers.get('content-type') || '').includes('application/json');
    return { status:response.status, body:text ? (json ? JSON.parse(text) : text) : null, headers:response.headers };
  }
  return {
    get:(path, headers) => call('GET', path, undefined, headers),
    post:(path, body = {}, headers) => call('POST', path, body, headers),
    patch:(path, body) => call('PATCH', path, body),
    put:(path, body) => call('PUT', path, body),
    del:(path, body) => call('DELETE', path, body)
  };
}

export async function createAdmin(db, email = 'hmr@odootec.com') {
  const { rows:[row] } = await db.query(
    "INSERT INTO accounts(email,full_name,password_hash,role,status) VALUES ($1,'Administrator',$2,'admin','active') RETURNING id", [email, await hashPassword(password)]);
  return row.id;
}

// Sign in as the administrator and enroll Google Authenticator; returns the client and the secret.
export async function adminClient(portal, email = 'hmr@odootec.com') {
  const admin = client(portal);
  const signed = await admin.post('/session', { email, password });
  assert.equal(signed.status, 200, JSON.stringify(signed.body));
  assert.equal(signed.body.mfa, 'required');
  const setup = await admin.post('/mfa/setup');
  assert.equal(setup.status, 200, JSON.stringify(setup.body));
  assert.match(setup.body.uri, /^otpauth:\/\/totp\/OdooTec%20Demos%3A/);
  const enabled = await admin.post('/mfa/enable', { code:codeFor(setup.body.secret) });
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
  assert.equal(enabled.body.recoveryCodes.length, 10);
  return { admin, secret:setup.body.secret, recoveryCodes:enabled.body.recoveryCodes };
}

// Request an account, confirm it from the queued email, and (optionally) approve it.
export async function consultant(db, portal, admin, email, { approve = true, fullName = 'Sara Consultant' } = {}) {
  const person = client(portal);
  const started = await person.post('/accounts', { fullName, email, password });
  assert.equal(started.status, 202, JSON.stringify(started.body));
  const { rows:[job] } = await db.query("SELECT payload->>'token' AS token FROM jobs WHERE kind='verify' AND payload->>'email'=$1", [email]);
  const verified = await person.post('/accounts/verify', { token:job.token, password });
  assert.equal(verified.status, 201, JSON.stringify(verified.body));
  assert.equal(verified.body.status, 'pending');
  const { rows:[account] } = await db.query('SELECT id FROM accounts WHERE email=$1', [email]);
  if (approve) {
    const decision = await admin.post('/admin/consultants/' + account.id + '/decision', { decision:'approve' });
    assert.equal(decision.status, 200, JSON.stringify(decision.body));
    const signed = await person.post('/session', { email, password });
    assert.equal(signed.status, 200, JSON.stringify(signed.body));
  }
  return { person, id:account.id };
}

// Run due jobs until the queue has nothing due (bounded).
export async function drain(db, options, limit = 50) {
  for (let i = 0; i < limit; i++) {
    if (!await workOnce({ db, ...options })) return i;
    await db.query('UPDATE jobs SET available_at=now() WHERE completed_at IS NULL');
  }
  return limit;
}
