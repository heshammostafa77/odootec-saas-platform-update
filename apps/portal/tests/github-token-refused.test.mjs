import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RECONNECT_GITHUB, githubAccountStore, refreshCreatorToken, refusedTokens } from '../chart/app/customer-github.mjs';

const accounts = rows => ({
  rows, removed: [],
  async get(id) { return rows.get(id) || null; },
  async removeIfToken(id, sealed) { if (rows.get(id)?.sealedToken !== sealed) return false; rows.delete(id); this.removed.push(id); return true; }
});
const quiet = { warnings: [], warn(message) { this.warnings.push(message); } };

test('a refused saved token is forgotten once, with one log line naming the account', async () => {
  const store = accounts(new Map([[42, { login: 'sara', sealedToken: 'sealed:tok-1' }]]));
  const log = { ...quiet, warnings: [] };
  const tokens = refusedTokens({ accounts: store, unseal: (id, sealed) => sealed.slice(7), log });
  tokens.remember('tok-1', 42);
  assert.equal(tokens.has('tok-1'), true);
  assert.equal(await tokens.refused('tok-1'), true);
  assert.deepEqual(store.removed, [42]);
  assert.equal(log.warnings.length, 1);
  assert.match(log.warnings[0], /sara \(42\); they must reconnect GitHub/);
  assert.doesNotMatch(log.warnings[0], /tok-1/);
  assert.equal(tokens.has('tok-1'), false);
  assert.equal(await tokens.refused('tok-1'), false);
});

test('a reconnect in the meantime is kept; unknown tokens (the App, the owner) are never touched', async () => {
  const store = accounts(new Map([[42, { login: 'sara', sealedToken: 'sealed:tok-2' }]]));
  const tokens = refusedTokens({ accounts: store, unseal: (id, sealed) => sealed.slice(7), log: { ...quiet, warnings: [] } });
  tokens.remember('tok-1', 42);
  assert.equal(await tokens.refused('tok-1'), true);
  assert.deepEqual(store.removed, []);
  assert.equal(await tokens.refused('installation-token'), false);
});

test('remembered tokens are bounded', () => {
  const tokens = refusedTokens({ accounts: accounts(new Map()), unseal: () => '', limit: 2 });
  for (const [token, id] of [['a', 1], ['b', 2], ['c', 3]]) tokens.remember(token, id);
  assert.deepEqual(['a', 'b', 'c'].map(tokens.has), [false, true, true]);
  tokens.remember(null, 4); tokens.remember('d', 'x');
  assert.equal(tokens.has('d'), false);
});

test('the store removes a row only while it still holds the refused sealed token', async () => {
  const calls = [];
  const store = githubAccountStore(async (sql, params) => { calls.push({ sql, params }); return { rowCount: 1, rows: [] }; });
  assert.equal(await store.removeIfToken(42, 'sealed'), true);
  assert.match(calls[0].sql, /DELETE FROM .* WHERE github_id=\$1 AND sealed_token=\$2/);
  assert.deepEqual(calls[0].params, [42, 'sealed']);
});

test('the portal maps a refused creator token to the reconnect message and marks disconnected projects', () => {
  const github = readFileSync(new URL('../chart/app/github.mjs', import.meta.url), 'utf8');
  assert.match(github, /error\.status !== 401 \|\| !refusedGithubTokens\.has\(bearer\)/);
  assert.match(github, /throw Object\.assign\(Error\(RECONNECT_GITHUB\), \{ status: 409, reconnect: true \}\)/);
  assert.match(github, /refusedGithubTokens\?\.remember\(token, id\)/);
  assert.match(github, /item\.githubDisconnected=true/);
  assert.equal(RECONNECT_GITHUB, 'The project owner must reconnect GitHub from Projects.');
  const audit = readFileSync(new URL('../chart/app/branch-delete.mjs', import.meta.url), 'utf8');
  assert.match(audit, /if\(error\.reconnect\)\{if\(!disconnected\.has\(pilot\.project\)\)/);
});

test('a creator sign-in token with repo and webhook scopes replaces the saved token; others change nothing', async () => {
  const saved = [];
  const store = { async save(user, sealed, scopes) { saved.push({ user, sealed, scopes }); } };
  const seal = id => 'sealed:' + id;
  const user = { id: 42, login: 'sara' };
  assert.equal(await refreshCreatorToken({ accounts: store, user, scope: 'admin:repo_hook,read:org,repo', seal }), true);
  assert.deepEqual(saved, [{ user, sealed: 'sealed:42', scopes: ['admin:repo_hook', 'read:org', 'repo'] }]);
  assert.equal(await refreshCreatorToken({ accounts: store, user, scope: '', seal }), false);
  assert.equal(await refreshCreatorToken({ accounts: store, user, scope: 'repo', seal }), false);
  assert.equal(await refreshCreatorToken({ accounts: null, user, scope: 'repo,admin:repo_hook', seal }), false);
  assert.equal(await refreshCreatorToken({ accounts: store, user: { id: 'x', login: 'sara' }, scope: 'repo,admin:repo_hook', seal }), false);
  assert.equal(saved.length, 1);
});

test('the portal refreshes a creator token at sign-in and offers the reconnect button only to the creator', () => {
  const github = readFileSync(new URL('../chart/app/github.mjs', import.meta.url), 'utf8');
  assert.match(github, /if \(creator && customerRepos && credentials\.projectKey\) \{\s*try \{\s*if \(await refreshCreatorToken\(/);
  assert.match(github, /state\.data\.githubUserId===String\(session\.id\)&&!ownerSession\(session\)\)item\.githubReconnect=true/);
});
