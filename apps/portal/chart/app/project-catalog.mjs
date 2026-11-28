import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { demoTemplateCatalog, saasPackageCatalog } from './saas-packages.mjs';
import { saasSubscriptionProjects, saasSubscriptionViewers } from './saas-subscriptions.mjs';
import { projectCreatorStore } from './project-creators.mjs';
import { githubAccountStore } from './customer-github.mjs';
import { auditStore } from './project-audit.mjs';
import { sessionRevocationStore } from './session-revocations.mjs';

const registry = 'subscription-activation-codes';
const projectLabel = 'hmlab.io/project-record';
const table = 'portal_catalog.records';
const columns = 'name, uid, revision::text, data';

function resource(row) {
  return {
    metadata: {
      name: row.name,
      uid: row.uid,
      resourceVersion: 'pg:' + row.revision,
      ...(row.name !== registry && { labels: { [projectLabel]: 'true' } })
    },
    data: row.data
  };
}

export function postgresCatalog(query, namespace) {
  const base = '/api/v1/namespaces/' + namespace + '/configmaps';

  return async (path, body, method = body ? 'POST' : 'GET') => {
    const url = new URL(path, 'http://portal.internal');
    if (url.pathname === base && method === 'GET' &&
        url.searchParams.get('labelSelector') === projectLabel + '=true') {
      const { rows } = await query(
        'SELECT ' + columns + ' FROM ' + table + ' WHERE name <> $1 ORDER BY name', [registry]);
      return { status: 200, data: { items: rows.map(resource) } };
    }

    const creating = url.pathname === base && method === 'POST';
    const name = creating ? body?.metadata?.name : url.pathname.slice(base.length + 1);
    const validName = name === registry || /^project-[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/.test(name);
    if (!validName || (!creating && url.pathname !== base + '/' + name) || url.search) {
      throw new Error('Invalid portal catalog operation.');
    }

    if (creating) {
      const data = body.data ?? {};
      if (name !== registry && (body.metadata.labels?.[projectLabel] !== 'true' || name !== 'project-' + data.name)) {
        throw new Error('Invalid portal catalog project.');
      }
      const { rows } = await query(
        'INSERT INTO ' + table + ' (name, uid, data) VALUES ($1, $2, $3) ' +
        'ON CONFLICT DO NOTHING RETURNING ' + columns, [name, randomUUID(), data]);
      return rows.length ? { status: 201, data: resource(rows[0]) } : { status: 409, data: null };
    }

    if (method === 'GET') {
      const { rows } = await query('SELECT ' + columns + ' FROM ' + table + ' WHERE name = $1', [name]);
      return rows.length ? { status: 200, data: resource(rows[0]) } : { status: 404, data: null };
    }

    if (method === 'PATCH') {
      const revision = /^pg:([1-9][0-9]{0,18})$/.exec(body?.metadata?.resourceVersion)?.[1];
      if (!revision) return { status: 409, data: null };
      const { rows } = await query(
        'UPDATE ' + table + ' SET data = jsonb_strip_nulls(data || $3::jsonb), ' +
        'revision = nextval(\'portal_catalog.record_revision\') WHERE name = $1 AND revision = $2 RETURNING ' + columns,
        [name, revision, body.data]).catch(error => {
          if (error.constraint === 'portal_project_hostname') return { rows: [] };
          throw error;
        });
      return rows.length ? { status: 200, data: resource(rows[0]) } : { status: 409, data: null };
    }

    if (method === 'DELETE' && name !== registry && typeof body?.preconditions?.uid === 'string') {
      const { rows } = await query(
        'DELETE FROM ' + table + ' WHERE name = $1 AND uid = $2 RETURNING name', [name, body.preconditions.uid]);
      if (rows.length) return { status: 200, data: null };
      const existing = await query('SELECT 1 FROM ' + table + ' WHERE name = $1', [name]);
      return { status: existing.rows.length ? 409 : 404, data: null };
    }

    throw new Error('Unsupported portal catalog operation.');
  };
}

export function openPostgresCatalog(namespace) {
  const { PORTAL_CATALOG_HOST: host, PORTAL_CATALOG_USER: user, PORTAL_CATALOG_PASSWORD: password } = process.env;
  if (!namespace || !host || !user || !password) throw new Error('PostgreSQL catalog configuration is incomplete.');
  const require = createRequire('/opt/portal-catalog/package.json');
  const { Pool } = require('pg');
  const pool = new Pool({
    host, user, password, database: 'platform', max: 4,
    ssl: { ca: readFileSync('/portal-catalog-ca/ca.crt', 'utf8'), rejectUnauthorized: true },
    connectionTimeoutMillis: 4000, statement_timeout: 5000, application_name: 'hmlab-portal-catalog'
  });
  pool.on('error', () => console.error('An idle PostgreSQL catalog connection failed.'));
  const query = async (sql, values) => {
    try { return await pool.query(sql, values); }
    catch (error) {
      const failure = new Error('PostgreSQL catalog query failed.');
      if (error.constraint === 'portal_project_hostname') failure.constraint = error.constraint;
      throw failure;
    }
  };
  return {
    request: postgresCatalog(query, namespace),
    saasPackages: saasPackageCatalog(query),
    demoTemplates: demoTemplateCatalog(query),
    saasProjects: saasSubscriptionProjects(query),
    saasViewers: saasSubscriptionViewers(query),
    projectCreators: projectCreatorStore(query),
    githubAccounts: githubAccountStore(query),
    auditLog: auditStore(query),
    sessionRevocations: sessionRevocationStore(query),
    ready: async () => (await query(
      'SELECT 1 FROM ' + table + ' WHERE name = $1', [registry])).rows.length === 1
  };
}
