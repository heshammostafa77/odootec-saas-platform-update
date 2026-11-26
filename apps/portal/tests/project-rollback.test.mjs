import test from 'node:test';
import assert from 'node:assert/strict';
import { productionRollback } from '../chart/app/project-rollback.mjs';

const bad = 'b'.repeat(40), good = 'a'.repeat(40), head = bad, lock = 'hmlab.io/build-lock';
function fixture({builds, deployed = bad, branchHead = head, locked = false, refError} = {}) {
  const calls = [];
  const pilot = {project: 'sample', workloadNamespace: 'ns', workloadDeployment: 'sample-odoo',
    record: {data: {name: 'sample', branch: 'PRD', fullName: 'owner/sample', provisioned: 'true'}}};
  const apiRequest = async (path, token, method = 'GET', body) => {
    calls.push({path, method, body});
    if (path.endsWith('/branches/PRD')) return {commit: {sha: branchHead}};
    if (path.endsWith('/git/commits/' + good)) return {tree: {sha: 'tree-good'}, message: 'Good revision\n\nbody'};
    if (path.includes('/compare/')) return {files: [{filename: 'addon/models.py', status: 'modified'}]};
    if (path.endsWith('/git/commits') && method === 'POST') return {sha: 'c'.repeat(40)};
    if (path.endsWith('/git/refs/heads/PRD') && method === 'PATCH') { if (refError) { const e = Error('x'); e.status = refError; throw e; } return {}; }
    throw Error('Unexpected GitHub call ' + method + ' ' + path);
  };
  const kubernetes = async path => ({status: 200, data: {metadata: {annotations: locked ? {[lock]: 'x'} : {}},
    spec: {template: {metadata: {annotations: {'hmlab.io/git-revision': deployed}}}}}});
  const run = confirm => productionRollback({pilot, expired: () => false, buildLock: lock, kubernetes, apiRequest,
    installationToken: async () => 'token', by: 'owner', confirm,
    listBuilds: async () => builds ?? [{id: 'build-2', sha: bad, branch: 'PRD', phase: 'succeeded', environmentType: 'production',
      previousSha: good, codeOnly: true, commitMessage: 'Broken change', updatedAt: '2026-11-26T09:00:00Z'}]});
  return {run, calls};
}
const refused = async (promise, pattern) => { await assert.rejects(promise, e => pattern.test(e.message) && e.status >= 400, String(pattern)); };

test('preview names the update, the revision it returns to and the files, without writing', async () => {
  const f = fixture(), preview = await f.run();
  assert.deepEqual({from: preview.from, to: preview.to, toMessage: preview.toMessage, fromMessage: preview.fromMessage, files: preview.files},
    {from: bad, to: good, toMessage: 'Good revision', fromMessage: 'Broken change', files: [{name: 'addon/models.py', status: 'modified'}]});
  assert.equal(preview.rolledBack, undefined);
  assert.ok(!f.calls.some(c => c.method !== 'GET'), 'no GitHub write on preview');
});

test('confirm adds one commit with the previous files on top of the branch, fast-forward only', async () => {
  const f = fixture(), result = await f.run({project: 'sample', from: bad, to: good});
  assert.equal(result.rolledBack, true); assert.equal(result.sha, 'c'.repeat(40));
  const commit = f.calls.find(c => c.path.endsWith('/git/commits') && c.method === 'POST');
  assert.deepEqual(commit.body.parents, [head]); assert.equal(commit.body.tree, 'tree-good');
  assert.match(commit.body.message, /^Roll back PRD to aaaaaaa via OdooTec\n\nUndoes bbbbbbb: Broken change\n\nRolled-back-by: owner$/);
  const ref = f.calls.find(c => c.method === 'PATCH');
  assert.deepEqual(ref.body, {sha: 'c'.repeat(40), force: false});
});

test('an update that installed or upgraded modules is refused: old code must not run on an upgraded database', async () => {
  const f = fixture({builds: [{id: 'b', sha: bad, branch: 'PRD', phase: 'succeeded', environmentType: 'production', previousSha: good, codeOnly: false}]});
  await refused(f.run(), /installed or upgraded modules.*Before update backup.*Import Database/);
  assert.ok(!f.calls.some(c => c.method !== 'GET'));
});

test('refusals: running build, first deployment, nothing deployed, newer commits, changed preview, GitHub race', async () => {
  await refused(fixture({builds: [{sha: head, branch: 'PRD', phase: 'checking', environmentType: 'production'}]}).run(), /build is in progress/);
  await refused(fixture({builds: [{sha: bad, branch: 'PRD', phase: 'succeeded', environmentType: 'production', codeOnly: true}]}).run(), /first Production deployment/);
  await refused(fixture({builds: []}).run(), /no successful Production update/);
  await refused(fixture({locked: true}).run(), /build is in progress/);
  await refused(fixture({deployed: good}).run(), /not running bbbbbbb any more/);
  await refused(fixture({branchHead: 'd'.repeat(40)}).run(), /newer commits/);
  await refused(fixture().run({project: 'sample', from: bad, to: 'e'.repeat(40)}), /changed since the preview/);
  await refused(fixture({refError: 422}).run({project: 'sample', from: bad, to: good}), /changed on GitHub during the rollback/);
  await refused(fixture({refError: 403}).run({project: 'sample', from: bad, to: good}), /branch protection/);
});

test('only Production builds count: a newer Staging build does not hide or block the Production update', async () => {
  const f = fixture({builds: [
    {id: 's', sha: 'f'.repeat(40), branch: 'STG', phase: 'checking', environmentType: 'staging'},
    {id: 'build-2', sha: bad, branch: 'PRD', phase: 'succeeded', environmentType: 'production', previousSha: good, codeOnly: true}]});
  assert.equal((await f.run()).buildId, 'build-2');
});
