import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONNECT_USERS_LIMIT, connectAsProbe, connectUsers, connectUsersQuery, parseConnectUsers } from '../chart/app/connect-users.mjs';

test('the user list leaves out service records; Odoo 10 treats user_root as the administrator', () => {
  const modern = connectUsersQuery('19.0'), legacy = connectUsersQuery('10.0');
  assert.match(modern, /name IN \('user_root','public_user','default_user','template_portal_user'\)/);
  assert.match(modern, /name IN \('user_admin'\)/);
  assert.match(legacy, /name IN \('public_user','default_user'\)/);
  assert.match(legacy, /name IN \('user_root'\) AS admin|name IN \('user_root'\)\) AS admin/);
  for (const sql of [modern, legacy]) {
    assert.match(sql, /WHERE u\.active AND/);
    assert.match(sql, new RegExp('LIMIT ' + CONNECT_USERS_LIMIT));
    assert.doesNotMatch(sql, /password|totp|api_key/i);
    // One output line: psqlRead keeps only psql's last line (json_agg broke lists of 2+ users).
    assert.match(sql, /^SELECT coalesce\(jsonb_agg\(to_jsonb\(r\) ORDER BY/);
    assert.doesNotMatch(sql, /[^b]json_agg/);
  }
});

test('parsed users are validated and keep internal/portal and administrator flags', () => {
  const users = parseConnectUsers(JSON.stringify([
    { id: 2, login: 'admin', name: 'Administrator', share: false, admin: true },
    { id: 9, login: 'portal@example.com', name: 'Portal Customer', share: true, admin: false },
    { id: 0, login: 'bad' }, { id: 5, login: 7 }, { id: 6, login: 'x'.repeat(255) }, { id: 7, login: 'no-name' }]));
  assert.deepEqual(users, [
    { id: 2, login: 'admin', name: 'Administrator', share: false, admin: true },
    { id: 9, login: 'portal@example.com', name: 'Portal Customer', share: true, admin: false },
    { id: 7, login: 'no-name', name: 'no-name', share: false, admin: false }]);
  assert.equal(parseConnectUsers('not json'), null);
  assert.equal(parseConnectUsers('{}'), null);
});

test('Connect as is offered only where the environment answers version 3; answers are cached', async () => {
  let calls = 0, time = 0;
  const probe = connectAsProbe({ now: () => time, fetcher: async url => {
    calls++;
    assert.equal(url, 'https://kfc.example.invalid/hmlab/connect/version');
    return new Response('{"connect":3}', { headers: { 'content-type': 'application/json' } });
  } });
  assert.equal(await probe('kfc.example.invalid'), true);
  assert.equal(await probe('kfc.example.invalid'), true);
  assert.equal(calls, 1);
  time = 400000;
  await probe('kfc.example.invalid');
  assert.equal(calls, 2);
  const old = connectAsProbe({ fetcher: async () => new Response('Not Found', { status: 404 }) });
  assert.equal(await old('old.example.invalid'), false);
  const down = connectAsProbe({ fetcher: async () => { throw Error('timeout'); } });
  assert.equal(await down('down.example.invalid'), false);
});

test('the handler reads the environment primary, or reports an older module without touching the database', async () => {
  const pilot = { host: 'kfc.example.invalid', workloadNamespace: 'hmlab-projects', project: 'kfc' };
  const reads = [];
  const kubernetes = async path => { reads.push(path); return { status: 200, data: { status: { currentPrimary: 'kfc-db-1' } } }; };
  const read = async (namespace, pod, sql, max) => { reads.push([namespace, pod, max]); return JSON.stringify([{ id: 2, login: 'admin', name: 'A', admin: true }]); };
  const [status, body] = await connectUsers({ kubernetes, read, probe: async () => true })(pilot, '18.0');
  assert.equal(status, 200);
  assert.deepEqual(body, { supported: true, users: [{ id: 2, login: 'admin', name: 'A', share: false, admin: true }], limited: false });
  assert.deepEqual(reads, ['/apis/postgresql.cnpg.io/v1/namespaces/hmlab-projects/clusters/kfc-db', ['hmlab-projects', 'kfc-db-1', 262144]]);
  reads.length = 0;
  assert.deepEqual(await connectUsers({ kubernetes, read, probe: async () => false })(pilot, '18.0'), [200, { supported: false, users: [] }]);
  assert.deepEqual(reads, []);
  const noPrimary = async () => ({ status: 200, data: { status: {} } });
  assert.equal((await connectUsers({ kubernetes: noPrimary, read, probe: async () => true })(pilot, '18.0'))[0], 409);
  assert.equal((await connectUsers({ kubernetes, read: async () => null, probe: async () => true })(pilot, '18.0'))[0], 502);
});

test('the portal signs v3 tickets only for Admins (owner on SaaS) and logs each Connect as', () => {
  const github = readFileSync(new URL('../chart/app/github.mjs', import.meta.url), 'utf8');
  assert.match(github, /!\(pilot\?\.record\?\.data\.saasOrderId \? ownerSession\(session\) : projectAdministrator\)/);
  assert.match(github, /purpose: connectAs === null \? 'odoo-connect-v2' : 'odoo-connect-v3'/);
  assert.match(github, /\.\.\.\(connectAs !== null && \{ user: connectAs \}\)/);
  assert.match(github, /console\.log\('Connect as:', session\.login, 'opened', pilot\.project, 'as Odoo user', connectAs\)/);
  assert.match(github, /path === '\/api\/project-connect-users' && req\.method === 'GET'/);
  assert.match(github, /parent\.record\.data\.saasOrderId \? ownerSession\(session\) : projectAdministrator/);
  const setup = readFileSync(new URL('../chart/templates/setup.yaml', import.meta.url), 'utf8');
  assert.match(setup, /connect-users\.mjs: \|/);
  const provisioning = readFileSync(new URL('../chart/templates/project-provisioning.yaml', import.meta.url), 'utf8');
  assert.match(provisioning, /name: project-shared-state-v2\n  namespace: \{\{ \$namespace \}\}\nimmutable: true\ndata:\n\{\{ \(\$\.Files\.Glob "modules\/hmlab_shared_state_v2\/\*\.py"\)/);
  // Immutable bundles keep the module they were created with (frozen copies); Connect as ships in the images.
  assert.doesNotMatch(provisioning, /project-shared-state-v3/);
});
