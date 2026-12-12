import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { startExpiryFixture, template } from './expiry-fixture.mjs';

const [application, dbSocket, dbPort] = process.argv.slice(2);
assert(application && dbSocket.startsWith('/private/tmp/') && /^[0-9]+$/.test(dbPort),
  'Use the disposable database socket created by verify-expiry.sh');
const api = 'http://127.0.0.1:8080';
const connection = database => `Host=${dbSocket};Port=${dbPort};Database=${database};Username=expiry_tester`;
const token = randomBytes(32).toString('hex');
const children = [];
const fixture = await startExpiryFixture({ token });
const environment = {
  ...process.env,
  DEMOS_PILOT_CLUSTER: '1',
  DEMOS_PILOT_EXPIRY_FIXTURE: '1',
  DEMOS_PILOT_FIXTURE_LOCAL: '1',
  ConnectionStrings__Demos: connection('demos_expiry'),
  DemosEngine__BaseUrl: fixture.origin,
  DemosEngine__Token: token,
};

function run(args, overrides = {}) {
  const process = spawn('dotnet', [application, ...args], {
    env: { ...environment, ...overrides },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  process.log = '';
  for (const stream of [process.stdout, process.stderr]) {
    stream.on('data', chunk => { process.log = (process.log + chunk).slice(-4000); });
  }
  children.push(process);
  return process;
}

async function exited(child) {
  if (child.exitCode !== null || child.signalCode) return child.exitCode;
  const [code] = await once(child, 'exit');
  return code;
}

async function stop(child) {
  if (child.exitCode === null && !child.signalCode) child.kill();
  await exited(child);
}

async function waitFor(description, action, timeout = 45000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const result = await action();
    if (result) return result;
    await delay(100);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function request(path, expected = 200, body) {
  const response = await fetch(api + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(4000),
  });
  assert.equal(response.status, expected, path);
  const text = await response.text();
  return text ? JSON.parse(text) : undefined;
}

async function stats(id) {
  const response = await fetch(new URL(`/__expiry/${id}`, fixture.origin), {
    headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(4000),
  });
  assert.equal(response.status, 200);
  return response.json();
}

async function phase(path, target) {
  return waitFor(target, async () => {
    const current = await request(path);
    assert.notEqual(current.phase, 'failed');
    if (current.phase === target) return current;
  });
}

async function ensureFreePort() {
  const probe = createServer();
  probe.listen(8080, '127.0.0.1');
  await once(probe, 'listening');
  await new Promise(resolve => probe.close(resolve));
}

async function verify() {
  await ensureFreePort();
  const unsafe = run(['--migrate'], { ConnectionStrings__Demos: connection('demos') });
  assert.notEqual(await exited(unsafe), 0, 'expiry must reject the normal database name');
  assert.match(unsafe.log, /demos_expiry database/);
  console.log('PASS: ordinary database rejected before enabling expiry');

  const migration = run(['--migrate']);
  assert.equal(await exited(migration), 0, migration.log);
  const web = run([]);
  let worker = run(['--worker']);
  await waitFor('the loopback API', async () => {
    assert.equal(web.exitCode, null, web.log);
    assert.equal(worker.exitCode, null, worker.log);
    try { return (await fetch(api + '/healthz')).ok; }
    catch { return false; }
  });

  const scheduled = randomUUID();
  const control = randomUUID();
  const targetPath = `/api/pilot/demos/${scheduled}`;
  const expiryPath = targetPath + '/expiry';
  await request('/api/pilot/demos', 400, { id: randomUUID(), label: 'ordinary', template: 'demo:odoo@' + 'b'.repeat(40) });
  await request('/api/pilot/demos', 202, { id: scheduled, label: 'expiry-target', template });
  await request('/api/pilot/demos', 202, { id: control, label: 'expiry-control', template });
  await waitFor('both synthetic orders to be ready', async () =>
    (await request(targetPath)).status === 'ready' && (await request(`/api/pilot/demos/${control}`)).status === 'ready');
  await request(targetPath + '/lifecycle', 409, { action: 'suspend', requestId: randomUUID() });

  const policy = { expiresAfterSeconds: 3, graceSeconds: 8 };
  const scheduledState = await request(expiryPath, 202, policy);
  assert.equal(scheduledState.phase, 'waiting');
  const replay = await request(expiryPath, 202, policy);
  assert.equal(replay.expiresAt, scheduledState.expiresAt);
  await request(expiryPath, 409, { ...policy, graceSeconds: 9 });
  const waiting = await stats(scheduled);
  assert.equal(waiting.removeCalls, 0);
  assert(waiting.database && waiting.filestore);
  console.log('PASS: immutable expiry schedule, separate fixture files, and manual lifecycle guard');

  const suspended = await phase(expiryPath, 'suspended');
  assert(Date.parse(suspended.suspendedAt) >= Date.parse(scheduledState.expiresAt));
  assert.equal(Date.parse(suspended.deleteAfter) - Date.parse(suspended.suspendedAt), 8000);
  assert.equal((await request(targetPath)).status, 'suspended');
  await stop(worker);
  const grace = await stats(scheduled);
  assert.equal(grace.status, 'suspended');
  assert(grace.suspendCalls >= 2 && grace.removeCalls === 0 && grace.database && grace.filestore);
  worker = run(['--worker']);
  console.log('PASS: automatic suspension, grace retains files, and worker restarted');

  await phase(expiryPath, 'confirming-removal');
  const falseAbsence = await stats(scheduled);
  assert.equal(falseAbsence.deletes, 0, 'a single false 404 must not finish cleanup');
  assert(falseAbsence.database && falseAbsence.filestore);
  const deleted = await phase(expiryPath, 'deleted');
  assert(Date.parse(deleted.deletedAt) >= Date.parse(suspended.deleteAfter));
  assert.equal((await request(targetPath)).status, 'deleted');
  const cleaned = await stats(scheduled);
  assert.equal(cleaned.deletes, 1);
  assert(cleaned.removeCalls >= 2 && cleaned.absentReads >= 2);
  assert(Date.parse(cleaned.firstRemoveAt) >= Date.parse(suspended.deleteAfter));
  assert(!cleaned.database && !cleaned.filestore);
  await request(expiryPath, 202, policy);
  assert.equal((await stats(scheduled)).deletes, 1);
  const other = await stats(control);
  assert.equal(other.status, 'ready');
  assert(other.database && other.filestore && other.removeCalls === 0);
  console.log('PASS: false 404 rejected, lost removal reply recovered, both files removed once, other fixture preserved');
}

try {
  await verify();
} finally {
  for (const child of children) await stop(child);
  await fixture.close();
}
