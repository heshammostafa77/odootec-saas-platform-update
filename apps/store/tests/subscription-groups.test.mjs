import test from 'node:test';
import assert from 'node:assert/strict';
import { splitSubscriptions } from '../src/subscription-groups.js';

test('the instance picker keeps active subscriptions apart from retired, deleted and declined ones', () => {
  const rows = [{ id: 'kfc', status: 'ready' }, { id: 'old', status: 'retired' }, { id: 'wait', status: 'review' },
    { id: 'gone', status: 'ready', deleted_at: '2026-11-22' }, { id: 'no', status: 'declined' }, { id: 'paused', status: 'suspended' }];
  const { active, closed } = splitSubscriptions(rows);
  assert.deepEqual(active.map(row => row.id), ['kfc', 'wait', 'paused']);
  assert.deepEqual(closed.map(row => row.id), ['old', 'gone', 'no']);
  assert.deepEqual(splitSubscriptions([]), { active: [], closed: [] });
});
