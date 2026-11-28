import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';
import test from 'node:test';
import { saasPackageCatalog, saasPackageRoutes } from '../chart/app/saas-packages.mjs';
import { managedSaasRoutes } from '../chart/app/managed-saas.mjs';
import { githubRoutes } from '../chart/app/github.mjs';

test('SaaS package mappings accept one bootstrap manifest at the pinned commit in either layout', async t => {
  const repository = 'owner/construction-saas-kit';
  const revision = 'a'.repeat(40);
  const image = 'registry.example.test/odoo@sha256:' + 'b'.repeat(64);
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const handler = githubRoutes({
    config: { owner: 'owner', installationId: '1', origin: 'https://portal.example.test', provisioning: { odooImage: image } },
    credentials: { appId: '1', privateKey },
    kubernetes: async () => assert.fail('Repository verification must not write to Kubernetes')
  });
  const root = 'initial_database/__manifest__.py';
  const nested = 'addons/' + root;
  let files;
  t.mock.method(globalThis, 'fetch', async url => {
    const { pathname, searchParams } = new URL(url);
    const success = data => Response.json(data);
    if (pathname === '/app/installations/1') return success({ account: { login: 'owner' } });
    if (pathname === '/app/installations/1/access_tokens') return success({ token: 'synthetic' });
    const repo = '/repos/' + repository;
    if (pathname === repo)
      return success({ private: true, owner: { login: 'owner' }, full_name: repository, name: 'construction-saas-kit', id: 123 });
    if (pathname === repo + '/commits/main') return success({ sha: 'c'.repeat(40) });
    if (pathname === repo + '/commits/' + revision) return success({ sha: revision });
    if (pathname === repo + '/commits') {
      assert.equal(searchParams.get('sha'), 'main');
      assert.equal(searchParams.get('page'), '2');
      return success([{sha:revision,commit:{message:'Package changes\nDetails',committer:{date:'2026-11-13T10:00:00Z'}}}]);
    }
    assert.ok(pathname.startsWith(repo + '/contents/'));
    assert.equal(searchParams.get('ref'), revision);
    const file = pathname.slice((repo + '/contents/').length);
    assert.ok([root, nested].includes(file));
    return files.includes(file) ? success({ type: 'file' }) : Response.json({}, { status: 404 });
  });
  const resolve = () => handler.resolveSaasRepository({ repository, ref: 'main', odooRelease: '20-community', commitSha:revision });
  assert.deepEqual(await handler.listSaasRepositoryCommits({repository,ref:'main',page:2}),{
    commits:[{sha:revision,message:'Package changes\nDetails',date:'2026-11-13T10:00:00Z'}],hasMore:false
  });
  for (files of [[root], [nested]]) {
    assert.deepEqual(await resolve(), { repository, repositoryId: '123', ref: 'main', revision, odooRelease: '20-community', image });
  }
  for (files of [[], [root, nested]]) {
    await assert.rejects(resolve, { status: 422, message: /exactly one location/ });
  }
});

test('repository approvals pass a pinned bootstrap release to provisioning without a template project', async () => {
  const id = randomUUID(), base = '/api/internal/managed-saas';
  const release = {
    repository: 'owner/construction-saas-kit', repositoryId: '123', ref: 'main',
    revision: 'a'.repeat(40), odooRelease: '20-enterprise', image: 'registry.example.test/odoo@sha256:' + 'b'.repeat(64)
  };
  let mapping = { source: release };
  const route = managedSaasRoutes({
    token: 'local-test', releases: {}, mappedRepository: async () => mapping,
    mappedTemplate: async () => assert.fail('Should not consult the project catalog'),
    reserve: async (_, approved) => ({ status: approved ? 202 : 409, body: approved })
  });
  const request = async (path, body) => {
    const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), {
      method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer local-test', 'idempotency-key': id, 'content-type': 'application/json' }
    });
    let response;
    await route(req, new URL(path, 'https://portal.example.test'), (status, result) => { response = { status, result }; });
    return response;
  };
  const source = base + '/source?package=construction';
  const { status, result: { template } } = await request(source);
  assert.equal(status, 200);
  assert.match(template, /^package:construction@[a-f0-9]{64}$/);
  const order = { id, template, company: 'Test', customerEmail: 'test@example.test', term: 1, seats: 2 };
  // The company name is display text: control characters and line breaks are refused (audit run 7).
  for (const company of ['Acme\r\nInjected line', 'Tab\tseparated', 'Bell\u0007']) assert.equal((await request(base, { ...order, company })).status, 422, JSON.stringify(company));
  assert.deepEqual(await request(base, order), { status: 202, result: { ...release, package: 'construction', bootstrapModule: 'initial_database' } });
  mapping = { source: { ...release, revision: 'c'.repeat(40) } };
  assert.equal((await request(base, order)).status, 409);
  mapping = { source: null };
  assert.equal((await request(source)).status, 404);
});

test('SaaS mappings require platform ownership and the resolver uses its own read-only token', async () => {
  const origin = 'https://portal.example.test';
  const catalog = {
    repositorySettings: async () => [],
    resolve: async () => 'project:example',
    save: async () => assert.fail('Unauthorized mutation')
  };
  const handle = saasPackageRoutes({ catalog, isOwner: req => req.owner, origin, odooReleases: () => [],
    listCommits: async args => ({args,commits:[],hasMore:false}) });
  async function request(path, { method = 'GET', owner = false, headers = {} } = {}) {
    let result;
    const handled = await handle({ method, owner, headers }, new URL(path, origin), (status, body) => { result = { status, body }; });
    return handled === false ? 'unhandled' : result;
  }
  const admin = '/api/admin/saas-packages';
  const source = '/api/saas-packages/source?package=construction';
  const reader = { authorization: 'Bearer test-reader' };
  assert.equal((await request(admin, { headers: reader })).status, 403);
  const commits=admin+'/commits?repository=owner%2Fkit&ref=main&page=2';
  assert.equal((await request(commits, {headers:reader})).status,403);
  assert.equal((await request(commits, {owner:true,method:'PATCH'})).status,405);
  assert.equal((await request(admin+'/commits?repository=owner%2Fkit&ref=main&page=-1',{owner:true})).status,422);
  assert.deepEqual((await request(commits,{owner:true})).body.args,{repository:'owner/kit',ref:'main',page:2});

  assert.equal((await request(admin, { owner: true })).status, 200);
  assert.equal((await request(admin, { owner: true, method: 'PATCH' })).status, 403);
  // The bearer-token package reader was retired with the construction pilot (L4).
  assert.equal(await request(source, { headers: reader }), 'unhandled');
  assert.equal(await request(source, { owner: true }), 'unhandled');
});

test('PostgreSQL mappings reject stale edits, stop resolving during deletion, and never follow a reused project name',
  { skip: !process.env.HMLAB_SAAS_TEST_DATABASE_URL }, async t => {
    const require = createRequire(new URL('../store/package.json', import.meta.url));
    const { Pool } = require('pg');
    const pool = new Pool({ connectionString: process.env.HMLAB_SAAS_TEST_DATABASE_URL });
    t.after(() => pool.end());
    const query = pool.query.bind(pool);
    const catalog = saasPackageCatalog(query);
    const uid = randomUUID(), second = randomUUID(), pending = randomUUID();
    const insert = (name, uid, provisioned) => query('INSERT INTO portal_catalog.records (name, uid, data) VALUES ($1, $2, $3)',
      ['project-' + name, uid, { name, provisioned }]);
    await insert('saas-master', uid, 'true');
    await insert('saas-other', second, 'true');
    await insert('saas-pending', pending, '');
    assert.equal(await catalog.resolve('construction'), null);
    assert.equal(await catalog.save('construction', pending, null), false);
    assert.deepEqual((await Promise.all([
      catalog.save('construction', uid, null),
      catalog.save('construction', uid, null)
    ])).sort(), [false, true]);
    const mapping = (await catalog.list()).packages.find(p => p.id === 'construction');
    assert.equal(mapping.projectUid, uid);
    assert.equal(await catalog.resolve('construction'), 'project:' + uid);
    const source = { repository: 'owner/construction-saas-kit', ref: 'main', revision: 'a'.repeat(40) };
    assert.deepEqual((await Promise.all([
      catalog.saveRepository('construction', source, null),
      catalog.saveRepository('construction', source, null)
    ])).sort(), [false, true]);
    const repositoryMapping = (await catalog.repositorySettings()).find(p => p.id === 'construction');
    assert.deepEqual(repositoryMapping.source, source);
    assert.equal(repositoryMapping.legacy, false);
    assert.equal(await catalog.saveRepository('construction', null, randomUUID()), false);
    assert.equal(await catalog.saveRepository('construction', null, repositoryMapping.revision), true);
    assert.deepEqual(await catalog.resolveRepository('construction'), { source: null });
    assert.equal(await catalog.save('construction', second, mapping.revision), true);
    assert.equal(await catalog.save('construction', null, mapping.revision), false);
    await query("UPDATE portal_catalog.records SET data = data || '{\"deleting\":\"true\"}' WHERE uid = $1", [second]);
    assert.equal(await catalog.resolve('construction'), null);
    const unavailable = (await catalog.list()).packages.find(p => p.id === 'construction');
    assert.equal(unavailable.projectUid, null);
    assert.ok(unavailable.revision);
    assert.equal(await catalog.save('construction', null, unavailable.revision), true);
    assert.equal(await catalog.save('construction', uid, null), true);
    await query('DELETE FROM portal_catalog.records WHERE uid = $1', [uid]);
    await insert('saas-master', randomUUID(), 'true');
    assert.equal(await catalog.resolve('construction'), null);
    assert.equal((await catalog.list()).packages.find(p => p.id === 'construction').revision, null);
  });
