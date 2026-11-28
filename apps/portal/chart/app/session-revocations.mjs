// Server-side sign-out for the Projects portal (pentest finding CR1, 2026-11-23).
// The session is a signed cookie, so clearing it on sign-out only helps the browser that signed
// out. Sign-out therefore also records "sessions issued before this time are revoked" for that
// person; sessionFor refuses any older session. It signs that person out in every browser.
// Rows live in the platform PostgreSQL (table: scripts/session-revocations.psql) and are only
// needed for as long as a session lives (8 hours). The check itself runs on an in-memory copy,
// refreshed every 15 seconds, so other replicas and a restarted portal pick revocations up.
// Without the table, sign-out still works in memory until the portal restarts.
export const SESSION_MS = 8 * 3600000;
const table = 'portal_catalog.session_revocations';

export function sessionRevocationStore(query) {
  return {
    async load(since) {
      return (await query('SELECT subject, revoked_before_ms::text AS at FROM ' + table + ' WHERE revoked_before_ms > $1', [since])).rows;
    },
    async revoke(subject, at) {
      await query('INSERT INTO ' + table + ' (subject, revoked_before_ms) VALUES ($1, $2) ON CONFLICT (subject) DO UPDATE SET ' +
        'revoked_before_ms = GREATEST(' + table + '.revoked_before_ms, excluded.revoked_before_ms)', [subject, at]);
    },
    async prune(before) { await query('DELETE FROM ' + table + ' WHERE revoked_before_ms <= $1', [before]); }
  };
}

export const sessionSubject = session => Number.isSafeInteger(session?.id) ? 'id:' + session.id : 'login:' + String(session?.login || '').toLowerCase();

export function sessionRevocations({ store = null, now = () => Date.now(), refreshMs = 15000 } = {}) {
  const revoked = new Map();
  let lastPrune = 0, timer = null;
  const note = (subject, at) => { if (Number.isSafeInteger(at) && !(revoked.get(subject) >= at)) revoked.set(subject, at); };
  async function refresh() {
    if (!store) return;
    const cutoff = now() - SESSION_MS;
    try {
      for (const row of await store.load(cutoff)) note(row.subject, Number(row.at));
      if (now() - lastPrune > 3600000) { lastPrune = now(); await store.prune(cutoff); }
    } catch (error) { console.error('Session revocations:', error.message); }
    for (const [subject, at] of revoked) if (at <= cutoff) revoked.delete(subject);
  }
  return {
    // A session without iat counts as issued at 0, so any revocation for that person refuses it.
    valid(session) {
      const at = revoked.get(sessionSubject(session));
      return at === undefined || (Number.isFinite(session.iat) ? session.iat : 0) > at;
    },
    // Takes effect here at once; returns false when it could not be stored for other replicas or a restart.
    async revoke(session) {
      const subject = sessionSubject(session), at = now();
      note(subject, at);
      if (!store) return false;
      try { await store.revoke(subject, at); return true; }
      catch (error) { console.error('Session revocations:', error.message); return false; }
    },
    refresh,
    start() { if (store && !timer) { void refresh(); timer = setInterval(refresh, refreshMs); timer.unref?.(); } }
  };
}
