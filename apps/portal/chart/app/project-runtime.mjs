// Project Settings → Production Runtime: scheduled actions (cron threads) and outgoing mail (SMTP egress)
// for one Production project. The decision and its safety refusals are runtimePlan, shared with
// scripts/production-runtime.mjs. Staging and Development are never changed here.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runtimePlan, smtpEgressPolicyName, smtpEgressPolicySpec } from './production-runtime.mjs';

const account = '/var/run/secrets/kubernetes.io/serviceaccount/';
// mail_mail exists only with Odoo's mail app. PostgreSQL rejects a plain reference to a missing table even
// inside an unused CASE branch, so the count runs as dynamic SQL (query_to_xml) only when the table exists.
export const factsQuery = "SELECT (SELECT count(*) FROM ir_cron WHERE active AND nextcall < now() at time zone 'utc'), " +
  "(SELECT count(*) FROM ir_mail_server WHERE active), " +
  "(CASE WHEN to_regclass('public.mail_mail') IS NULL THEN 0 ELSE " +
  "(xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM mail_mail WHERE state=''outgoing''', false, true, '')))[1]::text::int END)";

// Read-only psql in the project's PostgreSQL primary, the same exec channel as the volume usage probe.
export function postgresFacts(namespace, pod) {
  const WebSocket = createRequire(import.meta.url)('/terminal/ws.cjs').WebSocket;
  const query = new URLSearchParams({ container: 'postgres', stdout: 'true', stderr: 'true' });
  for (const arg of ['timeout', '10', 'psql', '-U', 'postgres', '-d', 'odoo', '-At', '-v', 'ON_ERROR_STOP=1', '-c', factsQuery]) query.append('command', arg);
  const path = '/api/v1/namespaces/' + encodeURIComponent(namespace) + '/pods/' + encodeURIComponent(pod) + '/exec?' + query;
  return new Promise(resolve => {
    const socket = new WebSocket('wss://kubernetes.default.svc' + path, 'v5.channel.k8s.io', {
      headers: { Authorization: 'Bearer ' + readFileSync(account + 'token', 'utf8').trim() },
      ca: readFileSync(account + 'ca.crt'), handshakeTimeout: 3000, maxPayload: 4096
    });
    let output = '', succeeded = false;
    const timer = setTimeout(() => socket.terminate(), 12000);
    socket.on('error', () => socket.terminate());
    socket.on('message', frame => {
      if (frame[0] === 1) output += frame.subarray(1).toString();
      if (frame[0] === 3) { try { succeeded = JSON.parse(frame.subarray(1)).status === 'Success'; } catch { socket.terminate(); } }
      if (output.length > 1024) socket.terminate();
    });
    socket.on('close', () => {
      clearTimeout(timer);
      const match = /^(\d+)\|(\d+)\|(\d+)\s*$/.exec(output);
      resolve(succeeded && match ? { overdueCrons: Number(match[1]), mailServers: Number(match[2]), queuedMail: Number(match[3]) } : null);
    });
  });
}

export function projectRuntime({ kubernetes, namespace, activeOperations, facts = postgresFacts }) {
  const deployments = '/apis/apps/v1/namespaces/' + namespace + '/deployments/';
  const policies = '/apis/networking.k8s.io/v1/namespaces/' + namespace + '/networkpolicies';
  const clusters = '/apis/postgresql.cnpg.io/v1/namespaces/' + namespace + '/clusters/';

  // Current state from the cluster: the Deployment's --max-cron-threads and the SMTP NetworkPolicy.
  async function inspect(project) {
    const deployment = await kubernetes(deployments + project + '-odoo');
    if (deployment.status !== 200) throw Object.assign(Error('Production workload unavailable.'), { status: 404 });
    const policy = await kubernetes(policies + '/' + smtpEgressPolicyName(project));
    if (![200, 404].includes(policy.status)) throw Error('Could not read the mail network policy.');
    return { deployment: deployment.data, policyExists: policy.status === 200 };
  }

  async function review(project, target) {
    const { deployment, policyExists } = await inspect(project);
    const database = await kubernetes(clusters + project + '-db');
    const primary = database.status === 200 && database.data.status?.currentPrimary;
    const counts = primary ? await facts(namespace, primary) : null;
    if (!counts) throw Error('Could not read scheduled actions and mail from the Production database.');
    const result = runtimePlan({ project, ...target }, {
      deployment, policyExists, activeOperations: await activeOperations(project), database: counts
    });
    return { result, deployment };
  }

  async function apply(project, target) {
    const { result, deployment } = await review(project, target);
    if (result.refusals.length) return { status: 409, body: { ...view(result), error: result.refusals.join('; ') } };
    if (result.policyChange) {
      const name = smtpEgressPolicyName(project);
      const change = result.target.smtpEgress
        ? await kubernetes(policies, { apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy',
          metadata: { name, labels: { 'hmlab.io/project': project } }, spec: smtpEgressPolicySpec(project) })
        : await kubernetes(policies + '/' + name, undefined, 'DELETE');
      if (![200, 201, 202, 404, 409].includes(change.status)) throw Error('Could not change the mail network policy.');
    }
    if (result.argsChange) {
      // Merge patches replace arrays: send every container unchanged except the Odoo arguments.
      const containers = deployment.spec.template.spec.containers.map(c => c.name === 'odoo' ? { ...c, args: result.args } : c);
      const patched = await kubernetes(deployments + project + '-odoo', {
        metadata: { resourceVersion: deployment.metadata.resourceVersion }, spec: { template: { spec: { containers } } }
      }, 'PATCH');
      if (patched.status === 409) return { status: 409, body: { error: 'Production changed while applying. Review again.' } };
      if (patched.status !== 200) throw Error('Could not update Production Odoo.');
    }
    return { status: 200, body: { ...view(result), applied: true,
      message: result.restartsOdoo ? 'Saved. Production Odoo restarts to apply the change (a short outage).' : 'Saved.' } };
  }

  const view = result => ({ current: result.current, target: result.target, restartsOdoo: result.restartsOdoo,
    database: result.database, warnings: result.warnings, refusals: result.refusals });

  return {
    inspect,
    current: async project => {
      const { deployment, policyExists } = await inspect(project);
      const arg = deployment.spec.template.spec.containers.find(c => c.name === 'odoo')?.args?.find(a => a.startsWith('--max-cron-threads='));
      return { cronThreads: arg ? Number(arg.split('=')[1]) : 0, smtpEgress: policyExists };
    },
    review: async (project, target) => ({ status: 200, body: view((await review(project, target)).result) }),
    apply
  };
}
