import test from 'node:test';
import assert from 'node:assert/strict';
import { provisionProject } from '../chart/app/project-workload.mjs';
import { buildLock } from '../chart/app/builds.mjs';
import { directHealthPath } from '../chart/app/project-envoy.mjs';
import { databaseTarget } from '../chart/app/shared-database.mjs';
import { moveCandidate, moveInProgress, moveJob, moveLock, moveScript, moveState, movedPodSpec, sharedDatabaseMover }
  from '../chart/app/shared-database-move.mjs';

const project = 'saas-6558530a';
const role = 'demo_saas_6558530a';
const ns = '/apis/postgresql.cnpg.io/v1/namespaces/demos-projects/';
const sharedPath = ns + 'clusters/demos-shared-db';
const oldPath = ns + 'clusters/' + project + '-db';
const databasePath = ns + 'databases/' + project + '-db';
const deploymentPath = '/apis/apps/v1/namespaces/demos-projects/deployments/' + project + '-odoo';
const jobPath = '/apis/batch/v1/namespaces/demos-projects/jobs/' + project + '-db-move';
const policies = '/apis/networking.k8s.io/v1/namespaces/demos-projects/networkpolicies/';
const settings = { cluster: 'demos-shared-db', connectionLimit: 20, moveExisting: true };
const target = databaseTarget(project, { sharedDatabase: 'demos-shared-db' });
const config = shared => ({ owner: 'admin', origin: 'https://engine',
  demos: { enabled: true, sharedDatabase: { enabled: true, connectionLimit: 20 } },
  provisioning: { odooImage: 'odoo:20', databaseInstances: 1, buildsEnabled: true, storageClass: 'hmlab-lvm', storageSize: '2Gi',
    proxy: { mode: shared === undefined ? 'envoy-only' : 'envoy-only' } } });
const pilot = data => ({ project, stateName: 'project-' + project, host: 'hr.demos.test', workloadNamespace: 'demos-projects',
  workloadDeployment: project + '-odoo', record: { data: { name: project, proxyMode: 'envoy-only', ...data } } });

// Renders a demo's Deployment as provisionProject does, on its own cluster or on the shared one.
async function rendered(data) {
  const objects = [];
  const api = async (path, body) => {
    if (body) { objects.push(body); return { status: 201, data: body }; }
    if (path === sharedPath) return { status: 200, data: { metadata: { resourceVersion: '1' }, spec: { managed: { roles: [] } } } };
    return { status: 404, data: {} };
  };
  await provisionProject(async (path, body, method) => method === 'PATCH' ? { status: 200, data: {} } : api(path, body), config(), pilot(data), 'key');
  return objects.find(object => object.kind === 'Deployment');
}

test('a moved demo runs Odoo exactly as a demo created on the shared database', async () => {
  const before = await rendered({});
  const after = await rendered({ sharedDatabase: 'demos-shared-db' });
  const moved = movedPodSpec(before.spec.template.spec, target, 20);
  const odoo = spec => spec.containers.find(container => container.name === 'odoo');
  for (const field of ['env', 'args', 'command', 'startupProbe', 'readinessProbe', 'image'])
    assert.deepEqual(odoo(moved)[field], odoo(after.spec.template.spec)[field], field);
  assert.deepEqual(movedPodSpec(moved, target, 20), moved, 'applying it twice changes nothing');
  assert.equal(directHealthPath({ ...before, spec: { template: { spec: moved } } }), '/web/login?db=' + role);
  assert.equal(directHealthPath(before), '/web/login?db=odoo');
  const unknown = structuredClone(before.spec.template.spec);
  odoo(unknown).command = ['/bin/sh', '-c', 'something else'];
  assert.throws(() => movedPodSpec(unknown, target, 20), /Odoo command/);
});

test('the copy job compares counts, restores in one transaction and has no Kubernetes variable references', () => {
  const job = moveJob(project, target, 'pg:18');
  const pod = job.spec.template.spec;
  assert.equal(pod.automountServiceAccountToken, false);
  assert.equal(job.spec.backoffLimit, 0);
  assert.equal(job.spec.template.metadata.labels['hmlab.io/job-database'], project);
  const env = Object.fromEntries(pod.containers[0].env.map(item => [item.name, item.value ?? item.valueFrom.secretKeyRef.name]));
  assert.equal(env.SOURCE_HOST, project + '-db-rw');
  assert.equal(env.SOURCE_PASSWORD, project + '-db-app');
  assert.equal(env.TARGET_PASSWORD, project + '-shared-db');
  assert.equal(env.TARGET_DATABASE, role);
  assert.doesNotMatch(moveScript, /\$\(|\$\$/);
  assert.match(moveScript, /--single-transaction/);
  assert.match(moveScript, /test "\$before" = "\$after"/);
});

test('only ready demos on their own cluster are moved', () => {
  const ready = { saasOrderId: 'o1', saasPhase: 'ready', provisioned: 'true', odooVersion: '20.0' };
  assert.equal(moveCandidate(ready), true);
  for (const extra of [{ sharedDatabase: 'demos-shared-db' }, { deleting: 'true' }, { saasRetirement: '{}' }, { saasPhase: 'provisioning' },
    { sharedDatabaseMove: JSON.stringify({ phase: 'failed' }) }, { odooVersion: '19.0' }, { odooVersion: '18.0' }])
    assert.equal(moveCandidate({ ...ready, ...extra }), false, JSON.stringify(extra));
  assert.equal(moveInProgress({ sharedDatabaseMove: JSON.stringify({ phase: 'copying' }) }), true);
  assert.equal(moveInProgress({ sharedDatabaseMove: JSON.stringify({ phase: 'done' }) }), false);
});

// A small API server for the whole move.
function cluster(before) {
  const store = new Map();
  const calls = [];
  let version = 1;
  const meta = (object, name) => ({ ...object.metadata, name, uid: 'uid-' + version, resourceVersion: String(version++), generation: 1 });
  const put = (path, object) => store.set(path, { ...object, metadata: meta(object, object.metadata.name) });
  put(sharedPath, { metadata: { name: 'demos-shared-db' }, spec: { imageName: 'pg:18', managed: { roles: [] } }, status: { readyInstances: 2 } });
  put(oldPath, { metadata: { name: project + '-db', labels: { 'hmlab.io/project': project } }, spec: {}, status: { readyInstances: 1 } });
  put(deploymentPath, { ...before, spec: { ...before.spec, replicas: 1 }, status: { availableReplicas: 1, observedGeneration: 1 } });
  put(policies + project + '-job-db', { metadata: { name: project + '-job-db', labels: { 'hmlab.io/project': project } } });
  const pods = { running: true };
  const api = async (path, body, method = body ? 'POST' : 'GET') => {
    calls.push({ path, method, body });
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
  return { api, store, calls, pods };
}

async function mover(before, { busy = false } = {}) {
  const k = cluster(before);
  let record = { metadata: { resourceVersion: '1' }, data: { name: project, saasOrderId: 'o1', saasPhase: 'ready', provisioned: 'true', odooVersion: '20.0' } };
  let time = Date.parse('2026-12-05T10:00:00Z');
  const engine = sharedDatabaseMover({ kubernetes: k.api, settings, busy: async () => busy, now: () => time,
    save: async (current, data) => { record = { ...current, data: { ...current.data, ...data } }; return record; } });
  const step = async () => { record = await engine.step(record, pilot(record.data)); return moveState(record.data)?.phase; };
  return { k, step, get record() { return record; }, advance: ms => { time += ms; } };
}

test('a demo moves: stopped, copied, switched, started, and its old cluster hibernated', async () => {
  const before = await rendered({});
  const m = await mover(before);
  assert.equal(await m.step(), 'stopping');
  const locked = m.k.store.get(deploymentPath);
  assert.equal(locked.metadata.annotations[buildLock], moveLock);
  assert.equal(locked.spec.replicas, 0);
  assert.equal(await m.step(), 'stopping', 'waits for the Odoo pod to stop');
  m.k.pods.running = false;
  assert.equal(await m.step(), 'preparing');
  assert.equal(m.k.store.get(sharedPath).spec.managed.roles[0].name, role);
  assert.equal(await m.step(), 'preparing', 'waits for the database');
  const database = m.k.store.get(databasePath);
  database.status = { applied: true, observedGeneration: database.metadata.generation };
  assert.equal(await m.step(), 'copying');
  assert.equal(m.k.store.get(jobPath).spec.template.spec.containers[0].image, 'pg:18');
  assert.ok(m.k.store.has(policies + project + '-db-move'));
  assert.equal(await m.step(), 'copying', 'waits for the copy');
  m.k.store.get(jobPath).status = { succeeded: 1 };
  assert.equal(await m.step(), 'switching');
  assert.equal(await m.step(), 'starting');
  assert.equal(m.record.data.sharedDatabase, 'demos-shared-db');
  const switched = m.k.store.get(deploymentPath);
  const odoo = switched.spec.template.spec.containers.find(c => c.name === 'odoo');
  assert.equal(odoo.env.find(e => e.name === 'HOST').value, 'demos-shared-db-rw');
  assert.equal(switched.spec.replicas, 0, 'still stopped while switching');
  assert.ok(!m.k.store.has(policies + project + '-job-db'), 'build jobs recreate their policy for the shared cluster');
  assert.deepEqual(m.k.store.get(policies + project + '-shared-db-egress').spec.podSelector.matchLabels, before.spec.template.metadata.labels);
  assert.equal(await m.step(), 'verifying');
  const started = m.k.store.get(deploymentPath);
  assert.equal(started.spec.replicas, 1);
  assert.equal(started.metadata.annotations[buildLock], undefined);
  assert.ok(!m.k.store.has(jobPath) && !m.k.store.has(policies + project + '-db-move'));
  assert.equal(m.k.store.get(oldPath).metadata.annotations?.['cnpg.io/hibernation'], undefined, 'kept until Odoo is up');
  assert.equal(await m.step(), 'done');
  assert.equal(m.k.store.get(oldPath).metadata.annotations['cnpg.io/hibernation'], 'on');
  assert.equal(moveCandidate(m.record.data), false);
});

test('a failed copy puts Odoo back on its own cluster and drops the unused database', async () => {
  const before = await rendered({});
  const m = await mover(before);
  await m.step(); m.k.pods.running = false; await m.step();
  const database = m.k.store.get(databasePath);
  database.status = { applied: true, observedGeneration: database.metadata.generation };
  await m.step();
  m.k.store.get(jobPath).status = { failed: 1 };
  assert.equal(await m.step(), 'failing');
  const restored = m.k.store.get(deploymentPath);
  assert.equal(restored.spec.replicas, 1);
  assert.equal(restored.metadata.annotations[buildLock], undefined);
  assert.equal(restored.spec.template.spec.containers.find(c => c.name === 'odoo').env.find(e => e.name === 'HOST').value, project + '-db-rw');
  assert.equal(await m.step(), 'failing', 'waits for PostgreSQL to drop the database');
  assert.ok(!m.k.store.has(databasePath));
  assert.equal(await m.step(), 'failed');
  assert.equal(m.k.store.get(sharedPath).spec.managed.roles.find(r => r.name === role).ensure, 'absent');
  assert.ok(!m.k.store.has('/api/v1/namespaces/demos-projects/secrets/' + project + '-shared-db'));
  assert.equal(m.record.data.sharedDatabase, undefined);
  assert.equal(moveCandidate(m.record.data), false, 'not tried again');
});

test('a move that does not finish in 30 minutes gives up; a build during the copy stops the switch', async () => {
  const before = await rendered({});
  const slow = await mover(before);
  await slow.step();
  slow.advance(31 * 60000);
  assert.equal(await slow.step(), 'failing');
  assert.equal(slow.k.store.get(deploymentPath).spec.replicas, 1);

  const busy = await mover(before, { busy: false });
  await busy.step(); busy.k.pods.running = false; await busy.step();
  const database = busy.k.store.get(databasePath);
  database.status = { applied: true, observedGeneration: database.metadata.generation };
  await busy.step();
  busy.k.store.get(jobPath).status = { succeeded: 1 };
  const engine = sharedDatabaseMover({ kubernetes: busy.k.api, settings, busy: async () => true,
    save: async (current, data) => ({ ...current, data: { ...current.data, ...data } }) });
  const record = await engine.step(busy.record, pilot(busy.record.data));
  assert.equal(moveState(record.data).phase, 'failing');
});

test('a demo locked by a build is not started', async () => {
  const before = await rendered({});
  const m = await mover({ ...before, metadata: { ...before.metadata, annotations: { [buildLock]: 'build-1' } } });
  assert.equal(await m.step(), undefined);
  assert.equal(m.k.store.get(deploymentPath).spec.replicas, 1);
});

test('a demo with an Odoo command the move does not know is skipped before it is stopped', async () => {
  const before = await rendered({});
  const odd = structuredClone(before);
  odd.spec.template.spec.containers.find(c => c.name === 'odoo').command = ['/bin/sh', '-c', 'exec odoo "$@"', 'odoo'];
  const m = await mover(odd);
  assert.equal(await m.step(), 'failed');
  assert.match(moveState(m.record.data).error, /Odoo command/);
  const live = m.k.store.get(deploymentPath);
  assert.equal(live.spec.replicas, 1, 'never stopped');
  assert.equal(live.metadata.annotations?.[buildLock], undefined);
  assert.ok(!m.k.store.has(sharedPath) || !m.k.store.get(sharedPath).spec.managed.roles.some(r => r.name === role && r.ensure !== 'absent'));
  assert.equal(moveCandidate(m.record.data), false, 'not tried again');
});

test('a template the move cannot rewrite at switching puts Odoo back on its own cluster', async () => {
  const before = await rendered({});
  const m = await mover(before);
  await m.step(); m.k.pods.running = false; await m.step();
  const database = m.k.store.get(databasePath);
  database.status = { applied: true, observedGeneration: database.metadata.generation };
  await m.step();
  m.k.store.get(jobPath).status = { succeeded: 1 };
  assert.equal(await m.step(), 'switching');
  m.k.store.get(deploymentPath).spec.template.spec.containers.find(c => c.name === 'odoo').command = ['/bin/sh', '-c', 'exec odoo "$@"', 'odoo'];
  assert.equal(await m.step(), 'failing');
  const restored = m.k.store.get(deploymentPath);
  assert.equal(restored.spec.replicas, 1);
  assert.equal(restored.metadata.annotations[buildLock], undefined);
  assert.equal(m.record.data.sharedDatabase, undefined);
});

// Managed SaaS clients (docs/SAAS-SHARED-DATABASE.md, PR 5): same steps onto the shared SaaS server with room.
test('a SaaS client moves onto the server placement names, with its own access rule there', async () => {
  const before = await rendered({});
  const k = cluster(before);
  const saasPath = ns + 'clusters/saas-db-1';
  k.store.set(saasPath, { metadata: { name: 'saas-db-1', uid: 'u-saas', resourceVersion: '1' }, spec: { imageName: 'pg:18', managed: { roles: [] } }, status: { readyInstances: 2 } });
  let record = { metadata: { resourceVersion: '1' }, data: { name: project, saasOrderId: 'o1', saasPhase: 'ready', provisioned: 'true', odooVersion: '20.0' } };
  let room = null;
  const engine = sharedDatabaseMover({ kubernetes: k.api, settings: { connectionLimit: 24 }, busy: async () => false,
    placement: async kind => { assert.equal(kind, 'production'); if (!room) throw Error('No shared server has room; a new one is starting.'); return room; },
    save: async (current, data) => { record = { ...current, data: { ...current.data, ...data } }; return record; } });
  const step = async () => { record = await engine.step(record, pilot(record.data)); return moveState(record.data)?.phase; };
  assert.equal(await step(), undefined, 'waits while no server has room, without stopping Odoo');
  assert.equal(k.store.get(deploymentPath).spec.replicas, 1);
  room = 'saas-db-1';
  assert.equal(await step(), 'stopping');
  assert.equal(moveState(record.data).cluster, 'saas-db-1');
  k.pods.running = false;
  assert.equal(await step(), 'preparing');
  assert.equal(k.store.get(saasPath).spec.managed.roles[0].name, 'saas_6558530a');
  const access = k.store.get(policies + project + '-shared-db-access');
  assert.deepEqual(access.spec.podSelector, { matchLabels: { 'cnpg.io/cluster': 'saas-db-1' } });
  const database = k.store.get(databasePath);
  assert.equal(database.spec.cluster.name, 'saas-db-1');
  assert.equal(database.spec.connectionLimit, 24);
  database.status = { applied: true, observedGeneration: database.metadata.generation };
  assert.equal(await step(), 'copying');
  k.store.get(jobPath).status = { succeeded: 1 };
  assert.equal(await step(), 'switching');
  assert.equal(await step(), 'starting');
  assert.equal(record.data.sharedDatabase, 'saas-db-1');
  const odoo = k.store.get(deploymentPath).spec.template.spec.containers.find(c => c.name === 'odoo');
  assert.equal(odoo.env.find(e => e.name === 'HOST').value, 'saas-db-1-rw');
  assert.equal(odoo.env.find(e => e.name === 'HMLAB_DATABASE').value, 'saas_6558530a');
  assert.ok(odoo.args.includes('--db_maxconn=18'));
  assert.equal(await step(), 'verifying');
  assert.equal(await step(), 'done');
  assert.equal(k.store.get(oldPath).metadata.annotations['cnpg.io/hibernation'], 'on');
});

test('a failed SaaS move also drops the client\'s access rule on the shared server', async () => {
  const before = await rendered({});
  const k = cluster(before);
  k.store.set(ns + 'clusters/saas-db-1', { metadata: { name: 'saas-db-1', uid: 'u-saas', resourceVersion: '1' }, spec: { imageName: 'pg:18', managed: { roles: [] } }, status: { readyInstances: 2 } });
  let record = { metadata: { resourceVersion: '1' }, data: { name: project, saasOrderId: 'o1', saasPhase: 'ready', provisioned: 'true', odooVersion: '20.0' } };
  const engine = sharedDatabaseMover({ kubernetes: k.api, settings: { connectionLimit: 24 }, busy: async () => false, placement: async () => 'saas-db-1',
    save: async (current, data) => { record = { ...current, data: { ...current.data, ...data } }; return record; } });
  const step = async () => { record = await engine.step(record, pilot(record.data)); return moveState(record.data)?.phase; };
  await step(); k.pods.running = false; await step();
  const database = k.store.get(databasePath);
  database.status = { applied: true, observedGeneration: database.metadata.generation };
  await step();
  k.store.get(jobPath).status = { failed: 1 };
  assert.equal(await step(), 'failing');
  assert.equal(k.store.get(deploymentPath).spec.template.spec.containers.find(c => c.name === 'odoo').env.find(e => e.name === 'HOST').value, project + '-db-rw');
  await step();
  assert.equal(await step(), 'failed');
  assert.ok(!k.store.has(policies + project + '-shared-db-access'));
  assert.equal(record.data.sharedDatabase, undefined);
});

test('an older platform start command (zara, kfc) is accepted and replaced by the current one', async () => {
  const { olderReportUrlStart } = await import('../chart/app/shared-database-move.mjs');
  const { reportUrlStart } = await import('../chart/app/project-workload.mjs');
  const older = ['/bin/sh', '-c', reportUrlStart[2]
    .replace('--stop-after-init|--no-http|--no-xmlrpc)', '--stop-after-init|--no-http)')
    .replace('PDF reports can stall with HTTP workers', 'report.url sync failed'), 'hmlab-odoo'];
  assert.notDeepEqual(older, reportUrlStart);
  assert.equal(olderReportUrlStart(older), true);
  assert.equal(olderReportUrlStart(reportUrlStart), true);
  for (const bad of [['/bin/sh', '-c', older[2] + '\nrm -rf /', 'hmlab-odoo'], ['/bin/sh', '-c', older[2].replace(' -d odoo ', ' -d other '), 'hmlab-odoo'],
    ['/bin/sh', '-c', older[2]], ['odoo'], undefined])
    assert.equal(olderReportUrlStart(bad), false, JSON.stringify(bad));
  const before = await rendered({});
  const legacy = structuredClone(before.spec.template.spec);
  legacy.containers.find(c => c.name === 'odoo').command = older;
  const moved = movedPodSpec(legacy, target, 20);
  assert.deepEqual(moved.containers.find(c => c.name === 'odoo').command, movedPodSpec(before.spec.template.spec, target, 20).containers.find(c => c.name === 'odoo').command);
});

test('a Staging copy moves to a shared Staging server; its state lives on its Staging entry', async () => {
  const { stageMoveRecord, stageMoveUpdate } = await import('../chart/app/shared-database-move.mjs');
  const client = { metadata: { name: 'project-saas-abc', resourceVersion: '7' }, data: { name: 'saas-abc', saasOrderId: 'o1', saasPhase: 'ready',
    provisioned: 'true', odooVersion: '20.0', sharedDatabase: 'saas-db-1' } };
  const stage = { name: 'saas-abc-stg-0123456789ab', branch: 'STG-1', host: 'stg.test', configured: true };
  const pseudo = stageMoveRecord(client, stage);
  assert.equal(pseudo.metadata, client.metadata);
  assert.equal(pseudo.data.name, stage.name);
  assert.equal(pseudo.data.sharedDatabase, undefined, 'the Staging copy is still on its own cluster');
  assert.equal(moveCandidate(pseudo.data), true);
  assert.equal(moveCandidate(stageMoveRecord(client, { ...stage, configured: false }).data), false);
  assert.equal(moveCandidate(stageMoveRecord(client, { ...stage, deleting: true }).data), false);
  const other = { name: 'saas-abc-stg-ffffffffffff', configured: true };
  const legacy = { name: 'old', legacy: true };
  const { stages, stage: moved } = stageMoveUpdate([legacy, stage, other], stage.name,
    { sharedDatabaseMove: JSON.stringify({ phase: 'starting', cluster: 'saas-staging-db-1' }), sharedDatabase: 'saas-staging-db-1' });
  assert.deepEqual(stages.map(item => item.name), [stage.name, other.name], 'legacy entries are not written back');
  assert.equal(moved.sharedDatabase, 'saas-staging-db-1');
  assert.equal(moveState(moved).phase, 'starting');
  assert.equal(stages[1], other);
  assert.throws(() => stageMoveUpdate([other], stage.name, {}), /gone/);

  // The engine asks placement for a Staging server and switches to it.
  const before = await rendered({});
  const k = cluster(before);
  k.store.set(ns + 'clusters/saas-staging-db-1', { metadata: { name: 'saas-staging-db-1', uid: 'u-stg', resourceVersion: '1' }, spec: { imageName: 'pg:18', managed: { roles: [] } }, status: { readyInstances: 1 } });
  let record = { metadata: { resourceVersion: '1' }, data: { name: project, saasOrderId: 'o1', saasPhase: 'ready', provisioned: 'true', odooVersion: '20.0' } };
  const kinds = [];
  const engine = sharedDatabaseMover({ kubernetes: k.api, settings: { connectionLimit: 24 }, busy: async () => false, placementKind: 'staging',
    placement: async kind => { kinds.push(kind); return 'saas-staging-db-1'; },
    save: async (current, data) => { record = { ...current, data: { ...current.data, ...data } }; return record; } });
  const step = async () => { record = await engine.step(record, pilot(record.data)); return moveState(record.data)?.phase; };
  assert.equal(await step(), 'stopping');
  assert.deepEqual(kinds, ['staging']);
  k.pods.running = false;
  assert.equal(await step(), 'preparing');
  const database = k.store.get(databasePath);
  assert.equal(database.spec.cluster.name, 'saas-staging-db-1');
  database.status = { applied: true, observedGeneration: database.metadata.generation };
  await step(); k.store.get(jobPath).status = { succeeded: 1 };
  await step();
  assert.equal(await step(), 'starting');
  assert.equal(record.data.sharedDatabase, 'saas-staging-db-1');
});
