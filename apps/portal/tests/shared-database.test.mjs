import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { provisionProject, reportUrlStart } from '../chart/app/project-workload.mjs';
import { ensureJobDatabasePolicy } from '../chart/app/job-database-policy.mjs';
import { databaseTarget, deploymentDatabase, ensureSharedDatabase, removeSharedDatabase, sharedDatabaseReady,
  sharedDatabaseRole, sharedDatabaseSettings, sharedDatabaseSupports } from '../chart/app/shared-database.mjs';

const project = 'saas-6558530a';
const role = 'demo_saas_6558530a';
const clusterPath = '/apis/postgresql.cnpg.io/v1/namespaces/demos-projects/clusters/demos-shared-db';
const databasePath = '/apis/postgresql.cnpg.io/v1/namespaces/demos-projects/databases/' + project + '-db';
const secretPath = '/api/v1/namespaces/demos-projects/secrets/' + project + '-shared-db';

// A tiny API server: objects by path, collection POSTs, merge PATCH with resourceVersion checks, DELETE.
function fakeKubernetes(initial = {}) {
  const store = new Map(Object.entries(initial).map(([path, object]) => [path, structuredClone(object)]));
  const calls = [];
  let version = 1;
  const api = async (path, body, method = body ? 'POST' : 'GET') => {
    calls.push({ path, method, body });
    if (method === 'GET') return store.has(path) ? { status: 200, data: structuredClone(store.get(path)) } : { status: 404, data: {} };
    if (method === 'POST') {
      const target = path + '/' + body.metadata.name;
      if (store.has(target)) return { status: 409, data: {} };
      const object = { ...structuredClone(body), metadata: { ...body.metadata, uid: 'uid-' + version, resourceVersion: String(version++), generation: 1 } };
      if (object.stringData) object.data = Object.fromEntries(Object.entries(object.stringData).map(([k, v]) => [k, Buffer.from(v).toString('base64')]));
      store.set(target, object);
      return { status: 201, data: object };
    }
    if (method === 'PATCH') {
      const current = store.get(path);
      if (!current) return { status: 404, data: {} };
      if (body.metadata?.resourceVersion && body.metadata.resourceVersion !== current.metadata.resourceVersion) return { status: 409, data: {} };
      const next = { ...current, spec: { ...current.spec, ...body.spec, managed: body.spec?.managed ?? current.spec?.managed },
        metadata: { ...current.metadata, resourceVersion: String(version++) } };
      store.set(path, next);
      return { status: 200, data: structuredClone(next) };
    }
    if (method === 'DELETE') { store.delete(path); return { status: 200, data: {} }; }
    throw Error('unexpected ' + method);
  };
  return { api, store, calls };
}
const sharedCluster = (roles = []) => ({ apiVersion: 'postgresql.cnpg.io/v1', kind: 'Cluster',
  metadata: { name: 'demos-shared-db', resourceVersion: '100' }, spec: { instances: 2, imageName: 'pg:18', managed: { roles } },
  status: { readyInstances: 2 } });

test('the setting is off unless enabled, and its values are bounded', () => {
  assert.equal(sharedDatabaseSettings(undefined), null);
  assert.equal(sharedDatabaseSettings({ enabled: false }), null);
  assert.deepEqual(sharedDatabaseSettings({ enabled: true }), { cluster: 'demos-shared-db', connectionLimit: 20, moveExisting: false });
  assert.equal(sharedDatabaseSettings({ enabled: true, moveExisting: true }).moveExisting, true);
  assert.throws(() => sharedDatabaseSettings({ enabled: true, moveExisting: 'yes' }));
  assert.throws(() => sharedDatabaseSettings({ enabled: true, connectionLimit: 1000 }));
  assert.throws(() => sharedDatabaseSettings({ enabled: true, cluster: 'Bad Name' }));
  assert.throws(() => sharedDatabaseSettings({ enabled: true, superuser: true }));
});

test('every project, Staging and Development target keeps its own cluster, database odoo and login odoo', () => {
  for (const [environment, data, owner] of [['sample', {}, 'sample'], ['sample', null, 'sample'],
    ['sample-stg-1', { sharedDatabase: 'demos-shared-db' }, 'sample']]) {
    assert.deepEqual(databaseTarget(environment, data, owner), { shared: false, cluster: environment + '-db',
      host: environment + '-db-rw', name: 'odoo', user: 'odoo', secret: environment + '-db-app' });
  }
  assert.deepEqual(databaseTarget(project, { sharedDatabase: 'demos-shared-db' }), { shared: true, cluster: 'demos-shared-db',
    host: 'demos-shared-db-rw', name: role, user: role, secret: project + '-shared-db', resource: project + '-db' });
  assert.equal(sharedDatabaseRole('saas-a'), 'demo_saas_a');
  for (const [version, ok] of [['20.0', true], ['21.0', true], ['saas~20.1', false], ['19.0', false], ['18.0', false], [undefined, false]])
    assert.equal(sharedDatabaseSupports(version), ok, String(version));
  assert.throws(() => sharedDatabaseRole('x;drop'));
});

test('a shared demo gets its own login, database and Secret, and no cluster of its own', async () => {
  const k = fakeKubernetes({ [clusterPath]: sharedCluster() });
  const config = { owner: 'admin', origin: 'https://engine', demos: { enabled: true, sharedDatabase: { enabled: true, connectionLimit: 20 } },
    provisioning: { odooImage: 'odoo:20', databaseInstances: 1, buildsEnabled: true, storageClass: 'hmlab-lvm', storageSize: '2Gi' } };
  const pilot = { project, stateName: 'project-' + project, host: 'hr.demos.test', workloadNamespace: 'demos-projects',
    workloadDeployment: project + '-odoo', record: { data: { name: project, sharedDatabase: 'demos-shared-db' } } };
  await provisionProject(k.api, config, pilot, 'key');
  const created = k.calls.filter(call => call.method === 'POST').map(call => call.body.kind + '/' + call.body.metadata.name);
  assert.ok(!created.includes('Cluster/' + project + '-db'), 'no per-demo cluster');
  assert.ok(!created.includes('NetworkPolicy/' + project + '-db'), 'the shared cluster has its own ingress policy');
  assert.ok(created.includes('Database/' + project + '-db'));
  const secret = k.store.get(secretPath);
  assert.equal(secret.type, 'kubernetes.io/basic-auth');
  assert.equal(secret.stringData.username, role);
  assert.match(secret.stringData.password, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(secret.metadata.labels['hmlab.io/project'], project);
  const roles = k.store.get(clusterPath).spec.managed.roles;
  assert.deepEqual(roles.map(r => [r.name, r.ensure, r.login, r.superuser, r.createdb, r.createrole, r.replication, r.connectionLimit, r.passwordSecret.name]),
    [[role, 'present', true, false, false, false, false, 20, project + '-shared-db']]);
  const database = k.store.get(databasePath);
  assert.deepEqual(database.spec, { name: role, owner: role, cluster: { name: 'demos-shared-db' }, ensure: 'present',
    databaseReclaimPolicy: 'delete', connectionLimit: 20 });
  const deployment = k.calls.find(call => call.body?.kind === 'Deployment').body;
  const odoo = deployment.spec.template.spec.containers.find(c => c.name === 'odoo');
  const env = Object.fromEntries(odoo.env.filter(e => e.value !== undefined).map(e => [e.name, e.value]));
  assert.equal(env.HOST, 'demos-shared-db-rw');
  assert.equal(env.USER, role);
  assert.equal(env.HMLAB_DATABASE, role);
  assert.equal(env.PGDATABASE_SYSTEM, role, 'Odoo 20 bus and cron LISTEN in the demo database, not the shared postgres');
  assert.equal(env.HMLAB_SESSION_DSN, 'postgresql://' + role + ':$(PASSWORD)@demos-shared-db-rw:5432/' + role);
  assert.deepEqual(odoo.env.find(e => e.name === 'PASSWORD').valueFrom.secretKeyRef, { name: project + '-shared-db', key: 'password' });
  assert.deepEqual(odoo.args.slice(0, 4), ['odoo', '-d', role, '--no-database-list']);
  assert.ok(odoo.args.includes('--db_maxconn=14'));
  assert.match(odoo.command[2], new RegExp('-d ' + role + ' -qAt'));
  const policy = k.calls.find(call => call.body?.kind === 'NetworkPolicy' && call.body.metadata.name === project + '-odoo').body;
  assert.deepEqual(policy.spec.egress[0], { to: [{ podSelector: { matchLabels: { 'cnpg.io/cluster': 'demos-shared-db' } } }], ports: [{ port: 5432 }] });
  assert.deepEqual(deploymentDatabase(odoo.env), { host: 'demos-shared-db-rw', user: role, name: role, secret: project + '-shared-db', shared: true });
  // Provisioning again changes nothing and keeps one role.
  await provisionProject(k.api, config, pilot, 'key');
  assert.equal(k.store.get(clusterPath).spec.managed.roles.length, 1);
});

test('a project without the shared database renders exactly as before', async () => {
  const objects = [];
  await provisionProject(async (_path, object) => { objects.push(object); return { status: 201 }; },
    { owner: 'admin', origin: 'https://portal', provisioning: { odooImage: 'odoo:20', databaseInstances: 1 } },
    { project: 'sample', stateName: 'project-sample', host: 'sample.test', workloadNamespace: 'test', workloadDeployment: 'sample-odoo', record: { data: { name: 'sample' } } }, 'key');
  const odoo = objects.find(o => o.kind === 'Deployment').spec.template.spec.containers.find(c => c.name === 'odoo');
  assert.equal(odoo.command, reportUrlStart);
  assert.match(reportUrlStart[2], / -d odoo -qAt /);
  assert.deepEqual(odoo.args.slice(0, 3), ['odoo', '-d', 'odoo']);
  assert.ok(!odoo.args.some(arg => arg.startsWith('--db_maxconn')));
  const env = Object.fromEntries(odoo.env.filter(e => e.value !== undefined).map(e => [e.name, e.value]));
  assert.equal(env.HOST, 'sample-db-rw');
  assert.equal(env.USER, 'odoo');
  assert.equal(env.HMLAB_DATABASE, undefined);
  assert.equal(env.HMLAB_SESSION_DSN, 'postgresql://odoo:$(PASSWORD)@sample-db-rw:5432/odoo');
  assert.ok(objects.some(o => o.kind === 'Cluster' && o.metadata.name === 'sample-db'));
  assert.ok(!objects.some(o => o.kind === 'Database'));
  assert.deepEqual(deploymentDatabase(odoo.env), { host: 'sample-db-rw', user: 'odoo', name: 'odoo', secret: 'sample-db-app', shared: false });
});

test('a demo record on the shared database refuses to provision when no shared cluster can be named', async () => {
  const config = { owner: 'admin', origin: 'https://engine', provisioning: { odooImage: 'odoo:20', buildsEnabled: false } };
  const pilot = { project, stateName: 'p', host: 'h', workloadNamespace: 'demos-projects', workloadDeployment: project + '-odoo',
    record: { data: { sharedDatabase: 'demos-shared-db' } } };
  await assert.rejects(provisionProject(async () => ({ status: 201 }), config, pilot, 'key'), /push builds/);
  // Odoo 18/19 LISTEN in the server-wide "postgres" database, which all demos would share.
  const old = { ...config, provisioning: { buildsEnabled: true, odooReleases: [{ id: '18-enterprise', version: '18.0', edition: 'Enterprise',
    image: 'odoo:18', addonsPath: '/mnt/extra-addons' }] } };
  await assert.rejects(provisionProject(async () => ({ status: 201 }), old,
    { ...pilot, record: { data: { sharedDatabase: 'demos-shared-db', odooRelease: '18-enterprise' } } }, 'key'), /Odoo 20 or later/);
});

test('logins are added without losing another demo\'s login written at the same time', async () => {
  const k = fakeKubernetes({ [clusterPath]: sharedCluster([{ name: 'demo_saas_other', ensure: 'present' }]) });
  const base = k.api;
  let raced = false;
  const api = async (path, body, method) => {
    if (method === 'PATCH' && !raced) {
      raced = true;
      // Another demo's login lands first: this write must retry on the new version, not overwrite it.
      const current = k.store.get(clusterPath);
      current.spec.managed.roles.push({ name: 'demo_saas_third', ensure: 'present' });
      current.metadata.resourceVersion = '999';
    }
    return base(path, body, method);
  };
  await ensureSharedDatabase(api, 'demos-projects', databaseTarget(project, { sharedDatabase: 'demos-shared-db' }), { connectionLimit: 20 });
  assert.deepEqual(k.store.get(clusterPath).spec.managed.roles.map(r => r.name), ['demo_saas_other', 'demo_saas_third', role]);
});

test('ensure refuses a Secret or Database that belongs to something else', async () => {
  const target = databaseTarget(project, { sharedDatabase: 'demos-shared-db' });
  const foreignSecret = fakeKubernetes({ [clusterPath]: sharedCluster(), [secretPath]: { metadata: { labels: { 'hmlab.io/project': 'other' } }, data: {} } });
  await assert.rejects(ensureSharedDatabase(foreignSecret.api, 'demos-projects', target, { connectionLimit: 20 }), /belongs to something else/);
  const foreignDatabase = fakeKubernetes({ [clusterPath]: sharedCluster(),
    [databasePath]: { metadata: { labels: { 'hmlab.io/project': project } }, spec: { name: 'demo_saas_other', cluster: { name: 'demos-shared-db' } } } });
  await assert.rejects(ensureSharedDatabase(foreignDatabase.api, 'demos-projects', target, { connectionLimit: 20 }), /belongs to something else/);
});

test('readiness needs a serving cluster and an applied database', async () => {
  const target = databaseTarget(project, { sharedDatabase: 'demos-shared-db' });
  const k = fakeKubernetes({ [clusterPath]: sharedCluster() });
  assert.equal(await sharedDatabaseReady(k.api, 'demos-projects', target), false);
  k.store.set(databasePath, { metadata: { generation: 2 }, status: { applied: true, observedGeneration: 1 } });
  assert.equal(await sharedDatabaseReady(k.api, 'demos-projects', target), false);
  k.store.set(databasePath, { metadata: { generation: 2 }, status: { applied: true, observedGeneration: 2 } });
  assert.equal(await sharedDatabaseReady(k.api, 'demos-projects', target), true);
  k.store.get(clusterPath).status.readyInstances = 0;
  assert.equal(await sharedDatabaseReady(k.api, 'demos-projects', target), false);
});

test('deleting a demo drops its database first, then its login, then its Secret, and leaves other demos alone', async () => {
  const target = databaseTarget(project, { sharedDatabase: 'demos-shared-db' });
  const old = new Date(Date.now() - 2 * 86400000).toISOString(), recent = new Date().toISOString();
  const k = fakeKubernetes({
    [clusterPath]: sharedCluster([{ name: 'demo_saas_other', ensure: 'present', passwordSecret: { name: 'saas-other-shared-db' } },
      { name: role, ensure: 'present', passwordSecret: { name: project + '-shared-db' } },
      { name: 'demo_saas_gone', ensure: 'absent', comment: 'dropped:' + old },
      { name: 'demo_saas_going', ensure: 'absent', comment: 'dropped:' + recent }]),
    [databasePath]: { metadata: { uid: 'db-uid', labels: { 'hmlab.io/project': project } }, spec: { name: role, cluster: { name: 'demos-shared-db' } } },
    [secretPath]: { metadata: { uid: 's-uid', labels: { 'hmlab.io/project': project } } }
  });
  assert.equal(await removeSharedDatabase(k.api, 'demos-projects', target, project), false, 'waits for the database to go');
  assert.deepEqual(k.calls.at(-1), { path: databasePath, method: 'DELETE', body: { preconditions: { uid: 'db-uid' } } });
  assert.equal(k.store.get(clusterPath).spec.managed.roles.find(r => r.name === role).ensure, 'present', 'the login stays while it owns the database');
  assert.ok(k.store.has(secretPath));
  assert.equal(await removeSharedDatabase(k.api, 'demos-projects', target, project), true);
  const roles = k.store.get(clusterPath).spec.managed.roles;
  assert.deepEqual(roles.map(r => [r.name, r.ensure]), [['demo_saas_other', 'present'], [role, 'absent'], ['demo_saas_going', 'absent']]);
  assert.match(roles[1].comment, /^dropped:/);
  assert.equal(roles[1].passwordSecret, undefined);
  assert.ok(!k.store.has(secretPath));
  // Repeating the cleanup is harmless.
  assert.equal(await removeSharedDatabase(k.api, 'demos-projects', target, project), true);
});

test('cleanup stops on a database or Secret owned by another demo', async () => {
  const target = databaseTarget(project, { sharedDatabase: 'demos-shared-db' });
  const k = fakeKubernetes({ [clusterPath]: sharedCluster(),
    [databasePath]: { metadata: { uid: 'x', labels: { 'hmlab.io/project': 'other' } }, spec: { name: role, cluster: { name: 'demos-shared-db' } } } });
  await assert.rejects(removeSharedDatabase(k.api, 'demos-projects', target, project), /not owned/);
  const s = fakeKubernetes({ [clusterPath]: sharedCluster(), [secretPath]: { metadata: { uid: 'x', labels: { 'hmlab.io/project': 'other' } } } });
  await assert.rejects(removeSharedDatabase(s.api, 'demos-projects', target, project), /not owned/);
});

test('scoped build jobs of a shared demo may reach only the shared cluster', async () => {
  const k = fakeKubernetes();
  await ensureJobDatabasePolicy(k.api, 'demos-projects', project, 'demos-shared-db');
  await ensureJobDatabasePolicy(k.api, 'demos-projects', 'sample');
  const policies = k.calls.filter(c => c.method === 'POST').map(c => c.body.spec.egress[0].to[0].podSelector.matchLabels['cnpg.io/cluster']);
  assert.deepEqual(policies, ['demos-shared-db', 'sample-db']);
});

test('the shared cluster manifest isolates demos and the engine turns it on for new demos only', () => {
  const manifest = readFileSync(new URL('../../../providers/hmlab/manifests/demos/shared-database.yaml', import.meta.url), 'utf8');
  assert.match(manifest, /pg_hba:\n\s+- host sameuser all all scram-sha-256\n\s+- host postgres all all scram-sha-256\n\s+- host all all all reject\n/);
  assert.match(manifest, /enableSuperuserAccess: false/);
  assert.match(manifest, /instances: 2/);
  assert.match(manifest, /podAntiAffinityType: required/);
  const engine = readFileSync(new URL('../../../environments/hmlab-demos/engine.yaml', import.meta.url), 'utf8');
  assert.match(engine, /sharedDatabase: \{enabled: true, cluster: demos-shared-db, connectionLimit: 20, moveExisting: true, maxMemoryMi: 3072\}/);
  const github = readFileSync(new URL('../chart/app/github.mjs', import.meta.url), 'utf8');
  // A demo whose deletion stopped partway answers 'removing', not 404, so the Demos portal asks again.
  assert.match(github, /if \(demoMode && record\?\.data\.saasOrderId === id && record\.data\.deleting\)\n\s+return \{status:200,body:managedResult\(id,'removing',record\.data\.host\)\};/);
  assert.match(github, /\.\.\.\(sharedDemoDatabase && !order\.restore && sharedDatabaseSupports\(odoo\.version\) && \{sharedDatabase:sharedDemoDatabase\.cluster\}\)/);
});
