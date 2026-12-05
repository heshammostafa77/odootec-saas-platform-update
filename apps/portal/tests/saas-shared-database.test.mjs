// Shared PostgreSQL servers for managed SaaS clients (docs/SAAS-SHARED-DATABASE.md): the manifest must keep
// clients isolated from each other and keep its backups and alerts in the shape the approved plan describes.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const manifest = readFileSync(new URL('../../../providers/hmlab/manifests/saas/shared-databases.yaml', import.meta.url), 'utf8');
const documents = manifest.split(/^---$/m);
const doc = (kind, name) => documents.find(d => new RegExp('^kind: ' + kind + '$', 'm').test(d) && new RegExp('^  name: ' + name + '$', 'm').test(d));

test('each shared SaaS server lets a login open only its own database', () => {
  for (const name of ['saas-db-1', 'saas-staging-db-1']) {
    const cluster = doc('Cluster', name);
    assert.ok(cluster, name);
    assert.match(cluster, /^  namespace: hmlab-projects$/m);
    assert.match(cluster, /pg_hba:\n\s+- host sameuser all all scram-sha-256\n\s+- host postgres all all scram-sha-256\n\s+- host all all all reject\n/);
    assert.match(cluster, /enableSuperuserAccess: false/);
    assert.match(cluster, /managed:\n\s+roles: \[\]/);
    assert.match(cluster, /^  stopDelay: 300$/m);
    assert.match(cluster, /idle_in_transaction_session_timeout: 10min/);
    // Same PostgreSQL as every project database, so a client's dump restores in both directions.
    const projects = readFileSync(new URL('../../../environments/hmlab/values-hmlab-github.yaml', import.meta.url), 'utf8');
    assert.equal(cluster.match(/imageName: (\S+)/)[1], projects.match(/postgresImage: (\S+)/)[1]);
  }
});

test('the Production server is highly available, capped at 25 clients and archives to RustFS', () => {
  const cluster = doc('Cluster', 'saas-db-1');
  assert.match(cluster, /^  instances: 2$/m);
  assert.match(cluster, /podAntiAffinityType: required/);
  assert.match(cluster, /hmlab\.io\/client-cap: "25"/);
  assert.match(cluster, /max_connections: "600"/);
  assert.match(cluster, /barmanObjectName: saas-shared-db-rustfs/);
  const staging = doc('Cluster', 'saas-staging-db-1');
  assert.match(staging, /^  instances: 1$/m);
  assert.doesNotMatch(staging, /barman/);
  const store = doc('ObjectStore', 'saas-shared-db-rustfs');
  assert.match(store, /retentionPolicy: "30d"/);
  assert.match(store, /destinationPath: s3:\/\/hmlab-postgres\/saas-shared-db\n/);
  const scoped = readFileSync(new URL('../../../providers/hmlab/rustfs/scoped_keys.py', import.meta.url), 'utf8');
  assert.match(scoped, /'hmlab-projects\/saas-shared-db-rustfs': \('hmlab-saas-shared-db', \['saas-shared-db\/'\]\)/);
  assert.match(store, /name: saas-shared-db-rustfs\n\s+key: ACCESS_KEY_ID/);
  assert.doesNotMatch(store, /hmlab-rustfs/);
});

test('only pods labelled for a server may reach it on 5432', () => {
  for (const name of ['saas-db-1', 'saas-staging-db-1']) {
    const policy = doc('NetworkPolicy', name);
    assert.match(policy, new RegExp('matchLabels: \\{hmlab\\.io/shared-database: ' + name + '\\}\\n\\s+ports: \\[\\{port: 5432'));
    assert.doesNotMatch(policy, /hmlab\.io\/project/);
  }
  assert.match(doc('NetworkPolicy', 'saas-shared-db-backup-egress'), /cidr: 10\.0\.0\.54\/32/);
  // The backup egress policy selects pod labels, which CloudNativePG sets only from spec.inheritedMetadata.
  assert.match(doc('NetworkPolicy', 'saas-shared-db-backup-egress'), /matchLabels: \{hmlab\.io\/shared-database: saas, hmlab\.io\/shared-database-kind: production\}/);
  assert.match(doc('Cluster', 'saas-db-1'), /inheritedMetadata:\n\s+labels: \{hmlab\.io\/shared-database: saas, hmlab\.io\/shared-database-kind: production\}/);
  assert.match(doc('Cluster', 'saas-staging-db-1'), /inheritedMetadata:\n\s+labels: \{hmlab\.io\/shared-database: saas, hmlab\.io\/shared-database-kind: staging\}/);
});

test('alerts cover the thresholds of the plan', () => {
  const rules = doc('PrometheusRule', 'saas-shared-db');
  for (const alert of ['HMLABSaasClientDatabaseLarge', 'HMLABSaasClientOutgrewShared', 'HMLABSaasClientConnectionsHigh',
    'HMLABSaasClientHeavyLoad', 'HMLABSaasSharedDatabaseMemoryHigh', 'HMLABSaasSharedDatabaseDiskHigh',
    'HMLABSaasSharedDatabaseNoStandby', 'HMLABSaasSharedDatabaseWalArchiveFailing', 'HMLABSaasSharedDatabaseBackupMissing'])
    assert.match(rules, new RegExp('- alert: ' + alert + '\\n'));
  assert.match(rules, /> 15 \* 1024 \* 1024 \* 1024/);
  assert.match(rules, /> 20 \* 1024 \* 1024 \* 1024/);
});
