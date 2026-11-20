import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRetry, cleanSections, storeSteps } from '../server/provisioning-steps.mjs';

const id = '498022f8-0b20-4793-b944-b1882bc7ef77';
const row = { id, status: 'provisioning', requested_at: new Date('2026-11-19T15:50:00Z'), reviewed_at: new Date('2026-11-19T15:55:00Z'),
  ready_at: null, instance_id: null, restore_source_id: null };

test('a retrying HMLAB call shows the attempt and the safe error code', () => {
  const [store] = storeSteps(row, [{ dedupe_key: 'provision:' + id, attempts: 3, completed_at: null, available_at: new Date('2026-11-19T15:56:00Z'),
    error: 'Delivery or provisioning attempt failed: 503' }], null);
  const call = store.steps.find(step => step.key === 'hmlab-call');
  assert.equal(call.status, 'running');
  assert.match(call.detail, /attempt 3.*503/);
  assert.equal(store.steps.find(step => step.key === 'provision-job').nextAttemptAt, '2026-11-19T15:56:00.000Z');
});

test('a job that gave up fails the HMLAB call with its reason', () => {
  const [store, delivery] = storeSteps({ ...row, status: 'failed' }, [{ dedupe_key: 'provision:' + id, attempts: 60,
    completed_at: new Date('2026-11-19T16:30:00Z'), error: 'Delivery or provisioning attempt failed: ECONNREFUSED' }], null);
  const call = store.steps.find(step => step.key === 'hmlab-call');
  assert.equal(call.status, 'failed');
  assert.match(call.error, /ECONNREFUSED/);
  assert.equal(delivery, undefined);
});

test('a request waiting for review has nothing queued yet', () => {
  const [store] = storeSteps({ ...row, status: 'review', reviewed_at: null }, [], null);
  assert.deepEqual(store.steps.map(step => [step.key, step.status]), [['request', 'done'], ['receipt-email', 'pending'], ['approval', 'running']]);
});

test('HMLAB steps keep only known fields and statuses', () => {
  const sections = cleanSections({ sections: [{ key: 'provision', label: 'P', token: 'x', steps: [
    { key: 'a', label: 'A', status: 'done', startedAt: 'not a date', finishedAt: '2026-11-19T15:55:00.000Z', logs: 'secret' },
    { key: 'b', label: 'B', status: 'weird' },
    { key: 'c', label: 'C', status: 'running', error: 'hidden while running', steps: [{ key: 'd', label: 'D', status: 'failed', error: 'one\ntwo', steps: [{}] }] }] }] });
  assert.deepEqual(sections, [{ key: 'hmlab:provision', label: 'P', source: 'hmlab', steps: [
    { key: 'hmlab:a', label: 'A', status: 'done', startedAt: null, finishedAt: '2026-11-19T15:55:00.000Z', steps: undefined },
    { key: 'hmlab:c', label: 'C', status: 'running', startedAt: null, finishedAt: null, steps: [
      { key: 'hmlab:d', label: 'D', status: 'failed', startedAt: null, finishedAt: null, error: 'one' }] }] }].map(section => ({
    ...section, steps: section.steps.map(({ steps, ...step }) => steps ? { ...step, steps } : step) })));
  assert.equal(cleanSections({ nope: true }), null);
});

test('HMLAB retry state keeps known values only', () => {
  assert.deepEqual(cleanRetry({ retry: { kind: 'retryable', retries: 1, max: 3, nextAt: '2026-11-20T10:05:00.000Z', available: true, release: 'yes', token: 'x' },
    retries: [{ at: '2026-11-20T10:00:00.000Z', automatic: true, mode: 'same', who: 'x' }, { at: 'bad' }] }), {
    retry: { kind: 'retryable', retries: 1, max: 3, nextAt: '2026-11-20T10:05:00.000Z', available: true, release: false },
    retries: [{ at: '2026-11-20T10:00:00.000Z', automatic: true, mode: 'same' }] });
  assert.deepEqual(cleanRetry({ retry: { kind: 'other' } }), { retry: null, retries: [] });
});
