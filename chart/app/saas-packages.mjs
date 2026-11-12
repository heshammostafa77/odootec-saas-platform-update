import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { smallJson } from './import-sftp.mjs';

const packages = new Map([
  ['construction', 'Odoo Construction'],
  ['property', 'Odoo Property Management'],
  ['fund', 'Odoo Fund Management']
]);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const eligible = "p.name LIKE 'project-%' AND p.data->>'provisioned' = 'true' AND NOT (p.data ?| ARRAY['saasOrderId','saasWorkspaceOrderId']) AND coalesce(p.data->>'deleting', '') = ''";
const table = 'portal_catalog.saas_package_projects';
const records = 'portal_catalog.records';

export function saasPackageCatalog(query) {
  return {
    async list() {
      const { rows } = await query(`
        SELECT p.uid AS "projectUid", p.data->>'name' AS name,
               p.data->>'host' AS host, p.data->>'branch' AS branch,
               p.data->>'odooVersion' AS version, p.data->>'odooEdition' AS edition,
               m.package, m.revision, (${eligible}) AS eligible
        FROM ${records} p LEFT JOIN ${table} m ON m.project_uid = p.uid
        WHERE (${eligible}) OR m.package IS NOT NULL ORDER BY p.data->>'name'
      `);
      const projects = new Map();
      const mappings = new Map();
      for (const { package: packageId, revision, eligible: available, ...project } of rows) {
        if (available) projects.set(project.projectUid, project);
        if (packageId) mappings.set(packageId, { projectUid: available ? project.projectUid : null, revision });
      }
      return {
        projects: [...projects.values()],
        packages: [...packages].map(([id, name]) => ({
          id, name, projectUid: null, revision: null, ...mappings.get(id)
        }))
      };
    },
    async save(id, projectUid, revision) {
      if (projectUid === null) {
        const { rowCount } = await query(
          `DELETE FROM ${table} WHERE package = $1 AND revision = $2`, [id, revision]);
        return rowCount === 1;
      }
      const { rowCount } = await query(`
        WITH selected AS (
          SELECT uid FROM ${records} p WHERE p.uid = $2 AND ${eligible} FOR SHARE
        )
        INSERT INTO ${table} AS mapping (package, project_uid, revision)
        SELECT $1, uid, $3 FROM selected
        WHERE $4::uuid IS NULL OR EXISTS (
          SELECT 1 FROM ${table} WHERE package = $1 AND revision = $4
        )
        ON CONFLICT (package) DO UPDATE SET project_uid = excluded.project_uid, revision = excluded.revision
        WHERE mapping.revision = $4
      `, [id, projectUid, randomUUID(), revision]);
      return rowCount === 1;
    },
    async resolve(id) {
      const { rows: [project] } = await query(`
        SELECT p.uid FROM ${table} m JOIN ${records} p ON p.uid = m.project_uid
        WHERE m.package = $1 AND ${eligible}
      `, [id]);
      return project ? 'project:' + project.uid : null;
    }
  };
}

const hash = value => createHash('sha256').update(value).digest();

export function saasPackageRoutes({ catalog, isOwner, origin, token }) {
  return async (req, url, send) => {
    const admin = url.pathname === '/api/admin/saas-packages';
    if (!admin && url.pathname !== '/api/saas-packages/source') return false;
    if (admin ? !isOwner(req) : !token ||
        !timingSafeEqual(hash(req.headers.authorization ?? ''), hash('Bearer ' + token))) {
      send(403, { error: 'SaaS package access denied.' });
      return true;
    }
    if (!catalog) {
      send(503, { error: 'The PostgreSQL project catalog is unavailable.' });
      return true;
    }
    const id = url.searchParams.get('package');
    try {
      if (!admin && req.method === 'GET') {
        const template = packages.has(id) ? await catalog.resolve(id) : null;
        send(template ? 200 : 404, template ? { template } : { error: 'No source project is linked to this package.' });
      } else if (admin && req.method === 'GET') {
        send(200, await catalog.list());
      } else if (admin && req.method === 'PATCH') {
        if (req.headers.origin !== origin || req.headers['x-hmlab-project'] !== '1') {
          send(403, { error: 'Invalid package settings request.' });
        } else {
          const { projectUid, revision } = await smallJson(req);
          if (!packages.has(id) || (projectUid !== null && (typeof projectUid !== 'string' || !uuid.test(projectUid))) ||
              (revision !== null && (typeof revision !== 'string' || !uuid.test(revision))) ||
              (projectUid === null && revision === null)) {
            send(422, { error: 'Choose a package and an available project.' });
          } else if (!await catalog.save(id, projectUid, revision)) {
            send(409, { error: 'The mapping changed or the selected project is unavailable. Reload the settings and try again.' });
          } else {
            send(200, { saved: true });
          }
        }
      } else {
        send(405, { error: 'Method not allowed.' });
      }
    } catch (error) {
      send(error.status || 503, { error: error.status ? error.message : 'SaaS package settings are temporarily unavailable.' });
    }
    return true;
  };
}
