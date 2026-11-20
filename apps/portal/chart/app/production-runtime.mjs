// Odoo.sh-style Production runtime: scheduled actions run and outgoing mail can leave the cluster.
// Staging and Development keep crons off and no SMTP egress (their data is neutralized anyway).
// Defaults keep the previous behaviour; enable per platform (new projects) with
// provisioning.productionRuntime, and per existing project with scripts/production-runtime.mjs.
import { memoryLimitMiB, readWorkerLimits, workerLimitProblem } from './worker-limits.mjs';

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

// Pure decision: what would change and why it may be refused. facts come from the cluster.
export function runtimePlan(options, facts) {
  const { deployment, policyExists, activeOperations, database } = facts;
  const container = deployment.spec.template.spec.containers.find(c => c.name === 'odoo');
  const refusals = [], warnings = [];
  if (deployment.metadata.labels?.['hmlab.io/project'] !== options.project) refusals.push('Deployment is not owned by this project');
  const environment = container?.env?.find(e => e.name === 'HMLAB_ENVIRONMENT')?.value;
  // Older Production Deployments predate HMLAB_ENVIRONMENT; Staging always has it or its -stg-<hash> name.
  if (environment === 'staging' || (environment && environment !== 'production') || /-stg-[a-f0-9]{12}$/.test(options.project))
    refusals.push('Only Production environments are supported (found ' + (environment || 'a Staging name') + ')');
  const currentArg = container?.args?.find(arg => arg.startsWith('--max-cron-threads='));
  const currentThreads = currentArg ? Number(currentArg.split('=')[1]) : null;
  const threads = options.cronThreads ?? currentThreads;
  const args = container && threads !== null ? withCronThreads(container.args, threads) : container?.args;
  const argsChange = JSON.stringify(args) !== JSON.stringify(container?.args);
  const smtp = options.smtpEgress ?? policyExists;
  const policyChange = smtp !== policyExists;
  // Scheduled-action workers count against the Odoo worker memory limits (Settings → Odoo Workers).
  const workers = Number(args?.find(arg => arg.startsWith('--workers='))?.split('=')[1]) || 0;
  // workerFit false: the Odoo Workers form checks the fit itself with its new workers and limits.
  const memory = options.workerFit !== false && workers && argsChange && workerLimitProblem(readWorkerLimits(args), { workers, cronThreads: threads || 0, podMemoryMiB: memoryLimitMiB(container) });
  if (memory) refusals.push(memory.replace(/\.$/, '') + ' in Odoo Workers');
  if (deployment.metadata.annotations?.['hmlab.io/build-lock']) refusals.push('A build holds the rollout lock');
  if (activeOperations.length) refusals.push('Finish active builds or imports first: ' + activeOperations.join(', '));
  if (threads > 0 && smtp && database.queuedMail > 0 && !options.allowQueuedMail)
    refusals.push(database.queuedMail + ' queued outgoing e-mails would be sent at once; review them or pass --allow-queued-mail');
  if (threads > 0 && !smtp) warnings.push('Scheduled actions will run without SMTP egress: outgoing e-mails will fail and be marked as exceptions');
  if (threads > 0 && database.overdueCrons > 0) warnings.push(database.overdueCrons + ' active scheduled actions are overdue and will run soon after the restart');
  if (smtp && !database.mailServers) warnings.push('No active outgoing mail server is configured in Odoo; configure one (Settings > Technical > Outgoing Mail Servers)');
  return { project: options.project, current: { cronThreads: currentThreads, smtpEgress: policyExists },
    target: { cronThreads: threads, smtpEgress: smtp }, argsChange, policyChange, restartsOdoo: argsChange,
    database, refusals, warnings, args };
}
