// Placement, cap and automatic new servers for the shared SaaS PostgreSQL servers (saas-shared-database.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capacityPlan, chooseServer, createServer, listSharedServers, policyFromTemplate, saasSharedDatabaseSettings,
  saasSharedDatabases, serverFromTemplate } from '../chart/app/saas-shared-database.mjs';
import { managedSaasRoutes } from '../chart/app/managed-saas.mjs';

const ns = 'hmlab-projects';
const api = '/apis/postgresql.cnpg.io/v1/namespaces/' + ns;
const settings = saasSharedDatabaseSettings({ enabled: true });

const cluster = (name, kind, { instances = kind === 'production' ? 2 : 1, ready = instances, cap, draining = false } = {}) => ({
  metadata: { name, namespace: ns, labels: { 'hmlab.io/shared-database': 'saas', 'hmlab.io/shared-database-kind': kind },
    annotations: { ...(cap && { 'hmlab.io/client-cap': String(cap) }), ...(draining && { 'hmlab.io/client-state': 'draining' }) },
    uid: 'u-' + name, resourceVersion: '7', creationTimestamp: '2026-12-05T09:12:00Z' },
  spec: { instances, imageName: 'ghcr.io/cloudnative-pg/postgresql:18.6-system-trixie',
    managed: { roles: [{ name: 'saas_kfc', ensure: 'present' }] }, inheritedMetadata: { labels: { 'hmlab.io/shared-database': 'saas' } } },
  status: { phase: ready === instances ? 'Cluster in healthy state' : 'Setting up primary', readyInstances: ready } });
const database = (server, n, ensure = 'present') => ({ metadata: { name: 'c' + n + '-db', labels: { 'hmlab.io/shared-database': server } },
  spec: { cluster: { name: server }, ensure } });

function fake({ clusters = [], databases = [], extra = {} } = {}) {
  const calls = [];
  const store = new Map(Object.entries(extra));
  for (const c of clusters) store.set(api + '/clusters/' + c.metadata.name, c);
  const k = async (path, body, method = body ? 'POST' : 'GET') => {
    calls.push({ path, method, body });
    if (method === 'GET' && path.startsWith(api + '/clusters?')) return { status: 200, data: { items: clusters } };
    if (method === 'GET' && path.startsWith(api + '/databases?')) return { status: 200, data: { items: databases } };
    if (method === 'GET') return store.has(path) ? { status: 200, data: structuredClone(store.get(path)) } : { status: 404, data: {} };
    if (method === 'POST') {
      const target = path + '/' + body.metadata.name;
      if (store.has(target)) return { status: 409, data: {} };
      store.set(target, body);
      return { status: 201, data: body };
    }
    return { status: 405, data: {} };
  };
  return { k, calls, store };
}

test('settings: off by default, cap within the approved 20 to 30', () => {
  assert.equal(saasSharedDatabaseSettings(undefined), null);
  assert.equal(saasSharedDatabaseSettings({ enabled: false }), null);
  assert.deepEqual(settings, { cap: 25, stagingCap: 40, reserve: 3, maxServers: 10, connectionLimit: 24, maxDiskRatio: 0.7, autoCreate: true, provisionNew: false, moveClients: [], maxMemoryMi: null });
  assert.equal(saasSharedDatabaseSettings({ enabled: true, maxMemoryMi: 6144 }).maxMemoryMi, 6144);
  assert.throws(() => saasSharedDatabaseSettings({ enabled: true, maxMemoryMi: 512 }), /maxMemoryMi must be between 1024 and 16384/);
  assert.deepEqual(saasSharedDatabaseSettings({ enabled: true, moveClients: ['saas-abc', 'saas-def'] }).moveClients, ['saas-abc', 'saas-def']);
  for (const moveClients of ['saas-abc', ['kfc'], ['saas-abc', 'saas-abc'], ['saas-Abc'], [1]])
    assert.throws(() => saasSharedDatabaseSettings({ enabled: true, moveClients }), /moveClients must list/);
  assert.equal(saasSharedDatabaseSettings({ enabled: true, provisionNew: true }).provisionNew, true);
  assert.throws(() => saasSharedDatabaseSettings({ enabled: true, provisionNew: 'yes' }), /provisionNew must be true or false/);
  assert.throws(() => saasSharedDatabaseSettings({ enabled: true, cap: 31 }), /cap must be between 20 and 30/);
  assert.throws(() => saasSharedDatabaseSettings({ enabled: true, cap: 19 }), /cap/);
  assert.throws(() => saasSharedDatabaseSettings({ enabled: true, other: 1 }), /must be/);
  const hmlab = readFileSync(new URL('../../../environments/hmlab/values-hmlab-github.yaml', import.meta.url), 'utf8');
  assert.match(hmlab, /saasSharedDatabase: \{enabled: true, cap: 25, stagingCap: 40, reserve: 3, maxServers: 10, provisionNew: true, maxMemoryMi: 6144\}/);
});

test('the live servers are the catalog: clients are the Databases that name a server', async () => {
  const { k } = fake({ clusters: [cluster('saas-db-1', 'production'), cluster('saas-staging-db-1', 'staging'),
    cluster('demos-shared-db', 'production'), cluster('saas-db-2', 'production', { ready: 1 })],
  databases: [database('saas-db-1', 1), database('saas-db-1', 2), database('saas-db-1', 3, 'absent'), database('saas-staging-db-1', 4)] });
  const servers = await listSharedServers(k, ns, settings);
  assert.deepEqual(servers.map(s => [s.name, s.kind, s.clients, s.free, s.state, s.healthy]), [
    ['saas-db-1', 'production', 2, 23, 'open', true],
    ['saas-db-2', 'production', 0, 25, 'open', false],
    ['saas-staging-db-1', 'staging', 1, 39, 'open', true]]);
});

test('placement takes the open healthy server with the fewest clients and respects the cap', async () => {
  const servers = [
    { name: 'saas-db-1', kind: 'production', number: 1, clients: 25, free: 0, state: 'full', healthy: true },
    { name: 'saas-db-2', kind: 'production', number: 2, clients: 10, free: 15, state: 'open', healthy: true },
    { name: 'saas-db-3', kind: 'production', number: 3, clients: 4, free: 21, state: 'open', healthy: false },
    { name: 'saas-db-4', kind: 'production', number: 4, clients: 2, free: 23, state: 'draining', healthy: true },
    { name: 'saas-staging-db-1', kind: 'staging', number: 1, clients: 0, free: 40, state: 'open', healthy: true }];
  assert.equal(chooseServer(servers, 'production').name, 'saas-db-2');
  assert.equal(chooseServer(servers, 'staging').name, 'saas-staging-db-1');
  assert.equal(chooseServer(servers.slice(0, 1), 'production'), null);
  // A full disk closes a server to new clients even under its cap.
  const { k } = fake({ clusters: [cluster('saas-db-1', 'production')], databases: [database('saas-db-1', 1)] });
  const [disk] = await listSharedServers(k, ns, settings, { diskRatio: async () => 0.72 });
  assert.equal(disk.state, 'full');
  // An annotation can set a server's own cap, within the allowed range only.
  const capped = fake({ clusters: [cluster('saas-db-1', 'production', { cap: 20 }), cluster('saas-db-2', 'production', { cap: 99 })] });
  assert.deepEqual((await listSharedServers(capped.k, ns, settings)).map(s => s.cap), [20, 25]);
});

test('the next server is created only when 3 or fewer places are left, one at a time, up to maxServers', () => {
  const s = (number, clients, extra = {}) => ({ name: 'saas-db-' + number, kind: 'production', number, clients, free: 25 - clients,
    state: clients >= 25 ? 'full' : 'open', healthy: true, ...extra });
  assert.equal(capacityPlan([s(1, 21)], 'production', settings).create, false);
  const plan = capacityPlan([s(1, 22)], 'production', settings);
  assert.deepEqual([plan.create, plan.free, plan.next, plan.template], [true, 3, 'saas-db-2', 'saas-db-1']);
  assert.equal(capacityPlan([s(1, 25), s(2, 0, { healthy: false })], 'production', settings).create, false);
  assert.equal(capacityPlan([s(1, 25), s(2, 0, { healthy: false })], 'production', settings).blocked, 'starting');
  assert.equal(capacityPlan([s(1, 25)], 'production', { ...settings, maxServers: 1 }).blocked, 'maxServers');
  assert.equal(capacityPlan([], 'staging', settings).blocked, 'noTemplate');
});

test('a new server copies the newest healthy one without client logins, status or draining state', () => {
  const template = cluster('saas-db-1', 'production', { cap: 25, draining: true });
  const next = serverFromTemplate(template, 'saas-db-2');
  assert.equal(next.metadata.name, 'saas-db-2');
  assert.deepEqual(next.spec.managed.roles, []);
  assert.equal(next.status, undefined);
  assert.equal(next.metadata.uid, undefined);
  assert.equal(next.metadata.resourceVersion, undefined);
  assert.deepEqual(next.metadata.annotations, { 'hmlab.io/client-cap': '25' });
  assert.equal(next.spec.inheritedMetadata.labels['hmlab.io/shared-database'], 'saas');
  assert.deepEqual(template.spec.managed.roles, [{ name: 'saas_kfc', ensure: 'present' }]);
  const policy = policyFromTemplate({ metadata: { name: 'saas-db-1', namespace: ns }, spec: {
    podSelector: { matchLabels: { 'cnpg.io/cluster': 'saas-db-1' } },
    ingress: [{ from: [{ podSelector: { matchLabels: { 'hmlab.io/shared-database': 'saas-db-1' } } }], ports: [{ port: 5432 }] }] } },
  'saas-db-1', 'saas-db-2');
  assert.equal(policy.metadata.name, 'saas-db-2');
  assert.doesNotMatch(JSON.stringify(policy), /saas-db-1/);
});

test('creating a Production server makes its policy, Cluster and nightly backup; repeats are safe', async () => {
  const netpol = '/apis/networking.k8s.io/v1/namespaces/' + ns + '/networkpolicies';
  const extra = { [netpol + '/saas-db-1']: { metadata: { name: 'saas-db-1', namespace: ns }, spec: { podSelector: { matchLabels: { 'cnpg.io/cluster': 'saas-db-1' } } } },
    [api + '/scheduledbackups/saas-db-1-daily']: { metadata: { name: 'saas-db-1-daily', namespace: ns },
      spec: { schedule: '0 30 23 * * *', cluster: { name: 'saas-db-1' }, method: 'plugin' } } };
  const { k, calls, store } = fake({ clusters: [cluster('saas-db-1', 'production')], extra });
  const plan = { kind: 'production', create: true, next: 'saas-db-2', template: 'saas-db-1' };
  assert.equal(await createServer(k, ns, plan), 'saas-db-2');
  assert.deepEqual(calls.filter(c => c.method === 'POST').map(c => c.body.kind), ['NetworkPolicy', 'Cluster', 'ScheduledBackup']);
  assert.deepEqual(store.get(api + '/scheduledbackups/saas-db-2-daily').spec.cluster, { name: 'saas-db-2' });
  assert.equal(await createServer(k, ns, plan), 'saas-db-2');
  assert.equal(await createServer(k, ns, { ...plan, create: false }), null);
});

test('the controller creates a server only when needed and placement says when to retry', async () => {
  const full = Array.from({ length: 23 }, (_, n) => database('saas-db-1', n));
  const extra = { ['/apis/networking.k8s.io/v1/namespaces/' + ns + '/networkpolicies/saas-db-1']: { metadata: { name: 'saas-db-1', namespace: ns }, spec: {} },
    [api + '/scheduledbackups/saas-db-1-daily']: { metadata: { name: 'saas-db-1-daily', namespace: ns }, spec: { cluster: { name: 'saas-db-1' } } } };
  const quiet = { log() {}, error() {} };
  const roomy = fake({ clusters: [cluster('saas-db-1', 'production'), cluster('saas-staging-db-1', 'staging')], databases: full.slice(0, 5), extra });
  assert.deepEqual(await saasSharedDatabases({ kubernetes: roomy.k, namespace: ns, settings, log: quiet }).check(), []);
  const tight = fake({ clusters: [cluster('saas-db-1', 'production'), cluster('saas-staging-db-1', 'staging')], databases: full, extra });
  const controller = saasSharedDatabases({ kubernetes: tight.k, namespace: ns, settings, log: quiet });
  assert.deepEqual(await controller.check(), ['saas-db-2']);
  assert.equal(await controller.placement('production'), 'saas-db-1');
  const manual = saasSharedDatabases({ kubernetes: fake({ clusters: [cluster('saas-db-1', 'production')], databases: full, extra }).k,
    namespace: ns, settings: { ...settings, autoCreate: false }, log: quiet });
  assert.deepEqual(await manual.check(), []);
  const none = saasSharedDatabases({ kubernetes: fake({ clusters: [cluster('saas-db-1', 'production', { ready: 1 })] }).k, namespace: ns, settings, log: quiet });
  await assert.rejects(none.placement('production'), /No shared production database server has room; a new one is starting/);
  const report = await controller.report();
  assert.equal(report.settings.cap, 25);
  assert.deepEqual(report.plans.map(p => p.kind), ['production', 'staging']);
});

test('the Store reads the server list on the internal API with the managed token only', async () => {
  const token = 't'.repeat(40);
  const route = managedSaasRoutes({ token, releases: {}, sharedDatabases: async () => ({ servers: [{ name: 'saas-db-1' }] }) });
  const call = async (headers, method = 'GET') => {
    let result;
    await route({ method, headers }, new URL('http://x/api/internal/managed-saas/shared-databases'), (status, body) => { result = { status, body }; });
    return result;
  };
  assert.equal((await call({})).status, 403);
  assert.deepEqual(await call({ authorization: 'Bearer ' + token }), { status: 200, body: { servers: [{ name: 'saas-db-1' }] } });
  assert.equal((await call({ authorization: 'Bearer ' + token }, 'POST')).status, 405);
  const off = managedSaasRoutes({ token, releases: {} });
  let result;
  await off({ method: 'GET', headers: { authorization: 'Bearer ' + token } }, new URL('http://x/api/internal/managed-saas/shared-databases'), (status, body) => { result = { status, body }; });
  assert.equal(result.status, 404);
});

test('the report lists each server\'s client databases with their size and connections from Prometheus', async () => {
  const labelled = (server, environment) => ({ metadata: { name: environment + '-db', labels: { 'hmlab.io/shared-database': server, 'hmlab.io/project': environment } },
    spec: { cluster: { name: server }, ensure: 'present', name: environment.replaceAll('-', '_') } });
  const { k } = fake({ clusters: [cluster('saas-db-1', 'production'), cluster('saas-staging-db-1', 'staging')],
    databases: [labelled('saas-db-1', 'saas-b'), labelled('saas-db-1', 'saas-a'), labelled('saas-staging-db-1', 'saas-a-stg-0123456789ab')] });
  const queries = [];
  const fetcher = async url => {
    const query = url.searchParams.get('query');
    queries.push(query);
    const rows = query.includes('database_size') ? [['saas_a', '62914560'], ['saas_b', '1048576']] : query.includes('backends') ? [['saas_a', '3']] : [];
    return { ok: true, json: async () => ({ data: { result: rows.map(([datname, value]) => ({ metric: { datname }, value: [0, value] })) } }) };
  };
  const report = await saasSharedDatabases({ kubernetes: k, namespace: ns, settings, prometheusUrl: 'http://prom', fetcher, log: { log() {}, error() {} } }).report();
  assert.equal(report.metrics, true);
  assert.deepEqual(report.servers.find(s => s.name === 'saas-db-1').databases, [
    { environment: 'saas-a', database: 'saas_a', sizeBytes: 62914560, connections: 3 },
    { environment: 'saas-b', database: 'saas_b', sizeBytes: 1048576, connections: null }]);
  assert.deepEqual(report.servers.find(s => s.name === 'saas-staging-db-1').databases.map(d => [d.environment, d.sizeBytes]),
    [['saas-a-stg-0123456789ab', null]]);
  assert.ok(queries.some(q => q.includes('max by (datname) (cnpg_pg_database_size_bytes{namespace="hmlab-projects",pod=~"saas-(staging-)?db-[0-9]+-[0-9]+"')));
  // Without Prometheus the list still comes, without sizes.
  const plain = await saasSharedDatabases({ kubernetes: k, namespace: ns, settings, log: { log() {}, error() {} } }).report();
  assert.equal(plain.metrics, false);
  assert.equal(plain.servers[0].databases[0].sizeBytes, null);
});

test('memory growth runs per server only with maxMemoryMi and Prometheus', async () => {
  const { k } = fake({ clusters: [cluster('saas-db-1', 'production'), cluster('saas-staging-db-1', 'staging')] });
  const made = [], checked = [];
  const memory = options => { made.push([options.settings.cluster, options.settings.maxMemoryMi, options.label]); return { check: async () => { checked.push(options.settings.cluster); } }; };
  const quiet = { log() {}, error() {} };
  await saasSharedDatabases({ kubernetes: k, namespace: ns, settings, prometheusUrl: 'http://prom', memory, log: quiet }).check();
  assert.deepEqual(made, []);
  const growing = saasSharedDatabases({ kubernetes: k, namespace: ns, settings: { ...settings, maxMemoryMi: 6144 }, prometheusUrl: 'http://prom', memory, log: quiet });
  await growing.check();
  await growing.check();
  assert.deepEqual(made, [['saas-db-1', 6144, 'Shared SaaS database saas-db-1'], ['saas-staging-db-1', 6144, 'Shared SaaS database saas-staging-db-1']]);
  assert.deepEqual(checked, ['saas-db-1', 'saas-staging-db-1', 'saas-db-1', 'saas-staging-db-1']);
  // A failing check is logged and does not stop the capacity check.
  const errors = [];
  const broken = saasSharedDatabases({ kubernetes: k, namespace: ns, settings: { ...settings, maxMemoryMi: 6144 }, prometheusUrl: 'http://prom',
    memory: () => ({ check: async () => { throw Error('prometheus down'); } }), log: { log() {}, error: (...args) => errors.push(args.join(' ')) } });
  assert.deepEqual(await broken.check(), []);
  assert.equal(errors.length, 2);
});
