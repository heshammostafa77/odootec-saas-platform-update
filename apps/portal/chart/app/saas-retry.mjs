// Recovery policy for managed SaaS provisioning (a customer's order must finish without them).
// A failure is either 'retryable' (infrastructure: timeouts, capacity, evictions, API errors), which
// the portal retries on its own up to three times, or 'needs-admin' (the Kit's code, a repository that
// fails verification, a runtime that is no longer offered), which waits for an administrator's retry.

export const retryDelaysMinutes = [5, 15, 30];
export const maxAutomaticRetries = retryDelaysMinutes.length;

const transient = /timed? ?out|timeout|deadline|evict|OOMKilled|ImagePull|ErrImage|capacity|insufficient|unschedulable|Build operation failed \(|connection|ECONN|EAI_AGAIN|socket hang up|temporar|unavailable|\b50[234]\b|rate limit|superseded/i;

// Build outcomes: recovery_required needs a person; superseded and infrastructure messages retry;
// anything else (Odoo, Python or test errors) is the Kit's code, which retrying cannot fix.
export function buildFailureKind(build) {
  if (!build || build.phase === 'recovery_required') return 'needs-admin';
  if (build.phase === 'superseded') return 'retryable';
  return transient.test(String(build.message || '')) ? 'retryable' : 'needs-admin';
}

const timeline = data => { try { return JSON.parse(data.saasTimeline || '{}') || {}; } catch { return {}; } };

// What happens next for a failed subscription: the next automatic retry, or nothing (an administrator decides).
export function retryState(data, now = Date.now()) {
  if (data.saasPhase !== 'failed') return null;
  const retries = Math.max(0, Number(data.saasRetries) || 0);
  const kind = data.saasFailure === 'retryable' ? 'retryable' : 'needs-admin';
  const failedAt = Date.parse(timeline(data).failed || '') || null;
  const automatic = kind === 'retryable' && retries < maxAutomaticRetries && !data.saasRestore && Boolean(failedAt);
  return {
    kind, retries, max: maxAutomaticRetries,
    nextAt: automatic ? new Date(failedAt + retryDelaysMinutes[retries] * 60000).toISOString() : null,
    due: automatic && now >= failedAt + retryDelaysMinutes[retries] * 60000
  };
}

// Fields that restart a failed subscription from the step that failed. Finished steps keep their
// timeline stamps; the failure stamp moves into the retry history.
export function retryFields(data, { automatic, mode, at = new Date().toISOString() }) {
  const stamps = timeline(data);
  const history = Array.isArray(stamps.retries) ? stamps.retries : [];
  const { failed, ...kept } = stamps;
  return {
    saasPhase: 'provisioning', saasError: null, saasFailure: null, saasAttemptAt: at,
    saasRetries: String(automatic ? (Number(data.saasRetries) || 0) + 1 : 0),
    saasTimeline: JSON.stringify({ ...kept, retries: [...history, { at, mode, automatic: Boolean(automatic), failedAt: failed || null }].slice(-20) })
  };
}
