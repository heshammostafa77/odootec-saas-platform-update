import test from 'node:test';
import assert from 'node:assert/strict';
import { databaseImportPolicySpec, databasePolicySpec } from '../chart/app/database-policy.mjs';
import { provisionProject } from '../chart/app/project-workload.mjs';

const sources = rule => rule.from.map(peer => JSON.stringify(peer));

test('project database ingress admits only its own pods, scoped jobs, the operator and Prometheus', () => {
  const spec = databasePolicySpec('sample');
  assert.deepEqual(spec.podSelector, { matchLabels: { 'cnpg.io/cluster': 'sample-db' } });
  assert.deepEqual(spec.policyTypes, ['Ingress']);
  const [replication, clients, operator, metrics] = spec.ingress;
  assert.deepEqual(sources(replication), ['{"podSelector":{"matchLabels":{"cnpg.io/cluster":"sample-db"}}}']);
  assert.deepEqual(sources(clients), ['{"podSelector":{"matchLabels":{"hmlab.io/project":"sample"}}}',
    '{"podSelector":{"matchLabels":{"hmlab.io/job-database":"sample"}}}']);
  assert.deepEqual(clients.ports, [{ port: 5432, protocol: 'TCP' }]);
  assert.equal(operator.from[0].namespaceSelector.matchLabels['kubernetes.io/metadata.name'], 'cnpg-system');
  assert.deepEqual(operator.ports, [{ port: 8000, protocol: 'TCP' }]);
  assert.equal(metrics.from[0].namespaceSelector.matchLabels['kubernetes.io/metadata.name'], 'hmlab-monitoring');
  assert.deepEqual(metrics.ports, [{ port: 9187, protocol: 'TCP' }]);
  // No rule may admit other namespaces or other projects to PostgreSQL.
  for (const rule of spec.ingress.filter(rule => !rule.ports || rule.ports.some(port => port.port === 5432))) {
    for (const peer of rule.from) assert.equal(peer.namespaceSelector, undefined);
  }
});

test('database ingress follows configured operator and metrics namespaces, and metrics can be disabled', () => {
  const custom = databasePolicySpec('sample', { cnpgNamespace: 'cnpg', databaseMetrics: { namespace: 'observability', podLabels: { app: 'prom' } } });
  assert.equal(custom.ingress[2].from[0].namespaceSelector.matchLabels['kubernetes.io/metadata.name'], 'cnpg');
  assert.deepEqual(custom.ingress[3].from[0].podSelector.matchLabels, { app: 'prom' });
  assert.equal(databasePolicySpec('sample', { databaseMetrics: false }).ingress.length, 3);
});

test('a Staging fork may read only its own Production database through its import job', () => {
  const spec = databaseImportPolicySpec('sample-stg-1', 'sample');
  assert.deepEqual(spec.podSelector.matchLabels, { 'cnpg.io/cluster': 'sample-db' });
  assert.deepEqual(spec.ingress, [{ from: [{ podSelector: { matchLabels: { 'cnpg.io/cluster': 'sample-stg-1-db' } } }],
    ports: [{ port: 5432, protocol: 'TCP' }] }]);
});

test('provisioning closes database ingress before the PostgreSQL cluster exists', async () => {
  for (const source of [undefined, 'sample']) {
    const objects = [];
    const project = source ? 'sample-stg-1' : 'sample';
    await provisionProject(async (_path, object) => { objects.push(object); return { status: 201 }; },
      { owner: 'admin', provisioning: { odooImage: 'odoo:20', databaseInstances: 1 } },
      { project, stateName: 'project-' + project, workloadNamespace: 'test', workloadDeployment: project + '-odoo' },
      'test-key', source);
    const names = objects.map(object => object.kind + '/' + object.metadata.name);
    const cluster = names.indexOf('Cluster/' + project + '-db');
    const policy = names.indexOf('NetworkPolicy/' + project + '-db');
    assert.ok(policy >= 0 && policy < cluster);
    assert.deepEqual(objects[policy].spec, databasePolicySpec(project, {}));
    const fork = names.indexOf('NetworkPolicy/' + project + '-db-import');
    assert.equal(fork >= 0 && fork < cluster, !!source);
    if (source) assert.deepEqual(objects[fork].spec, databaseImportPolicySpec(project, source));
  }
});
