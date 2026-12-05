// Connect as (Odoo.sh style): the Odoo users of one environment that a project Admin (or, for a SaaS
// subscription, the platform owner) may open Odoo as. Read-only, from the environment's own PostgreSQL
// primary. Active internal and portal users only; Odoo's own service records are never listed.
// The environment must run the platform module that understands Connect as tickets (version 3).
import { psqlRead } from './tenant-users.mjs';
import { databaseClusterPath, environmentTarget } from './shared-database.mjs';

export const CONNECT_USERS_LIMIT = 500;

// Odoo 12+ has base.user_admin and a separate base.user_root (__system__/OdooBot); in Odoo 10
// base.user_root is the administrator itself.
export function connectUsersQuery(version) {
  const legacy = String(version || '').startsWith('10.');
  const service = legacy ? ['public_user', 'default_user'] : ['user_root', 'public_user', 'default_user', 'template_portal_user'];
  const admin = legacy ? 'user_root' : 'user_admin';
  const xmlid = names => "SELECT res_id FROM ir_model_data WHERE model = 'res.users' AND module = 'base' AND name IN (" +
    names.map(name => "'" + name + "'").join(',') + ')';
  // One line: psqlRead keeps psql's last line.
  return 'SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.admin DESC, r.share, lower(r.name), r.id), \'[]\'::jsonb)::text FROM (' +
    'SELECT u.id, u.login, p.name::text AS name, coalesce(u.share, false) AS share, u.id IN (' + xmlid([admin]) + ') AS admin ' +
    'FROM res_users u JOIN res_partner p ON p.id = u.partner_id ' +
    'WHERE u.active AND u.id NOT IN (' + xmlid(service) + ') ' +
    'ORDER BY u.id IN (' + xmlid([admin]) + ') DESC, coalesce(u.share, false), lower(p.name::text), u.id LIMIT ' + CONNECT_USERS_LIMIT + ') r';
}

export function parseConnectUsers(line) {
  let rows;
  try { rows = JSON.parse(line); } catch { return null; }
  if (!Array.isArray(rows)) return null;
  return rows.flatMap(row => Number.isSafeInteger(row?.id) && row.id > 0 && typeof row.login === 'string' && row.login.length <= 254 ?
    [{ id: row.id, login: row.login, name: typeof row.name === 'string' ? row.name.slice(0, 256) : row.login,
      share: row.share === true, admin: row.admin === true }] : []).slice(0, CONNECT_USERS_LIMIT);
}

// GET https://<host>/hmlab/connect/version answers {"connect":3} once the environment runs the new module.
export function connectAsProbe({ fetcher = fetch, now = () => Date.now() } = {}) {
  const cache = new Map();
  return async host => {
    const hit = cache.get(host);
    if (hit && hit.until > now()) return hit.value;
    let value = false;
    try {
      const response = await fetcher('https://' + host + '/hmlab/connect/version',
        { redirect: 'error', signal: AbortSignal.timeout(5000), headers: { Accept: 'application/json' } });
      value = response.ok && (await response.json())?.connect === 3;
    } catch { value = false; }
    cache.set(host, { value, until: now() + (value ? 300000 : 30000) });
    if (cache.size > 500) cache.delete(cache.keys().next().value);
    return value;
  };
}

// pilot: {workloadNamespace, project, host}. Returns [status, body].
export function connectUsers({ kubernetes, read = psqlRead, probe = connectAsProbe() }) {
  return async (pilot, version) => {
    if (!pilot?.host || !await probe(pilot.host)) return [200, { supported: false, users: [] }];
    const target = environmentTarget(pilot);
    const cluster = await kubernetes(databaseClusterPath(pilot.workloadNamespace, target));
    const primary = cluster.status === 200 && cluster.data?.status?.currentPrimary;
    if (!primary || !/^[a-z0-9][a-z0-9.-]{0,252}$/.test(primary)) return [409, { error: 'The environment database is unavailable.' }];
    const users = parseConnectUsers(await read(pilot.workloadNamespace, primary, connectUsersQuery(version), 262144, target.name) ?? '');
    if (!users) return [502, { error: 'Could not list Odoo users.' }];
    return [200, { supported: true, users, limited: users.length >= CONNECT_USERS_LIMIT }];
  };
}
