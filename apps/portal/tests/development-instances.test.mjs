import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPipeline } from '../chart/app/builds.mjs';
import { DEVELOPMENT_BRANCH, DEVELOPMENT_BUILT_AT, DEVELOPMENT_OF, developmentAdmission, developmentEligible, developmentExpiry,
  developmentFailure, developmentName, developmentPilot, developmentRemoval, developmentResources, developmentSettings, developmentView,
  listAllDevelopmentInstances, listDevelopmentInstances } from '../chart/app/development-instances.mjs';
import { provisionProject } from '../chart/app/project-workload.mjs';
import { shellCommand } from '../chart/app/project-shell.mjs';

const sha = 'a'.repeat(40);
const id = 'build-' + 'd'.repeat(32);
const name = developmentName('sample', 'feature/x');
const production = { replicas: 1, template: { metadata: { annotations: {} }, spec: { containers: [
  { name: 'odoo', image: 'pinned-image', args: ['odoo', '--max-cron-threads=1', '--addons-path=/mnt/extra-addons'], env: [] }] } } };
// What provisionProject leaves for the build to fill in (envoy-only proxy mode).
const frame = () => ({ metadata: { name: name + '-odoo', resourceVersion: '7', generation: 1, labels: { 'hmlab.io/project': name, 'hmlab.io/proxy-mode': 'envoy-only' } },
  spec: { replicas: 0, template: { metadata: { labels: { 'hmlab.io/project': name } }, spec: {
    securityContext: { seccompProfile: { type: 'RuntimeDefault' } },
    containers: [{ name: 'odoo', image: 'pinned-image', args: ['odoo', '-d', 'odoo', '--max-cron-threads=0', '--addons-path=/mnt/extra-addons'],
      env: [{ name: 'PASSWORD', value: 'unused-local-trust' }, { name: 'HOST', value: '127.0.0.1' }, { name: 'HMLAB_CONNECT_HOST', value: name + '.example.test' }],
      volumeMounts: [{ name: 'module', mountPath: '/mnt/extra-addons/hmlab_shared_state', readOnly: true }] }],
    volumes: [{ name: 'module', configMap: { name: 'project-shared-state' } }] } } } });

afterEach(() => mock.restoreAll());

function fixture(phase, { state = {}, read, settings = {}, start } = {}) {
  const writes = [];
  const record = { metadata: { name: id, resourceVersion: '1' }, data: { state: JSON.stringify({ id, project: 'sample', environment: 'sample',
    branch: 'feature/x', sha, development: true, fresh: true, developmentDemoData: true, version: '18.0', previous: production, phase,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), parts: [{ name: id + '-src-0' }], image: 'pinned-image',
    addonsPath: '/mnt/extra-addons', commitMessage: 'Add a feature', ...state }) } };
  const k = async (path, body, method = body ? 'POST' : 'GET') => {
    if (body) { writes.push({ path, body, method }); return { status: method === 'POST' ? 201 : 200, data: body }; }
    return read(path);
  };
  const pipeline = buildPipeline({ kubernetes: k, config: { provisioning: { namespace: 'test', postgresImage: 'postgres', buildsEnabled: true,
    developmentInstances: { enabled: true }, ...settings } },
    resolveEnvironment: async () => ({ record: { data: { name: 'sample', provisioned: 'true' } } }), installationToken: async () => 'token',
    apiRequest: async () => ({ commit: { sha } }), startDevelopment: start || (async () => ({ name, host: name + '.example.test' })) });
  const saved = () => JSON.parse(writes.filter(w => w.path.includes('/configmaps/')).at(-1).body.data.state);
  return { pipeline, record, writes, saved };
}
const checkPassed = path => {
  if (path.endsWith('/jobs/' + id + '-check')) return { status: 200, data: { status: { succeeded: 1 } } };
  if (path.includes('/pods?')) return { status: 200, data: { items: [{ metadata: { name: id + '-check-pod' } }] } };
  if (path.includes('/log?container=source')) return { status: 200, data: 'BUILD_MODULES:["example"]\n' };
  if (path.endsWith('/deployments/' + name + '-odoo')) return { status: 200, data: frame() };
  if (path.endsWith('/persistentvolumeclaims/' + name + '-devdb')) return { status: 404, data: {} };
  throw Error('Unexpected read ' + path);
};

test('a Development build whose checks pass starts its own instance on a new database', async () => {
  const f = fixture('checking', { read: checkPassed });
  await f.pipeline.step(f.record);
  const state = f.saved();
  assert.equal(state.phase, 'deploying');
  assert.match(state.message, /new database with demo data/);
  assert.deepEqual(state.developmentInstance, { name, host: name + '.example.test' });
  const policy = f.writes.find(w => w.path.endsWith('/networkpolicies'));
  assert.equal(policy.body.metadata.labels['hmlab.io/project'], name, 'owned by the instance, so its cleanup removes it');
  const patch = f.writes.find(w => w.path.endsWith('/deployments/' + name + '-odoo'));
  assert.equal(patch.method, 'PATCH');
  assert.equal(patch.body.spec.replicas, 1);
  assert.equal(patch.body.metadata.labels[DEVELOPMENT_OF], 'sample');
  assert.equal(patch.body.metadata.annotations[DEVELOPMENT_BRANCH], 'feature/x');
  const pod = patch.body.spec.template.spec;
  assert.equal(patch.body.spec.template.metadata.annotations['hmlab.io/build-id'], id);
  assert.deepEqual(pod.initContainers.map(c => c.name), ['source', 'postgres', 'database', 'install']);
  assert.equal(pod.initContainers[1].restartPolicy, 'Always', 'PostgreSQL runs beside Odoo');
  assert.ok(pod.volumes.some(v => v.name === 'devdb' && v.emptyDir?.sizeLimit === '2Gi'), 'database on scratch space');
  assert.ok(!pod.volumes.some(v => v.persistentVolumeClaim), 'no volumes');
  const install = pod.initContainers[3];
  assert.equal(install.command.at(-1), 'develop');
  const env = Object.fromEntries(install.env.filter(e => 'value' in e).map(e => [e.name, e.value]));
  assert.equal(env.BUILD_DEMO_DATA, 'true');
  assert.equal(env.BUILD_DEVELOPMENT, 'true');
  assert.equal(env.FRESH_DATABASE, 'true');
  assert.equal(env.HMLAB_NEUTRALIZE_DATABASE, 'true');
  assert.equal(env.HOST, '127.0.0.1');
  assert.equal(env.HMLAB_CONNECT_HOST, name + '.example.test', 'Connect identity of the instance itself');
  const odoo = pod.containers.find(c => c.name === 'odoo');
  assert.ok(odoo.args.includes('--max-cron-threads=0'));
  assert.ok(odoo.args.includes('--addons-path=/mnt/extra-addons,/mnt/project-addons'));
  // Pod Security `restricted` (security review N8).
  for (const c of [...pod.initContainers, ...pod.containers]) {
    assert.equal(c.securityContext?.allowPrivilegeEscalation, false, c.name);
    assert.equal(c.securityContext?.runAsNonRoot, true, c.name);
    assert.deepEqual(c.securityContext?.capabilities?.drop, ['ALL'], c.name);
  }
});

test('Development builds stay check-only when instances are off, ineligible or the project runs Odoo 10', async () => {
  for (const [options, version] of [[{ settings: { developmentInstances: { enabled: false } } }, '18.0'], [{ start: async () => null }, '18.0'], [{}, '10.0']]) {
    const f = fixture('checking', { ...options, state: { version }, read: checkPassed });
    await f.pipeline.step(f.record);
    assert.equal(f.saved().phase, 'succeeded');
    assert.ok(!f.writes.some(w => w.path.includes('/deployments/')));
  }
});

test('a failed start fails the build and keeps the checks result in the message', async () => {
  const f = fixture('checking', { read: checkPassed, start: async () => { throw Error('No route'); } });
  await f.pipeline.step(f.record);
  assert.equal(f.saved().phase, 'failed');
  assert.match(f.saved().message, /^Checks passed, but the Development instance could not start: No route/);
});

const live = (build, pods = [], ready = true) => path => {
  if (path.endsWith('/deployments/' + name + '-odoo')) return { status: 200, data: { ...frame(), spec: { replicas: 1, template: { metadata: { annotations: { 'hmlab.io/build-id': build } }, spec: {} } },
    metadata: { ...frame().metadata, generation: 2 }, status: ready ? { observedGeneration: 2, availableReplicas: 1, updatedReplicas: 1, replicas: 1 } : {} } };
  if (path.includes('/pods?')) return { status: 200, data: { items: pods } };
  if (path.includes('/log?')) return { status: 200, data: 'odoo.modules.loading: loading example/data.xml\nValueError: broken example\n' };
  throw Error('Unexpected read ' + path);
};
const deploying = { developmentInstance: { name, host: name + '.example.test' } };

test('the instance build succeeds with its address once Odoo answers', async () => {
  mock.method(globalThis, 'fetch', async url => { assert.equal(String(url), 'http://' + name + '-odoo.test.svc/web/login?db=odoo'); return new Response('', { status: 200 }); });
  const f = fixture('deploying', { state: deploying, read: live(id) });
  await f.pipeline.step(f.record);
  assert.equal(f.saved().phase, 'succeeded');
  assert.equal(f.saved().message, 'Development instance ready at https://' + name + '.example.test on a new database with demo data');
});

test('while the instance installs, the build waits without holding the queue', async () => {
  const f = fixture('deploying', { state: deploying, read: live(id, [], false) });
  assert.deepEqual(await f.pipeline.step(f.record), { deferred: true });
  assert.equal(f.writes.length, 0);
});

test('a newer build that replaced the instance supersedes the older one', async () => {
  const f = fixture('deploying', { state: deploying, read: live('build-' + 'e'.repeat(32)) });
  await f.pipeline.step(f.record);
  assert.equal(f.saved().phase, 'superseded');
});

test('a failed install stops the instance and reports the real error with its log', async () => {
  const pod = { metadata: { name: name + '-pod', annotations: { 'hmlab.io/build-id': id } },
    status: { initContainerStatuses: [{ name: 'install', state: { waiting: { reason: 'CrashLoopBackOff' } }, lastState: { terminated: { exitCode: 1 } } }] } };
  const f = fixture('deploying', { state: deploying, read: live(id, [pod], false) });
  await f.pipeline.step(f.record);
  const state = f.saved();
  assert.equal(state.phase, 'failed');
  assert.match(state.message, /could not start: ValueError: broken example/);
  assert.match(state.failureLogs.develop, /^\[install\]/);
  assert.ok(f.writes.some(w => w.method === 'PATCH' && w.path.endsWith('/deployments/' + name + '-odoo') && w.body.spec.replicas === 0), 'stopped');
});

test('an instance that never becomes ready is stopped after the startup limit', async () => {
  const f = fixture('deploying', { state: { ...deploying, enteredAt: new Date(Date.now() - 21 * 60000).toISOString() }, read: live(id, [], false) });
  await f.pipeline.step(f.record);
  assert.equal(f.saved().phase, 'failed');
  assert.match(f.saved().message, /did not become ready within 20 minutes/);
});

test('"All standard modules" builds get the longer limit and more memory for the install and the startup', async () => {
  const f = fixture('checking', { state: { developmentModulePolicy: 'standard' }, read: checkPassed });
  await f.pipeline.step(f.record);
  const install = f.writes.find(w => w.path.endsWith('/deployments/' + name + '-odoo')).body.spec.template.spec.initContainers[3];
  assert.equal(install.resources.limits.memory, '4Gi');
  assert.equal(install.resources.requests.memory, '384Mi', 'admission still counts the usual request');
  const plain = fixture('checking', { read: checkPassed });
  await plain.pipeline.step(plain.record);
  assert.equal(plain.writes.find(w => w.path.endsWith('/deployments/' + name + '-odoo')).body.spec.template.spec.initContainers[3].resources.limits.memory, '2Gi');
  for (const [policy, minutes, failed] of [['standard', 21, false], ['standard', 61, true], ['all', 21, true]]) {
    const g = fixture('deploying', { state: { ...deploying, developmentModulePolicy: policy, enteredAt: new Date(Date.now() - minutes * 60000).toISOString() }, read: live(id, [], false) });
    const result = await g.pipeline.step(g.record);
    if (failed) assert.match(g.saved().message, new RegExp('did not become ready within ' + (policy === 'standard' ? 60 : 20) + ' minutes'));
    else assert.deepEqual(result, { deferred: true });
  }
  assert.deepEqual([developmentSettings({}).standardSeconds, developmentSettings({}).standardMemory], [3600, '4Gi']);
  assert.throws(() => developmentSettings({ developmentInstances: { standardTimeoutSeconds: 60 } }), /standardTimeoutSeconds/);
  assert.throws(() => developmentSettings({ developmentInstances: { standardMemory: 'lots' } }), /standardMemory/);
});

test('a check Job that was deleted fails its build instead of stalling the serial build queue', async () => {
  const f = fixture('checking', { read: path => path.endsWith('/jobs/' + id + '-check') ? { status: 404, data: {} } : checkPassed(path) });
  await f.pipeline.step(f.record);
  assert.equal(f.saved().phase, 'failed');
  assert.match(f.saved().message, /check Job of this build no longer exists/);
});

test('instance names, pilots, settings and eligibility', () => {
  assert.match(name, /^sample-dev-[a-f0-9]{12}$/);
  assert.notEqual(developmentName('sample', 'a'), developmentName('sample', 'b'));
  const parent = { project: 'sample', stateName: 'project-sample', dynamic: true, workloadNamespace: 'p', record: { data: { branch: 'main', provisioned: 'true' } } };
  const pilot = developmentPilot(parent, 'feature/x', { baseDomain: 'example.test', proxy: { mode: 'envoy-only' } });
  assert.equal(pilot.project, name);
  assert.equal(pilot.host, name + '.example.test');
  assert.equal(pilot.workloadDeployment, name + '-odoo');
  assert.equal(pilot.development, true);
  assert.equal(pilot.record.data.branch, 'feature/x');
  assert.equal(pilot.record.data.proxyMode, 'envoy-only');
  assert.equal(developmentSettings({ developmentInstances: { enabled: true } }).enabled, false, 'needs builds');
  assert.equal(developmentSettings({ buildsEnabled: true, developmentInstances: { enabled: true } }).enabled, true);
  assert.equal(developmentSettings({ buildsEnabled: true }).enabled, false, 'off unless enabled');
  assert.throws(() => developmentSettings({ developmentInstances: { startupSeconds: 5 } }));
  assert.equal(developmentEligible({ provisioned: 'true' }), true);
  for (const extra of [{ saasOrderId: 'x' }, { saasWorkspaceOrderId: 'x' }, { saasDemo: 'true' }, { deleting: 'true' }])
    assert.equal(developmentEligible({ provisioned: 'true', ...extra }), false);
});

test('instances are listed from their Deployments, and other Deployments are ignored', async () => {
  const item = (branch, deploymentName) => ({ metadata: { name: deploymentName, generation: 1, labels: { 'hmlab.io/project': deploymentName.slice(0, -5) },
    annotations: { [DEVELOPMENT_BRANCH]: branch } }, spec: { replicas: 1, template: { metadata: { annotations: { 'hmlab.io/git-revision': sha } } } },
    status: { observedGeneration: 1, availableReplicas: 1, updatedReplicas: 1 } });
  const k = async path => { assert.match(decodeURIComponent(path), /labelSelector=hmlab\.io\/development-of=sample$/);
    return { status: 200, data: { items: [item('feature/x', name + '-odoo'), item('other', name + '-odoo')] } }; };
  const instances = await listDevelopmentInstances(k, 'p', 'sample');
  assert.deepEqual(instances.map(i => i.branch), ['feature/x']);
  const view = developmentView(instances[0], name + '.example.test');
  assert.equal(view.ready, true);
  assert.equal(view.revision, sha);
});

test('install failures are read from the pod; a short scheduling wait is not one', () => {
  assert.equal(developmentFailure({ status: { initContainerStatuses: [{ name: 'install', state: { running: {} } }] } }), null);
  assert.deepEqual(developmentFailure({ status: { initContainerStatuses: [{ name: 'install', state: { terminated: { exitCode: 137, reason: 'OOMKilled' } } }] } }),
    { container: 'install', reason: 'it ran out of memory' });
  assert.equal(developmentFailure({ status: { conditions: [{ type: 'PodScheduled', status: 'False', reason: 'Unschedulable' }] } }).unschedulable, true);
});

test('provisioning a Development instance creates no database cluster, volume or database policy', async () => {
  const created = [];
  const k = async (path, body) => {
    if (body) { created.push(body); return { status: 201, data: body }; }
    if (path.endsWith('/deployments/sample-odoo')) return { status: 200, data: { spec: { template: { spec: { containers: [{ name: 'odoo', image: 'pinned-image',
      args: ['--addons-path=/mnt/extra-addons,/mnt/project-addons'] }], volumes: [{ name: 'module', configMap: { name: 'project-shared-state' } }] } } } } };
    throw Error('Unexpected read ' + path);
  };
  const config = { origin: 'https://portal.example.test', owner: 'Owner', provisioning: { namespace: 'p', baseDomain: 'example.test', buildsEnabled: true, odooImage: 'pinned-image',
    gatewayName: 'gw', gatewayNamespace: 'gw', httpsListener: 'https', nginxImage: 'nginx', proxy: { mode: 'nginx' } } };
  const parent = { project: 'sample', stateName: 'project-sample', dynamic: true, workloadNamespace: 'p', record: { data: { branch: 'main', provisioned: 'true', odooVersion: '18.0' } } };
  await provisionProject(k, config, developmentPilot(parent, 'feature/x', config.provisioning), null, 'sample', null, { development: true });
  const kinds = created.map(o => o.kind);
  assert.ok(!kinds.includes('Cluster') && !kinds.includes('PersistentVolumeClaim'), kinds.join());
  assert.deepEqual(created.filter(o => o.kind === 'NetworkPolicy').map(o => o.metadata.name), [name + '-odoo']);
  const policy = created.find(o => o.kind === 'NetworkPolicy');
  assert.ok(!JSON.stringify(policy.spec.egress).includes('5432'), 'no database egress');
  const deployment = created.find(o => o.kind === 'Deployment');
  assert.equal(deployment.spec.replicas, 0);
  assert.ok(!deployment.spec.template.spec.nodeSelector);
  const odoo = deployment.spec.template.spec.containers.find(c => c.name === 'odoo');
  const env = Object.fromEntries(odoo.env.map(e => [e.name, e.value ?? e.valueFrom]));
  assert.equal(env.HOST, '127.0.0.1');
  assert.equal(env.PASSWORD, 'unused-local-trust');
  assert.equal(env.HMLAB_ENVIRONMENT, 'development');
  assert.equal(env.HMLAB_CONNECT_HOST, name + '.example.test');
  assert.ok(odoo.args.includes('--max-cron-threads=0'));
  assert.equal(odoo.resources.limits.memory, '1536Mi');
  assert.ok(created.some(o => o.kind === 'Secret' && o.metadata.name === name + '-connect'));
});

test('the portal wires instances into Connect, Logs, Shell, branch deletion and Delete Project', () => {
  const github = readFileSync(new URL('../chart/app/github.mjs', import.meta.url), 'utf8');
  const branchDelete = readFileSync(new URL('../chart/app/branch-delete.mjs', import.meta.url), 'utf8');
  assert.match(github, /cleanupDevelopment:async\(pilot,branch\)=>\{const removed=await removeDevelopment\(pilot,branch\);/);
  assert.match(branchDelete, /await cleanupDevelopment\(pilot,record\.branch\);/);
  assert.match(github, /for\(const instance of await listDevelopmentInstances\(kubernetes,pilot\.workloadNamespace,pilot\.project\)\)await removeDevelopment/);
  // The limit counts running instances, so they never outnumber it even before the 3-day removal.
  assert.match(github, /\.\.\.\(await developmentInstances\(pilot\)\)\.map\(instance => instance\.branch\)/);
  // Shell, Logs, Connect as and Connect resolve the branch through branchPilot.
  assert.match(github, /return branchPilot\(parent,branch\);/);
  assert.match(github, /const target = await branchPilot\(parent, url\.searchParams\.get\('branch'\)/);
  assert.match(github, /source === 'odoo' \? await branchPilot\(pilot, branch\)/);
  assert.match(github, /await branchPilot\(pilot, branch\) : null;/);
  assert.match(shellCommand({ project: name, branch: 'feature/x', production: false, development: true, version: '18.0', addons: '/a' })[2], /Connected to DEVELOPMENT/);
});

test('the install step locks the demo logins and runs only on a new database', () => {
  const runner = readFileSync(new URL('../chart/app/build-runner.py', import.meta.url), 'utf8');
  const develop = runner.slice(runner.indexOf('def develop():'));
  assert.match(develop, /if 'base' in database_modules\(\):/);
  assert.match(develop, /_execute\(False\)/);
  assert.match(develop, /LOCK_DEMO_LOGINS/);
  assert.match(runner, /'develop': develop/);
  assert.match(runner, /secrets\.token_urlsafe\(32\)/);
});

test('instances live 3 days after their last build by default; the lifetime and ceiling are validated', () => {
  const on = developmentSettings({ buildsEnabled: true, developmentInstances: { enabled: true } });
  assert.equal(on.lifetimeDays, 3);
  assert.equal(on.maxInstances, 10);
  assert.throws(() => developmentSettings({ developmentInstances: { lifetimeDays: 0 } }), /lifetimeDays/);
  assert.throws(() => developmentSettings({ developmentInstances: { maxInstances: 0 } }), /maxInstances/);
  const deployment = { metadata: { annotations: { [DEVELOPMENT_BUILT_AT]: '2026-12-01T10:00:00.000Z' } } };
  assert.equal(developmentExpiry(deployment), '2026-12-04T10:00:00.000Z');
  assert.equal(developmentExpiry(deployment, 1), '2026-12-02T10:00:00.000Z');
  assert.equal(developmentExpiry({ metadata: {} }), null);
  assert.equal(developmentView({ branch: 'feature/x', name, deployment: { ...deployment, spec: { replicas: 1 } } }, 'h').expiresAt,
    '2026-12-04T10:00:00.000Z');
});

test('an instance is removed when its lifetime ends or its branch becomes Production or Staging', () => {
  const parent = { record: { data: { branch: 'main' } } };
  const built = at => ({ branch: 'feature/x', deployment: { metadata: { annotations: { [DEVELOPMENT_BUILT_AT]: at } } } });
  const now = Date.parse('2026-12-04T10:00:00Z');
  assert.equal(developmentRemoval(built('2026-12-01T10:00:01Z'), parent, { now }), null, 'one second left');
  assert.match(developmentRemoval(built('2026-12-01T10:00:00Z'), parent, { now }), /no new build for 3 days/);
  assert.match(developmentRemoval(built('2026-12-03T10:00:00Z'), parent, { now, lifetimeDays: 1 }), /for 1 day$/);
  assert.match(developmentRemoval({ ...built('2026-12-04T09:00:00Z'), branch: 'main' }, parent, { now }), /Production branch/);
  assert.match(developmentRemoval(built('2026-12-04T09:00:00Z'), parent, { now, stagingBranches: ['feature/x'] }), /Staging branch/);
  // No build time (an interrupted start): counted from the Deployment's creation.
  assert.ok(developmentRemoval({ branch: 'b', deployment: { metadata: { creationTimestamp: '2026-11-30T00:00:00Z' } } }, parent, { now }));
  assert.equal(developmentRemoval({ branch: 'b', deployment: { metadata: {} } }, parent, { now }), null);
});

test('the removal loop lists every project\'s instances and ignores Deployments whose name does not match', async () => {
  const deployment = (project, branch, nameOverride) => ({ metadata: { name: nameOverride || developmentName(project, branch) + '-odoo',
    labels: { [DEVELOPMENT_OF]: project }, annotations: { [DEVELOPMENT_BRANCH]: branch } } });
  let path;
  const items = await listAllDevelopmentInstances(async p => { path = p; return { status: 200, data: { items: [
    deployment('sample', 'feature/x'), deployment('other', 'b'), deployment('sample', 'y', 'sample-odoo')] } }; }, 'ns');
  assert.match(path, /labelSelector=hmlab.io%2Fdevelopment-of$/);
  assert.deepEqual(items.map(i => [i.project, i.branch]), [['sample', 'feature/x'], ['other', 'b']]);
  await assert.rejects(listAllDevelopmentInstances(async () => ({ status: 500 }), 'ns'), /Could not list/);
});

test('capacity admission: platform ceiling, free CPU and memory on a schedulable Ready worker', () => {
  const resources = developmentResources();
  const node = (nodeName, { cpu = '4', memory = '8Gi', taints, ready = true, unschedulable } = {}) => ({ metadata: { name: nodeName },
    spec: { taints, unschedulable }, status: { allocatable: { cpu, memory }, conditions: [{ type: 'Ready', status: ready ? 'True' : 'False' }] } });
  const pod = (nodeName, cpu, memory, labels = {}, phase = 'Running') => ({ metadata: { labels }, status: { phase },
    spec: { nodeName, containers: [{ resources: { requests: { cpu, memory } } }] } });
  const admit = (nodes, pods = [], instances = [], maxInstances = 10) => developmentAdmission({ nodes, pods, instances, name, resources, maxInstances });
  assert.doesNotThrow(() => admit([node('w1')]));
  // Needs max(install + database, odoo + gateway + database): 125m CPU and 480Mi memory with the defaults.
  assert.throws(() => admit([node('w1', { memory: '400Mi' })]), /no room/);
  assert.throws(() => admit([node('w1')], [pod('w1', '3900m', '1Gi')]), /no room/);
  assert.doesNotThrow(() => admit([node('w1')], [pod('w1', '3900m', '1Gi', {}, 'Succeeded')]), 'finished pods free their requests');
  assert.doesNotThrow(() => admit([node('w1')], [pod('w1', '3900m', '1Gi', { 'hmlab.io/project': name })]), 'the replaced instance stops first');
  assert.throws(() => admit([node('cp', { taints: [{ effect: 'NoSchedule' }] }), node('w2', { ready: false }), node('w3', { unschedulable: true })]), /no room/);
  const others = Array.from({ length: 2 }, (_, i) => ({ name: 'other-' + i }));
  assert.throws(() => admit([node('w1')], [], others, 2), /maximum of 2 Development instances/);
  assert.doesNotThrow(() => admit([node('w1')], [], [others[0], { name }], 2), 'rebuilding a running instance is not a new one');
});

test('the portal removes expired instances under the branch lock and checks capacity before provisioning', () => {
  const source = readFileSync(new URL('../chart/app/github.mjs', import.meta.url), 'utf8');
  assert.match(source, /developmentRemoval\(instance, parent, \{ lifetimeDays, stagingBranches \}\)/);
  assert.match(source, /locks\.tryRun\(\[envScope\(parent\.project, instance\.branch\)\][\s\S]{0,120}removeDevelopment\(parent, instance\.branch\)/);
  assert.match(source, /developmentAdmission\(\{[\s\S]{0,200}\}\);\s*await provisionProject\(/);
});

test('"Update the existing build" keeps the database on the instance\'s own volume and upgrades it in place', async () => {
  const claim = '/persistentvolumeclaims/' + name + '-devdb';
  for (const kept of [false, true]) {
    const f = fixture('checking', { state: { developmentOnCommit: 'update' }, settings: { storageClass: 'local-path' }, read: path =>
      path.endsWith(claim) ? (kept ? { status: 200, data: { metadata: { name: name + '-devdb' } } } : { status: 404, data: {} }) : checkPassed(path) });
    await f.pipeline.step(f.record);
    const state = f.saved();
    assert.equal(state.phase, 'deploying');
    assert.match(state.message, kept ? /updating the Development instance on its kept database/ : /new database with demo data/);
    const created = f.writes.find(w => w.path.endsWith('/persistentvolumeclaims') && w.method === 'POST');
    if (kept) assert.equal(created, undefined, 'the kept volume is reused');
    else {
      assert.equal(created.body.metadata.labels['hmlab.io/project'], name, 'removed with the instance');
      assert.equal(created.body.spec.storageClassName, 'local-path');
      assert.equal(created.body.spec.resources.requests.storage, '2Gi');
    }
    assert.ok(!f.writes.some(w => w.path.endsWith(claim) && w.method === 'DELETE'));
    const pod = f.writes.find(w => w.path.endsWith('/deployments/' + name + '-odoo')).body.spec.template.spec;
    assert.deepEqual(pod.volumes.find(v => v.name === 'devdb'), { name: 'devdb', persistentVolumeClaim: { claimName: name + '-devdb' } });
    // Remounting the kept volume must not make the data directory group-writable (PostgreSQL refuses to start).
    assert.equal(pod.securityContext.fsGroupChangePolicy, 'OnRootMismatch');
    assert.match(pod.initContainers[1].args?.join(' ') ?? JSON.stringify(pod.initContainers[1]), /chmod 0700 \/devdb\/data; exec postgres/);
    const env = Object.fromEntries(pod.initContainers[3].env.filter(e => 'value' in e).map(e => [e.name, e.value]));
    assert.equal(env.BUILD_DEVELOPMENT_UPDATE, 'true');
  }
  // Back to "Start a new build": scratch space again, and the kept volume is deleted (a Rebuild of an update-mode build
  // carries developmentKept from the previous state; it must not say the database was kept).
  const f = fixture('checking', { state: { developmentOnCommit: 'build', developmentKept: true }, read: checkPassed });
  await f.pipeline.step(f.record);
  assert.ok(f.writes.some(w => w.path.endsWith(claim) && w.method === 'DELETE'));
  const pod = f.writes.find(w => w.path.endsWith('/deployments/' + name + '-odoo')).body.spec.template.spec;
  assert.ok(pod.volumes.find(v => v.name === 'devdb').emptyDir);
  assert.ok(!pod.initContainers[3].env.some(e => e.name === 'BUILD_DEVELOPMENT_UPDATE'));
  assert.match(JSON.parse(f.writes.findLast(w => w.body?.data?.state).body.data.state).message, /on a new database/);
});

test('leaving "Update the existing build" deletes the kept database volume instead of leaving it Released', async () => {
  const claim = '/persistentvolumeclaims/' + name + '-devdb';
  const volume = (storageClassName, persistentVolumeReclaimPolicy = 'Retain') => ({ metadata: { name: 'pvc-1', resourceVersion: '9' },
    spec: { storageClassName, persistentVolumeReclaimPolicy, csi: { driver: 'local.csi.openebs.io' } } });
  for (const [pv, released] of [[volume('hmlab-lvm'), true], [volume('hmlab-lvm', 'Delete'), false], [volume('local-path'), false], [null, false]]) {
    const f = fixture('checking', { state: { developmentOnCommit: 'build' }, settings: { growableStorageClass: 'hmlab-lvm' }, read: path =>
      path.endsWith(claim) ? { status: 200, data: { spec: { volumeName: 'pvc-1' } } }
        : path === '/api/v1/persistentvolumes/pvc-1' ? (pv ? { status: 200, data: pv } : { status: 404, data: {} }) : checkPassed(path) });
    await f.pipeline.step(f.record);
    const patch = f.writes.findIndex(w => w.path === '/api/v1/persistentvolumes/pvc-1');
    const removal = f.writes.findIndex(w => w.path.endsWith(claim) && w.method === 'DELETE');
    assert.ok(removal >= 0);
    if (!released) { assert.equal(patch, -1, 'only a retained growable volume is changed'); continue; }
    assert.ok(patch >= 0 && patch < removal, 'switched to Delete before its claim goes');
    assert.equal(f.writes[patch].method, 'PATCH');
    assert.deepEqual(f.writes[patch].body, { metadata: { resourceVersion: '9' }, spec: { persistentVolumeReclaimPolicy: 'Delete' } });
  }
});

test('a Rebuild of a kept-database instance drops the database once, then initializes a new one', async () => {
  const claim = '/persistentvolumeclaims/' + name + '-devdb';
  const f = fixture('checking', { state: { developmentOnCommit: 'update', developmentReset: true }, read: path =>
    path.endsWith(claim) ? { status: 200, data: {} } : checkPassed(path) });
  await f.pipeline.step(f.record);
  assert.match(f.saved().message, /new database with demo data/);
  const database = f.writes.find(w => w.path.endsWith('/deployments/' + name + '-odoo')).body.spec.template.spec.initContainers[2];
  const script = database.command.at(-1);
  assert.match(script, new RegExp('if ! test -e /devdb/reset-' + id + '; then dropdb --if-exists odoo && touch /devdb/reset-' + id + '; fi; '));
  assert.match(script, /\|\| createdb odoo$/);
  const builds = readFileSync(new URL('../chart/app/builds.mjs', import.meta.url), 'utf8');
  assert.match(builds, /\.\.\.\(type === 'development' && \{ developmentReset: true \}\)/);
});
