// Post-deploy Projects smoke test (apps/portal/chart/smoke/projects-smoke.mjs, docs/PORTAL-SMOKE-TESTS.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { githubRoutes } from '../chart/app/github.mjs';
import { runSmoke, sessionCookie } from '../chart/smoke/projects-smoke.mjs';

const key = 'synthetic-smoke-session-key', privateKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
const stage = { name: 'sample-stg-one', branch: 'STG-one', configured: true, host: 'stage.example.com' };

// The real portal routes with a fake cluster: one project whose Staging runs with nginx routing.
function portal() {
  const record = { metadata: { name: 'project-sample', resourceVersion: '1', labels: { 'hmlab.io/project-record': 'true' } }, data: {
    name: 'sample', host: 'production.example.com', repository: 'https://github.com/owner/sample', fullName: 'owner/sample', repositoryId: '1',
    branch: 'PRD', provisioned: 'true', stagingEnvironments: JSON.stringify([stage]),
    collaborators: JSON.stringify([{ id: 20, login: 'developer', role: 'developer' }, { id: 30, login: 'admin', role: 'admin' }]) } };
  const writes = [];
  const workload = { metadata: { name: 'sample-stg-one-odoo', resourceVersion: '5', generation: 1, annotations: {} }, spec: { replicas: 1, template: { metadata: { annotations: {} }, spec: { containers: [] } } },
    status: { availableReplicas: 1, updatedReplicas: 1, observedGeneration: 1 } };
  let backend = 'sample-stg-one-odoo';
  const k = async (path, body, method = body ? 'POST' : 'GET') => {
    if (body) {
      writes.push({ path, body, method });
      if (path.includes('/httproutes/')) backend = body.spec.rules[0].backendRefs[0].name;
      if (path.endsWith('/deployments/sample-stg-one-odoo')) {
        Object.assign(workload.metadata.annotations, body.metadata.annotations);
        for (const [name, value] of Object.entries(workload.metadata.annotations)) if (value === null) delete workload.metadata.annotations[name];
        if (body.spec) workload.spec.replicas = body.spec.replicas;
      }
      return { status: 200, data: body };
    }
    if (path.includes('project-record')) return { status: 200, data: { items: [structuredClone(record)] } };
    if (path.includes('build-record')) return { status: 200, data: { items: [] } };
    if (path.endsWith('/project-sample')) return { status: 200, data: structuredClone(record) };
    if (path.endsWith('/deployments/sample-stg-one-odoo')) return { status: 200, data: structuredClone(workload) };
    if (path.includes('/httproutes/')) return { status: 200, data: { metadata: { name: path.split('/').pop(), resourceVersion: '1', labels: { 'hmlab.io/proxy-mode': 'nginx' } },
      spec: { rules: [{ backendRefs: [{ name: backend, port: 80 }] }] } } };
    if (path.includes('/deployments/')) return { status: 200, data: { metadata: { generation: 1, annotations: {} }, spec: { replicas: 1, template: { metadata: { annotations: {} }, spec: { containers: [] } } },
      status: { availableReplicas: 1, updatedReplicas: 1, observedGeneration: 1 } } };
    if (path.includes('/pods?')) return { status: 200, data: { items: [] } };
    return { status: 404 };
  };
  const config = { enabled: true, owner: 'owner', ownerId: 1, allowedUsers: ['owner'], installationId: '1', origin: 'https://portal.example.com',
    provisioning: { namespace: 'test', shellEnabled: true, buildsEnabled: false }, prometheusUrl: '' };
  const handler = githubRoutes({ config, credentials: { clientId: 'id', clientSecret: 'synthetic', appId: '1', privateKey, webhookSecret: 'synthetic',
    sessionKey: key, projectKey: 'synthetic' }, kubernetes: k, html: '' });
  async function call(path, { cookie, method = 'GET', headers = {} }) {
    const req = Readable.from([]);
    Object.assign(req, { url: path, method, headers: { cookie, ...headers } });
    let result; const res = { setHeader() {}, writeHead(status) { result = { status }; }, end() {} };
    await handler(req, res, (status, body) => { result = { status, body }; });
    return result;
  }
  return { call, writes, workload, backend: () => backend, config };
}

test('the smoke session is the portal owner session and expires within 15 minutes', async () => {
  const p = portal(), now = Date.now();
  const cookie = sessionCookie(key, { login: 'owner', id: 1 }, now);
  const catalog = await p.call('/api/projects', { cookie });
  assert.equal(catalog.status, 200);
  assert.equal(catalog.body.administrator, true);
  assert.deepEqual(catalog.body.projects.map(item => item.name), ['sample']);
  assert.equal((await p.call('/api/projects', { cookie: sessionCookie('another-key', { login: 'owner', id: 1 }, now) })).body.administrator, false);
  assert.equal((await p.call('/api/projects', { cookie: sessionCookie(key, { login: 'owner', id: 1 }, now - 16 * 60000) })).body.administrator, false);
});

test('Stop Staging: project administrators only, same request checks as Resume, and Resume starts it again', async () => {
  const p = portal(), headers = { origin: p.config.origin, 'x-hmlab-project': '1' };
  const stop = '/api/staging-environment?project=sample&branch=STG-one&action=stop';
  assert.equal((await p.call(stop, { cookie: sessionCookie(key, { login: 'developer', id: 20 }), method: 'POST', headers })).status, 403);
  assert.equal((await p.call(stop, { cookie: sessionCookie(key, { login: 'admin', id: 30 }), method: 'POST' })).status, 403, 'needs the portal headers');
  assert.deepEqual(p.writes, []);
  const admin = sessionCookie(key, { login: 'admin', id: 30 });
  assert.deepEqual(await p.call(stop, { cookie: admin, method: 'POST', headers }), { status: 200, body: { message: 'Staging stopped.' } });
  assert.equal(p.workload.spec.replicas, 0);
  assert.equal(p.backend(), 'staging-stopped');
  assert.equal((await p.call(stop, { cookie: admin, method: 'POST', headers })).body.message, 'Staging is already stopped.');
  const resume = await p.call(stop.replace('stop', 'resume'), { cookie: admin, method: 'POST', headers });
  assert.equal(resume.body.message, 'Starting Staging…');
  assert.equal(p.workload.spec.replicas, 1);
  assert.equal((await p.call(stop.replace('STG-one', 'STG-missing'), { cookie: admin, method: 'POST', headers })).status, 404);
});

// A scripted portal for runSmoke: Staging state moves as the portal would (start takes `startPolls` polls).
function fakePortal({ stopped = false, branches = [{ name: 'dev-1', revision: 'a'.repeat(40) }], builds = [{ branch: 'PRD' }],
  commits = [{ id: 'b'.repeat(40) }], startPolls = 2, failResume = false } = {}) {
  const calls = [];
  const staging = { name: 'build-e2e-test-stg-x', branch: 'STG-1', ready: !stopped, idleStopped: stopped, idleResuming: false, building: false };
  let pending = 0;
  const reply = (status, body) => ({ status, json: async () => body });
  const fetch = async (url, options) => {
    const { pathname, searchParams } = new URL(url);
    calls.push(options.method + ' ' + pathname + (searchParams.get('action') ? ':' + searchParams.get('action') : ''));
    assert.match(options.headers.cookie, /^__Host-hmlab_session=[\w-]+\.[\w-]{43}$/);
    if (options.method === 'POST') assert.deepEqual([options.headers.origin, options.headers['x-hmlab-project']], ['https://portal.example.com', '1']);
    if (pathname === '/api/projects') {
      if (staging.idleResuming && --pending <= 0) Object.assign(staging, { idleResuming: false, ready: true });
      return reply(200, { administrator: true, projects: [{ name: 'build-e2e-test', branch: 'PRD', ready: true, staging: [structuredClone(staging)] }] });
    }
    if (pathname === '/api/project-branches') return reply(200, { branches });
    if (pathname === '/api/project-builds') return reply(200, { builds });
    if (pathname === '/api/project-commits') return reply(200, { commits });
    if (pathname === '/api/staging-environment' && searchParams.get('action') === 'stop') {
      Object.assign(staging, { idleStopped: true, ready: false }); return reply(200, { message: 'Staging stopped.' });
    }
    if (pathname === '/api/staging-environment' && searchParams.get('action') === 'resume') {
      if (failResume) return reply(409, { error: 'Staging workload unavailable.' });
      Object.assign(staging, { idleStopped: false, idleResuming: true }); pending = startPolls; return reply(200, { message: 'Starting Staging…' });
    }
    return reply(404, { error: 'Page not found.' });
  };
  let clock = 0;
  const options = { portalUrl: 'http://platform-setup', origin: 'https://portal.example.com', sessionKey: key, owner: { login: 'owner', id: 1 },
    project: 'build-e2e-test', stagingBranch: 'STG-1', fetch, log: () => {}, now: () => clock, wait: async ms => { clock += ms; } };
  return { calls, staging, options, actions: () => calls.filter(c => c.startsWith('POST')) };
}

test('a running Staging is stopped, started and left running; every check passes', async () => {
  const f = fakePortal();
  const outcome = await runSmoke(f.options);
  assert.equal(outcome.ok, true, outcome.summary);
  assert.deepEqual(outcome.results.map(r => r.name), ['project is listed and ready', 'branches are listed', 'build history is listed',
    'commit history of PRD is listed', 'commit history of STG-1 is listed', 'Staging STG-1 can start']);
  assert.equal(outcome.results[1].detail, 'PRD, STG-1, dev-1');
  assert.deepEqual(f.actions(), ['POST /api/staging-environment:stop', 'POST /api/staging-environment:resume']);
  assert.equal(f.staging.ready && !f.staging.idleStopped, true);
});

test('a stopped Staging is started, then stopped again', async () => {
  const f = fakePortal({ stopped: true });
  const outcome = await runSmoke(f.options);
  assert.equal(outcome.ok, true, outcome.summary);
  assert.match(outcome.results.at(-1).detail, /left stopped as found/);
  assert.deepEqual(f.actions(), ['POST /api/staging-environment:resume', 'POST /api/staging-environment:stop']);
  assert.equal(f.staging.idleStopped, true);
});

test('missing history fails the run with the reason', async () => {
  for (const [options, failed] of [[{ builds: [] }, 'build history is listed'], [{ commits: [] }, 'commit history of PRD is listed'],
    [{ branches: [{ name: 'x', revision: 'nope' }] }, 'branches are listed']]) {
    const outcome = await runSmoke(fakePortal(options).options);
    assert.equal(outcome.ok, false);
    assert.ok(outcome.results.some(r => r.name === failed && !r.ok), failed);
    assert.match(outcome.summary, new RegExp('failed on build-e2e-test: .*' + failed));
  }
});

test('a Staging that does not start fails the run and is put back as found', async () => {
  let f = fakePortal({ startPolls: 1000 });
  f.options.stagingSeconds = 20;
  let outcome = await runSmoke(f.options);
  assert.equal(outcome.ok, false);
  assert.match(outcome.summary, /Staging STG-1 can start \(Staging did not start within 20 s\)/);

  f = fakePortal({ failResume: true });
  outcome = await runSmoke(f.options);
  assert.equal(outcome.ok, false);
  assert.match(outcome.summary, /answered 409: Staging workload unavailable/);
  assert.deepEqual(f.actions(), ['POST /api/staging-environment:stop', 'POST /api/staging-environment:resume', 'POST /api/staging-environment:resume'],
    'the cleanup tries to start the Staging it stopped');
});

test('a session the portal does not accept as the owner fails before touching Staging', async () => {
  const f = fakePortal();
  const fetch = f.options.fetch;
  f.options.fetch = async (url, options) => new URL(url).pathname === '/api/projects'
    ? { status: 200, json: async () => ({ administrator: false, projects: [] }) } : fetch(url, options);
  const outcome = await runSmoke(f.options);
  assert.equal(outcome.ok, false);
  assert.match(outcome.summary, /not accepted as the platform owner/);
  assert.deepEqual(f.actions(), []);
});

test('the hook template ships this script as a post-upgrade Job without cluster credentials', () => {
  const template = readFileSync(new URL('../chart/templates/smoke-test.yaml', import.meta.url), 'utf8');
  assert.match(template, /helm\.sh\/hook: post-upgrade/);
  assert.match(template, /\.Files\.Get "smoke\/projects-smoke\.mjs"/);
  assert.match(template, /automountServiceAccountToken: false/);
  assert.match(template, /backoffLimit: 0/);
});
