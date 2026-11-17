// Odoo.sh-style Production runtime: scheduled actions run and outgoing mail can leave the cluster.
// Staging and Development keep crons off and no SMTP egress (their data is neutralized anyway).
// Defaults keep the previous behaviour; enable per platform (new projects) with
// provisioning.productionRuntime, and per existing project with scripts/production-runtime.mjs.
export const smtpPorts = [25, 465, 587, 2525];
// Mail may only go to public SMTP servers, never to cluster, LAN or link-local addresses.
export const privateRanges = ['10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.168.0.0/16'];

export function productionRuntime(settings) {
  const runtime = settings?.productionRuntime ?? {};
  const cronThreads = runtime.cronThreads ?? 0;
  if (!Number.isInteger(cronThreads) || cronThreads < 0 || cronThreads > 4) throw Error('productionRuntime.cronThreads must be between 0 and 4');
  if (runtime.smtpEgress !== undefined && typeof runtime.smtpEgress !== 'boolean') throw Error('productionRuntime.smtpEgress must be true or false');
  return { cronThreads, smtpEgress: runtime.smtpEgress === true };
}

export const smtpEgressPolicyName = environment => environment + '-smtp-egress';

// Selects the serving Odoo pods only: build Jobs carry hmlab.io/build and keep their own isolation.
export function smtpEgressPolicySpec(environment) {
  return {
    podSelector: { matchLabels: { 'hmlab.io/project': environment },
      matchExpressions: [{ key: 'hmlab.io/build', operator: 'DoesNotExist' }] },
    policyTypes: ['Egress'],
    egress: [{ to: [{ ipBlock: { cidr: '0.0.0.0/0', except: privateRanges } }],
      ports: smtpPorts.map(port => ({ port, protocol: 'TCP' })) }]
  };
}

// Odoo arguments with exactly one --max-cron-threads value, kept at the original position.
export function withCronThreads(args, threads) {
  if (!Number.isInteger(threads) || threads < 0 || threads > 4) throw Error('Cron threads must be between 0 and 4');
  const flag = '--max-cron-threads=' + threads;
  const index = args.findIndex(arg => arg.startsWith('--max-cron-threads='));
  const rest = args.filter(arg => !arg.startsWith('--max-cron-threads='));
  if (index < 0) return [...rest, flag];
  return [...rest.slice(0, index), flag, ...rest.slice(index)];
}
