import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import test from 'node:test';
import { githubRoutes } from '../chart/app/github.mjs';
import { managedGitConfig } from '../chart/app/managed-saas.mjs';

// SaaS Kit repositories on another allowed account (github.packageAccounts), such as the OdooTec
// organization: read through that account's installation, never with the owner's token.
const image = 'registry.example.test/odoo@sha256:' + 'b'.repeat(64);
const revision = 'a'.repeat(40);
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const header = token => 'Authorization: Basic ' + Buffer.from('x-access-token:' + token).toString('base64');

function portal(packageAccounts) {
  return githubRoutes({
    config: { enabled: true, owner: 'owner', allowedUsers: ['owner'], installationId: '1', origin: 'https://portal.example.test',
      packageAccounts, provisioning: { odooImage: image } },
    credentials: { appId: '1', privateKey, clientId: 'c', clientSecret: 's', webhookSecret: 'w' },
    kubernetes: async () => assert.fail('Package reads must not write to Kubernetes')
  });
}

function github(t) {
  const seen = [];
  const tokens = { 1: 'owner-token', 9: 'org-token', 7: 'stranger-token' };
  const accounts = { 1: 'owner', 9: 'OdooTec', 7: 'stranger' };
  const repositories = {
    'owner-token': [{ full_name: 'owner/construction-saas-kit', name: 'construction-saas-kit', private: true, default_branch: 'PRD' },
      { full_name: 'owner/saas-0123', name: 'saas-0123', private: true, default_branch: 'main' },
      { full_name: 'owner/public-kit', name: 'public-kit', private: false, default_branch: 'main' }],
    'org-token': [{ full_name: 'OdooTec/property-kit', name: 'property-kit', private: true, default_branch: 'main' },
      { full_name: 'OdooTec/old-kit', name: 'old-kit', private: true, archived: true, default_branch: 'main' }],
    'stranger-token': [{ full_name: 'stranger/kit', name: 'kit', private: true, default_branch: 'main' }]
  };
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const { pathname } = new URL(url);
    const auth = String(options.headers?.Authorization || options.headers?.authorization || '');
    seen.push({ pathname, auth });
    const ok = data => Response.json(data);
    const installation = pathname.match(/^\/app\/installations\/(\d+)(\/access_tokens)?$/);
    if (installation) return ok(installation[2] ? { token: tokens[installation[1]] } : { id: Number(installation[1]), account: { login: accounts[installation[1]] } });
    if (pathname === '/app/installations') return ok(Object.keys(tokens).map(id => ({ id: Number(id), account: { login: accounts[id], type: 'User' } })));
    if (pathname === '/repos/OdooTec/property-kit/installation') return ok({ id: 9, account: { login: 'OdooTec' } });
    if (pathname === '/installation/repositories') {
      const token = Object.keys(repositories).find(value => auth.includes(value));
      return ok({ total_count: repositories[token].length, repositories: repositories[token].map(repo => ({ ...repo, id: repo.name.length, owner: { login: repo.full_name.split('/')[0] } })) });
    }
    if (pathname === '/repos/OdooTec/property-kit')
      return ok({ id: 555, private: true, full_name: 'OdooTec/property-kit', name: 'property-kit', owner: { login: 'OdooTec' } });
    if (pathname === '/repos/stranger/kit')
      return ok({ id: 556, private: true, full_name: 'stranger/kit', name: 'kit', owner: { login: 'stranger' } });
    if (pathname.endsWith('/commits/' + revision)) return ok({ sha: revision });
    if (pathname.endsWith('/contents/initial_database/__manifest__.py')) return ok({ type: 'file' });
    if (pathname.includes('/contents/')) return Response.json({}, { status: 404 });
    return Response.json({ message: 'unexpected ' + pathname }, { status: 500 });
  });
  return seen;
}

test('Git sends each account only its own installation token', () => {
  const single = managedGitConfig('owner-token');
  assert.equal(single.GIT_CONFIG_KEY_0, 'http.https://github.com/.extraHeader');
  assert.equal(single.GIT_CONFIG_VALUE_0, header('owner-token'));
  assert.equal(single.GIT_CONFIG_KEY_1, 'http.followRedirects');

  const split = managedGitConfig({ accounts: { heshammostafa07: 'owner-token', OdooTec: 'org-token' } });
  assert.equal(split.GIT_CONFIG_COUNT, '3');
  assert.equal(split.GIT_CONFIG_KEY_0, 'http.https://github.com/heshammostafa07/.extraHeader');
  assert.equal(split.GIT_CONFIG_VALUE_0, header('owner-token'));
  assert.equal(split.GIT_CONFIG_KEY_1, 'http.https://github.com/OdooTec/.extraHeader');
  assert.equal(split.GIT_CONFIG_VALUE_1, header('org-token'));
  assert.ok(!Object.values(split).includes('http.https://github.com/.extraHeader'), 'no header for every GitHub URL');

  for (const bad of [{ accounts: {} }, { accounts: { 'a/b': 't' } }, { accounts: { owner: '' } }, null])
    assert.throws(() => managedGitConfig(bad), /Invalid Git access/);
});

test('a Kit on an allowed organization is read with that organization\'s installation', async t => {
  const seen = github(t);
  const pin = await portal(['OdooTec']).resolveSaasRepository({ repository: 'OdooTec/property-kit', ref: 'main', odooRelease: '20-community', commitSha: revision });
  assert.deepEqual(pin, { repository: 'OdooTec/property-kit', repositoryId: '555', ref: 'main', revision, odooRelease: '20-community', image });
  const reads = seen.filter(call => call.pathname.startsWith('/repos/OdooTec/property-kit') && !call.pathname.endsWith('/installation'));
  assert.ok(reads.length >= 3);
  assert.ok(reads.every(call => call.auth.includes('org-token')), 'every Kit read uses the organization token');
  assert.ok(!seen.some(call => call.auth.includes('owner-token')), 'the owner token is never requested for an organization Kit');
});

test('a Kit on an account that is not allowed is refused', async t => {
  github(t);
  await assert.rejects(portal(['OdooTec']).resolveSaasRepository({ repository: 'stranger/kit', ref: 'main', odooRelease: '20-community', commitSha: revision }),
    { status: 422 });
});

test('the package picker lists private, active Kit candidates of each allowed account only', async t => {
  github(t);
  assert.deepEqual(await portal(['OdooTec']).packageRepositories(), {
    accounts: ['owner', 'odootec'],
    repositories: [
      { account: 'OdooTec', accountType: 'User', repository: 'OdooTec/property-kit', private: true, defaultBranch: 'main' },
      { account: 'owner', accountType: 'User', repository: 'owner/construction-saas-kit', private: true, defaultBranch: 'PRD' }
    ]
  });
  assert.deepEqual((await portal(undefined).packageRepositories()).accounts, ['owner'], 'the owner alone without packageAccounts');
});

test('packageAccounts must be GitHub logins', () => {
  assert.throws(() => portal(['not a login']), /github.packageAccounts must be GitHub logins/);
});

// Create Project: the owner sees and creates repositories on every account it works in.
function ownerPortal(t, { created = [] } = {}) {
  const key = 'synthetic-session';
  const handler = githubRoutes({
    config: { enabled: true, owner: 'owner', allowedUsers: ['owner'], installationId: '1', origin: 'https://portal.example.test', personal: true,
      packageAccounts: ['OdooTec'], provisioning: { namespace: 'test', baseDomain: 'example.test', odooImage: image, buildsEnabled: false } },
    credentials: { appId: '1', privateKey, clientId: 'c', clientSecret: 's', webhookSecret: 'w', sessionKey: key, projectKey: 'p' },
    kubernetes: async path => path.includes('project-record') ? { status: 200, data: { items: [] } } : { status: 404 },
    html: ''
  });
  const seen = github(t);
  return { handler, seen, key };
}

test('Create Project lists the owner\'s repositories on each account and names the accounts', async t => {
  const { handler, key } = ownerPortal(t);
  const { createHmac } = await import('node:crypto');
  const { Readable } = await import('node:stream');
  const session = Buffer.from(JSON.stringify({ login: 'owner', id: 1, exp: Date.now() + 60000 })).toString('base64url');
  const req = Object.assign(Readable.from([]), { url: '/api/project-repositories', method: 'GET',
    headers: { cookie: '__Host-hmlab_session=' + session + '.' + createHmac('sha256', key).update('portal-session-v2:' + session).digest('base64url') } });
  let result;
  await handler(req, { setHeader() {}, writeHead() {}, end() {} }, (status, body) => { result = { status, body }; });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.deepEqual(result.body.accounts, ['owner', 'OdooTec']);
  const names = result.body.repositories.map(repo => repo.name);
  assert.ok(names.includes('owner/construction-saas-kit') && names.includes('OdooTec/property-kit'), names.join(' '));
  assert.ok(!names.some(name => name.startsWith('stranger/')), 'an installation on another account is never listed');
  assert.equal(result.body.repositories.find(repo => repo.name === 'OdooTec/property-kit').reason, '', 'an organization repository is eligible');
});
