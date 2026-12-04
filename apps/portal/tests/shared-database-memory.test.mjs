import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryGrowth, memoryMi, sharedDatabaseMemory, sharedDatabaseSettings } from '../chart/app/shared-database.mjs';

test('memory sizes parse to MiB', () => {
  assert.equal(memoryMi('1536Mi'), 1536);
  assert.equal(memoryMi('2Gi'), 2048);
  assert.equal(memoryMi(String(1536 * 1048576)), 1536);
  assert.equal(memoryMi('lots'), null);
});

test('growth: 80% of the request adds 512 MiB per instance, keeps the limit gap and stops at the ceiling', () => {
  assert.equal(memoryGrowth({ usageMi: 1200, requestMi: 1536, limitMi: 2048, maxMi: 3072 }), null);
  assert.deepEqual(memoryGrowth({ usageMi: 1229, requestMi: 1536, limitMi: 2048, maxMi: 3072 }), { requestMi: 2048, limitMi: 2560 });
  assert.deepEqual(memoryGrowth({ usageMi: 2400, requestMi: 2816, limitMi: 3328, maxMi: 3072 }), { requestMi: 3072, limitMi: 3584 });
  assert.deepEqual(memoryGrowth({ usageMi: 2500, requestMi: 3072, limitMi: 3584, maxMi: 3072 }), { ceiling: true });
});

test('maxMemoryMi is optional and checked', () => {
  assert.equal(sharedDatabaseSettings({ enabled: true }).maxMemoryMi, undefined);
  assert.equal(sharedDatabaseSettings({ enabled: true, maxMemoryMi: 3072 }).maxMemoryMi, 3072);
  assert.throws(() => sharedDatabaseSettings({ enabled: true, maxMemoryMi: 100 }));
  assert.throws(() => sharedDatabaseSettings({ enabled: true, maxMemoryMi: '3Gi' }));
});

function setup({ usedMi, phase = 'Cluster in healthy state', ready = 2 }) {
  const cluster = { spec: { instances: 2, resources: { requests: { cpu: '250m', memory: '1536Mi' }, limits: { cpu: '2', memory: '2Gi' } } },
    status: { phase, readyInstances: ready } };
  const patches = [];
  let time = Date.parse('2026-12-05T10:00:00Z');
  const kubernetes = async (path, body, method) => {
    assert.equal(path, '/apis/postgresql.cnpg.io/v1/namespaces/demos-projects/clusters/demos-shared-db');
    if (method === 'PATCH') {
      patches.push(body);
      Object.assign(cluster.spec.resources.requests, body.spec.resources.requests);
      Object.assign(cluster.spec.resources.limits, body.spec.resources.limits);
      return { status: 200, data: cluster };
    }
    return { status: 200, data: structuredClone(cluster) };
  };
  const queries = [];
  const fetcher = async url => { queries.push(String(url)); return { ok: true, json: async () => ({ data: { result: [{ value: [0, String(usedMi * 1048576)] }] } }) }; };
  const memory = sharedDatabaseMemory({ kubernetes, fetcher, namespace: 'demos-projects', prometheusUrl: 'http://prom:9090',
    settings: { cluster: 'demos-shared-db', maxMemoryMi: 3072 }, now: () => time });
  return { memory, patches, queries, cluster, advance: ms => { time += ms; } };
}

test('the engine patches only the memory sizes, then waits an hour before growing again', async () => {
  const s = setup({ usedMi: 1300 });
  assert.deepEqual(await s.memory.check(), { requestMi: 2048, limitMi: 2560 });
  assert.deepEqual(s.patches, [{ spec: { resources: { requests: { memory: '2048Mi' }, limits: { memory: '2560Mi' } } } }]);
  assert.match(decodeURIComponent(s.queries[0]), /min_over_time\(max\(container_memory_working_set_bytes\{namespace="demos-projects",container="postgres",pod=~"demos-shared-db-\[0-9\]\+"\}\)\[15m:1m\]\)/);
  s.advance(30 * 60000);
  assert.equal(await s.memory.check(), null, 'cool-down');
  s.advance(31 * 60000);
  assert.equal(await s.memory.check(), null, '1300 MiB is below 80% of 2048 MiB');
  assert.equal(s.patches.length, 1);
  assert.equal(s.cluster.spec.resources.requests.cpu, '250m', 'CPU untouched');
});

test('no change while the cluster is not healthy, below 80%, or at the ceiling', async () => {
  assert.equal(await setup({ usedMi: 1400, ready: 1 }).memory.check(), null);
  assert.equal(await setup({ usedMi: 1400, phase: 'Switchover in progress' }).memory.check(), null);
  assert.equal(await setup({ usedMi: 1000 }).memory.check(), null);
  const full = setup({ usedMi: 2900 });
  full.cluster.spec.resources.requests.memory = '3Gi';
  assert.deepEqual(await full.memory.check(), { ceiling: true });
  assert.equal(full.patches.length, 0);
});
