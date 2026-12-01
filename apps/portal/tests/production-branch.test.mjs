import test from 'node:test';
import assert from 'node:assert/strict';
import { changeFields, changeOutcome, changeView, formerProductionBranches, productionBranchPreview, productionBranches, rollbackBlocked, startProductionChange } from '../chart/app/production-branch.mjs';

const prd = 'a'.repeat(40), main = 'b'.repeat(40);
function fixture({ data = {}, builds = [], active = false, locked = false, deployed = prd, stages = [] } = {}) {
  const calls = [];
  const options = {
    pilot: { project: 'sample', host: 'sample.example.test', workloadDeployment: 'sample-odoo', workloadNamespace: 'test',
      record: { metadata: { name: 'project-sample', resourceVersion: '7' }, data: { name: 'sample', branch: 'PRD', provisioned: 'true', fullName: 'owner/sample', ...data } } },
    target: 'main', stages, expired: () => false, buildLock: 'lock', installationToken: async () => 'token', backupsReady: true,
    hasActive: async () => active,
    listBuilds: async (project, branch) => builds.filter(b => b.branch === branch),
    kubernetes: async (path, body) => {
      assert.equal(body, undefined, 'The preview never writes to Kubernetes');
      return { status: 200, data: { metadata: { generation: 1, annotations: locked ? { lock: '1' } : {} },
        spec: { replicas: 1, template: { metadata: { annotations: { 'hmlab.io/git-revision': deployed } } } },
        status: { observedGeneration: 1, availableReplicas: 1, updatedReplicas: 1 } } };
    },
    apiRequest: async (path, token, method = 'GET') => {
      calls.push({ path, method });
      if (path.endsWith('/branches/PRD')) return { commit: { sha: prd } };
      if (path.endsWith('/branches/main')) return { commit: { sha: main } };
      if (path.includes('/compare/')) return { status: 'diverged', ahead_by: 3, behind_by: 1, files: [{}, {}] };
      throw Error('Unexpected call ' + path);
    }
  };
  return { options, calls };
}
const passed = [{ branch: 'main', sha: main, phase: 'succeeded', development: true }];

test('the preview is read-only and reports the reviewed commits, the address and the 90-day backup', async () => {
  const { options, calls } = fixture({ builds: passed });
  const preview = await productionBranchPreview(options);
  assert.deepEqual({ ...preview }, { project: 'sample', current: 'PRD', currentSha: prd, target: 'main', targetSha: main, checksPassed: true,
    status: 'diverged', ahead: 3, behind: 1, files: 2, filesMayBeTruncated: false, host: 'sample.example.test', backupDays: 90 });
  assert.ok(calls.every(c => c.method === 'GET'));
});

test('gates: SaaS, Staging branches, the current branch, backups, running work and Production readiness', async () => {
  const cases = [
    [{ data: { saasOrderId: 'o-1' } }, {}, /SaaS subscriptions/],
    [{ data: { saasDemo: 'true' } }, {}, /SaaS subscriptions/],
    [{ stages: [{ branch: 'main' }] }, {}, /Staging branch. Delete its Staging environment first/],
    [{}, { target: 'PRD' }, /other than the current Production branch/],
    [{}, { backupsReady: false }, /Off-site backups must be enabled/],
    [{ active: true }, {}, /build, import or restore is running/],
    [{ locked: true }, {}, /Production \(PRD\) has a build in progress/],
    [{ deployed: 'c'.repeat(40) }, {}, /Production \(PRD\) is still running/],
    [{ data: { productionChange: JSON.stringify({ id: 'chg-1', from: 'PRD', to: 'x', phase: 'building' }) } }, {}, /already running/],
    [{}, { pendingDeletion: branch => branch === 'main' }, /branch deletion is pending for main/]
  ];
  for (const [setup, override, error] of cases) {
    const { options } = fixture({ builds: passed, ...setup });
    await assert.rejects(productionBranchPreview({ ...options, ...override }), error, String(error));
  }
});

test('confirming needs the reviewed SHAs and passed Development checks for the exact head', async () => {
  const confirm = { project: 'sample', currentSha: prd, targetSha: main };
  const stale = fixture({ builds: passed });
  await assert.rejects(productionBranchPreview({ ...stale.options, confirm: { ...confirm, targetSha: 'd'.repeat(40) } }), /changed since the preview/);
  for (const builds of [[], [{ ...passed[0], sha: 'd'.repeat(40) }], [{ ...passed[0], phase: 'failed' }]]) {
    const { options } = fixture({ builds });
    assert.equal((await productionBranchPreview(options)).checksPassed, false);
    await assert.rejects(productionBranchPreview({ ...options, confirm }), /Development checks must pass for the exact latest commit of main/);
  }
  const { options } = fixture({ builds: passed });
  assert.equal((await productionBranchPreview({ ...options, confirm })).checksPassed, true);
});

test('starting flips the record first, then queues the tagged build; a failed enqueue flips it back', async () => {
  const data = { branch: 'PRD', formerProductionBranches: '["old"]' };
  const preview = { current: 'PRD', currentSha: prd, target: 'main', targetSha: main };
  const saves = [];
  const result = await startProductionChange({ data, preview, by: 'owner', id: () => 'chg-1', now: () => '2026-12-01T10:00:00.000Z',
    save: async fields => { saves.push(fields); }, enqueue: async change => { assert.equal(saves.length, 1, 'saved before queueing'); assert.equal(change.to, 'main'); return { build: 'build-x' }; } });
  assert.equal(saves[0].branch, 'main');
  assert.deepEqual(JSON.parse(saves[0].formerProductionBranches), ['PRD', 'old']);
  assert.deepEqual(JSON.parse(saves[0].productionChange), { id: 'chg-1', from: 'PRD', to: 'main', fromSha: prd, toSha: main, by: 'owner',
    startedAt: '2026-12-01T10:00:00.000Z', phase: 'building', message: 'Checking main against a copy of Production' });
  assert.equal(result.change.build, 'build-x');

  const reverted = [];
  await assert.rejects(startProductionChange({ data, preview, id: () => 'chg-2', save: async fields => { reverted.push(fields); },
    enqueue: async () => { throw Error('cluster unavailable'); } }), /cluster unavailable/);
  assert.equal(reverted.length, 2);
  assert.equal(reverted[1].branch, 'PRD');
  assert.equal(reverted[1].formerProductionBranches, '["old"]');
  assert.equal(JSON.parse(reverted[1].productionChange).phase, 'failed');
});

const change = { id: 'chg-1', from: 'PRD', to: 'main', fromSha: prd, toSha: main, phase: 'building', startedAt: '2026-12-01T10:00:00.000Z', message: 'Checking main' };
const at = Date.parse('2026-12-01T10:01:00.000Z');
const build = (phase, extra = {}) => ({ id: 'build-' + phase, branch: 'main', sha: main, phase, createdAt: '2026-12-01T10:00:01.000Z', message: phase + ' message', branchChange: { id: 'chg-1' }, ...extra });

test('the reconciler follows only builds tagged with this change', async () => {
  assert.deepEqual(changeOutcome(change, [], at), { action: 'wait' });
  assert.equal(changeOutcome(change, [], at + 180001).action, 'revert');
  assert.equal(changeOutcome(change, [build('succeeded', { branchChange: { id: 'other' } })], at).action, 'wait');
  assert.equal(changeOutcome(change, [build('upgrading')], at).action, 'wait');
  assert.equal(changeOutcome(change, [build('succeeded')], at).action, 'complete');
  assert.equal(changeOutcome(change, [build('recovery_required')], at).action, 'recovery');
  for (const phase of ['failed', 'rolled_back', 'superseded', 'skipped']) assert.equal(changeOutcome(change, [build(phase)], at).action, 'revert', phase);
  // A newer push to the new branch supersedes the first build; the change follows the newer one.
  const newer = build('checking', { id: 'build-newer', createdAt: '2026-12-01T10:00:30.000Z' });
  assert.equal(changeOutcome(change, [build('superseded'), newer], at).action, 'wait');
  assert.equal(changeOutcome(change, [build('superseded'), { ...newer, phase: 'succeeded' }], at).action, 'complete');
});

test('a revert puts back only what the change did', () => {
  const data = { branch: 'main', formerProductionBranches: '["PRD","old"]', productionChange: JSON.stringify(change) };
  const revert = changeFields(data, change, changeOutcome(change, [build('rolled_back')], at), '2026-12-01T10:05:00.000Z');
  assert.equal(revert.branch, 'PRD');
  assert.deepEqual(JSON.parse(revert.formerProductionBranches), ['old']);
  const saved = JSON.parse(revert.productionChange);
  assert.equal(saved.phase, 'failed'); assert.match(saved.message, /^Production was not changed: rolled_back message\. PRD stays the Production branch\.$/);
  const complete = changeFields(data, change, changeOutcome(change, [build('succeeded')], at));
  assert.deepEqual(Object.keys(complete), ['productionChange']);
  assert.equal(JSON.parse(complete.productionChange).phase, 'completed');
  // Someone else changed the branch meanwhile: never overwrite it.
  assert.equal(changeFields({ ...data, branch: 'other' }, change, { action: 'revert', message: 'x' }).branch, undefined);
  assert.equal(changeFields(data, change, { action: 'wait' }), null);
});

test('former Production branches keep their backups valid and the view hides old results', () => {
  const data = { branch: 'main', formerProductionBranches: '["PRD", 5, ""]' };
  assert.deepEqual(formerProductionBranches(data), ['PRD']);
  assert.deepEqual(productionBranches(data), ['main', 'PRD']);
  assert.deepEqual(formerProductionBranches({ formerProductionBranches: 'not json' }), []);
  const now = Date.parse('2026-12-03T00:00:00Z');
  assert.equal(changeView({ productionChange: JSON.stringify({ ...change, phase: 'completed', finishedAt: '2026-12-01T10:05:00Z' }) }, now).phase, 'completed');
  assert.equal(changeView({ productionChange: JSON.stringify({ ...change, phase: 'completed', finishedAt: '2026-12-01T10:05:00Z' }) }, now + 7 * 86400000), null);
  assert.equal(changeView({ productionChange: JSON.stringify(change) }, now + 30 * 86400000).phase, 'building');
});

test('Roll back this update is refused across a branch change', () => {
  assert.equal(rollbackBlocked({ sha: main }), '');
  assert.match(rollbackBlocked({ branchChange: { id: 'chg-1', from: 'PRD', to: 'main' } }), /changed the Production branch from PRD to main\. To go back, make PRD the Production branch again/);
});
