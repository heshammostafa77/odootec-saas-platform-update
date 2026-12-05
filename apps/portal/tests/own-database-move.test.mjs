// Moving a SaaS client off its shared server onto a cluster of its own (own-database-move.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { provisionProject, ownProductionDatabase } from '../chart/app/project-workload.mjs';
import { buildLock } from '../chart/app/builds.mjs';
import { databaseTarget } from '../chart/app/shared-database.mjs';
import { moveCandidate } from '../chart/app/shared-database-move.mjs';
import { inMoveWindow, nextMoveWindow, ownDatabaseMover, ownMoveActive, ownMoveCleanupDue, ownMoveEligible, ownMoveLock, ownMoveState,
  ownPodSpec, scheduleOwnMove } from '../chart/app/own-database-move.mjs';

const project = 'saas-d6ba33f23980410e9dfd55724';
const nsName = 'hmlab-projects';
const cnpg = '/apis/postgresql.cnpg.io/v1/namespaces/' + nsName + '/';
const ownPath = cnpg + 'clusters/' + project + '-db';
const sharedPath = cnpg + 'clusters/saas-db-1';
const databasePath = cnpg + 'databases/' + project + '-db';
const deploymentPath = '/apis/apps/v1/namespaces/' + nsName + '/deployments/' + project + '-odoo';
const jobPath = '/apis/batch/v1/namespaces/' + nsName + '/jobs/' + project + '-db-move-own';
const policies = '/apis/networking.k8s.io/v1/namespaces/' + nsName + '/networkpolicies/';
const claims = '/api/v1/namespaces/' + nsName + '/persistentvolumeclaims/';
const secrets = '/api/v1/namespaces/' + nsName + '/secrets/';
const sizing = { odooCpuMillis: 1000, odooMemoryMiB: 1024, postgresCpuMillis: 2000, postgresMemoryMiB: 1024, databaseGiB: 2, backupGiB: 2 };
const config = { owner: 'admin', origin: 'https://portal', saasSharedDatabase: { enabled: true, provisionNew: true },
  provisioning: { namespace: nsName, odooImage: 'odoo:20', databaseInstances: 1, buildsEnabled: true, storageClass: 'hmlab-lvm', storageSize: '2Gi',
    buildBackupSize: '2Gi', proxy: { mode: 'envoy-only' } } };
const ready = { name: project, saasOrderId: 'o1', saasPhase: 'ready', provisioned: 'true', odooVersion: '20.0', proxyMode: 'envoy-only',
  saasSizing: JSON.stringify(sizing), sharedDatabase: 'saas-db-1' };
const pilot = data => ({ project, stateName: 'project-' + project, host: 'client-3.test', workloadNamespace: nsName,
  workloadDeployment: project + '-odoo', record: { data } });

// Renders a client's Deployment as provisionProject does, on its shared server or on its own cluster.
async function rendered(data) {
  const objects = [];
  const api = async (path, body, method) => {
    if (method === 'PATCH') return { status: 200, data: {} };
    if (body) { objects.push(body); return { status: 201, data: body }; }
    if (path === sharedPath) return { status: 200, data: { metadata: { resourceVersion: '1' }, spec: { managed: { roles: [] } } } };
    return { status: 404, data: {} };
  };
  await provisionProject(api, config, pilot(data), 'key');
  return objects;
}
const deployment = objects => objects.find(object => object.kind === 'Deployment');
const odoo = spec => spec.containers.find(container => container.name === 'odoo');

test('a client moved to its own database runs Odoo exactly as one created there', async () => {
  const shared = deployment(await rendered(ready));
  const own = await rendered({ ...ready, sharedDatabase: '' });
  const moved = ownPodSpec(shared.spec.template.spec, project, project + '-shared-db');
  for (const field of ['env', 'args', 'command', 'startupProbe', 'readinessProbe', 'image'])
    assert.deepEqual(odoo(moved)[field], odoo(deployment(own).spec.template.spec)[field], field);
  assert.deepEqual(ownPodSpec(moved, project, project + '-shared-db'), moved, 'applying it twice changes nothing');
  const unknown = structuredClone(shared.spec.template.spec);
  odoo(unknown).command = ['/bin/sh', '-c', 'something else'];
  assert.throws(() => ownPodSpec(unknown, project, project + '-shared-db'), /Odoo command/);
  // The Cluster, policy and rollback volume are those provisionProject makes for a client on its own database.
  const made = ownProductionDatabase(config, pilot(ready));
  const cluster = own.find(object => object.kind === 'Cluster');
  assert.deepEqual(made.cluster.spec, cluster.spec);
  assert.deepEqual(made.policy.spec, own.find(object => object.kind === 'NetworkPolicy' && object.metadata.name === project + '-db').spec);
  assert.deepEqual(made.backups.spec, own.find(object => object.kind === 'PersistentVolumeClaim').spec);
});

test('the move runs only in the nightly window, 00:00 to 02:00 Saudi time', () => {
  assert.equal(inMoveWindow(Date.parse('2026-12-05T20:59:00Z')), false);
  assert.equal(inMoveWindow(Date.parse('2026-12-05T21:00:00Z')), true);
  assert.equal(inMoveWindow(Date.parse('2026-12-05T22:29:00Z')), true);
  assert.equal(inMoveWindow(Date.parse('2026-12-05T22:30:00Z')), false, 'none starts in the last 30 minutes');
  assert.equal(nextMoveWindow(Date.parse('2026-12-05T14:00:00Z')), '2026-12-05T21:00:00.000Z');
  assert.equal(nextMoveWindow(Date.parse('2026-12-05T23:00:00Z')), '2026-12-06T21:00:00.000Z');
});

test('only a ready client on a shared Production server can be scheduled; seats move only above 15', () => {
  const now = Date.parse('2026-12-05T14:00:00Z');
  assert.equal(ownMoveEligible(ready), true);
  for (const extra of [{ sharedDatabase: '' }, { sharedDatabase: 'saas-staging-db-1' }, { saasPhase: 'provisioning' }, { deleting: 'true' },
    { saasRetirement: '{}' }, { sharedDatabaseMove: JSON.stringify({ phase: 'copying' }) }])
    assert.equal(ownMoveEligible({ ...ready, ...extra }), false, JSON.stringify(extra));
  const admin = scheduleOwnMove(ready, { reason: 'admin' }, now);
  assert.equal(admin.status, 202);
  assert.deepEqual(admin.state, { phase: 'scheduled', reason: 'admin', from: 'saas-db-1', requestedAt: '2026-12-05T14:00:00.000Z', windowAt: '2026-12-05T21:00:00.000Z' });
  assert.equal(scheduleOwnMove(ready, { reason: 'seats', seats: 15 }, now).changed, false);
  assert.equal(scheduleOwnMove(ready, { reason: 'seats', seats: 16 }, now).state.seats, 16);
  const scheduled = { ...ready, ownDatabaseMove: JSON.stringify(admin.state) };
  assert.equal(scheduleOwnMove(scheduled, { reason: 'admin' }, now).changed, false, 'asking twice keeps the first request');
  assert.equal(scheduleOwnMove({ ...ready, sharedDatabase: '' }, { reason: 'admin' }, now).status, 409);
  assert.equal(scheduleOwnMove(ready, { reason: 'other' }, now).status, 422);
  // A client that left a shared server is never moved back onto one by the listed-clients mover.
  assert.equal(moveCandidate({ ...ready, sharedDatabase: '', ownDatabaseMove: JSON.stringify({ phase: 'done' }) }), false);
});

// A small API server for the whole move.
function apiServer(before) {
  const store = new Map();
  let version = 1;
  const put = (path, object) => store.set(path, { ...object, metadata: { ...object.metadata, uid: 'uid-' + version, resourceVersion: String(version++), generation: 1 } });
  put(sharedPath, { metadata: { name: 'saas-db-1' }, spec: { imageName: 'pg:18', managed: { roles: [{ name: 'saas_d6ba33f23980410e9dfd55724', ensure: 'present' }] } },
    status: { readyInstances: 2 } });
  put(databasePath, { metadata: { name: project + '-db', labels: { 'hmlab.io/project': project } }, spec: { cluster: { name: 'saas-db-1' } } });
  put(secrets + project + '-shared-db', { metadata: { name: project + '-shared-db', labels: { 'hmlab.io/project': project } } });
  put(policies + project + '-shared-db-access', { metadata: { name: project + '-shared-db-access', labels: { 'hmlab.io/project': project } } });
  put(policies + project + '-job-db', { metadata: { name: project + '-job-db', labels: { 'hmlab.io/project': project } } });
  put(deploymentPath, { ...before, spec: { ...before.spec, replicas: 1 }, status: { availableReplicas: 1, observedGeneration: 1 } });
  const pods = { running: true };
  const api = async (path, body, method = body ? 'POST' : 'GET') => {
    if (method === 'GET' && path.includes('/pods?')) return { status: 200, data: { items: pods.running ? [{}] : [] } };
    if (method === 'GET') return store.has(path) ? { status: 200, data: structuredClone(store.get(path)) } : { status: 404, data: {} };
    if (method === 'POST') {
      const at = path + '/' + body.metadata.name;
      if (store.has(at)) return { status: 409, data: {} };
      put(at, structuredClone(body));
      return { status: 201, data: store.get(at) };
    }
    if (method === 'PATCH') {
      const current = store.get(path);
      if (!current) return { status: 404, data: {} };
      if (body.metadata?.resourceVersion && body.metadata.resourceVersion !== current.metadata.resourceVersion) return { status: 409, data: {} };
      const annotations = { ...current.metadata.annotations, ...body.metadata?.annotations };
      for (const [key, value] of Object.entries(annotations)) if (value === null) delete annotations[key];
      const template = body.spec?.template ? { ...current.spec.template, spec: { ...current.spec.template.spec, ...body.spec.template.spec } } : current.spec?.template;
      const next = { ...current, metadata: { ...current.metadata, annotations, resourceVersion: String(version++) },
        spec: { ...current.spec, ...body.spec, ...(template && { template }) } };
      store.set(path, next);
      return { status: 200, data: structuredClone(next) };
    }
    if (method === 'DELETE') { store.delete(path); return { status: 200, data: {} }; }
  };
  return { api, store, pods };
}

async function mover({ busy = false, at = '2026-12-05T14:00:00Z' } = {}) {
  const before = deployment(await rendered(ready));
  const k = apiServer(before);
  let time = Date.parse(at);
  const scheduled = scheduleOwnMove(ready, { reason: 'admin' }, time).state;
  let record = { metadata: { resourceVersion: '1' }, data: { ...ready, ownDatabaseMove: JSON.stringify(scheduled) } };
  const engine = ownDatabaseMover({ kubernetes: k.api, config, busy: async () => busy, now: () => time, log: { log() {}, error() {} },
    save: async (current, data) => { record = { ...current, data: { ...current.data, ...data } }; return record; } });
  const step = async () => { record = await engine.step(record, pilot(record.data)); return ownMoveState(record.data)?.phase; };
  return { k, step, before, get record() { return record; }, advance: ms => { time += ms; }, set: value => { time = Date.parse(value); } };
}
const healthy = (k, path) => { const c = k.store.get(path); c.status = { phase: 'Cluster in healthy state', readyInstances: c.spec.instances, image: 'pg:18' }; };

test('a client moves to its own database in the window and its shared copy goes 24 hours later', async () => {
  const m = await mover();
  assert.equal(await m.step(), 'scheduled', 'waits for the window');
  assert.ok(!m.k.store.has(ownPath));
  m.set('2026-12-05T21:00:00Z');
  assert.equal(await m.step(), 'creating');
  assert.ok(m.k.store.has(ownPath) && m.k.store.has(policies + project + '-db') && m.k.store.has(claims + project + '-build-backups'));
  assert.equal(m.k.store.get(deploymentPath).spec.replicas, 1, 'Odoo runs while the cluster starts');
  assert.equal(await m.step(), 'creating', 'waits for a healthy cluster');
  healthy(m.k, ownPath);
  assert.equal(await m.step(), 'stopping');
  assert.equal(m.k.store.get(deploymentPath).metadata.annotations[buildLock], ownMoveLock);
  assert.equal(m.k.store.get(deploymentPath).spec.replicas, 0);
  assert.equal(await m.step(), 'stopping', 'waits for Odoo to stop');
  m.k.pods.running = false;
  assert.equal(await m.step(), 'copying');
  const job = m.k.store.get(jobPath).spec.template.spec.containers[0];
  const env = Object.fromEntries(job.env.map(item => [item.name, item.value ?? item.valueFrom.secretKeyRef.name]));
  assert.deepEqual([env.SOURCE_HOST, env.SOURCE_USER, env.SOURCE_DATABASE, env.SOURCE_PASSWORD],
    ['saas-db-1-rw', 'saas_d6ba33f23980410e9dfd55724', 'saas_d6ba33f23980410e9dfd55724', project + '-shared-db']);
  assert.deepEqual([env.TARGET_HOST, env.TARGET_USER, env.TARGET_DATABASE, env.TARGET_PASSWORD], [project + '-db-rw', 'odoo', 'odoo', project + '-db-app']);
  assert.equal(job.image, 'pg:18');
  assert.deepEqual(m.k.store.get(policies + project + '-db-move-own').spec.egress[0].to.map(t => t.podSelector.matchLabels['cnpg.io/cluster']),
    [project + '-db', 'saas-db-1']);
  m.k.store.get(jobPath).status = { succeeded: 1 };
  assert.equal(await m.step(), 'switching');
  assert.equal(await m.step(), 'starting');
  assert.equal(m.record.data.sharedDatabase, '');
  assert.equal(databaseTarget(project, m.record.data).cluster, project + '-db');
  const app = odoo(m.k.store.get(deploymentPath).spec.template.spec);
  assert.equal(app.env.find(e => e.name === 'HOST').value, project + '-db-rw');
  assert.ok(!m.k.store.has(policies + project + '-job-db'));
  assert.equal(m.k.store.get(policies + project + '-own-db-egress').spec.egress[0].to[0].podSelector.matchLabels['cnpg.io/cluster'], project + '-db');
  assert.equal(await m.step(), 'verifying');
  assert.equal(m.k.store.get(deploymentPath).spec.replicas, 1);
  assert.equal(m.k.store.get(deploymentPath).metadata.annotations[buildLock], undefined);
  assert.ok(!m.k.store.has(jobPath));
  assert.equal(await m.step(), 'done');
  assert.equal(ownMoveActive(m.record.data), false);
  // The shared copy stays a day as the way back, then goes with its login, Secret and access rule.
  assert.equal(ownMoveCleanupDue(m.record.data, Date.parse('2026-12-06T20:00:00Z')), false);
  m.set('2026-12-06T22:00:00Z');
  assert.equal(ownMoveCleanupDue(m.record.data, Date.parse('2026-12-06T22:00:00Z')), true);
  await m.step();
  assert.ok(!m.k.store.has(databasePath), 'the database goes first');
  assert.equal(ownMoveState(m.record.data).cleanedAt, undefined);
  await m.step();
  assert.equal(m.k.store.get(sharedPath).spec.managed.roles[0].ensure, 'absent');
  assert.ok(ownMoveState(m.record.data).cleanedAt);
  assert.equal(ownMoveCleanupDue(m.record.data, Date.parse('2026-12-07T22:00:00Z')), false);
  assert.ok(!m.k.store.has(policies + project + '-shared-db-access') && !m.k.store.has(secrets + project + '-shared-db'));
  assert.ok(m.k.store.has(ownPath), 'the own cluster stays');
});

test('a failed copy puts Odoo back on the shared server and deletes the new cluster', async () => {
  const m = await mover({ at: '2026-12-05T21:05:00Z' });
  await m.step(); healthy(m.k, ownPath); await m.step(); m.k.pods.running = false; await m.step();
  m.k.store.get(jobPath).status = { failed: 1 };
  assert.equal(await m.step(), 'failing');
  const restored = m.k.store.get(deploymentPath);
  assert.equal(restored.spec.replicas, 1);
  assert.equal(restored.metadata.annotations[buildLock], undefined);
  assert.equal(odoo(restored.spec.template.spec).env.find(e => e.name === 'HOST').value, 'saas-db-1-rw');
  assert.equal(await m.step(), 'failed');
  assert.ok(!m.k.store.has(ownPath));
  assert.equal(m.record.data.sharedDatabase, 'saas-db-1');
  assert.ok(m.k.store.has(databasePath), 'the shared database is untouched');
});

test('a cluster that never becomes ready, or a busy client, stops before Odoo is touched', async () => {
  const slow = await mover({ at: '2026-12-05T21:00:00Z' });
  assert.equal(await slow.step(), 'creating');
  slow.advance(31 * 60000);
  assert.equal(await slow.step(), 'failing');
  assert.equal(slow.k.store.get(deploymentPath).metadata.annotations?.[buildLock], undefined);
  assert.equal(await slow.step(), 'failed');
  assert.ok(!slow.k.store.has(ownPath));

  const busy = await mover({ busy: true, at: '2026-12-05T21:00:00Z' });
  assert.equal(await busy.step(), 'scheduled', 'a running build or import holds the start');
});

test('the Store reads and schedules the move on the internal API with the managed token only', async () => {
  const { managedSaasRoutes } = await import('../chart/app/managed-saas.mjs');
  const token = 't'.repeat(40), id = '12cf4d37-b33b-42dd-830a-67cf5f384f66', calls = [];
  const route = managedSaasRoutes({ token, releases: {}, database: async (orderId, input) => { calls.push([orderId, input]);
    return { status: input ? 202 : 200, body: { server: 'saas-db-1' } }; } });
  const call = async (method, body, headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' }) => {
    let result;
    const req = { method, headers, async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    await route(req, new URL('http://x/api/internal/managed-saas/managed-' + id + '/database'), (status, payload) => { result = { status, body: payload }; });
    return result;
  };
  assert.equal((await call('GET', null, {})).status, 403);
  assert.deepEqual(await call('GET'), { status: 200, body: { server: 'saas-db-1' } });
  assert.equal((await call('POST', { reason: 'admin' })).status, 202);
  assert.equal((await call('POST', { reason: 'seats', seats: 20 })).status, 202);
  assert.equal((await call('POST', { reason: 'later' })).status, 422);
  assert.equal((await call('POST', { reason: 'seats', seats: 0 })).status, 422);
  assert.equal((await call('DELETE')).status, 405);
  assert.deepEqual(calls, [[id, null], [id, { reason: 'admin', seats: undefined }], [id, { reason: 'seats', seats: 20 }]]);
});
