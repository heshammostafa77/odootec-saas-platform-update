import test from 'node:test';
import assert from 'node:assert/strict';
import { historyCommits, mergeCache, mergedBy, mergedByTrailer, MERGED_LIMIT } from '../chart/app/project-history.mjs';

const sha = n => String(n).padStart(40, '0').replace(/^0/, 'a');
const entry = (n, { parents = [n + 1], message = 'Commit ' + n, login = 'dev', type = 'User' } = {}) => ({
  sha: sha(n), parents: parents.map(p => ({ sha: sha(p) })),
  commit: { message, committer: { date: '2026-11-25T13:0' + (n % 10) + ':00Z' }, author: { name: 'Dev' } },
  author: { login, type, avatar_url: 'https://avatars.githubusercontent.com/u/' + n }
});
const bot = { login: 'odootec-build-platform[bot]', type: 'Bot' };

test('a merge commit lists the commits it brought in, newest first, from the second parent', async () => {
  const calls = [];
  const compare = async (base, head) => { calls.push([base, head]); return { ahead_by: 2, commits: [entry(20), entry(21)] }; };
  const [merge, plain] = await historyCommits([entry(1, { parents: [2, 21], message: 'Merge STG into PRD via HMLAB\n\nMerged-by: mostafaala2', ...bot }), entry(2)], { compare });
  assert.deepEqual(calls, [[sha(2), sha(21)]]);
  assert.deepEqual(merge.merged.map(c => c.id), [sha(21), sha(20)]);
  assert.equal(merge.mergedTotal, 2);
  assert.equal(merge.mergedBy, 'mostafaala2');
  assert.deepEqual(merge.parents, [sha(2), sha(21)]);
  assert.equal(plain.merged, undefined);
  assert.equal(plain.mergedBy, undefined);
});

test('merged lists are cached by merge SHA and capped; a failed compare leaves the merge on its own', async () => {
  const cache = mergeCache(2);
  let calls = 0;
  const many = Array.from({ length: 80 }, (_, i) => entry(100 + i));
  const compare = async () => { calls++; return { ahead_by: 80, commits: many }; };
  const merge = entry(1, { parents: [2, 3] });
  const [first] = await historyCommits([merge], { compare, cache });
  await historyCommits([merge], { compare, cache });
  assert.equal(calls, 1);
  assert.equal(first.merged.length, MERGED_LIMIT);
  assert.equal(first.merged[0].id, sha(179));
  assert.equal(first.mergedTotal, 80);
  const [failed] = await historyCommits([entry(5, { parents: [6, 7] })], { compare: async () => { throw Error('rate limited'); } });
  assert.equal(failed.merged, undefined);
  assert.equal(failed.id, sha(5));
});

test('Merged-by is trusted only on GitHub App commits, and only safe logins become a trailer', () => {
  assert.equal(mergedBy(entry(1, { message: 'Merge\n\nMerged-by: someone' })), null);
  assert.equal(mergedBy(entry(1, { message: 'Merge\n\nMerged-by: someone', ...bot })), 'someone');
  assert.equal(mergedBy(entry(1, { message: 'Merge\n\nMerged-by: <img>', ...bot })), null);
  assert.equal(mergedByTrailer('a-b'), '\n\nMerged-by: a-b');
  for (const login of ['', '-x', 'a b', 'a\nb', null, 'x'.repeat(40)]) assert.equal(mergedByTrailer(login), '');
});

test('avatars are kept only from GitHub avatar hosts', async () => {
  const unsafe = { ...entry(1), author: { login: 'dev', avatar_url: 'https://evil.example/a.png' } };
  const [result] = await historyCommits([unsafe]);
  assert.equal(result.avatar, null);
});
