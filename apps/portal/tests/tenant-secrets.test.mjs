import test from 'node:test';
import assert from 'node:assert/strict';
import { newTenantCredential, readTenantSecret } from '../chart/app/tenant-secrets.mjs';
import { provisionProject } from '../chart/app/project-workload.mjs';

const provision = async (key, record) => {
  const objects = [];
  await provisionProject(async (_path, object) => { objects.push(object); return { status: 201 }; },
    { owner: 'admin', provisioning: { odooImage: 'odoo:20', databaseInstances: 1 } },
    { project: 'sample', stateName: 'project-sample', workloadNamespace: 'test', workloadDeployment: 'sample-odoo', record },
    key);
  return objects.find(object => object.kind === 'Secret').stringData;
};

test('new tenant credentials are random, independent of PROJECT_CONNECT_KEY, and fit the Store format', async () => {
  const record = { data: { saasOrderId: 'order-1', saasEmail: 'customer@example.test', displayName: 'Customer' } };
  const first = await provision('same-key', record), second = await provision('same-key', record);
  for (const key of ['signing-key', 'odoo-password', 'saas-password']) {
    assert.match(first[key], /^[\w-]{43}$/);
    assert.notEqual(first[key], second[key]);
  }
  assert.equal(new Set([first['signing-key'], first['odoo-password'], first['saas-password']]).size, 3);
  assert.notEqual(newTenantCredential(), newTenantCredential());
});

test('tenant Secret reads require the owning project label', async () => {
  const secret = labels => async path => {
    assert.equal(path, '/api/v1/namespaces/projects/secrets/sample-connect');
    return { status: 200, data: { metadata: { labels }, data: { 'saas-password': Buffer.from('stored').toString('base64') } } };
  };
  assert.equal(await readTenantSecret(secret({ 'hmlab.io/project': 'sample' }), 'projects', 'sample', 'saas-password'), 'stored');
  assert.equal(await readTenantSecret(secret({ 'hmlab.io/project': 'other' }), 'projects', 'sample', 'saas-password'), null);
  assert.equal(await readTenantSecret(secret({ 'hmlab.io/project': 'sample' }), 'projects', 'sample', 'missing'), null);
  assert.equal(await readTenantSecret(async () => ({ status: 404 }), 'projects', 'sample', 'saas-password'), null);
});
