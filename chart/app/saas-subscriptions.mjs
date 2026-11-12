import { smallJson } from './import-sftp.mjs';

const githubLogin = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const subscriptionId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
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

export function saasSubscriptionRoutes({ viewers, projects, origin, storeUrl, token, fetcher = fetch }) {
  const enabled = Boolean(viewers && storeUrl && token);
  async function canView(session) {
    if (!enabled || !session) return false;
    return viewers.hasViewer(session.id);
  }

  const route = async (req, url, send) => {
    const access = url.pathname === '/api/admin/saas-subscription-viewers';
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
            const target = new URL('/api/internal/saas-subscriptions', storeUrl);
            target.searchParams.set(id === null ? 'page' : 'id', id ?? page);
            if (id === null && search) target.searchParams.set('q', search);
            const response = await fetcher(target, {
              headers: {Authorization: 'Bearer ' + token, Accept: 'application/json'},
              signal: AbortSignal.timeout(8000), redirect: 'error'
            });
            if (response.status === 404 && id !== null) send(404, {error: 'Subscription unavailable.'});
            else {
              if (!response.ok) throw Error('Store reporting unavailable');
              send(200, await response.json());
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
  return {route, enabled, canView};
}
