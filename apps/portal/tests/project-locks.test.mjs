import test from 'node:test';
import assert from 'node:assert/strict';
import { CAPACITY, LockBusy, activityFor, describeHolder, envScope, keyScope, lockManager, projectScope, scopesConflict } from '../chart/app/project-locks.mjs';

const gate = () => { let open; const promise = new Promise(resolve => { open = resolve; }); return { promise, open }; };
const tick = () => new Promise(resolve => setImmediate(resolve));

test('scopes conflict only within one project or on the same key', () => {
  assert.equal(scopesConflict(projectScope('a'), projectScope('b')), false);
  assert.equal(scopesConflict(envScope('a', 'PRD'), envScope('a', 'STG-1')), false);
  assert.equal(scopesConflict(envScope('a', 'PRD'), envScope('a', 'PRD')), true);
  assert.equal(scopesConflict(projectScope('a'), envScope('a', 'STG-1')), true);
  assert.equal(scopesConflict(CAPACITY, CAPACITY), true);
  assert.equal(scopesConflict(CAPACITY, projectScope('capacity')), false);
  assert.equal(scopesConflict(keyScope('kit-rollout:construction'), keyScope('kit-rollout:property')), false);
});

test('different projects and different environments of one project run at the same time', async () => {
  const locks = lockManager();
  const hold = gate(), started = [];
  const first = locks.run(envScope('a', 'STG-1'), async () => { started.push('a/STG-1'); await hold.promise; });
  const others = Promise.all([
    locks.run(envScope('a', 'STG-2'), async () => started.push('a/STG-2')),
    locks.run(envScope('a', 'PRD'), async () => started.push('a/PRD')),
    locks.run(projectScope('b'), async () => started.push('b'))
  ]);
  await others;
  assert.deepEqual(started.sort(), ['a/PRD', 'a/STG-1', 'a/STG-2', 'b']);
  hold.open(); await first;
});

test('the same environment waits its turn instead of failing, first come first served', async () => {
  const locks = lockManager();
  const hold = gate(), order = [];
  const first = locks.run(envScope('a', 'PRD'), async () => { await hold.promise; order.push(1); }, { by: 'dev1', label: 'merging STG-1 into PRD' });
  const second = locks.run(envScope('a', 'PRD'), async () => order.push(2));
  const third = locks.run(envScope('a', 'PRD'), async () => order.push(3));
  await tick();
  assert.deepEqual(order, []);
  assert.equal(locks.activity()[0].waiting, 2);
  hold.open();
  await Promise.all([first, second, third]);
  assert.deepEqual(order, [1, 2, 3]);
  assert.deepEqual(locks.activity(), []);
});

test('a whole-project lock waits for its environments and is not starved by later ones', async () => {
  const locks = lockManager();
  const hold = gate(), order = [];
  const env = locks.run(envScope('a', 'STG-1'), async () => { await hold.promise; order.push('env'); });
  const whole = locks.run(projectScope('a'), async () => order.push('project'));
  const later = locks.run(envScope('a', 'STG-2'), async () => order.push('later env'));
  await tick();
  assert.deepEqual(order, []);
  hold.open();
  await Promise.all([env, whole, later]);
  assert.deepEqual(order, ['env', 'project', 'later env']);
});

test('a timeout names what is running; the queue keeps working after it', async () => {
  const locks = lockManager({ timeoutMs: 20 });
  const hold = gate();
  const first = locks.run(envScope('kfc', 'PRD'), () => hold.promise, { by: 'hesham', label: 'merging STG-1 into PRD' });
  await assert.rejects(locks.run(envScope('kfc', 'PRD'), async () => 'never'), error =>
    error instanceof LockBusy && error.status === 409 && /hesham is merging STG-1 into PRD/.test(error.message) && error.holder.by === 'hesham');
  hold.open(); await first;
  assert.equal(await locks.run(envScope('kfc', 'PRD'), async () => 'ok'), 'ok');
});

test('background jobs skip a busy scope and say who holds it', async () => {
  const locks = lockManager();
  const hold = gate();
  const first = locks.run(projectScope('a'), () => hold.promise, { label: 'deleting the project' });
  const skipped = await locks.tryRun(envScope('a', 'PRD'), async () => 'ran');
  assert.deepEqual(skipped, { ran: false, busy: { label: 'deleting the project' } });
  assert.deepEqual(await locks.tryRun(projectScope('b'), async () => 'ran'), { ran: true, value: 'ran' });
  hold.open(); await first;
});

test('nested calls reuse a held scope, may add a new one, and never deadlock on themselves', async () => {
  const locks = lockManager({ timeoutMs: 50 });
  const value = await locks.run([projectScope('a'), CAPACITY], async () =>
    locks.run(envScope('a', 'PRD'), async () => locks.run(CAPACITY, async () => 'inner')));
  assert.equal(value, 'inner');
  // A queued whole-project request does not block the holder from taking a new key it needs.
  const hold = gate();
  const outer = locks.run(envScope('a', 'STG-1'), async () => { await hold.promise; return locks.run(keyScope('record'), async () => 'added'); });
  const waiter = locks.run(projectScope('a'), async () => 'after');
  await tick(); hold.open();
  assert.deepEqual(await Promise.all([outer, waiter]), ['added', 'after']);
  await assert.rejects(locks.run(envScope('a', 'PRD'), () => locks.run(projectScope('a'), async () => 1)), /nested lock overlaps/);
});

test('a failing operation releases its lock', async () => {
  const locks = lockManager();
  await assert.rejects(locks.run(projectScope('a'), async () => { throw Error('boom'); }), /boom/);
  assert.equal(await locks.run(projectScope('a'), async () => 'free'), 'free');
});

test('holders are described for people', () => {
  assert.equal(describeHolder({ by: 'sara', label: 'deleting Staging STG-2' }), 'sara is deleting Staging STG-2');
  assert.equal(describeHolder({ label: 'setting up a SaaS subscription' }), 'The platform is setting up a SaaS subscription');
});

test("a project card shows its own running operations, never another project's or hidden branches", async () => {
  const locks = lockManager();
  const hold = gate();
  const running = [
    locks.run([envScope('kfc', 'PRD'), envScope('kfc', 'STG-1')], () => hold.promise, { by: 'hesham', label: 'merging STG-1 into PRD' }),
    locks.run(envScope('kfc', 'feature-x'), () => hold.promise, { by: 'sara', label: 'merging feature-x' }),
    locks.run(projectScope('other'), () => hold.promise, { label: 'deleting the project' }),
    locks.run(envScope('kfc', 'STG-2'), () => hold.promise, { label: 'running a build step', quiet: true })
  ];
  await tick();
  const shown = activityFor(locks.activity(), 'kfc', ['PRD', 'STG-1', 'STG-2']);
  assert.deepEqual(shown.map(({ branch, label, by }) => ({ branch, label, by })), [{ branch: 'PRD', label: 'merging STG-1 into PRD', by: 'hesham' }]);
  assert.deepEqual(activityFor(locks.activity(), 'other', []).map(a => a.branch), [null]);
  assert.deepEqual(activityFor(locks.activity(), 'kfc', ['STG-1']).map(a => a.branch), ['STG-1']);
  hold.open(); await Promise.all(running);
});
