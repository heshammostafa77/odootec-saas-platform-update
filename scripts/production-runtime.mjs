#!/usr/bin/env node
// Odoo.sh-style Production runtime for one EXISTING project: scheduled actions (cron threads) and
// SMTP egress. New projects take provisioning.productionRuntime instead.
// Read-only plan by default. --apply changes one Production project and restarts its Odoo pod
// (Recreate strategy, a short outage). Staging is refused.
//
//   node scripts/production-runtime.mjs --project NAME [--cron-threads N] [--smtp-egress on|off]
//        [--kubeconfig PATH] [--apply --context NAME] [--allow-queued-mail]
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { runtimePlan as plan, smtpEgressPolicyName, smtpEgressPolicySpec } from '../apps/portal/chart/app/production-runtime.mjs';

const namespace = 'hmlab-projects';
const buildTerminal = new Set(['succeeded', 'failed', 'superseded', 'skipped', 'rolled_back', 'recovery_required']);
const importTerminal = new Set(['completed', 'failed', 'rolled_back', 'ready']);

export function parse(argv) {
  const options = { apply: false, allowQueuedMail: false };
  for (let index = 0; index < argv.length; index++) {
    const value = () => { if (index + 1 >= argv.length) throw Error(argv[index] + ' needs a value'); return argv[++index]; };
    switch (argv[index]) {
      case '--project': options.project = value(); break;
      case '--cron-threads': options.cronThreads = Number(value()); break;
      case '--smtp-egress': {
        const choice = value();
        if (!['on', 'off'].includes(choice)) throw Error('--smtp-egress takes on or off');
        options.smtpEgress = choice === 'on'; break;
      }
      case '--kubeconfig': options.kubeconfig = value(); break;
      case '--context': options.context = value(); break;
      case '--apply': options.apply = true; break;
      case '--allow-queued-mail': options.allowQueuedMail = true; break;
      default: throw Error('Unknown argument ' + argv[index]);
    }
  }
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(options.project || '')) throw Error('--project NAME is required');
  if (options.cronThreads !== undefined && (!Number.isInteger(options.cronThreads) || options.cronThreads < 0 || options.cronThreads > 4))
    throw Error('--cron-threads must be between 0 and 4');
  if (options.apply && !options.context) throw Error('--apply needs --context with the expected kubectl context');
  return options;
}

// The decision logic is shared with the portal's Project Settings.
export { plan };

function main() {
  const options = parse(process.argv.slice(2));
  const kubectl = (args, input) => execFileSync('kubectl', [...(options.kubeconfig ? ['--kubeconfig', options.kubeconfig] : []), ...args],
    { encoding: 'utf8', input, maxBuffer: 64 << 20, stdio: ['pipe', 'pipe', 'pipe'] });
  const get = (...args) => JSON.parse(kubectl(['-n', namespace, 'get', ...args, '-o', 'json']));
  const context = kubectl(['config', 'current-context']).trim();
  const name = options.project + '-odoo';
  const deployment = get('deployment', name);
  let policyExists = true;
  try { get('networkpolicy', smtpEgressPolicyName(options.project)); }
  catch (error) { if (!/NotFound/.test(String(error.stderr))) throw error; policyExists = false; }
  const activeOperations = [];
  for (const [label, terminal] of [['hmlab.io/build-record=true', buildTerminal], ['hmlab.io/import-record=true', importTerminal]])
    for (const record of get('configmap', '-l', label).items) {
      const state = JSON.parse(record.data?.state || '{}');
      if ((state.environment || state.project) === options.project && !terminal.has(state.phase)) activeOperations.push(record.metadata.name + ' (' + state.phase + ')');
    }
  const primary = get('cluster.postgresql.cnpg.io', options.project + '-db').status.currentPrimary;
  const sql = query => kubectl(['-n', namespace, 'exec', primary, '-c', 'postgres', '--', 'psql', '-U', 'postgres', '-d', 'odoo', '-At', '-v', 'ON_ERROR_STOP=1', '-c', query]).trim();
  const [overdueCrons, mailServers] = sql(
    "SELECT (SELECT count(*) FROM ir_cron WHERE active AND nextcall < now() at time zone 'utc'), (SELECT count(*) FROM ir_mail_server WHERE active)"
  ).split('|').map(Number);
  // mail_mail exists only when the Discuss/mail module is installed.
  const queuedMail = sql("SELECT to_regclass('public.mail_mail') IS NOT NULL") === 't'
    ? Number(sql("SELECT count(*) FROM mail_mail WHERE state='outgoing'")) : 0;
  const result = plan(options, { deployment, policyExists, activeOperations, database: { queuedMail, overdueCrons, mailServers } });
  console.log(JSON.stringify({ context, apply: options.apply, ...result, args: undefined }, null, 2));
  if (!options.apply) return;
  if (options.context !== context) throw Error('Current kubectl context is ' + context + ', not ' + options.context);
  if (result.refusals.length) throw Error('Refused: ' + result.refusals.join('; '));
  if (result.policyChange) {
    if (result.target.smtpEgress) kubectl(['-n', namespace, 'create', '-f', '-'], JSON.stringify({ apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy',
      metadata: { name: smtpEgressPolicyName(options.project), labels: { 'hmlab.io/project': options.project } }, spec: smtpEgressPolicySpec(options.project) }));
    else kubectl(['-n', namespace, 'delete', 'networkpolicy', smtpEgressPolicyName(options.project)]);
    console.error('SMTP egress ' + (result.target.smtpEgress ? 'enabled' : 'removed') + ' for ' + options.project);
  }
  if (result.argsChange) {
    const index = deployment.spec.template.spec.containers.findIndex(c => c.name === 'odoo');
    kubectl(['-n', namespace, 'patch', 'deployment', name, '--type=json', '-p', JSON.stringify([
      { op: 'test', path: '/metadata/uid', value: deployment.metadata.uid },
      { op: 'test', path: '/metadata/resourceVersion', value: deployment.metadata.resourceVersion },
      { op: 'replace', path: '/spec/template/spec/containers/' + index + '/args', value: result.args }])]);
    kubectl(['-n', namespace, 'rollout', 'status', 'deployment/' + name, '--timeout=300s']);
    console.error('Odoo restarted with --max-cron-threads=' + result.target.cronThreads);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch (error) { console.error(error.message); process.exit(1); }
}
