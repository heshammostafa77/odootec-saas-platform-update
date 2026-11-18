import test from 'node:test';
import assert from 'node:assert/strict';
import {endOfDay, expiryState, monthLabel, parseSubscriptions} from '../src/project-subscriptions.ts';

test('subscriptions list portal projects before SaaS instances and rejects malformed data', () => {
  const parsed = parseSubscriptions({bounds:{months:[1,24],staging:[0,5],development:[0,10]}, defaults:{months:1,staging:2,development:2},
    projects:[{name:'saas-b',saas:true},{name:'kit',saas:false},{name:'alpha',saas:false}]});
  assert.deepEqual(parsed.projects.map(p => p.name), ['alpha','kit','saas-b']);
  assert.throws(() => parseSubscriptions({projects:[]}), /unavailable/);
});

test('expiry labels show remaining days near the end and expired projects', () => {
  const now = Date.parse('2026-11-18T12:00:00Z');
  assert.equal(expiryState(null, now).label, 'No expiry set');
  assert.equal(expiryState('2026-11-20T12:00:00Z', now).tone, 'warning');
  assert.match(expiryState('2026-11-20T12:00:00Z', now).label, /2 days left/);
  assert.equal(expiryState('2027-01-20T12:00:00Z', now).tone, 'ok');
  assert.equal(expiryState('2026-11-17T12:00:00Z', now).tone, 'failed');
});

test('durations read naturally from 1 to 24 months', () => {
  assert.equal(monthLabel(1), '1 month');
  assert.equal(monthLabel(6), '6 months');
  assert.equal(monthLabel(12), '1 year (12 months)');
  assert.equal(monthLabel(24), '2 years (24 months)');
  assert.ok(endOfDay('2027-01-31').endsWith('Z'));
});
