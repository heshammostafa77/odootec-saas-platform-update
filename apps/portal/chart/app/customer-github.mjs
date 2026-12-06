// Customer-owned repositories (github.customerRepositories), the Odoo.sh model: a project creator
// authorizes OdooTec once with the `repo` and `admin:repo_hook` scopes; the portal then creates or
// links a repository on the creator's own GitHub account (or one of their organizations), adds a
// push webhook with a per-repository secret, and uses the creator's token for that project only.
// Tokens are sealed with AES-256-GCM (key derived from the project key, bound to the GitHub ID),
// never sent to the browser and never logged. Table: scripts/github-accounts.psql (fail closed).
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';

export const customerScopes = ['repo', 'admin:repo_hook', 'read:org'];
const table = 'portal_catalog.github_accounts';

export const customerRepositorySettings = input => input?.enabled === true ? {} : null;

// Scopes GitHub granted (the token response's comma-separated `scope`); repo and admin:repo_hook are required.
export function grantedScopes(value) {
  const scopes = new Set(String(value || '').split(',').map(item => item.trim()).filter(Boolean));
  return ['repo', 'admin:repo_hook'].every(scope => scopes.has(scope)) ? [...scopes].sort() : null;
}

function sealingKey(projectKey) {
  if (typeof projectKey !== 'string' || projectKey.length < 8) throw new Error('Customer repositories need the project key.');
  return Buffer.from(hkdfSync('sha256', projectKey, 'hmlab-github-user-token', 'v1', 32));
}
export function sealToken(projectKey, githubId, token) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', sealingKey(projectKey), iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from('github:' + githubId));
  const body = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return 'v1.' + [iv, cipher.getAuthTag(), body].map(part => part.toString('base64url')).join('.');
}
export function unsealToken(projectKey, githubId, sealed) {
  const [version, iv, tag, body] = String(sealed || '').split('.');
  if (version !== 'v1' || !iv || !tag || !body) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', sealingKey(projectKey), Buffer.from(iv, 'base64url'), { authTagLength: 16 });
    decipher.setAAD(Buffer.from('github:' + githubId));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
  } catch { return null; }
}

// Each repository's webhook gets its own secret, so one leaked secret never verifies another repository.
export const repositoryHookSecret = (projectKey, repositoryId) =>
  createHmac('sha256', projectKey).update('repo-webhook:' + repositoryId).digest('hex');

export function githubAccountStore(query) {
  return {
    async get(id) {
      if (!Number.isSafeInteger(id) || id < 1) return null;
      return (await query('SELECT github_id::text AS id, login, sealed_token AS "sealedToken", scopes, connected_at AS "connectedAt" FROM ' +
        table + ' WHERE github_id=$1', [id])).rows[0] || null;
    },
    async save({ id, login }, sealedToken, scopes) {
      await query('INSERT INTO ' + table + ' (github_id, login, sealed_token, scopes) VALUES ($1,$2,$3,$4) ON CONFLICT (github_id) DO UPDATE SET ' +
        'login=excluded.login, sealed_token=excluded.sealed_token, scopes=excluded.scopes, connected_at=now()', [id, login, sealedToken, scopes.join(',')]);
    },
    async remove(id) { await query('DELETE FROM ' + table + ' WHERE github_id=$1', [id]); },
    // Only while the row still holds this sealed token: a reconnect in the meantime is kept.
    async removeIfToken(id, sealedToken) {
      return (await query('DELETE FROM ' + table + ' WHERE github_id=$1 AND sealed_token=$2', [id, sealedToken])).rowCount > 0;
    }
  };
}

// A repository a creator may deploy: theirs to administer (needed for the webhook), active, with a
// default branch and a name that works as a project address.
export function customerRepositoryProblem(repo, slug) {
  // An empty repository (size 0) may have no default branch yet; the portal initializes it.
  if (!repo || repo.archived || repo.disabled || !repo.default_branch && repo.size !== 0) return 'Choose an active repository with a default branch.';
  if (repo.permissions?.admin !== true) return 'You need admin rights on this repository.';
  if (repo.fork) return 'Forks are not supported. Create a repository of your own.';
  // The repository keeps its GitHub name (underscores, capitals, any length); the project name is derived.
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(String(repo.name))) return 'This repository name cannot be used.';
  return '';
}

// A project name (also its address and Kubernetes name) from a repository name: lowercase letters,
// numbers and hyphens, at most 30 characters, starting and ending with a letter or number.
export function projectNameFromRepository(repoName) {
  const name = String(repoName).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 30).replace(/-+$/, '');
  return name || 'project';
}

// The derived name, or the same with -2, -3, ... when `isTaken(name)` says it is used already.
export function uniqueProjectName(repoName, isTaken) {
  const base = projectNameFromRepository(repoName);
  for (let n = 1; n < 1000; n++) {
    const suffix = n === 1 ? '' : '-' + n;
    const name = base.slice(0, 30 - suffix.length).replace(/-+$/, '') + suffix;
    if (!isTaken(name)) return name;
  }
  return base;
}

// Push webhook on the customer's repository (branch deletions arrive as pushes), created or repaired in place.
export async function ensureRepositoryHook({ apiRequest, token, fullName, url, secret }) {
  const path = '/repos/' + fullName + '/hooks';
  const settings = { active: true, events: ['push'], config: { url, content_type: 'json', insecure_ssl: '0', secret } };
  for (let page = 1; page <= 5; page++) {
    const hooks = await apiRequest(path + '?per_page=100&page=' + page, token);
    const existing = hooks.find(hook => hook.config?.url === url);
    if (existing) return (await apiRequest(path + '/' + existing.id, token, 'PATCH', settings)).id;
    if (hooks.length < 100) break;
  }
  return (await apiRequest(path, token, 'POST', { name: 'web', ...settings })).id;
}

// The repository as GitHub knows it now, by its permanent ID: renames and transfers change the name,
// never the ID. Null when the token can no longer see it.
export async function repositoryById({ apiRequest, token, repositoryId }) {
  if (!/^[1-9][0-9]{0,19}$/.test(String(repositoryId))) return null;
  try { return await apiRequest('/repositories/' + repositoryId, token); }
  catch (error) { if ([401, 403, 404].includes(error.status)) return null; throw error; }
}

// Removes the portal's webhook (matched by URL) from a customer repository; other hooks are untouched.
export async function removeRepositoryHook({ apiRequest, token, repositoryId, url }) {
  const repo = await repositoryById({ apiRequest, token, repositoryId });
  if (!repo) return 0;
  const path = '/repos/' + repo.full_name + '/hooks';
  let removed = 0;
  for (let page = 1; page <= 5; page++) {
    const hooks = await apiRequest(path + '?per_page=100&page=' + page, token);
    for (const hook of hooks.filter(item => item.config?.url === url)) { await apiRequest(path + '/' + hook.id, token, 'DELETE'); removed++; }
    if (hooks.length < 100) break;
  }
  return removed;
}

// Where a customer project's main branch comes from: main if it exists, else the repository's default
// branch (main is then created from it), else nothing: the repository is empty. GitHub answers 404 for a
// missing branch and 409 for an empty repository.
export async function customerSource({ apiRequest, token, fullName, defaultBranch }) {
  const ref = async branch => {
    try { return await apiRequest('/repos/' + fullName + '/git/ref/heads/' + encodeURIComponent(branch), token); }
    catch (error) { if (error.status === 404 || error.status === 409) return null; throw error; }
  };
  const main = await ref('main');
  if (main) return { ref: main };
  const fallback = defaultBranch && defaultBranch !== 'main' ? await ref(defaultBranch) : null;
  return fallback ? { ref: fallback } : { empty: true };
}

// An empty repository gets a first commit (a short README) on main, as Odoo.sh does, so PRD can follow.
export async function initializeRepository({ apiRequest, token, fullName, project }) {
  const content = Buffer.from('# ' + project + '\n\nOdoo project hosted by OdooTec. Add your custom addons under `addons/`; ' +
    'pushes to PRD deploy Production.\n').toString('base64');
  await apiRequest('/repos/' + fullName + '/contents/README.md', token, 'PUT',
    { message: 'Initialize repository for OdooTec', content, branch: 'main' });
  return apiRequest('/repos/' + fullName + '/git/ref/heads/main', token);
}

// Each GitHub sign-in by a creator who granted repository access mints a new token with every scope they
// granted, and GitHub revokes the oldest once an app holds more than ten tokens for the same user and scopes.
// So the newest such token replaces the saved one: the saved token never ages out, and a token GitHub refused
// earlier is healed by the next sign-in. A sign-in token without repo and webhook scopes (the creator
// disconnected or revoked OdooTec on GitHub) changes nothing. Returns whether the token was saved.
export async function refreshCreatorToken({ accounts, user, scope, seal }) {
  const scopes = grantedScopes(scope);
  if (!accounts || !scopes || !Number.isSafeInteger(user?.id) || typeof user.login !== 'string') return false;
  await accounts.save({ id: user.id, login: user.login }, seal(user.id), scopes);
  return true;
}

export const RECONNECT_GITHUB = 'The project owner must reconnect GitHub from Projects.';

// Saved Connect GitHub tokens that GitHub refuses (401: revoked on GitHub or by GitHub) are forgotten, so the
// creator is asked to connect again instead of every action failing with a bare 401. Tokens are only
// remembered in memory, keyed by the token, to map a refused request back to its GitHub account.
export function refusedTokens({ accounts, unseal, log = console, limit = 500 }) {
  const known = new Map();
  return {
    remember(token, id) {
      if (!token || !Number.isSafeInteger(id)) return;
      known.delete(token); known.set(token, id);
      while (known.size > limit) known.delete(known.keys().next().value);
    },
    has: token => known.has(token),
    async refused(token) {
      const id = known.get(token);
      if (id === undefined) return false;
      known.delete(token);
      const row = await accounts.get(id);
      if (!row || unseal(id, row.sealedToken) !== token) return true;
      if (await accounts.removeIfToken(id, row.sealedToken))
        log.warn('GitHub refused the saved token of ' + row.login + ' (' + id + '); they must reconnect GitHub from Projects.');
      return true;
    }
  };
}
