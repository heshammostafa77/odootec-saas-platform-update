// Branch History entries, Odoo.sh style: a merge commit lists the commits it brought in, and a
// portal merge names the person who clicked Merge (the commit itself is made by the GitHub App).
const SHA = /^[a-f0-9]{40}$/;
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const TRAILER = /^Merged-by: ([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))[ \t]*$/m;
export const MERGED_LIMIT = 50;

// Appended to a portal merge's commit message so GitHub keeps who merged; empty for an unsafe login.
export const mergedByTrailer = login => typeof login === 'string' && LOGIN.test(login) ? '\n\nMerged-by: ' + login : '';

// Trusted only on commits made by a GitHub App: anyone can type the trailer in their own commit.
export function mergedBy(entry) {
  const bot = entry?.author?.type === 'Bot' || String(entry?.author?.login || '').endsWith('[bot]');
  if (!bot) return null;
  return TRAILER.exec(String(entry?.commit?.message || ''))?.[1] || null;
}

export function commitSummary(entry) {
  const avatar = entry?.author?.avatar_url;
  return {
    id: entry.sha, message: entry.commit?.message || '', date: entry.commit?.committer?.date || entry.commit?.author?.date || null,
    author: entry.author?.login || entry.commit?.author?.name || '',
    avatar: typeof avatar === 'string' && avatar.startsWith('https://avatars.githubusercontent.com/') ? avatar : null
  };
}

// Commits never change, so a merge's list is cached by its SHA (bounded).
export function mergeCache(limit = 500) {
  const map = new Map();
  return {
    get: sha => map.get(sha),
    set(sha, value) { map.delete(sha); map.set(sha, value); while (map.size > limit) map.delete(map.keys().next().value); }
  };
}

// compare(base, head) is GitHub's /compare/base...head: the commits on head that base lacks.
export async function historyCommits(entries, { compare, cache } = {}) {
  return Promise.all(entries.map(async entry => {
    const parents = (entry.parents || []).map(p => p?.sha).filter(sha => SHA.test(sha || ''));
    const result = { ...commitSummary(entry), parents };
    const by = mergedBy(entry);
    if (by) result.mergedBy = by;
    if (parents.length >= 2 && compare) {
      let merged = cache?.get(entry.sha);
      if (!merged) {
        try {
          const comparison = await compare(parents[0], parents[1]);
          const commits = Array.isArray(comparison?.commits) ? comparison.commits.filter(c => SHA.test(c?.sha || '')) : [];
          merged = { total: Math.max(Number(comparison?.ahead_by) || 0, commits.length),
            commits: commits.slice(-MERGED_LIMIT).reverse().map(commitSummary) };
          cache?.set(entry.sha, merged);
        } catch { merged = null; } // History still shows the merge commit on its own.
      }
      if (merged) { result.merged = merged.commits; result.mergedTotal = merged.total; }
    }
    return result;
  }));
}
