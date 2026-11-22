import { randomUUID } from 'node:crypto';
import { smallJson } from './import-sftp.mjs';

const packages = new Map([
  ['construction', 'Odoo Construction'],
  ['property', 'Odoo Property Management'],
  ['fund', 'Odoo Fund Management']
]);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const eligible = "p.name LIKE 'project-%' AND p.data->>'provisioned' = 'true' AND NOT (p.data ?| ARRAY['saasOrderId','saasWorkspaceOrderId']) AND coalesce(p.data->>'deleting', '') = ''";
const table = 'portal_catalog.saas_package_projects';
const repositoryTable = 'portal_catalog.saas_package_repositories';
const records = 'portal_catalog.records';
export const githubRepository = /^[a-z0-9][a-z0-9-]{0,38}\/(?!\.{1,2}$)[a-z0-9_.-]{1,100}$/i;
export const bootstrapModule = 'initial_database';
const validRef = value => typeof value === 'string' && /^[a-z0-9][a-z0-9._/-]{0,119}$/i.test(value);
const validSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);

export function saasPackageCatalog(query) {
  return {
    async repositorySettings() {
      const { rows } = await query(`
        SELECT coalesce(n.package, l.package) AS package, n.source, n.revision, (l.package IS NOT NULL) AS legacy
        FROM ${repositoryTable} n FULL JOIN ${table} l USING (package)
      `);
      return [...packages].map(([id, name]) => {
        const row = rows.find(row => row.package === id);
        return { id, name, source: row?.source ?? null, revision: row?.revision ?? null,
          legacy: Boolean(row?.legacy && !row.revision) };
      });
    },
    async saveRepository(id, source, revision) {
      const { rowCount } = await query(`
        INSERT INTO ${repositoryTable} AS mapping (package, source, revision)
        SELECT $1, $2, $3 WHERE $4::uuid IS NULL OR EXISTS (
          SELECT 1 FROM ${repositoryTable} WHERE package = $1 AND revision = $4
        )
        ON CONFLICT (package) DO UPDATE SET source = excluded.source, revision = excluded.revision
        WHERE mapping.revision = $4
      `, [id, source, randomUUID(), revision]);
      return rowCount === 1;
    },
    async resolveRepository(id) {
      const { rows } = await query(`SELECT source FROM ${repositoryTable} WHERE package = $1`, [id]);
      return rows[0];
    },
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


// Owner-only package administration. The bearer-token package reader
// (/api/saas-packages/source) served only the retired construction pilot (L4).
export function saasPackageRoutes({ catalog, isOwner, origin, resolveSource, listCommits, listRepositories, odooReleases }) {
  return async (req, url, send) => {
    const commits = url.pathname === '/api/admin/saas-packages/commits';
    const repositories = url.pathname === '/api/admin/saas-packages/repositories';
    const admin = commits || repositories || url.pathname === '/api/admin/saas-packages';
    if (!admin) return false;
    if (!isOwner(req)) {
      send(403, { error: 'SaaS package access denied.' });
      return true;
    }
    if (!catalog) {
      send(503, { error: 'The PostgreSQL project catalog is unavailable.' });
      return true;
    }
    const id = url.searchParams.get('package');
    try {
      if (repositories) {
        // Private repositories the App can read on each allowed account (github.packageAccounts).
        if (req.method !== 'GET') send(405,{error:'Method not allowed.'});
        else if (!listRepositories) send(503,{error:'Repository listing is unavailable.'});
        else {
          try { send(200,await listRepositories()); }
          catch { send(503,{error:'Could not list GitHub repositories.'}); }
        }
      } else if (commits) {
        if (req.method !== 'GET') send(405,{error:'Method not allowed.'});
        else {
          const repository=url.searchParams.get('repository'), ref=url.searchParams.get('ref');
          const page=Number(url.searchParams.get('page') ?? 1);
          if (!repository || !githubRepository.test(repository) || !validRef(ref) ||
              !Number.isSafeInteger(page) || page<1 || page>1000) {
            send(422,{error:'Enter a GitHub repository and branch or commit.'});
          } else send(200,await listCommits({repository,ref,page}));
        }
      } else if (req.method === 'GET') {
        send(200, { packages: await catalog.repositorySettings(), releases: odooReleases() });
      } else if (req.method === 'PATCH') {
        if (req.headers.origin !== origin || req.headers['x-hmlab-project'] !== '1') {
          send(403, { error: 'Invalid package settings request.' });
        } else {
          const { source, revision } = await smallJson(req);
          if (!packages.has(id) || (source !== null && (!source || typeof source.repository !== 'string' ||
              !githubRepository.test(source.repository) || !validRef(source.ref) ||
              (source.commitSha !== undefined && !validSha(source.commitSha)) ||
              !odooReleases().some(release => release.id === source.odooRelease))) ||
              (revision !== null && (typeof revision !== 'string' || !uuid.test(revision)))) {
            send(422, { error: 'Enter a GitHub repository, branch or commit, and a supported Odoo version.' });
          } else {
            const pinned = source === null ? null : await resolveSource(source);
            if (!await catalog.saveRepository(id, pinned, revision)) {
              send(409, { error: 'The mapping changed. Reload the settings and try again.' });
            } else {
              send(200, { saved: true });
            }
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

// Demo engine (github.demos.enabled): templates are an editable list stored with their pinned
// source in one table (scripts/demo-templates.psql). Only the internal token API reaches it.
export const demoTemplateId = /^[a-z][a-z0-9-]{1,30}$/;
const demoTable = 'portal_catalog.demo_templates';
export function demoTemplateCatalog(query) {
  return {
    async list() {
      const { rows } = await query(`SELECT package, name, disabled, source, revision FROM ${demoTable} ORDER BY name`);
      return rows.map(row => ({ id: row.package, name: row.name, disabled: row.disabled,
        source: row.source ?? null, revision: row.revision }));
    },
    // Insert when revision is null and the id is new; otherwise update only at the expected revision.
    async save(id, { name, disabled, source }, revision) {
      const { rowCount } = revision === null
        ? await query(`INSERT INTO ${demoTable} (package, name, disabled, source, revision)
            VALUES ($1, $2, $3, $4, $5) ON CONFLICT (package) DO NOTHING`,
            [id, name, disabled, source, randomUUID()])
        : await query(`UPDATE ${demoTable} SET name = $2, disabled = $3, source = $4, revision = $5
            WHERE package = $1 AND revision = $6`, [id, name, disabled, source, randomUUID(), revision]);
      return rowCount === 1;
    },
    async get(id) {
      const { rows } = await query(`SELECT package, name, disabled, source, revision FROM ${demoTable} WHERE package = $1`, [id]);
      return rows[0] ? { id: rows[0].package, name: rows[0].name, disabled: rows[0].disabled,
        source: rows[0].source ?? null, revision: rows[0].revision } : null;
    },
    // Same shape as saasPackageCatalog.resolveRepository: { source } for an enabled template.
    async resolveRepository(id) {
      const template = await this.get(id);
      return template && !template.disabled ? { source: template.source } : null;
    }
  };
}
