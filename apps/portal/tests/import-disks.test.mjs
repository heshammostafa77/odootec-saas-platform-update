import test from 'node:test';
import assert from 'node:assert/strict';
import { importDiskGiB, importDisks } from '../chart/app/production-size.mjs';
import { projectImports } from '../chart/app/project-imports.mjs';

const GiB = 2 ** 30;
function cluster({ size = '2Gi', capacity = size, rollback = '2Gi', free = '100Gi', expandable = true, refuse = false } = {}) {
  const patches = [], disk = { size, capacity, rollback };
  const pv = { spec: { csi: {}, storageClassName: 'lvm', nodeAffinity: { required: { nodeSelectorTerms: [{ matchExpressions: [{ key: 'kubernetes.io/hostname', values: ['w1'] }] }] } } } };
  const k = async (path, body, method) => {
    if (method === 'PATCH') { if (refuse) return { status: 403, data: {} }; patches.push([path.split('/').at(-1), body.spec.storage?.size || body.spec.resources.requests.storage]); if (body.spec.storage) disk.size = body.spec.storage.size; return { status: 200, data: {} }; }
    if (path.includes('/clusters/')) return { status: 200, data: { metadata: { resourceVersion: '1' }, spec: { storage: { size: disk.size } } } };
    if (path.includes('/persistentvolumeclaims?')) return { status: 200, data: { items: [{ metadata: {}, spec: { volumeName: 'pv', resources: { requests: { storage: disk.size } } }, status: { phase: 'Bound', capacity: { storage: disk.capacity } } }] } };
    if (path.includes('/persistentvolumeclaims/')) return { status: 200, data: { spec: { volumeName: 'pv', resources: { requests: { storage: disk.rollback } } } } };
    if (path.includes('/persistentvolumes/')) return { status: 200, data: pv };
    if (path.endsWith('/storageclasses')) return { status: 200, data: { items: [{ metadata: { name: 'lvm' }, allowVolumeExpansion: expandable }] } };
    if (path.endsWith('/csistoragecapacities')) return { status: 200, data: { items: [{ storageClassName: 'lvm', capacity: free, nodeTopology: { matchLabels: { 'kubernetes.io/hostname': 'w1' } } }] } };
    throw Error('Unexpected ' + path);
  };
  const run = (bytes, grow = true, data = {}) => importDisks({ k, ns: 'projects', environment: 'test', data, bytes, grow });
  return { k, run, patches, disk };
}

test('the disks follow the size of the checked database', () => {
  assert.deepEqual(importDiskGiB(2.03 * GiB), { database: 7, rollback: 8 });
  assert.deepEqual(importDiskGiB(0.1 * GiB), { database: 3, rollback: 1 });
  assert.equal(importDiskGiB(500 * GiB).database, 200);
});

test('small disks grow once, then the import waits for the database disk', async () => {
  const c = cluster();
  assert.match((await c.run(2.03 * GiB)).waiting, /database disk to 7 GiB/);
  assert.deepEqual(c.patches, [['test-db', '7Gi'], ['test-build-backups', '8Gi']]);
  c.disk.rollback = '8Gi';
  assert.ok((await c.run(2.03 * GiB)).waiting);
  c.disk.capacity = '7Gi';
  assert.deepEqual(await c.run(2.03 * GiB), {});
  assert.equal(c.patches.length, 2);
});

test('a look changes nothing, and large enough disks are left alone', async () => {
  const look = cluster();
  await look.run(2.03 * GiB, false);
  assert.equal(look.patches.length, 0);
  const large = cluster({ size: '10Gi', rollback: '10Gi' });
  assert.deepEqual(await large.run(2.03 * GiB), {});
  assert.equal(large.patches.length, 0);
});

test('a database that cannot fit is refused; one that fits without headroom continues', async () => {
  for (const [options, data, reason] of [[{ free: '1Gi' }, {}, /worker has 1 GiB free/], [{ expandable: false }, {}, /fixed storage/],
    [{ refuse: true }, {}, /quota/], [{}, { trial: 'true' }, /plan/], [{}, { saasOrderId: 'x' }, /plan/]]) {
    const c = cluster(options);
    assert.match((await c.run(3 * GiB, true, data)).problem, reason);
    assert.deepEqual(await cluster(options).run(1 * GiB, true, data), {});
  }
});

test('Production keeps running while its disk grows, and a refusal changes nothing', async () => {
  for (const free of ['100Gi', '1Gi']) {
    const c = cluster({ free }), writes = [];
    const s = { id: 'import-test-123', project: 'test', branch: 'PRD', environment: 'test', phase: 'quiescing', revision: 'abc', prefix: 'p', previous: { replicas: 1 },
      report: { databaseBytes: 3 * GiB }, createdAt: new Date().toISOString() };
    const k = async (path, body, method) => {
      if (method) writes.push(path);
      if (method && path.includes('/configmaps/')) { Object.assign(s, JSON.parse(body.data.state)); return { status: 200, data: {} }; }
      if (path.includes('/configmaps?')) return { status: 200, data: { items: [{ metadata: { resourceVersion: '1' }, data: { state: JSON.stringify(s) } }] } };
      if (path.includes('/deployments/')) return { status: 200, data: { metadata: {}, spec: { template: { metadata: { annotations: { 'hmlab.io/git-revision': 'abc' } } } } } };
      return c.k(path, body, method);
    };
    const api = projectImports({ kubernetes: k, config: { provisioning: { namespace: 'projects', backups: { enabled: true, prefix: 'b' } } }, store: {},
      resolve: async () => ({ project: 'test', record: { data: { provisioned: 'true' } } }), hasBuild: async () => false, backups: {} });
    await api.reconcile();
    assert.ok(!writes.some(path => path.includes('/deployments/')));
    if (free === '1Gi') { assert.equal(s.phase, 'failed'); assert.match(s.message, /database was not changed/); continue; }
    assert.equal(s.phase, 'quiescing'); assert.match(s.message, /Growing the database disk to 8 GiB/);
    c.disk.capacity = '8Gi';
    await api.reconcile();
    assert.equal(s.disksReady, true);
    assert.ok(!writes.some(path => path.includes('/deployments/')));
  }
});
