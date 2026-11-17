import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, saasRetirement } from '../chart/app/saas-retirement.mjs';

const at = new Date('2026-11-17T20:00:00Z');
const finalBackup = { id: 'final-saas-x-aaaaaaaaaaaa', size: 100, sha256: 'f'.repeat(64) };

function harness({ state, stored, failVerify = null, archive = async () => true, clock = () => at } = {}) {
  let record = { metadata: { name: 'project-saas-x', resourceVersion: '1' },
    data: { name: 'saas-x', saasOrderId: 'order-1', saasPhase: 'ready', retiredHost: 'x.example', fullName: 'owner/saas-x',
      saasRetirement: JSON.stringify(state ?? { phase: 'retired', backup: finalBackup, verifiedAt: '2026-11-10T00:00:00Z', databaseUid: 'u' }) } };
  const removedKeeps = [], verified = [];
  const backups = {
    entries: async () => stored,
    verifyEntry: async (project, entry) => {
      verified.push(entry.id);
      if (failVerify === entry.id) throw Error('Backup archive ' + entry.id + ' checksum did not match.');
      return { id: entry.id, type: entry.type, createdAt: entry.createdAt, size: entry.size, sha256: entry.sha256 };
    },
    removeExcept: async (project, keep) => { removedKeeps.push(keep); return stored.length - keep.length; }
  };
  const catalogRequest = async (path, body) => {
    record = { ...record, metadata: { ...record.metadata, resourceVersion: String(Number(record.metadata.resourceVersion) + 1) },
      data: { ...record.data, ...body.data } };
    return { status: 200 };
  };
  const retirement = saasRetirement({ kubernetes: async () => ({ status: 404 }), catalogRequest, projectMaps: '/maps',
    managedRecord: async () => record, pilotFor: r => ({ project: r.data.name, record: r }), backups,
    hasWork: async () => false, provisionOne: operation => operation(), cleanup: async () => {}, archiveRepository: archive, now: clock });
  return { retirement, removedKeeps, verified, state: () => JSON.parse(record.data.saasRetirement), record: () => record };
}

const entry = (id, type, createdAt) => ({ id, type, createdAt, size: 100, sha256: id === finalBackup.id ? finalBackup.sha256 : 'a'.repeat(64) });
const stored = [
  entry('auto-5', 'automatic', '2026-11-09T01:00:00Z'), entry('manual-4', 'manual', '2026-11-08T10:00:00Z'),
  entry('auto-3', 'automatic', '2026-11-08T01:00:00Z'), entry(finalBackup.id, 'final', '2026-11-10T00:00:00Z'),
  entry('auto-1', 'automatic', '2026-11-01T01:00:00Z')
].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

test('deleting a retired subscription needs the hostname and only applies to retired subscriptions', async () => {
  let h = harness({ stored });
  assert.equal((await h.retirement.action('order-1', 'purge', 'wrong')).status, 409);
  h = harness({ stored, state: { phase: 'verified', backup: finalBackup } });
  assert.equal((await h.retirement.action('order-1', 'purge', 'x.example')).status, 409);
  h = harness({ stored, state: { phase: 'retired', discarded: true } });
  assert.equal((await h.retirement.action('order-1', 'purge', 'x.example')).status, 409);
});

test('purge keeps the final and the two newest other backups, removes the rest and archives the repository', async () => {
  const h = harness({ stored });
  const queued = await h.retirement.action('order-1', 'purge', 'x.example');
  assert.equal(queued.status, 202);
  assert.equal(h.state().purge.phase, 'queued');
  await h.retirement.reconcile(h.record());
  const purge = h.state().purge;
  assert.equal(purge.phase, 'done');
  assert.deepEqual(purge.kept.map(k => k.id), [finalBackup.id, 'auto-5', 'manual-4']);
  assert.deepEqual(h.removedKeeps, [[finalBackup.id, 'auto-5', 'manual-4']]);
  assert.equal(purge.removed, 2);
  assert.equal(purge.repositoryArchived, true);
  assert.equal(purge.expiresAt, '2027-11-17T20:00:00.000Z');
  assert.equal(h.state().phase, 'retired', 'the retirement record and its final backup stay');
});

test('nothing is deleted when a kept backup fails verification or the final backup is missing', async () => {
  let h = harness({ stored, failVerify: 'manual-4' });
  await h.retirement.action('order-1', 'purge', 'x.example');
  await h.retirement.reconcile(h.record());
  assert.equal(h.state().purge.phase, 'failed');
  assert.match(h.state().purge.error, /checksum did not match\. Nothing was deleted/);
  assert.deepEqual(h.removedKeeps, []);
  h = harness({ stored: stored.filter(e => e.type !== 'final') });
  await h.retirement.action('order-1', 'purge', 'x.example');
  await h.retirement.reconcile(h.record());
  assert.match(h.state().purge.error, /final backup is missing/);
  assert.deepEqual(h.removedKeeps, []);
  // A failed purge can be requested again.
  assert.equal((await h.retirement.action('order-1', 'purge', 'x.example')).status, 202);
  assert.equal(h.state().purge.phase, 'queued');
});

test('an archive failure does not stop the deletion', async () => {
  const h = harness({ stored, archive: async () => { throw Error('Resource not accessible by integration'); } });
  await h.retirement.action('order-1', 'purge', 'x.example');
  await h.retirement.reconcile(h.record());
  assert.equal(h.state().purge.phase, 'done');
  assert.equal(h.state().purge.repositoryArchived, false);
});

test('kept backups are removed once the retention period ends, not before', async () => {
  let now = at;
  const h = harness({ stored, clock: () => now });
  await h.retirement.action('order-1', 'purge', 'x.example');
  await h.retirement.reconcile(h.record());
  now = new Date('2027-11-17T19:59:00Z');
  await h.retirement.reconcile(h.record());
  assert.equal(h.state().purge.expired, undefined);
  now = new Date('2027-11-17T20:00:00Z');
  await h.retirement.reconcile(h.record());
  assert.equal(h.state().purge.expired, true);
  assert.deepEqual(h.removedKeeps.at(-1), []);
});

test('months are added on the calendar', () => {
  assert.equal(addMonths(new Date('2026-01-31T00:00:00Z'), 1).toISOString(), '2026-02-28T00:00:00.000Z');
  assert.equal(addMonths(new Date('2026-11-17T20:00:00Z'), 12).toISOString(), '2027-11-17T20:00:00.000Z');
});

test('an unarchived repository is checked again hourly, so a hand-archived one is recorded', async () => {
  let now = at, archived = false, calls = 0;
  const h = harness({ stored, clock: () => now, archive: async () => { calls++; if (!archived) throw Error('GitHub request failed (403).'); return true; } });
  await h.retirement.action('order-1', 'purge', 'x.example');
  await h.retirement.reconcile(h.record());
  assert.equal(h.state().purge.repositoryArchived, false);
  now = new Date(at.getTime() + 30 * 60000);
  await h.retirement.reconcile(h.record());
  assert.equal(calls, 1, 'not before an hour');
  archived = true;
  now = new Date(at.getTime() + 61 * 60000);
  await h.retirement.reconcile(h.record());
  assert.equal(h.state().purge.repositoryArchived, true);
  now = new Date(at.getTime() + 200 * 60000);
  await h.retirement.reconcile(h.record());
  assert.equal(calls, 2, 'no more checks once archived');
});
