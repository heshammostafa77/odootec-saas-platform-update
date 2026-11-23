// Project creators: GitHub users the platform owner allows to create their own projects.
// A creator may only create new repositories, needs a single-use subscription code for each
// project, becomes Admin of the projects they create and of nothing else, and is limited to
// `maxProjects` projects at a time. Grants bind the immutable GitHub user ID (like collaborators).
// Table: scripts/project-creators.psql. Until it exists nobody is a creator (fail closed).
import { smallJson } from './import-sftp.mjs';

const table = 'portal_catalog.project_creators';
const githubLogin = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
export const creatorLimit = { min: 1, max: 20, standard: 3 };
export const validCreatorLimit = value => Number.isInteger(value) && value >= creatorLimit.min && value <= creatorLimit.max;
// Self-service sign-up (github.selfService): any GitHub account may sign in and become a creator
// with the default allowance. Without a subscription code a project is a free trial (one week at
// most, Community editions by default); with a code it gets that code's full terms. Off unless enabled.
export const trialDayLimit = 7;
// When an expired free trial is due for removal (ISO), or null for anything that is not an expired trial.
export function trialRemovalDate(data, settings, now = Date.now()) {
  const ended = Date.parse(data?.expiresAt);
  if (!settings || data?.trial !== 'true' || !Number.isFinite(ended) || ended > now) return null;
  return new Date(ended + settings.trialRetentionDays * 86400000).toISOString();
}
export function selfServiceSettings(input) {
  if (input?.enabled !== true) return null;
  const whole = (value, fallback, min, max) => Number.isInteger(value) && value >= min && value <= max ? value : fallback;
  return {
    maxProjects: whole(input.maxProjects, creatorLimit.standard, creatorLimit.min, creatorLimit.max),
    trialProjects: whole(input.trialProjects, 1, 0, 5),
    trialDays: whole(input.trialDays, trialDayLimit, 1, trialDayLimit),
    trialStaging: whole(input.trialStaging, 1, 0, 5),
    trialDevelopment: whole(input.trialDevelopment, 1, 0, 10),
    maxTrials: whole(input.maxTrials, 10, 0, 500),
    // An expired trial without a code is due for removal this many days after it ended. 'list' only
    // shows it (the owner deletes it); 'delete' lets the portal remove it (never the GitHub repository).
    trialRetentionDays: whole(input.trialRetentionDays, 14, 1, 90),
    trialCleanup: input.trialCleanup === 'delete' ? 'delete' : 'list',
    trialEditions: Array.isArray(input.trialEditions) && input.trialEditions.every(e => typeof e === 'string')
      ? input.trialEditions : ['Community']
  };
}
const missingTable = error => error?.code === '42P01';
const columns = 'github_id::text AS id, login, max_projects AS "maxProjects", granted_by AS "grantedBy", granted_at AS "grantedAt"';

export function projectCreatorStore(query) {
  return {
    async get(id) {
      if (!Number.isSafeInteger(id) || id < 1) return null;
      try { return (await query('SELECT ' + columns + ' FROM ' + table + ' WHERE github_id=$1', [id])).rows[0] || null; }
      catch (error) { if (missingTable(error)) return null; throw error; }
    },
    async list() {
      try { return (await query('SELECT ' + columns + ' FROM ' + table + ' ORDER BY lower(login), github_id')).rows; }
      catch (error) { if (missingTable(error)) return []; throw error; }
    },
    async grant({ id, login }, maxProjects, grantedBy) {
      await query('INSERT INTO ' + table + ' (github_id, login, max_projects, granted_by) VALUES ($1,$2,$3,$4) ' +
        'ON CONFLICT (github_id) DO UPDATE SET login=excluded.login, max_projects=excluded.max_projects', [id, login, maxProjects, grantedBy]);
    },
    async setLimit(id, maxProjects) {
      return (await query('UPDATE ' + table + ' SET max_projects=$2 WHERE github_id=$1', [id, maxProjects])).rowCount === 1;
    },
    async revoke(id) {
      await query('DELETE FROM ' + table + ' WHERE github_id=$1', [id]);
    }
  };
}

// Owner-only administration at /api/admin/project-creators.
// projects: the GitHub routes handler (isOwner, identity, isOwnerIdentity, lookupGithubUser, creatorUsage).
export function projectCreatorRoutes({ store, projects, origin }) {
  const view = async () => {
    const creators = await store.list();
    return { creators: await Promise.all(creators.map(async creator =>
      ({ ...creator, used: await projects.creatorUsage(Number(creator.id)) }))), limits: creatorLimit };
  };
  const route = async (req, url, send) => {
    if (url.pathname === '/api/admin/notifications') {
      // Owner bell: who created which project, and whether they can reach its repository yet.
      if (!projects.isOwner(req)) send(403, { error: 'Only the platform owner can read notifications.' });
      else if (req.method !== 'GET') send(405, { error: 'Method not allowed.' });
      else {
        try { send(200, { notifications: await projects.creatorNotifications() }); }
        catch (error) { console.error('Notifications:', error.message); send(503, { error: 'Notifications are temporarily unavailable.' }); }
      }
      return true;
    }
    if (url.pathname === '/api/admin/trials') {
      // Settings → Trials: list the GitHub accounts that used a free trial; DELETE {id, projects} gives one back.
      res: try {
        if (!projects.isOwner(req)) { send(403, { error: 'Only the platform owner can manage trials.' }); break res; }
        if (req.method === 'GET') {
          const accounts = await projects.trialAccounts();
          if (!accounts) send(503, { error: 'Trials are unavailable.' }); else send(200, { accounts });
          break res;
        }
        if (req.method !== 'DELETE') { send(405, { error: 'Method not allowed.' }); break res; }
        if (req.headers.origin !== origin || req.headers['x-hmlab-project'] !== '1') { send(403, { error: 'Invalid trial request.' }); break res; }
        const input = await smallJson(req);
        const id = typeof input?.id === 'string' && /^[1-9][0-9]{0,15}$/.test(input.id) ? input.id : '';
        const expected = Array.isArray(input?.projects) && input.projects.every(name => typeof name === 'string') ? input.projects : null;
        if (!id || !expected) { send(422, { error: 'Choose a trial to reset.' }); break res; }
        const [status, body] = await projects.resetTrial(id, expected);
        if (status === 200) console.log('Trial reset:', 'github id', id, body.login || '', 'by', projects.identity(req)?.login || 'owner');
        send(status, status === 200 ? { accounts: await projects.trialAccounts() } : body);
      } catch (error) {
        const invalid = [400, 413, 415].includes(error.status);
        if (!invalid) console.error('Trials:', error.message);
        send(invalid ? error.status : 503, { error: invalid ? 'Send a valid trial request.' : 'Trials are temporarily unavailable.' });
      }
      return true;
    }
    if (url.pathname !== '/api/admin/project-creators') return false;
    res: try {
      if (!projects.isOwner(req)) { send(403, { error: 'Only the platform owner can manage project creators.' }); break res; }
      if (!store) { send(503, { error: 'Project creators are unavailable.' }); break res; }
      if (req.method === 'GET') { send(200, await view()); break res; }
      if (!['POST', 'PATCH', 'DELETE'].includes(req.method)) { send(405, { error: 'Method not allowed.' }); break res; }
      if (req.headers.origin !== origin || req.headers['x-hmlab-project'] !== '1') { send(403, { error: 'Invalid project creator request.' }); break res; }
      const input = await smallJson(req);
      const id = typeof input?.id === 'string' && /^[1-9][0-9]{0,15}$/.test(input.id) ? Number(input.id) : NaN;
      if (req.method === 'POST') {
        const login = typeof input?.login === 'string' ? input.login.trim() : '';
        const limit = input?.maxProjects ?? creatorLimit.standard;
        if (!githubLogin.test(login)) send(422, { error: 'Enter a GitHub username.' });
        else if (!validCreatorLimit(limit)) send(422, { error: 'Choose a limit from ' + creatorLimit.min + ' to ' + creatorLimit.max + ' projects.' });
        else {
          const profile = await projects.lookupGithubUser(login);
          if (!profile) send(404, { error: 'GitHub user not found.' });
          else if (projects.isOwnerIdentity(profile)) send(409, { error: 'The platform owner can already create projects.' });
          else { await store.grant(profile, limit, projects.identity(req)?.login || 'owner'); send(200, await view()); }
        }
      } else if (!Number.isSafeInteger(id)) send(422, { error: 'Choose a project creator.' });
      else if (req.method === 'PATCH') {
        if (!validCreatorLimit(input?.maxProjects)) send(422, { error: 'Choose a limit from ' + creatorLimit.min + ' to ' + creatorLimit.max + ' projects.' });
        else if (!await store.setLimit(id, input.maxProjects)) send(404, { error: 'Project creator not found.' });
        else send(200, await view());
      } else { await store.revoke(id); send(200, await view()); }
    } catch (error) {
      const invalid = [400, 413, 415].includes(error.status);
      if (!invalid) console.error('Project creators:', error.message);
      send(invalid ? error.status : 503, { error: invalid ? 'Send a valid project creator request.' :
        missingTable(error) ? 'Project creators are not set up yet. Apply scripts/project-creators.psql.' : 'Project creators are temporarily unavailable.' });
    }
    return true;
  };
  return { route };
}
