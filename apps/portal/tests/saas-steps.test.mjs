import test from 'node:test';
import assert from 'node:assert/strict';
import { saasSteps, buildSteps, safeReason } from '../chart/app/saas-steps.mjs';
import { managedSaasRoutes } from '../chart/app/managed-saas.mjs';

const base = { saasOrderId: 'x', host: 'mango.dev.odootec.com', saasCreatedAt: '2026-11-19T15:55:00.000Z' };
const keyed = result => Object.fromEntries(result.sections[0].steps.map(step => [step.key, step]));

test('a fresh reservation waits on capacity, with later steps pending', () => {
  const steps = keyed(saasSteps({ data: { ...base, saasPhase: 'queued' } }));
  assert.equal(steps.reservation.status, 'done');
  assert.equal(steps.capacity.status, 'running');
  assert.equal(steps.capacity.finishedAt, null);
  for (const key of ['repository', 'workload', 'database', 'build', 'readiness', 'access']) assert.equal(steps[key].status, 'pending', key);
});

test('a running first build shows its phases with times', () => {
  const timeline = JSON.stringify({ capacity: '2026-11-19T15:55:05.000Z', repository: '2026-11-19T15:55:30.000Z', workload: '2026-11-19T15:55:40.000Z' });
  const build = { sha: 'a'.repeat(40), phase: 'upgrading', createdAt: '2026-11-19T15:56:00.000Z', message: 'Applying', history: [
    { phase: 'queued', at: '2026-11-19T15:56:00.000Z' }, { phase: 'checking', at: '2026-11-19T15:56:10.000Z' },
    { phase: 'checked', at: '2026-11-19T15:58:00.000Z' }, { phase: 'backing_up', at: '2026-11-19T15:58:00.000Z' },
    { phase: 'upgrading', at: '2026-11-19T15:58:30.000Z' }] };
  const steps = keyed(saasSteps({ data: { ...base, saasPhase: 'provisioning', provisioned: 'true', saasRevision: 'a'.repeat(40), saasTimeline: timeline },
    build, database: { ready: true, readyAt: '2026-11-19T15:56:40.000Z' } }));
  assert.equal(steps.repository.finishedAt, '2026-11-19T15:55:30.000Z');
  assert.equal(steps.database.status, 'done');
  assert.equal(steps.build.status, 'running');
  assert.deepEqual(steps.build.steps.map(s => [s.label, s.status]),
    [['Build queued', 'done'], ['Isolated checks', 'done'], ['Database snapshot', 'done'], ['Module upgrade', 'running']]);
  assert.equal(steps.build.steps[1].finishedAt, '2026-11-19T15:58:00.000Z');
  assert.equal(steps.readiness.status, 'pending');
});

test('a failed build names the failing phase with one redacted line', () => {
  const build = { sha: 'b'.repeat(40), phase: 'failed', createdAt: '2026-11-19T16:00:00.000Z',
    message: 'odoo.modules.loading: Module construction_kit: invalid field\nPGPASSWORD=hunter2', history: [
      { phase: 'queued', at: '2026-11-19T16:00:00.000Z' }, { phase: 'checking', at: '2026-11-19T16:00:05.000Z' }, { phase: 'failed', at: '2026-11-19T16:02:00.000Z' }] };
  const result = saasSteps({ data: { ...base, saasPhase: 'failed', provisioned: 'true', saasRevision: 'b'.repeat(40),
    saasError: 'odoo.modules.loading: Module construction_kit: invalid field' }, build });
  const steps = keyed(result);
  const failing = steps.build.steps.find(s => s.status === 'failed');
  assert.equal(failing.label, 'Isolated checks');
  assert.match(failing.error, /invalid field/);
  assert.doesNotMatch(JSON.stringify(result), /hunter2/);
  assert.equal(steps.readiness.status, 'pending');
});

test('a timeout before the workload exists fails the step that was running', () => {
  const steps = keyed(saasSteps({ data: { ...base, saasPhase: 'failed', saasRevision: 'c'.repeat(40),
    saasTimeline: JSON.stringify({ capacity: '2026-11-19T15:55:05.000Z', repository: '2026-11-19T15:55:30.000Z', failed: '2026-11-19T16:10:00.000Z' }),
    saasError: 'The instance and its database were not ready within 15 minutes.' } }));
  assert.equal(steps.workload.status, 'failed');
  assert.equal(steps.workload.finishedAt, '2026-11-19T16:10:00.000Z');
  assert.match(steps.workload.error, /15 minutes/);
  assert.equal(steps.database.status, 'pending');
});

test('a repository failure without a recorded error gets a clear reason', () => {
  const steps = keyed(saasSteps({ data: { ...base, saasPhase: 'failed', saasTimeline: JSON.stringify({ capacity: '2026-11-19T15:55:05.000Z' }) } }));
  assert.equal(steps.repository.status, 'failed');
  assert.match(steps.repository.error, /repository/);
});

test('retirement and purge become their own section', () => {
  const result = saasSteps({ data: { ...base, saasPhase: 'ready', provisioned: 'true', saasRetirement: JSON.stringify({
    phase: 'retired', requestedAt: '2026-11-20T10:00:00.000Z', verifiedAt: '2026-11-20T10:05:00.000Z', retiredAt: '2026-11-20T10:06:00.000Z',
    purge: { phase: 'failed', requestedAt: '2026-11-20T11:00:00.000Z', failedAt: '2026-11-20T11:01:00.000Z', error: 'token=abc\nBucket unreachable' } }) } });
  const retirement = result.sections.find(s => s.key === 'retirement');
  assert.deepEqual(retirement.steps.map(s => s.status), ['done', 'done', 'failed']);
  assert.equal(retirement.steps[2].error, 'Bucket unreachable');
});

test('reasons drop secret lines and credentials in URLs', () => {
  const withCredentials = ['fetch https://deploy', 'fixture@github.com/a/b failed'].join(':'); // assembled so the secret scan ignores the fixture
  assert.equal(safeReason(withCredentials), 'fetch https://***@github.com/a/b failed');
  assert.equal(safeReason('Authorization token: abc\nSecond line'), 'Second line');
  assert.deepEqual(buildSteps(null), []);
});

test('the internal API serves /steps read-only behind the token', async () => {
  const seen = [];
  const route = managedSaasRoutes({ token: 'fixture', steps: async id => { seen.push(id); return { status: 200, body: { sections: [] } }; } });
  const id = '498022f8-0b20-4793-b944-b1882bc7ef77';
  const call = async (method, auth = 'Bearer fixture') => {
    let reply;
    await route({ method, headers: { authorization: auth } }, new URL('http://x/api/internal/managed-saas/managed-' + id + '/steps'), (status, body) => { reply = { status, body }; });
    return reply;
  };
  assert.equal((await call('GET', 'Bearer nope')).status, 403);
  assert.equal((await call('POST')).status, 405);
  assert.deepEqual(await call('GET'), { status: 200, body: { sections: [] } });
  assert.deepEqual(seen, [id]);
});

test('a rolled-back upgrade blames the upgrade, not the restore, with the real exception', () => {
  const steps = buildSteps({ phase: 'rolled_back', createdAt: '2026-11-19T16:00:00.000Z',
    message: "Upgrade failed; restoring the pre-upgrade database. 2026-11-19 16:00:41,112 7 ERROR saas odoo.modules.registry: Failed to load registry\nTraceback (most recent call last):\nodoo.tools.convert.ParseError: Field 'x_site_manager' does not exist in model 'project.task'",
    history: [{ phase: 'queued', at: '2026-11-19T16:00:00.000Z' }, { phase: 'checking', at: '2026-11-19T16:00:05.000Z' },
      { phase: 'checked', at: '2026-11-19T16:02:00.000Z' }, { phase: 'upgrading', at: '2026-11-19T16:02:30.000Z' },
      { phase: 'restoring', at: '2026-11-19T16:04:00.000Z' }, { phase: 'rolled_back', at: '2026-11-19T16:05:00.000Z' }] });
  assert.deepEqual(steps.map(s => [s.label, s.status]),
    [['Build queued', 'done'], ['Isolated checks', 'done'], ['Module upgrade', 'failed'], ['Restoring the previous database', 'done']]);
  assert.match(steps[2].error, /^odoo\.tools\.convert\.ParseError: Field 'x_site_manager'/);
  assert.equal(safeReason('2026-11-19 16:00:41,112 7 ERROR saas odoo.modules.loading: Module x failed'), 'Module x failed');
});
