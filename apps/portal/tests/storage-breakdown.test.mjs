import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseStorage, storageBreakdown, storageQuery } from '../chart/app/storage-breakdown.mjs';

const sample = JSON.stringify({ database: 1000, attachments: 100, parts: { tables: 200, toast: 50, indexes: 150 },
  tables: [1, 2, 3, 4, 5, 6, 7].map(i => ({ name: 't' + i, bytes: 80 - i })), tablesTotal: 600,
  files: [{ type: 'Images', bytes: 10, count: 3 }, { type: 'PDF', bytes: 40, count: 1 }] });

test('storage breakdown adds up to the database and lists the six largest tables', () => {
  const storage = parseStorage(sample);
  assert.deepEqual(storage.breakdown.map(part => [part.name, part.bytes]),
    [['Attachments', 100], ['Tables', 200], ['Indexes', 150], ['TOAST', 50], ['System and free space', 500]]);
  assert.equal(storage.breakdown.reduce((sum, part) => sum + part.bytes, 0), 1000);
  assert.deepEqual(storage.tables.map(t => t.name), ['t1', 't2', 't3', 't4', 't5', 't6', 'Other tables']);
  assert.equal(storage.tables.at(-1).bytes, 600 - (79 + 78 + 77 + 76 + 75 + 74));
  assert.deepEqual(storage.files.map(f => f.name), ['PDF', 'Images']);
  assert.equal(parseStorage('not json'), null);
  assert.equal(parseStorage('{"database":"x"}'), null);
});

test('the query reads sizes only, never attachment contents, and is a single JSON line', () => {
  const query = storageQuery();
  assert.ok(!/db_datas|datas\b|SELECT \*/.test(query), 'no attachment payloads');
  assert.match(query, /file_size/);
  assert.match(query, /\)::text$/);
});

test('reads the primary once per five minutes and skips a missing primary', async () => {
  let reads = 0, clock = 0;
  const read = async (namespace, pod) => { reads++; assert.deepEqual([namespace, pod], ['hmlab-projects', 'sample-db-2']); return sample; };
  const kubernetes = async path => { assert.equal(path, '/apis/postgresql.cnpg.io/v1/namespaces/hmlab-projects/clusters/sample-db'); return { status: 200, data: { status: { currentPrimary: 'sample-db-2' } } }; };
  const breakdown = storageBreakdown({ kubernetes, read, now: () => clock });
  assert.equal((await breakdown({ namespace: 'hmlab-projects', cluster: 'sample-db' })).database, 1000);
  clock += 299000; await breakdown({ namespace: 'hmlab-projects', cluster: 'sample-db' });
  assert.equal(reads, 1);
  clock += 2000; await breakdown({ namespace: 'hmlab-projects', cluster: 'sample-db' });
  assert.equal(reads, 2);
  const none = storageBreakdown({ kubernetes: async () => ({ status: 404 }), read });
  assert.equal(await none({ namespace: 'hmlab-projects', cluster: 'gone-db' }), null);
});

test('the metrics collector records the four storage parts and the module ships in the portal ConfigMap', () => {
  const provisioning = readFileSync(new URL('../chart/templates/project-provisioning.yaml', import.meta.url), 'utf8');
  for (const metric of ['attachments_bytes', 'tables_bytes', 'toast_bytes', 'indexes_bytes']) assert.match(provisioning, new RegExp('- ' + metric + ':'));
  const setup = readFileSync(new URL('../chart/templates/setup.yaml', import.meta.url), 'utf8');
  assert.match(setup, /storage-breakdown\.mjs: \|\n\{\{ \.Files\.Get "app\/storage-breakdown\.mjs"/);
  const monitor = JSON.parse(readFileSync(new URL('../chart/app/project-monitor.json', import.meta.url), 'utf8'));
  const panel = monitor.find(p => p.title === 'Storage over time');
  assert.equal(panel.stack, true);
  assert.deepEqual(panel.targets.map(t => t.legendFormat), ['Attachments', 'Tables', 'Indexes', 'TOAST']);
});
