import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { buildFailureKind, retryFields, retryState } from '../chart/app/saas-retry.mjs';
import { managedSaasRoutes, managedProjectSlug } from '../chart/app/managed-saas.mjs';
import { githubRoutes } from '../chart/app/github.mjs';

const at = minutes => new Date(Date.parse('2026-11-20T10:00:00.000Z') + minutes * 60000).toISOString();

test('build failures: code errors wait for an administrator, infrastructure retries', () => {
  assert.equal(buildFailureKind({ phase: 'failed', message: "odoo.tools.convert.ParseError: Field 'x' does not exist" }), 'needs-admin');
  assert.equal(buildFailureKind({ phase: 'rolled_back', message: 'Tests failed: test_invoice (construction_kit)' }), 'needs-admin');
  assert.equal(buildFailureKind({ phase: 'failed', message: 'Snapshot timed out after 10 minutes' }), 'retryable');
  assert.equal(buildFailureKind({ phase: 'failed', message: 'Build operation failed (503): /api/v1/namespaces/x/pods' }), 'retryable');
  assert.equal(buildFailureKind({ phase: 'superseded', message: '' }), 'retryable');
  assert.equal(buildFailureKind({ phase: 'recovery_required', message: 'timed out' }), 'needs-admin');
});

test('automatic retries back off 5, 15 and 30 minutes, then stop', () => {
  const failed = (retries, kind = 'retryable') => ({ saasPhase: 'failed', saasFailure: kind, saasRetries: String(retries), saasTimeline: JSON.stringify({ failed: at(0) }) });
  assert.deepEqual(retryState(failed(0), Date.parse(at(4))), { kind: 'retryable', retries: 0, max: 3, nextAt: at(5), due: false });
  assert.equal(retryState(failed(0), Date.parse(at(5))).due, true);
  assert.equal(retryState(failed(1)).nextAt, at(15));
  assert.equal(retryState(failed(2)).nextAt, at(30));
  assert.deepEqual(retryState(failed(3), Date.parse(at(999))), { kind: 'retryable', retries: 3, max: 3, nextAt: null, due: false });
  assert.equal(retryState(failed(0, 'needs-admin')).nextAt, null);
  assert.equal(retryState({ ...failed(0), saasRestore: '{}' }).nextAt, null);
  assert.equal(retryState({ saasPhase: 'failed' }).kind, 'needs-admin');
  assert.equal(retryState({ saasPhase: 'ready' }), null);
});

test('a retry keeps finished steps and records the attempt', () => {
  const data = { saasRetries: '1', saasTimeline: JSON.stringify({ capacity: at(1), repository: at(2), failed: at(20), retries: [{ at: at(10), mode: 'same', automatic: true }] }) };
  const automatic = retryFields(data, { automatic: true, mode: 'same', at: at(30) });
  assert.equal(automatic.saasRetries, '2');
  assert.equal(automatic.saasError, null);
  assert.equal(automatic.saasPhase, 'provisioning');
  const timeline = JSON.parse(automatic.saasTimeline);
  assert.equal(timeline.failed, undefined);
  assert.equal(timeline.repository, at(2));
  assert.deepEqual(timeline.retries.at(-1), { at: at(30), mode: 'same', automatic: true, failedAt: at(20) });
  assert.equal(retryFields(data, { automatic: false, mode: 'release', at: at(40) }).saasRetries, '0');
});

test('the internal API accepts POST /retry with a mode only', async () => {
  const seen = [];
  const route = managedSaasRoutes({ token: 'fixture', retry: async (id, input) => { seen.push([id, input]); return { status: 202, body: { status: 'provisioning' } }; } });
  const id = '498022f8-0b20-4793-b944-b1882bc7ef77';
  const call = async (method, body) => {
    let reply;
    const req = Object.assign((async function* () { if (body !== undefined) yield Buffer.from(JSON.stringify(body)); })(),
      { method, headers: { authorization: 'Bearer fixture', 'content-type': 'application/json' } });
    await route(req, new URL('http://x/api/internal/managed-saas/managed-' + id + '/retry'), (status, payload) => { reply = { status, payload }; });
    return reply;
  };
  assert.equal((await call('GET')).status, 405);
  assert.equal((await call('POST', { mode: 'everything' })).status, 422);
  assert.equal((await call('POST', { mode: 'same' })).status, 202);
  assert.deepEqual(seen, [[id, { mode: 'same' }]]);
});

// retryManaged through the real handler, with Kubernetes in memory.
function harness({ data, builds = [], wrap = k => k }) {
  const id = '3c1f7a20-5d4e-4b8a-9f61-2a7e0c9b4d11';
  const ns = '/api/v1/namespaces/test/configmaps';
  const name = 'project-' + managedProjectSlug(id);
  const maps = new Map([[name, { metadata: { name, resourceVersion: '1', labels: { 'hmlab.io/project-record': 'true' } },
    data: { name: managedProjectSlug(id), host: 'mango-test.example.test', branch: 'PRD', saasOrderId: id, saasPhase: 'failed', ...data } }]]);
  for (const build of builds) maps.set(build.id, { metadata: { name: build.id, resourceVersion: '1', labels: { 'hmlab.io/build-record': 'true' } },
    data: { state: JSON.stringify({ project: managedProjectSlug(id), environment: managedProjectSlug(id), branch: 'PRD', ...build }) } });
  const kubernetes = async (path, body, method = 'GET') => {
    const [base, query] = path.split('?');
    if (base === ns && method === 'GET') {
      const label = decodeURIComponent(query || '').split('=')[1]?.split('%3D')[0];
      return { status: 200, data: { items: [...maps.values()].filter(item => !label || item.metadata.labels?.[label] === 'true') } };
    }
    if (base === ns && method === 'POST') { maps.set(body.metadata.name, { ...body, metadata: { ...body.metadata, resourceVersion: '1' } }); return { status: 201, data: body }; }
    const item = maps.get(base.slice(ns.length + 1));
    if (!item) return { status: 404, data: null };
    if (method === 'PATCH') {
      if (body.metadata?.resourceVersion && body.metadata.resourceVersion !== item.metadata.resourceVersion) return { status: 409, data: null };
      const next = { ...item, metadata: { ...item.metadata, resourceVersion: String(Number(item.metadata.resourceVersion) + 1) },
        data: Object.fromEntries(Object.entries({ ...item.data, ...body.data }).filter(([, value]) => value !== null)) };
      maps.set(item.metadata.name, next);
      return { status: 200, data: next };
    }
    return { status: 200, data: item };
  };
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const handler = githubRoutes({ config: { owner: 'owner', origin: 'https://portal.example.test', provisioning: { namespace: 'test', baseDomain: 'example.test' } },
    credentials: { appId: '1', privateKey }, kubernetes: wrap(kubernetes), managedSaasEnabled: true });
  return { id, handler, record: () => maps.get(name).data, builds: () => [...maps.values()].filter(item => item.metadata.labels?.['hmlab.io/build-record']).map(item => JSON.parse(item.data.state)) };
}

test('an administrator retry re-runs a rolled-back first build for the same commit', async () => {
  const sha = 'a'.repeat(40);
  const h = harness({ data: { provisioned: 'true', saasRevision: sha, saasFailure: 'needs-admin', saasRetries: '3', saasError: 'ParseError',
    saasTimeline: JSON.stringify({ workload: at(1), failed: at(9) }) },
    builds: [{ id: 'build-' + 'b'.repeat(32), sha, phase: 'rolled_back', createdAt: at(2), updatedAt: at(9), backup: 'x', history: [] }] });
  const result = await h.handler.retryManaged(h.id, { mode: 'same' });
  assert.equal(result.status, 202);
  const record = h.record();
  assert.equal(record.saasPhase, 'provisioning');
  assert.equal(record.saasRetries, '0');
  assert.equal(record.saasError, undefined);
  assert.equal(JSON.parse(record.saasTimeline).workload, at(1));
  const queued = h.builds().filter(build => build.phase === 'queued');
  assert.equal(queued.length, 1);
  assert.equal(queued[0].sha, sha);
  assert.equal(queued[0].backup, undefined);
  assert.equal((await h.handler.retryManaged(h.id, { mode: 'same' })).status, 409, 'only a failed subscription is retried');
});

test('recovery_required, restores and unprovisioned release retries are refused', async () => {
  const sha = 'c'.repeat(40);
  const blocked = harness({ data: { provisioned: 'true', saasRevision: sha },
    builds: [{ id: 'build-' + 'd'.repeat(32), sha, phase: 'recovery_required', createdAt: at(2), updatedAt: at(9) }] });
  assert.equal((await blocked.handler.retryManaged(blocked.id, { mode: 'same' })).status, 409);
  const restore = harness({ data: { saasRestore: '{}' } });
  assert.equal((await restore.handler.retryManaged(restore.id, { mode: 'same' })).status, 409);
  const early = harness({ data: { saasFailure: 'retryable', saasTimeline: JSON.stringify({ capacity: at(1), failed: at(15) }) } });
  assert.equal((await early.handler.retryManaged(early.id, { mode: 'release' })).status, 409);
  const resumed = await early.handler.retryManaged(early.id, { mode: 'same' });
  assert.equal(resumed.status, 202);
  assert.equal(early.record().saasPhase, 'provisioning');
  assert.ok(early.record().saasAttemptAt, 'the 15-minute window restarts');
});

test('the step being retried is timed from the latest retry', async () => {
  const { saasSteps } = await import('../chart/app/saas-steps.mjs');
  const result = saasSteps({ data: { saasPhase: 'provisioning', saasCreatedAt: at(0), saasRevision: 'a'.repeat(40),
    saasTimeline: JSON.stringify({ capacity: at(1), repository: at(2), retries: [{ at: at(20), mode: 'same', automatic: true }] }) } });
  const workload = result.sections[0].steps.find(step => step.key === 'workload');
  assert.equal(workload.status, 'running');
  assert.equal(workload.startedAt, at(20));
  assert.deepEqual(result.retries, [{ at: at(20), automatic: true, mode: 'same' }]);
});

test('a managed password reset holds the subscription lock, so two cannot interleave', async () => {
  let release, reads = 0;
  const gate = new Promise(resolve => { release = resolve; });
  const h = harness({ data: { saasPhase: 'ready', provisioned: 'true' },
    wrap: k => async (path, ...rest) => { if (path.includes('/deployments/')) { reads++; await gate; } return k(path, ...rest); } });
  const first = h.handler.resetManagedPassword(h.id), second = h.handler.resetManagedPassword(h.id);
  for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 1, 'the second reset waits for the lock');
  release();
  assert.equal((await first).status, 409);
  assert.equal((await second).status, 409);
  assert.equal(reads, 2);
  assert.equal((await h.handler.resetManagedPassword('00000000-0000-4000-8000-000000000009')).status, 404);
});
