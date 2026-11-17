import test from 'node:test';
import assert from 'node:assert/strict';
import { productionRuntime, smtpEgressPolicyName, smtpEgressPolicySpec, withCronThreads, privateRanges } from '../chart/app/production-runtime.mjs';
import { provisionProject } from '../chart/app/project-workload.mjs';
import { parse, plan } from '../../../scripts/production-runtime.mjs';

test('runtime settings default to the previous behaviour and are validated', () => {
  assert.deepEqual(productionRuntime({}), { cronThreads: 0, smtpEgress: false });
  assert.deepEqual(productionRuntime({ productionRuntime: { cronThreads: 1, smtpEgress: true } }), { cronThreads: 1, smtpEgress: true });
  for (const productionRuntime_ of [{ cronThreads: 5 }, { cronThreads: -1 }, { cronThreads: 1.5 }, { smtpEgress: 'yes' }])
    assert.throws(() => productionRuntime({ productionRuntime: productionRuntime_ }), /productionRuntime/);
});

test('SMTP egress reaches only public SMTP ports and never selects build pods', () => {
  const spec = smtpEgressPolicySpec('sample');
  assert.equal(smtpEgressPolicyName('sample'), 'sample-smtp-egress');
  assert.deepEqual(spec.podSelector, { matchLabels: { 'hmlab.io/project': 'sample' },
    matchExpressions: [{ key: 'hmlab.io/build', operator: 'DoesNotExist' }] });
  assert.deepEqual(spec.policyTypes, ['Egress']);
  assert.deepEqual(spec.egress[0].ports.map(p => p.port), [25, 465, 587, 2525]);
  assert.equal(spec.egress[0].to[0].ipBlock.cidr, '0.0.0.0/0');
  for (const range of ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16']) assert.ok(privateRanges.includes(range));
  assert.equal(spec.ingress, undefined);
});

test('cron threads replace the existing flag in place', () => {
  assert.deepEqual(withCronThreads(['odoo', '--max-cron-threads=0', '--load=base'], 1), ['odoo', '--max-cron-threads=1', '--load=base']);
  assert.deepEqual(withCronThreads(['odoo', '--load=base'], 2), ['odoo', '--load=base', '--max-cron-threads=2']);
  assert.throws(() => withCronThreads([], 9), /between 0 and 4/);
});

async function provisioned(runtime, source) {
  const objects = [];
  const project = source ? 'sample-stg-1' : 'sample';
  await provisionProject(async (_path, object) => { objects.push(object); return { status: 201 }; },
    { owner: 'admin', provisioning: { odooImage: 'odoo:20', databaseInstances: 1, ...(runtime && { productionRuntime: runtime }) } },
    { project, stateName: 'project-' + project, workloadNamespace: 'test', workloadDeployment: project + '-odoo' }, 'test-key', source);
  const deployment = objects.find(o => o.kind === 'Deployment');
  return { objects, args: deployment.spec.template.spec.containers.find(c => c.name === 'odoo').args,
    smtp: objects.find(o => o.kind === 'NetworkPolicy' && o.metadata.name === project + '-smtp-egress') };
}

test('new Production projects follow productionRuntime; Staging forks never run crons or send mail', async () => {
  let result = await provisioned();
  assert.ok(result.args.includes('--max-cron-threads=0'));
  assert.equal(result.smtp, undefined);
  result = await provisioned({ cronThreads: 1, smtpEgress: true });
  assert.ok(result.args.includes('--max-cron-threads=1'));
  assert.deepEqual(result.smtp.spec, smtpEgressPolicySpec('sample'));
  result = await provisioned({ cronThreads: 1, smtpEgress: true }, 'sample');
  assert.ok(result.args.includes('--max-cron-threads=0'));
  assert.equal(result.smtp, undefined);
  await assert.rejects(provisioned({ cronThreads: 7 }), /cronThreads/);
});

const deployment = (env = 'production', extra = {}) => ({ metadata: { labels: { 'hmlab.io/project': 'sample' }, annotations: {}, ...extra },
  spec: { template: { spec: { containers: [{ name: 'odoo', args: ['odoo', '--max-cron-threads=0', '--load=base'],
    env: env === null ? [] : [{ name: 'HMLAB_ENVIRONMENT', value: env }] }] } } } });
const facts = (overrides = {}) => ({ deployment: deployment(), policyExists: false, activeOperations: [],
  database: { queuedMail: 0, overdueCrons: 0, mailServers: 1 }, ...overrides });

test('the ops script plans crons and SMTP for one Production project and refuses unsafe changes', () => {
  assert.throws(() => parse([]), /--project/);
  assert.throws(() => parse(['--project', 'sample', '--apply']), /--context/);
  assert.throws(() => parse(['--project', 'sample', '--smtp-egress', 'maybe']), /on or off/);
  const options = parse(['--project', 'sample', '--cron-threads', '1', '--smtp-egress', 'on']);
  let result = plan(options, facts());
  assert.deepEqual(result.target, { cronThreads: 1, smtpEgress: true });
  assert.equal(result.argsChange, true);
  assert.equal(result.policyChange, true);
  assert.deepEqual(result.args, ['odoo', '--max-cron-threads=1', '--load=base']);
  assert.deepEqual(result.refusals, []);
  assert.match(plan(options, facts({ deployment: deployment('staging') })).refusals.join(), /Only Production/);
  assert.deepEqual(plan(options, facts({ deployment: deployment(null) })).refusals, []);
  assert.match(plan({ ...options, project: 'sample-stg-0123456789ab' }, facts({ deployment: deployment(null) })).refusals.join(), /Only Production/);
  assert.match(plan(options, facts({ deployment: deployment('production', { annotations: { 'hmlab.io/build-lock': 'build-x' } }) })).refusals.join(), /rollout lock/);
  assert.match(plan(options, facts({ activeOperations: ['build-x (checking)'] })).refusals.join(), /active builds/);
  result = plan(options, facts({ database: { queuedMail: 12, overdueCrons: 3, mailServers: 0 } }));
  assert.match(result.refusals.join(), /12 queued outgoing e-mails/);
  assert.match(result.warnings.join(), /3 active scheduled actions are overdue/);
  assert.match(result.warnings.join(), /No active outgoing mail server/);
  assert.deepEqual(plan({ ...options, allowQueuedMail: true }, facts({ database: { queuedMail: 12, overdueCrons: 0, mailServers: 1 } })).refusals, []);
  assert.match(plan(parse(['--project', 'sample', '--cron-threads', '1']), facts()).warnings.join(), /without SMTP egress/);
  result = plan(parse(['--project', 'sample']), facts({ policyExists: true }));
  assert.equal(result.argsChange || result.policyChange, false);
});
