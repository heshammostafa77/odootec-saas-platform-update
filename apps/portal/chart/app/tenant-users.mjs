// Licence enforcement: count the billable Odoo users of one managed SaaS tenant.
// Billable = active internal users (res_users.active AND NOT share). Excluded: portal and public
// users (share=true), and Odoo's own service records by XML id: base.user_root (__system__ /
// OdooBot), base.public_user, base.default_user and base.template_portal_user. Managed tenants have
// no separate platform login (the portal connects as base.user_admin, which is the customer's own
// login), so the customer's administrator counts as one user. Read-only; returns only a number.
import { databaseClusterPath, environmentTarget } from './shared-database.mjs';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const account = '/var/run/secrets/kubernetes.io/serviceaccount/';
export const serviceUsers = ['user_root', 'public_user', 'default_user', 'template_portal_user'];
export const activeUsersQuery = 'SELECT count(*) FROM res_users u WHERE u.active AND NOT coalesce(u.share, false) ' +
  "AND u.login <> '__system__' AND u.id <> 1 AND u.id NOT IN (SELECT res_id FROM ir_model_data " +
  "WHERE model = 'res.users' AND module = 'base' AND name IN (" + serviceUsers.map(name => "'" + name + "'").join(',') + '))';

export function parseActiveUsers(output) {
  const match = /^(\d{1,6})\s*$/.exec(output);
  return match ? Number(match[1]) : null;
}

// Same exec channel as the Production Runtime facts (project-runtime.mjs): psql in the tenant's
// PostgreSQL primary, read-only transaction, no credentials leave the pod. Resolves the last output
// line, or null when psql failed or printed more than maxBytes.
// database: the environment's database (odoo, or its own name on a shared server, shared-database.mjs).
export function psqlRead(namespace, pod, sql, maxBytes = 1024, database = 'odoo') {
  const WebSocket = createRequire(import.meta.url)('/terminal/ws.cjs').WebSocket;
  const query = new URLSearchParams({ container: 'postgres', stdout: 'true', stderr: 'true' });
  for (const arg of ['timeout', '10', 'psql', '-U', 'postgres', '-d', database, '-At', '-v', 'ON_ERROR_STOP=1',
    '-c', 'SET default_transaction_read_only = on', '-c', sql]) query.append('command', arg);
  const path = '/api/v1/namespaces/' + encodeURIComponent(namespace) + '/pods/' + encodeURIComponent(pod) + '/exec?' + query;
  return new Promise(resolve => {
    const socket = new WebSocket('wss://kubernetes.default.svc' + path, 'v5.channel.k8s.io', {
      headers: { Authorization: 'Bearer ' + readFileSync(account + 'token', 'utf8').trim() },
      ca: readFileSync(account + 'ca.crt'), handshakeTimeout: 3000, maxPayload: maxBytes + 4096
    });
    let output = '', succeeded = false, tooLarge = false;
    const timer = setTimeout(() => socket.terminate(), 12000);
    socket.on('error', () => socket.terminate());
    socket.on('message', frame => {
      if (frame[0] === 1) output += frame.subarray(1).toString();
      if (frame[0] === 3) { try { succeeded = JSON.parse(frame.subarray(1)).status === 'Success'; } catch { socket.terminate(); } }
      if (output.length > maxBytes) { tooLarge = true; socket.terminate(); }
    });
    socket.on('close', () => {
      clearTimeout(timer);
      // psql prints "SET" for the first command; the result is the last line.
      resolve(succeeded && !tooLarge ? output.trim().split('\n').pop() ?? '' : null);
    });
  });
}

export async function postgresActiveUsers(namespace, pod, database = 'odoo') {
  const last = await psqlRead(namespace, pod, activeUsersQuery, 1024, database);
  return last === null ? null : parseActiveUsers(last);
}

// pilot: {workloadNamespace, project}. Reads the CNPG cluster's current primary, then counts.
export function tenantUsers({ kubernetes, count = postgresActiveUsers, now = () => new Date() }) {
  return async pilot => {
    const target = environmentTarget(pilot);
    const cluster = await kubernetes(databaseClusterPath(pilot.workloadNamespace, target));
    const primary = cluster.status === 200 && cluster.data?.status?.currentPrimary;
    if (!primary || !/^[a-z0-9][a-z0-9.-]{0,252}$/.test(primary)) return { status: 409, body: { error: 'The subscription database is unavailable.' } };
    const activeUsers = await count(pilot.workloadNamespace, primary, target.name);
    if (!Number.isSafeInteger(activeUsers)) return { status: 502, body: { error: 'Could not count Odoo users.' } };
    return { status: 200, body: { activeUsers, checkedAt: now().toISOString() } };
  };
}
