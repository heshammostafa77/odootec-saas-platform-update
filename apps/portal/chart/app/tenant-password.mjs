// Administrator reset of a managed SaaS tenant's Odoo password (the customer's own login,
// base.user_admin). A new random password replaces `saas-password` in the tenant Secret, so a later
// restore applies the same value, and its Odoo hash is written to res_users in the tenant database.
// The password never leaves the cluster in a response: the customer reads it through the Store's
// access link, which calls /access. Changing the hash also ends the user's existing Odoo sessions.
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { newTenantCredential, tenantSecretName } from './tenant-secrets.mjs';
import { databaseClusterPath, databaseTarget } from './shared-database.mjs';

const account = '/var/run/secrets/kubernetes.io/serviceaccount/';
// Odoo's CryptContext (res_users.py): passlib pbkdf2_sha512, at least 600 000 rounds.
export const odooHashRounds = 600000;
const ab64 = buffer => buffer.toString('base64').replace(/=+$/, '').replaceAll('+', '.');
export const odooHashPattern = /^\$pbkdf2-sha512\$\d{6,7}\$[A-Za-z0-9./]{22}\$[A-Za-z0-9./]{86}$/;

export function odooPasswordHash(password, { salt = randomBytes(16), rounds = odooHashRounds } = {}) {
  const checksum = pbkdf2Sync(Buffer.from(password, 'utf8'), salt, rounds, 64, 'sha512');
  return '$pbkdf2-sha512$' + rounds + '$' + ab64(salt) + '$' + ab64(checksum);
}

// Read-only: the admin login when its stored hash is exactly this one, '' when not, null when unknown.
export function adminHashCheckSql(hash) {
  if (!odooHashPattern.test(hash)) throw Error('Invalid Odoo password hash.');
  return "SELECT coalesce((SELECT login FROM res_users WHERE password='" + hash + "' AND id=(SELECT res_id FROM ir_model_data " +
    "WHERE model='res.users' AND module='base' AND name='user_admin')), '')";
}

export function adminPasswordSql(hash) {
  if (!odooHashPattern.test(hash)) throw Error('Invalid Odoo password hash.');
  return "UPDATE res_users SET password='" + hash + "' WHERE id=(SELECT res_id FROM ir_model_data " +
    "WHERE model='res.users' AND module='base' AND name='user_admin') RETURNING login;\n";
}

// psql in the tenant's PostgreSQL primary (the exec channel tenant-users.mjs uses). The SQL, which
// holds the hash, goes over stdin so it is not part of the exec request or the API server audit log.
// Resolves to psql's trimmed output on success, null on any failure.
function psqlStdin(namespace, pod, sql, database = 'odoo') {
  const WebSocket = createRequire(import.meta.url)('/terminal/ws.cjs').WebSocket;
  const query = new URLSearchParams({ container: 'postgres', stdin: 'true', stdout: 'true', stderr: 'true' });
  for (const arg of ['timeout', '10', 'psql', '-U', 'postgres', '-d', database, '-qAt', '-v', 'ON_ERROR_STOP=1', '-1'])
    query.append('command', arg);
  const path = '/api/v1/namespaces/' + encodeURIComponent(namespace) + '/pods/' + encodeURIComponent(pod) + '/exec?' + query;
  return new Promise(resolve => {
    const socket = new WebSocket('wss://kubernetes.default.svc' + path, 'v5.channel.k8s.io', {
      headers: { Authorization: 'Bearer ' + readFileSync(account + 'token', 'utf8').trim() },
      ca: readFileSync(account + 'ca.crt'), handshakeTimeout: 3000, maxPayload: 4096
    });
    let output = '', succeeded = false;
    const timer = setTimeout(() => socket.terminate(), 12000);
    socket.on('open', () => {
      socket.send(Buffer.concat([Buffer.from([0]), Buffer.from(sql)]));
      socket.send(Buffer.from([255, 0]));
    });
    socket.on('error', () => socket.terminate());
    socket.on('message', frame => {
      if (frame[0] === 1) output += frame.subarray(1).toString();
      if (frame[0] === 3) { try { succeeded = JSON.parse(frame.subarray(1)).status === 'Success'; } catch { socket.terminate(); } }
      if (output.length > 1024) socket.terminate();
    });
    socket.on('close', () => { clearTimeout(timer); resolve(succeeded ? output.trim() : null); });
  });
}
export async function postgresSetAdminPassword(namespace, pod, hash, database) {
  const login = (await psqlStdin(namespace, pod, adminPasswordSql(hash), database))?.split('\n')[0] ?? '';
  return login && !/\s/.test(login) ? login : null;
}
// Read-only (audit run 4: over stdin too, so the hash stays out of the exec request).
export const postgresAdminHashApplied = async (namespace, pod, hash, database) => {
  const out = await psqlStdin(namespace, pod, 'SET TRANSACTION READ ONLY;\n' + adminHashCheckSql(hash) + ';\n', database);
  return out === null ? null : out.split('\n').pop();
};

// pilot: {workloadNamespace, project}; secretNamespace holds `<project>-connect`.
export function tenantPassword({ kubernetes, setPassword = postgresSetAdminPassword, hashApplied = postgresAdminHashApplied, credential = newTenantCredential }) {
  return async (pilot, secretNamespace) => {
    const secretPath = '/api/v1/namespaces/' + secretNamespace + '/secrets/' + tenantSecretName(pilot.project);
    const secret = await kubernetes(secretPath);
    if (secret.status !== 200 || secret.data?.metadata?.labels?.['hmlab.io/project'] !== pilot.project || !secret.data.data?.['saas-password'])
      return { status: 404, body: { error: 'This subscription has no managed Odoo login.' } };
    // A demo on the shared demo database: its own database in the shared cluster (shared-database.mjs).
    const target = databaseTarget(pilot.project, pilot.record?.data);
    const cluster = await kubernetes(databaseClusterPath(pilot.workloadNamespace, target));
    const primary = cluster.status === 200 && cluster.data?.status?.currentPrimary;
    if (!primary || !/^[a-z0-9][a-z0-9.-]{0,252}$/.test(primary)) return { status: 409, body: { error: 'The subscription database is unavailable.' } };
    const password = credential();
    // The Secret first, so a later restore never applies an older password than Odoo has. If Odoo is
    // not updated, the Secret goes back to the previous value (security audit 2026-11-28), so the
    // Store's access link keeps showing the password that works. The rollback is conditional on the
    // Secret being unchanged since this reset wrote it; a concurrent reset wins.
    const stored = await kubernetes(secretPath, { data: { 'saas-password': Buffer.from(password).toString('base64') } }, 'PATCH');
    if (stored.status !== 200) return { status: 502, body: { error: 'The new Odoo password could not be stored.' } };
    const hash = odooPasswordHash(password);
    const login = await setPassword(pilot.workloadNamespace, primary, hash, target.name);
    if (!login) {
      // The update may have committed with its confirmation lost (audit run 3): check before rolling back.
      const applied = await hashApplied(pilot.workloadNamespace, primary, hash, target.name).catch(() => null);
      if (applied) return { status: 200, body: { login: applied } };
      if (applied === null) return { status: 502, body: { error: 'Odoo did not confirm the change and could not be checked. Reset the password again.' } };
      const version = stored.data?.metadata?.resourceVersion;
      const restored = version && await kubernetes(secretPath, { metadata: { resourceVersion: version },
        data: { 'saas-password': secret.data.data['saas-password'] } }, 'PATCH');
      if (restored?.status !== 200) console.error('Tenant password: the previous Secret value was not restored for ' + pilot.project);
      return { status: 502, body: { error: 'Odoo was not updated; the current password still works. Try again.' } };
    }
    return { status: 200, body: { login } };
  };
}
