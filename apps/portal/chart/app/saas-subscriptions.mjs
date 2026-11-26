import {projectMonitor} from './project-monitor.mjs';
import { smallJson } from './import-sftp.mjs';
// Pod logs: keep only the newest `max` characters, starting at a whole line (server.mjs reads log tails with it).
export function logTail(text, max = 300000) {
  if (text.length <= max) return text;
  const tail = text.slice(-max);
  return tail.slice(tail.indexOf('\n') + 1);
}
export const logView=t=>t.split('\n').filter(l=>!l.includes('"GET /web/login?db=odoo HTTP/1.1" 200 ')).slice(-501).join('\n').replace(/\bS\/[\w-]+/g,'S/[redacted]');

const githubLogin = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const subscriptionId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const runtimeId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const grantsTable = 'portal_catalog.saas_subscription_viewers';

export function saasSubscriptionViewers(query) {
  return {
    async hasViewer(id) {
      if (!Number.isSafeInteger(id) || id < 1) return false;
      return (await query('SELECT 1 FROM ' + grantsTable + ' WHERE github_id=$1', [id])).rowCount === 1;
    },
    async list() {
      return (await query('SELECT github_id::text AS id, login FROM ' + grantsTable + ' ORDER BY lower(login), github_id')).rows;
    },
    async grant({id, login}) {
      await query('INSERT INTO ' + grantsTable + ' (github_id, login) VALUES ($1,$2) ON CONFLICT (github_id) DO UPDATE SET login=excluded.login', [id, login]);
    },
    async revoke(id) {
      await query('DELETE FROM ' + grantsTable + ' WHERE github_id=$1', [id]);
    }
  };
}

export function saasSubscriptionProjects(query) {
  return async ids => {
    if (!ids.length) return new Map();
    const {rows: automatic} = await query(`
      SELECT coalesce(project.data->>'saasOrderId', project.data->>'saasWorkspaceOrderId') AS subscription_id,
             project.data->>'name' AS name, project.data->>'host' AS host,
             CASE WHEN NOT (project.data ? 'saasOrderId') THEN project.data->>'saasWorkspaceServingHost' END AS serving_host
      FROM portal_catalog.records project
      WHERE project.data->>'provisioned' = 'true' AND coalesce(project.data->>'deleting', '') = ''
        AND (
          (project.data->>'saasOrderId' = ANY($1::text[]) AND project.data->>'saasPhase' = 'ready')
          OR (NOT (project.data ? 'saasOrderId') AND project.data->>'saasWorkspaceOrderId' = ANY($1::text[])
              AND nullif(project.data->>'saasWorkspaceServingHost', '') IS NOT NULL)
        )
        AND NOT EXISTS (
          SELECT 1 FROM portal_catalog.saas_package_projects package WHERE package.project_uid = project.uid
        )
    `, [ids]);
    const links = new Map(automatic.map(row => [row.subscription_id, row]));
    const remaining = ids.filter(id => !links.has(id));
    if (!remaining.length) return links;
    const {rows} = await query(`
      SELECT link.subscription_id, project.data->>'name' AS name, project.data->>'host' AS host
      FROM portal_catalog.saas_subscription_projects link
      JOIN portal_catalog.records project ON project.uid = link.project_uid
      WHERE link.subscription_id = ANY($1::uuid[])
        AND project.data->>'provisioned' = 'true'
        AND coalesce(project.data->>'deleting', '') = ''
        AND NOT EXISTS (
          SELECT 1 FROM portal_catalog.saas_package_projects package
          WHERE package.project_uid = link.project_uid
        )
    `, [remaining]).catch(error => {
      // Existing installations may not have enabled manual pilot bindings.
      if (error.code === '42P01') return {rows:[]};
      throw error;
    });
    for (const row of rows) links.set(row.subscription_id,row);
    return links;
  };
}

function managedProjectName(subscription, links, workspaceOnly = true) {
  const project = links.get(subscription?.id);
  if (subscription?.status !== 'ready' || !project ||
      !/^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/.test(project.name ?? '')) return null;
  try {
    const url = new URL(subscription.instance_url);
    return url.protocol === 'https:' && !url.username && !url.password &&
      url.hostname === (workspaceOnly ? project.serving_host || project.host : project.host) ? project.name : null;
  } catch { return null; }
}

export function saasSubscriptionRoutes({ viewers, projects, managedProjects, origin, storeUrl, token, runtimeNamespace, kubernetes, prometheusUrl, fetcher = fetch }) {
  const enabled = Boolean(viewers && storeUrl && token);
  async function canView(session) {
    if (!enabled || !session) return false;
    return viewers.hasViewer(session.id);
  }

  async function readReport(params) {
    const target = new URL('/api/internal/saas-subscriptions', storeUrl);
    target.search = params;
    const response = await fetcher(target, {
      headers: {Authorization: 'Bearer ' + token, Accept: 'application/json'},
      signal: AbortSignal.timeout(8000), redirect: 'error'
    });
    if (response.status === 404 && params.has('id')) return null;
    if (!response.ok) throw Error('Store reporting unavailable');
    return response.json();
  }

  async function resolveRuntime(id, branch) {
    if (!enabled || !runtimeNamespace || branch !== 'PRD' || !runtimeId.test(id ?? '')) return null;
    const report = await readReport(new URLSearchParams({id}));
    if (report?.subscription?.id !== id || report.subscription.status !== 'ready') return null;
    if (managedProjects && managedProjectName(report.subscription, await managedProjects([id]), false)) return null;
    const name = 'kit-' + id;
    const selector = {'saas.odootec.com/order': id};
    const deployment = await kubernetes('/apis/apps/v1/namespaces/' + runtimeNamespace + '/deployments/' + name);
    if (deployment.status === 404) return null;
    if (deployment.status !== 200) throw Error('Tenant workload unavailable');
    const data = deployment.data;
    if (data.metadata.name !== name || data.metadata.namespace !== runtimeNamespace ||
        data.metadata.deletionTimestamp || data.metadata.labels?.['saas.odootec.com/order'] !== id ||
        data.spec.selector.matchLabels?.['saas.odootec.com/order'] !== id ||
        data.spec.template.metadata.labels?.['saas.odootec.com/role'] !== 'odoo') return null;
    return {project: name, workloadNamespace: runtimeNamespace, workloadDeployment: name, selector,
      deployment: data, record: {data: {provisioned: true, odooVersion: '20.0'}}};
  }

  async function runtime(req, url, send, path) {
    if (!projects.isOwner(req)) return send(403, {error: 'Only the platform administrator can access tenant runtime tools.'});
    if (req.method !== 'GET') return send(405, {error: 'Method not allowed.'});
    const tenant = await resolveRuntime(url.searchParams.get('project'), url.searchParams.get('branch'));
    if (!tenant) return send(404, {error: 'No deployed Odoo instance for this subscription.'});
    if (path === '/api/saas-subscription-monitor') {
      const hours = Number(url.searchParams.get('hours') || 6);
      if (![1, 6, 24, 48, 168].includes(hours)) return send(400, {error: 'Choose a supported time range.'});
      if (!prometheusUrl) return send(503, {error: 'Monitoring is unavailable.'});
      return send(200, await projectMonitor({prometheusUrl, environment:tenant.project, hours, namespace:runtimeNamespace}));
    }
    const pods = '/api/v1/namespaces/' + runtimeNamespace + '/pods';
    const labelSelector = Object.entries({...tenant.selector, 'saas.odootec.com/role':'odoo'}).map(([k,v]) => k + '=' + v).join(',');
    const listing = await kubernetes(pods + '?' + new URLSearchParams({labelSelector}));
    if (listing.status !== 200) throw Error('Tenant pods unavailable');
    const pod = listing.data.items.filter(item => !item.metadata.deletionTimestamp &&
      item.metadata.labels?.['saas.odootec.com/order'] === url.searchParams.get('project') &&
      item.metadata.labels?.['saas.odootec.com/role'] === 'odoo' && item.spec.containers.some(c => c.name === 'odoo'))
      .sort((a,b) => b.metadata.creationTimestamp.localeCompare(a.metadata.creationTimestamp))[0];
    if (!pod) return send(200, {logs: '', pod: null});
    const logs = await kubernetes(pods + '/' + encodeURIComponent(pod.metadata.name) + '/log?' +
      new URLSearchParams({container:'odoo', tailLines:'3000', limitBytes:'2000000'}), undefined, 'GET', {plainText:true});
    if (logs.status !== 200) return send(409, {error: 'Odoo logs are temporarily unavailable.'});
    send(200, {pod:pod.metadata.name, logs:logView(logs.data)});
  }

  const route = async (req, url, send) => {
    const access = url.pathname === '/api/admin/saas-subscription-viewers';
    if (['/api/saas-subscription-logs','/api/saas-subscription-monitor'].includes(url.pathname)) {
      try { await runtime(req, url, send, url.pathname); }
      catch { send(503, {error: 'SaaS runtime information is temporarily unavailable.'}); }
      return true;
    }
    if (!access && url.pathname !== '/api/saas-subscriptions') return false;
    const owner = projects.isOwner(req);
    try {
      if (!owner && (access || !await canView(projects.identity(req)))) {
        send(403, {error: 'SaaS subscription access denied.'});
      } else if (!enabled) {
        send(503, {error: 'SaaS subscription reporting is unavailable.'});
      } else if (!access) {
        if (req.method !== 'GET') send(405, {error: 'Method not allowed.'});
        else {
          const page = url.searchParams.get('page') ?? '1';
          const id = url.searchParams.get('id');
          const search = url.searchParams.get('q')?.trim() ?? '';
          if (id !== null && !subscriptionId.test(id)) send(422, {error: 'Invalid subscription.'});
          else if (!/^[1-9][0-9]{0,5}$/.test(page)) send(422, {error: 'Invalid page.'});
          else if (search.length > 120) send(422, {error: 'Search is too long.'});
          else {
            const params = new URLSearchParams(id === null ? {page} : {id});
            if (id === null && search) params.set('q', search);
            const report = await readReport(params);
            if (!report) send(404, {error: 'Subscription unavailable.'});
            else {
              if (owner && managedProjects) {
                const items = id === null ? report.subscriptions : [report.subscription];
                const ids = items.filter(item => item?.status === 'ready' && runtimeId.test(item.id)).map(item => item.id);
                const links = await managedProjects(ids);
                for (const item of items) {
                  const name = managedProjectName(item, links);
                  if (name) {
                    item.managed_project = name;
                    const project = links.get(item.id);
                    if (project.serving_host && project.serving_host !== project.host) item.managed_workspace_only = true;
                  }
                }
              }
              send(200, report);
            }
          }
        }
      } else if (req.method === 'GET') {
        send(200, {viewers: await viewers.list()});
      } else if (!['POST','DELETE'].includes(req.method)) {
        send(405, {error: 'Method not allowed.'});
      } else if (req.headers.origin !== origin || req.headers['x-hmlab-project'] !== '1') {
        send(403, {error: 'Invalid access settings request.'});
      } else {
        const input = await smallJson(req);
        if (req.method === 'POST') {
          const login = typeof input?.login === 'string' ? input.login.trim() : '';
          if (!githubLogin.test(login)) send(422, {error: 'Enter a GitHub username.'});
          else {
            const profile = await projects.lookupGithubUser(login);
            if (!profile) send(404, {error: 'GitHub user not found.'});
            else if (projects.isOwnerIdentity(profile)) send(409, {error: 'The platform administrator already has access.'});
            else {
              await viewers.grant(profile);
              send(200, {viewers: await viewers.list()});
            }
          }
        } else {
          const id = typeof input?.id === 'string' && /^[1-9][0-9]{0,15}$/.test(input.id) ? Number(input.id) : NaN;
          if (!Number.isSafeInteger(id)) send(422, {error: 'Choose a GitHub user.'});
          else {
            await viewers.revoke(id);
            send(200, {viewers: await viewers.list()});
          }
        }
      }
    } catch (error) {
      const invalidRequest = [400, 413, 415].includes(error.status);
      send(invalidRequest ? error.status : 503, {error: invalidRequest ? 'Send a valid viewer access request.' : 'SaaS subscriptions are temporarily unavailable.'});
    }
    return true;
  };
  return {route, enabled, canView, resolveRuntime};
}
