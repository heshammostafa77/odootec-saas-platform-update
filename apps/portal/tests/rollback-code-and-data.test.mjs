// Production rollback "Code and data": restore the update's Before update backup and deploy the previous revision.
import test from 'node:test';
import assert from 'node:assert/strict';
import { productionRollback, rollbackCommit } from '../chart/app/project-rollback.mjs';
import { projectImports } from '../chart/app/project-imports.mjs';

const bad = 'b'.repeat(40), good = 'a'.repeat(40), lock = 'hmlab.io/build-lock';
const update = (fields = {}) => ({id: 'build-' + '2'.repeat(32), sha: bad, branch: 'PRD', phase: 'succeeded', environmentType: 'production',
  previousSha: good, codeOnly: false, updateBackup: 'update-' + '2'.repeat(32), commitMessage: 'Upgrade sale', updatedAt: '2026-11-26T09:00:00Z', ...fields});
const backup = (fields = {}) => ({id: 'update-' + '2'.repeat(32), status: 'completed', revision: good, createdAt: '2026-11-26T08:55:00Z', size: 4096, ...fields});

function rollback({builds = [update()], backups = [backup()], running = false, saas = false, dataRollback, previousCode = async () => true} = {}) {
  const calls = [], started = [];
  const pilot = {project: 'sample', workloadNamespace: 'ns', workloadDeployment: 'sample-odoo',
    record: {data: {name: 'sample', branch: 'PRD', fullName: 'owner/sample', provisioned: 'true', ...(saas && {saasOrderId: 'order-1'})}}};
  const apiRequest = async (path, token, method = 'GET', body) => {
    calls.push({path, method, body});
    if (path.endsWith('/branches/PRD')) return {commit: {sha: bad}};
    if (path.endsWith('/git/commits/' + good)) return {tree: {sha: 'tree-good'}, message: 'Good revision'};
    if (path.includes('/compare/')) return {files: [{filename: 'sale_custom/__manifest__.py', status: 'modified'}]};
    if (path.endsWith('/git/commits') && method === 'POST') return {sha: 'c'.repeat(40)};
    if (path.endsWith('/git/refs/heads/PRD')) return {};
    throw Error('Unexpected GitHub call ' + method + ' ' + path);
  };
  const kubernetes = async () => ({status: 200, data: {metadata: {annotations: {}}, spec: {template: {metadata: {annotations: {'hmlab.io/git-revision': bad}}}}}});
  const run = confirm => productionRollback({pilot, expired: () => false, buildLock: lock, kubernetes, apiRequest, installationToken: async () => 'token', by: 'owner',
    listBuilds: async () => builds, listBackups: async () => ({running, backups}), previousCode,
    dataRollback: dataRollback || (async args => { started.push(args); return {id: 'import-sample-1'}; }), confirm});
  return {run, calls, started};
}
const refused = async (promise, pattern) => assert.rejects(promise, e => pattern.test(e.message) && e.status >= 400, String(pattern));

test('an update that upgraded modules offers Code and data with its Before update backup', async () => {
  const f = rollback(), preview = await f.run();
  assert.equal(preview.codeOnly, false);
  assert.match(preview.codeOnlyReason, /installed or upgraded modules/);
  assert.deepEqual(preview.data, {id: backup().id, createdAt: backup().createdAt, size: 4096});
  assert.ok(!f.calls.some(c => c.method !== 'GET'));
});

test('confirming Code and data starts the restore and writes nothing to GitHub yet', async () => {
  const f = rollback(), result = await f.run({project: 'sample', from: bad, to: good, mode: 'data', backup: backup().id});
  assert.deepEqual({mode: result.mode, restoring: result.restoring, operation: result.operation}, {mode: 'data', restoring: true, operation: 'import-sample-1'});
  assert.equal(f.started.length, 1);
  assert.equal(f.started[0].backup.id, backup().id); assert.equal(f.started[0].update.previousSha, good); assert.equal(f.started[0].by, 'owner');
  assert.ok(!f.calls.some(c => c.method !== 'GET'), 'the commit waits until Production is Ready on the restored data');
});

test('Code only is refused for a module upgrade even when Code and data is offered', async () => {
  const f = rollback();
  await refused(f.run({project: 'sample', from: bad, to: good, mode: 'code'}), /Choose Code and data/);
  assert.ok(!f.calls.some(c => c.method !== 'GET'));
});

test('Code and data is not offered without a usable Before update backup, for SaaS, or during a backup', async () => {
  for (const [options, reason] of [
    [{backups: []}, /not available.*retention/], [{backups: [backup({status: 'running'})]}, /not available/],
    [{backups: [backup({revision: 'd'.repeat(40)})]}, /not taken on aaaaaaa/], [{saas: true}, /SaaS subscription/],
    [{running: true}, /backup is running/], [{builds: [update({updateBackup: undefined})]}, /no Before update backup/],
    [{previousCode: async () => false}, /code of aaaaaaa is no longer kept/]]) {
    await refused(rollback(options).run(), new RegExp('installed or upgraded modules[\\s\\S]*Code and data is not available: [\\s\\S]*' + reason.source));
    const codeOnly = await rollback({...options, builds: [update({codeOnly: true, ...(options.builds && {updateBackup: undefined})})]}).run();
    assert.equal(codeOnly.codeOnly, true); assert.equal(codeOnly.data, undefined); assert.match(codeOnly.dataReason, reason);
  }
});

test('Code and data confirmation must match the previewed backup', async () => {
  const f = rollback();
  await refused(f.run({project: 'sample', from: bad, to: good, mode: 'data', backup: 'update-other'}), /changed since the preview/);
  assert.equal(f.started.length, 0);
});

test('the rollback commit is fast-forward only and safe to repeat after a restart', async () => {
  const calls = [];
  const github = head => async (path, token, method = 'GET', body) => {
    calls.push({path, method, body});
    if (path.endsWith('/branches/PRD')) return {commit: {sha: head}};
    if (path.endsWith('/git/commits/' + good)) return {tree: {sha: 'tree-good'}};
    if (path.endsWith('/git/commits/' + 'c'.repeat(40))) return {tree: {sha: 'tree-good'}, parents: [{sha: bad}]};
    if (path.endsWith('/git/commits/' + 'e'.repeat(40))) return {tree: {sha: 'tree-other'}, parents: [{sha: bad}]};
    if (path.endsWith('/git/commits') && method === 'POST') return {sha: 'c'.repeat(40)};
    if (path.endsWith('/git/refs/heads/PRD')) return {};
    throw Error('Unexpected ' + path);
  };
  const args = {installationToken: async () => 't', fullName: 'owner/sample', branch: 'PRD', from: bad, to: good, message: 'm'};
  assert.equal(await rollbackCommit({...args, apiRequest: github(bad)}), 'c'.repeat(40));
  assert.deepEqual(calls.find(c => c.method === 'PATCH').body, {sha: 'c'.repeat(40), force: false});
  calls.length = 0;
  assert.equal(await rollbackCommit({...args, apiRequest: github('c'.repeat(40))}), 'c'.repeat(40), 'already committed');
  assert.ok(!calls.some(c => c.method !== 'GET'));
  await assert.rejects(rollbackCommit({...args, apiRequest: github('e'.repeat(40))}), e => /newer commits/.test(e.message) && e.status === 409);
});

// The restore operation (project-imports.mjs), step by step through reconcile.
const template = (revision, image) => ({metadata: {annotations: {'hmlab.io/git-revision': revision, 'hmlab.io/build-id': 'build-x'}},
  spec: {volumes: [], containers: [{name: 'odoo', image, env: [], volumeMounts: [], args: []}]}});
function restore({phase = 'queued', jobs = {}, healthy = true, commit} = {}) {
  const pilot = {project: 'sample', workloadDeployment: 'sample-odoo', host: 'sample.example', record: {data: {provisioned: 'true', branch: 'PRD', odooVersion: '20.0'}}};
  let state = null;
  const writes = [], committed = [];
  const live = {metadata: {uid: 'uid-1', generation: 1, resourceVersion: '1', annotations: {}}, spec: {replicas: 1, template: template(bad, 'odoo:new')},
    status: {availableReplicas: 1, updatedReplicas: 1, observedGeneration: 1}};
  const record = () => ({metadata: {name: state.id, resourceVersion: '1', labels: {'hmlab.io/import-record': 'true'}}, data: {state: JSON.stringify(state)}});
  const k = async (path, body, method) => {
    if (method) {
      writes.push({path, body, method});
      if (path.includes('/configmaps')) { state = JSON.parse(body.data.state); return {status: method === 'POST' ? 201 : 200, data: record()}; }
      if (path.includes('/deployments/') && body.spec?.template) live.spec.template = body.spec.template;
      return {status: method === 'POST' ? 201 : 200, data: body};
    }
    if (path.includes('/configmaps?')) return {status: 200, data: {items: state ? [record()] : []}};
    if (path.includes('/configmaps/')) return {status: 200, data: record()};
    if (path.includes('/deployments/')) return {status: 200, data: live};
    if (path.includes('/clusters/')) return {status: 200, data: {spec: {imageName: 'postgres'}}};
    if (path.includes('/pods?')) return {status: 200, data: {items: []}};
    if (path.includes('/jobs/')) { const r = jobs[path.split('/jobs/')[1]] || 'passed';
      return {status: 200, data: {status: r === 'passed' ? {succeeded: 1} : r === 'failed' ? {conditions: [{type: 'Failed', status: 'True'}]} : {active: 1}}}; }
    if (path.includes('/networkpolicies')) return {status: 200, data: {}};
    if (path.includes('/httproutes/')) return {status: 200, data: {metadata: {name: path.split('/').pop(), resourceVersion: '1', annotations: {}}, spec: {rules: [{backendRefs: [{name: 'sample-odoo', port: 8080}]}]}}};
    throw Error('Unexpected request ' + path);
  };
  const store = {json: async key => key.endsWith('report.json') ? {sha256: 'r'.repeat(64)} : {key: 'safety.zip', sha256: 's'.repeat(64)}};
  const api = projectImports({kubernetes: k, config: {provisioning: {namespace: 'projects', backups: {enabled: true, prefix: 'backups'}}}, store,
    resolve: async () => pilot, hasBuild: async () => false,
    backups: {list: async () => ({running: false}), template: async (p, type, label) => ({metadata: {labels: {}, annotations: {label}}, spec: {template: {spec: {containers: [{env: []}]}}}}),
      restoreSource: async (p, r, id) => ({id, key: 'backups/sample/' + id + '.zip', sha256: 'f'.repeat(64), size: 99, revision: good})},
    rollbackCommit: commit || (async s => { committed.push(s.rollback); return 'c'.repeat(40); })});
  const start = () => api.rollbackRestore('sample', 'PRD', {backupId: 'update-1', buildId: 'build-1', from: bad, to: good, template: template(good, 'odoo:old'),
    fullName: 'owner/sample', fromMessage: 'Upgrade sale', by: 'owner'});
  const saved = globalThis.fetch;
  const step = async () => { globalThis.fetch = async () => ({status: healthy ? 200 : 503, body: null}); try { await api.reconcile(); } finally { globalThis.fetch = saved; } };
  return {api, start, step, writes, committed, live, get state() { return state; }, set state(v) { state = v; }};
}
const jobOf = (writes, type) => writes.filter(w => w.body?.kind === 'Job' && w.body.metadata.name.endsWith('-' + type)).at(-1)?.body.spec.template.spec;
const env = (pod, container, name) => [...(pod.initContainers || []), ...pod.containers].find(c => c.name === container).env.find(e => e.name === name)?.value;

test('Code and data checks the backup against the previous code, then restores it and deploys that revision', async () => {
  const f = restore();
  assert.equal((await f.start()).phase, 'queued');
  assert.equal(f.state.rollback.to, good); assert.equal(f.state.revision, bad, 'the guard still watches what runs now');
  await f.step(); assert.equal(f.state.phase, 'validating');
  const validate = jobOf(f.writes, 'validate');
  assert.equal(validate.initContainers.find(c => c.name === 'validate').image, 'odoo:old', 'validated with the previous code');
  assert.equal(env(validate, 'validate', 'IMPORT_REVISION'), good);
  assert.equal(env(validate, 'validate', 'IMPORT_RESTORE_BACKUP'), 'true', 'keeps Production mail settings');
  await f.step(); assert.equal(f.state.phase, 'quiescing', 'no second confirmation: the rollback was confirmed');
  await f.step(); assert.equal(f.state.phase, 'backing_up');
  await f.step(); assert.equal(f.state.phase, 'applying');
  assert.equal(f.writes.find(w => w.body?.metadata?.name === f.state.safetyBackupId).body.metadata.annotations.label, 'Before rollback to aaaaaaaa');
  await f.step(); assert.equal(f.state.phase, 'starting');
  assert.equal(jobOf(f.writes, 'apply').containers[0].image, 'odoo:old');
  assert.equal(f.live.spec.template.spec.containers[0].image, 'odoo:old', 'the previous revision is deployed');
  assert.equal(f.live.spec.template.metadata.annotations['hmlab.io/git-revision'], good);
  await f.step(); assert.equal(f.state.phase, 'committing');
  await f.step(); assert.equal(f.state.phase, 'completed');
  assert.equal(f.committed.length, 1); assert.equal(f.state.rollback.commit, 'c'.repeat(40));
  const listed = (await f.api.list('sample', 'PRD')).imports[0];
  assert.deepEqual(listed.rollback, {from: bad, to: good, by: 'owner', commit: 'c'.repeat(40), gitWarning: undefined});
  assert.equal(listed.template, undefined);
});

test('a GitHub refusal after the restore is reported, not rolled back', async () => {
  const f = restore({commit: async () => { throw Object.assign(Error('GitHub denied the commit.'), {status: 403}); }});
  await f.start();
  for (let i = 0; i < 7; i++) await f.step();
  assert.equal(f.state.phase, 'completed');
  assert.match(f.state.rollback.gitWarning, /GitHub still has bbbbbbb.*Push a revert/);
});

test('a failed restore returns the safety backup with the current code', async () => {
  const f = restore({jobs: {}, healthy: false});
  await f.start();
  for (let i = 0; i < 5; i++) await f.step();
  assert.equal(f.state.phase, 'starting');
  f.state = {...f.state, updatedAt: new Date(Date.now() - 200000).toISOString()};
  await f.step(); assert.equal(f.state.phase, 'rolling_back');
  await f.step(); assert.equal(f.state.phase, 'recovering');
  assert.equal(jobOf(f.writes, 'rollback').containers[0].image, 'odoo:new', 'the safety backup is checked with the current code');
  assert.equal(env(jobOf(f.writes, 'rollback'), 'connect', 'IMPORT_REVISION'), bad);
  assert.equal(f.live.spec.template.spec.containers[0].image, 'odoo:new', 'the current revision is deployed again');
});

test('Code and data is refused for Staging, a mismatched backup or a missing previous deployment', async () => {
  const f = restore();
  const base = {backupId: 'update-1', buildId: 'build-1', from: bad, to: good, template: template(good, 'odoo:old'), fullName: 'owner/sample'};
  await assert.rejects(f.api.rollbackRestore('sample', 'STG', base), /Production only/);
  await assert.rejects(f.api.rollbackRestore('sample', 'PRD', {...base, template: template(bad, 'odoo:new')}), /previous revision’s deployment/);
  await assert.rejects(f.api.rollbackRestore('sample', 'PRD', {...base, to: 'd'.repeat(40), template: template('d'.repeat(40), 'x')}), /not taken on ddddddd\./);
  assert.equal(f.state, null, 'nothing was recorded');
});
