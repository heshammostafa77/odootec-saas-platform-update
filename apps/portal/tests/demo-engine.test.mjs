import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { managedSaasRoutes } from '../chart/app/managed-saas.mjs';

const token = 'demo-token-for-tests';
const rev = '11111111-2222-4333-8444-555555555555';
const sha = 'a'.repeat(40);
const pinned = { repository: 'odootec/hr-demo-kit', repositoryId: '42', ref: 'main', revision: sha, odooRelease: '19-enterprise', image: 'registry.test/odoo@sha256:' + 'b'.repeat(64) };

function request(method, path, body, headers = {}) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  Object.assign(req, { method, url: path, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...headers } });
  return req;
}
async function call(routes, method, path, body, headers) {
  let result;
  const handled = await routes(request(method, path, body, headers), new URL(path, 'http://engine.test'), (status, json) => { result = { status, json }; });
  return handled ? result : null;
}
function engine(overrides = {}) {
  const saved = [], reserved = [], removed = [];
  const templates = new Map([['hr', { id: 'hr', name: 'HR Demo', disabled: false, source: pinned, revision: rev }]]);
  const demo = {
    templates: {
      list: async () => [...templates.values()],
      get: async id => templates.get(id) ?? null,
      save: async (id, value, revision) => {
        saved.push({ id, value, revision });
        const current = templates.get(id);
        if (revision === null ? current : current?.revision !== revision) return false;
        templates.set(id, { id, ...value, revision: '99999999-2222-4333-8444-555555555555' });
        return true;
      },
      resolveRepository: async id => { const t = templates.get(id); return t && !t.disabled ? { source: t.source } : null; }
    },
    resolveSource: async source => ({ ...pinned, repository: source.repository, ref: source.ref }),
    listCommits: async () => ({ commits: [{ sha }], hasMore: false }),
    odooReleases: () => [{ id: '19-enterprise', version: '19.0', edition: 'enterprise', image: pinned.image }],
    remove: async (id, confirmation) => { removed.push({ id, confirmation }); return { status: 202, body: { phase: 'removed' } }; },
    ...overrides
  };
  const routes = managedSaasRoutes({ token, releases: {}, mappedTemplate: async () => null,
    reserve: async (order, release) => { reserved.push({ order, release }); return { status: 202, body: { id: 'managed-' + order.id, status: 'queued' } }; },
    demo });
  return { routes, saved, reserved, removed };
}

test('demo templates are listed with the Odoo releases and need the bearer token', async () => {
  const { routes } = engine();
  const list = await call(routes, 'GET', '/api/internal/managed-saas/packages');
  assert.equal(list.status, 200);
  assert.deepEqual(list.json.packages.map(p => p.id), ['hr']);
  assert.deepEqual(list.json.releases, [{ id: '19-enterprise', version: '19.0', edition: 'enterprise' }]);
  let denied;
  await routes(Object.assign(request('GET', '/api/internal/managed-saas/packages'), { headers: { authorization: 'Bearer wrong' } }),
    new URL('http://engine.test/api/internal/managed-saas/packages'), (status) => { denied = status; });
  assert.equal(denied, 403);
});

test('adding and pinning a template validates input and uses the optimistic revision', async () => {
  const { routes, saved } = engine();
  const source = { repository: 'odootec/construction-saas-kit', ref: 'main', odooRelease: '19-enterprise' };
  assert.equal((await call(routes, 'PATCH', '/api/internal/managed-saas/packages?package=construction',
    { name: 'Construction Demo', disabled: false, source, revision: null })).status, 200);
  assert.equal(saved.at(-1).value.source.revision, sha, 'the pinned commit is stored, not the branch');
  assert.equal((await call(routes, 'PATCH', '/api/internal/managed-saas/packages?package=hr',
    { name: 'HR Demo', disabled: false, source, revision: '00000000-2222-4333-8444-555555555555' })).status, 409);
  assert.equal((await call(routes, 'PATCH', '/api/internal/managed-saas/packages?package=Bad_Id',
    { name: 'x', disabled: false, source, revision: null })).status, 422);
  assert.equal((await call(routes, 'PATCH', '/api/internal/managed-saas/packages?package=hr',
    { name: 'HR Demo', disabled: false, source: { ...source, odooRelease: '17-community' }, revision: rev })).status, 422);
});

test('a demo is created only from the pinned template reference', async () => {
  const { routes, reserved } = engine();
  const source = await call(routes, 'GET', '/api/internal/managed-saas/source?package=hr');
  assert.equal(source.status, 200);
  assert.match(source.json.template, /^package:hr@[a-f0-9]{64}$/);
  const id = '0f0f0f0f-2222-4333-8444-555555555555';
  const order = { id, template: source.json.template, company: 'Example Prospect', customerEmail: 'consultant@example.com', term: 1, seats: 1, odooSubdomain: 'example-demo' };
  assert.equal((await call(routes, 'POST', '/api/internal/managed-saas', order, { 'idempotency-key': id })).status, 202);
  assert.equal(reserved.at(-1).release.revision, sha);
  assert.equal(reserved.at(-1).release.bootstrapModule, 'initial_database');
  assert.equal((await call(routes, 'GET', '/api/internal/managed-saas/source?package=unknown')).status, 404);
});

test('a test demo builds a candidate commit without changing the pin', async () => {
  const { routes, reserved, saved } = engine();
  const id = '1f0f0f0f-2222-4333-8444-555555555555';
  const result = await call(routes, 'POST', '/api/internal/managed-saas/packages/test', { id, package: 'hr',
    source: { repository: 'odootec/hr-demo-kit', ref: 'feature', odooRelease: '19-enterprise' },
    company: 'Template test', customerEmail: 'admin@example.com', odooSubdomain: 'test-hr-1a2b' }, { 'idempotency-key': id });
  assert.equal(result.status, 202);
  assert.equal(reserved.at(-1).release.ref, 'feature');
  assert.equal(reserved.at(-1).order.term, 1);
  assert.equal(saved.length, 0);
});

test('remove needs the demo host as confirmation and exists only on the demo engine', async () => {
  const { routes, removed } = engine();
  const id = '2f0f0f0f-2222-4333-8444-555555555555';
  assert.equal((await call(routes, 'POST', '/api/internal/managed-saas/managed-' + id + '/remove', {})).status, 422);
  assert.equal((await call(routes, 'POST', '/api/internal/managed-saas/managed-' + id + '/remove', { confirmation: 'example-demo.demos.example.test' })).status, 202);
  assert.deepEqual(removed, [{ id, confirmation: 'example-demo.demos.example.test' }]);
  const plain = managedSaasRoutes({ token, releases: {}, mappedTemplate: async () => null, reserve: async () => ({}) });
  assert.equal((await call(plain, 'POST', '/api/internal/managed-saas/managed-' + id + '/remove', { confirmation: 'x' })).status, 404);
  assert.equal((await call(plain, 'GET', '/api/internal/managed-saas/packages')).status, 404);
});

test('a failed demo answer says why in one redacted line; other answers carry no error', async () => {
  const { managedResult, failureLine } = await import('../chart/app/github.mjs');
  const message = 'Initial deployment failed: ParseError: Invalid field hr.employee.x_grade (odootec_hr_demo)\ndatabase snapshot restored.';
  assert.deepEqual(managedResult('abc', 'failed', 'x.demos.example.test', failureLine(message)),
    { id: 'managed-abc', status: 'failed', host: 'x.demos.example.test', error: 'Initial deployment failed: ParseError: Invalid field hr.employee.x_grade (odootec_hr_demo)' });
  assert.equal(failureLine('PGPASSWORD=hunter2 failed\n\nKeyError: x_grade'), 'KeyError: x_grade');
  assert.equal(failureLine('x'.repeat(900)).length, 600);
  assert.deepEqual(managedResult('abc', 'provisioning', 'x.demos.example.test', 'stale'), { id: 'managed-abc', status: 'provisioning', host: 'x.demos.example.test' });
  assert.equal(managedResult('abc', 'ready', 'x.demos.example.test', 'stale').error, undefined);
});

test('the template pickers list repositories and branches only on the demo engine', async () => {
  const { routes } = engine({
    repositories: async () => ({ accounts: ['heshammostafa77', 'odootec-org'], repositories: [{ account: 'odootec-org', accountType: 'Organization', repository: 'odootec-org/hr-demo', private: true, defaultBranch: 'main' }] }),
    branches: async repository => ({ repository, defaultBranch: 'main', branches: ['main', 'develop'] })
  });
  const repos = await call(routes, 'GET', '/api/internal/managed-saas/packages/repositories');
  assert.equal(repos.status, 200);
  assert.equal(repos.json.repositories[0].repository, 'odootec-org/hr-demo');
  const branches = await call(routes, 'GET', '/api/internal/managed-saas/packages/branches?repository=odootec-org/hr-demo');
  assert.deepEqual(branches.json.branches, ['main', 'develop']);
  assert.equal((await call(routes, 'GET', '/api/internal/managed-saas/packages/branches?repository=../etc')).status, 422);
  assert.equal((await call(routes, 'POST', '/api/internal/managed-saas/packages/repositories')).status, 405);
  const plain = managedSaasRoutes({ token, releases: {}, mappedTemplate: async () => null, reserve: async () => ({}) });
  assert.equal((await call(plain, 'GET', '/api/internal/managed-saas/packages/repositories')).status, 404);
});
