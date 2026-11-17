import test from 'node:test';
import assert from 'node:assert/strict';
import { factsQuery, projectRuntime } from '../chart/app/project-runtime.mjs';

function cluster({ threads = 0, policy = false, counts = { overdueCrons: 0, mailServers: 1, queuedMail: 0 }, active = [], lock = false } = {}) {
  const writes = [];
  const deployment = { metadata: { name: 'shop-odoo', resourceVersion: '9', labels: { 'hmlab.io/project': 'shop' },
    annotations: lock ? { 'hmlab.io/build-lock': 'build-x' } : {} },
    spec: { template: { spec: { containers: [
      { name: 'odoo', image: 'odoo@sha256:x', env: [{ name: 'HMLAB_ENVIRONMENT', value: 'production' }], args: ['--proxy-mode', '--max-cron-threads=' + threads, '--workers=0'] },
      { name: 'proxy', image: 'nginx' }] } } } };
  const kubernetes = async (path, body, method = body ? 'POST' : 'GET') => {
    if (body || method === 'DELETE') { writes.push({ path, body, method }); return { status: method === 'POST' ? 201 : 200, data: body }; }
    if (path.endsWith('/deployments/shop-odoo')) return { status: 200, data: deployment };
    if (path.endsWith('/networkpolicies/shop-smtp-egress')) return { status: policy ? 200 : 404, data: null };
    if (path.endsWith('/clusters/shop-db')) return { status: 200, data: { status: { currentPrimary: 'shop-db-1' } } };
    throw Error('Unexpected read ' + path);
  };
  const runtime = projectRuntime({ kubernetes, namespace: 'ns', activeOperations: async () => active, facts: async () => counts });
  return { runtime, writes };
}

test('current state comes from the Odoo arguments and the SMTP policy', async () => {
  assert.deepEqual(await cluster({ threads: 1, policy: true }).runtime.current('shop'), { cronThreads: 1, smtpEgress: true });
  assert.deepEqual(await cluster().runtime.current('shop'), { cronThreads: 0, smtpEgress: false });
});

test('turning on scheduled actions and mail creates the policy and patches only the Odoo arguments', async () => {
  const c = cluster();
  const result = await c.runtime.apply('shop', { cronThreads: 1, smtpEgress: true });
  assert.equal(result.status, 200);
  assert.equal(result.body.restartsOdoo, true);
  const policy = c.writes.find(w => w.path.endsWith('/networkpolicies'));
  assert.equal(policy.body.metadata.name, 'shop-smtp-egress');
  const patch = c.writes.find(w => w.method === 'PATCH');
  assert.equal(patch.body.metadata.resourceVersion, '9');
  const [odoo, proxy] = patch.body.spec.template.spec.containers;
  assert.deepEqual(odoo.args, ['--proxy-mode', '--max-cron-threads=1', '--workers=0']);
  assert.equal(odoo.image, 'odoo@sha256:x', 'merge patch keeps the full container');
  assert.deepEqual(proxy, { name: 'proxy', image: 'nginx' });
});

test('blocking mail again deletes the policy without restarting Odoo', async () => {
  const c = cluster({ threads: 1, policy: true });
  const result = await c.runtime.apply('shop', { smtpEgress: false });
  assert.equal(result.status, 200);
  assert.equal(result.body.restartsOdoo, false);
  assert.deepEqual(c.writes.map(w => w.method), ['DELETE']);
});

test('queued e-mails, active builds and build locks refuse the change until confirmed or finished', async () => {
  let c = cluster({ counts: { overdueCrons: 3, mailServers: 1, queuedMail: 5 } });
  let result = await c.runtime.apply('shop', { cronThreads: 1, smtpEgress: true });
  assert.equal(result.status, 409);
  assert.match(result.body.error, /5 queued outgoing e-mails/);
  assert.deepEqual(c.writes, []);
  result = await c.runtime.apply('shop', { cronThreads: 1, smtpEgress: true, allowQueuedMail: true });
  assert.equal(result.status, 200);
  assert.ok(result.body.warnings.some(w => /3 active scheduled actions are overdue/.test(w)));
  for (const options of [{ active: ['a build'] }, { lock: true }]) {
    c = cluster(options);
    result = await c.runtime.apply('shop', { cronThreads: 1 });
    assert.equal(result.status, 409);
    assert.deepEqual(c.writes, []);
  }
});

test('review warns when mail is allowed without an Odoo mail server, and changes nothing', async () => {
  const c = cluster({ counts: { overdueCrons: 0, mailServers: 0, queuedMail: 0 } });
  const result = await c.runtime.review('shop', { cronThreads: 1, smtpEgress: true });
  assert.ok(result.body.warnings.some(w => /No active outgoing mail server/.test(w)));
  assert.deepEqual(c.writes, []);
});

test('the database query reads mail_mail only through dynamic SQL (the table is missing without the mail app)', () => {
  assert.equal((factsQuery.match(/FROM mail_mail/g) || []).length, 1);
  assert.match(factsQuery, /query_to_xml\('SELECT count\(\*\) AS c FROM mail_mail/);
  assert.match(factsQuery, /to_regclass\('public\.mail_mail'\) IS NULL THEN 0/);
});
