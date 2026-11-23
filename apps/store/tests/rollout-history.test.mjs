import assert from 'node:assert/strict';
import test from 'node:test';
import { markRetiredTargets } from '../server/rollout-history.mjs';
import { activeRollout, rolloutHeading, rolloutSummary, rolloutTargets, showRollout } from '../src/rollout-view.js';

test('a finished rollout marks customers retired, deleted or gone since', () => {
  const targets = [{ id: 'a', host: 'talabt.dev.odootec.com' }, { id: 'b', host: 'aqary.dev.odootec.com' },
    { id: 'c', host: 'kfc.dev.odootec.com' }, { id: 'd', host: 'gone.dev.odootec.com' }];
  const marked = markRetiredTargets(targets, new Map([['a', 'retired'], ['b', 'deleted'], ['c', 'ready']]));
  assert.deepEqual(marked.map(t => t.retired), [true, true, false, true]);
  assert.equal(marked[0].host, 'talabt.dev.odootec.com', 'other fields are kept');
});

test('the rollout card: active rollouts stay open, finished ones are dated history', () => {
  const finished = { phase: 'succeeded', startAt: '2026-11-13T18:45:59Z', targets: [{ retired: true }, { retired: true }] };
  assert.equal(activeRollout(finished), false);
  assert.match(rolloutHeading(finished, 'en-GB'), /^Last rollout · 13 Nov 2026$/);
  assert.equal(rolloutSummary(finished), '0 customers · 2 retired since, not shown');
  assert.equal(rolloutSummary({ targets: [{}] }), '1 customer');
  for (const phase of ['scheduled', 'running', 'paused']) {
    assert.equal(activeRollout({ phase }), true);
    assert.equal(rolloutHeading({ phase }), 'Rollout');
  }
  assert.equal(rolloutHeading({ phase: 'cancelled', startAt: 'bad' }), 'Last rollout');
});

test('a finished rollout whose customers are all retired is not shown; otherwise only active customers are listed', () => {
  const allRetired = { phase: 'succeeded', targets: [{ id: 'a', retired: true }, { id: 'b', retired: true }] };
  assert.equal(showRollout(allRetired), false);
  assert.equal(showRollout(null), false);
  const mixed = { phase: 'succeeded', targets: [{ id: 'a', retired: true }, { id: 'c', retired: false }] };
  assert.equal(showRollout(mixed), true);
  assert.deepEqual(rolloutTargets(mixed).map(t => t.id), ['c']);
  assert.equal(rolloutSummary(mixed), '1 customer · 1 retired since, not shown');
  const running = { phase: 'running', targets: [{ id: 'a', retired: true }] };
  assert.equal(showRollout(running), true, 'an active rollout always shows');
  assert.deepEqual(rolloutTargets(running).map(t => t.id), ['a']);
});
