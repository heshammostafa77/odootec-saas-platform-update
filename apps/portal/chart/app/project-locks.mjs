// Scoped locks for portal operations, replacing the single portal-wide "provisioning" flag.
//
// A scope is one of:
//   {project}          the whole project (rename, delete, subscription changes)
//   {project, branch}  one environment of a project (merge target or source, Staging delete, settings)
//   {key}              a named portal-wide resource: 'capacity' (disk pool, trial and demo slots,
//                      names), 'kit-rollout:<solution>'
// Two scopes conflict only on the same key, or on the same project when either is the whole project
// or both name the same branch. Different projects never wait for each other.
//
// A request takes all its scopes at once (so lock order cannot deadlock), waits first come first
// served, and gives up after timeoutMs with a message naming what is running. Background jobs use
// tryRun and skip what is busy. An operation that already holds a scope runs nested calls for it
// directly; a nested call for a new scope is granted without queueing behind requests that wait
// for the caller (it cannot wait for them, they wait for it).
//
// The state is in this process: the portal runs one replica (Recreate). A multi-replica portal needs
// a shared backend (for example Kubernetes Leases) behind the same run/tryRun/activity interface.
import { AsyncLocalStorage } from 'node:async_hooks';

export const CAPACITY = Object.freeze({ key: 'capacity' });
export const projectScope = project => ({ project: String(project) });
export const envScope = (project, branch) => ({ project: String(project), branch: String(branch) });
export const keyScope = key => ({ key: String(key) });

export class LockBusy extends Error {
  constructor(message, holder) { super(message); this.status = 409; this.holder = holder; }
}

export function scopesConflict(a, b) {
  if (a.key || b.key) return Boolean(a.key && a.key === b.key);
  if (a.project !== b.project) return false;
  return !a.branch || !b.branch || a.branch === b.branch;
}
const covers = (held, wanted) => wanted.key ? held.key === wanted.key :
  !held.key && held.project === wanted.project && (!held.branch || held.branch === wanted.branch);
const conflicts = (a, b) => a.some(x => b.some(y => scopesConflict(x, y)));

export function describeHolder(info = {}) {
  const label = String(info.label || 'changing this project');
  return (info.by ? info.by : 'The platform') + ' is ' + label;
}

export function lockManager({ timeoutMs = 60000, now = () => Date.now() } = {}) {
  const context = new AsyncLocalStorage();
  const held = [], waiting = [];
  let sequence = 0;

  const grantable = (request, index) => !held.some(h => conflicts(h.scopes, request.scopes)) &&
    (request.nested || !waiting.slice(0, index).some(w => conflicts(w.scopes, request.scopes)));
  function pump() {
    for (let i = 0; i < waiting.length;) {
      const request = waiting[i];
      if (grantable(request, i)) { waiting.splice(i, 1); grant(request); } else i++;
    }
  }
  function grant(request) {
    clearTimeout(request.timer);
    request.since = now();
    held.push(request);
    request.resolve();
  }
  function release(request) {
    const i = held.indexOf(request);
    if (i >= 0) held.splice(i, 1);
    pump();
  }
  const blocker = request => held.find(h => conflicts(h.scopes, request.scopes)) ||
    waiting.find(w => w !== request && conflicts(w.scopes, request.scopes));

  function normalize(scopes) {
    const list = (Array.isArray(scopes) ? scopes : [scopes]).filter(Boolean);
    if (!list.length) throw Error('A lock needs at least one scope.');
    for (const s of list) if (!s.key && !s.project) throw Error('Invalid lock scope.');
    return list;
  }

  async function acquire(scopes, info, { wait, timeout }) {
    const mine = context.getStore() || [];
    if (mine.length && scopes.every(s => mine.some(h => covers(h, s)))) return { reentrant: true };
    const request = { id: ++sequence, scopes, info, nested: mine.length > 0 };
    if (request.nested && mine.some(h => scopes.some(s => scopesConflict(h, s) && !covers(h, s))))
      throw Error('A nested lock overlaps a lock this operation already holds.');
    const ready = new Promise((resolve, reject) => { request.resolve = resolve; request.reject = reject; });
    waiting.push(request);
    pump();
    if (held.includes(request)) { await ready; return { request, scopes: [...mine, ...scopes] }; }
    if (!wait) {
      waiting.splice(waiting.indexOf(request), 1);
      return { busy: blocker(request)?.info || {} };
    }
    request.timer = setTimeout(() => {
      const i = waiting.indexOf(request);
      if (i < 0) return;
      const holder = blocker(request)?.info || {};
      waiting.splice(i, 1);
      pump();
      request.reject(new LockBusy('Waited ' + Math.round(timeout / 1000) + ' seconds: ' + describeHolder(holder) +
        '. Try again when it finishes.', holder));
    }, timeout);
    request.timer.unref?.();
    await ready;
    return { request, scopes: [...mine, ...scopes] };
  }

  async function execute(scopes, operation, info, options) {
    const lock = await acquire(normalize(scopes), info || {}, options);
    if (lock.busy) return { busy: lock.busy };
    if (lock.reentrant) return { value: await operation() };
    try { return { value: await context.run(lock.scopes, operation) }; }
    finally { release(lock.request); }
  }

  return {
    // Waits its turn; throws LockBusy after the timeout.
    async run(scopes, operation, info, { timeoutMs: timeout = timeoutMs } = {}) {
      return (await execute(scopes, operation, info, { wait: true, timeout })).value;
    },
    // Runs now or not at all: {ran:true, value} or {ran:false, busy:holderInfo}.
    async tryRun(scopes, operation, info) {
      const result = await execute(scopes, operation, info, { wait: false });
      return result.busy ? { ran: false, busy: result.busy } : { ran: true, value: result.value };
    },
    // What is running now (for the Projects page), oldest first; quiet work (build steps) is left out.
    activity() {
      return held.filter(h => !h.info.quiet).map(h => ({ scopes: h.scopes.map(s => ({ ...s })), label: h.info.label || '', by: h.info.by || null,
        since: new Date(h.since).toISOString(), waiting: waiting.filter(w => conflicts(w.scopes, h.scopes)).length }))
        .sort((a, b) => a.since.localeCompare(b.since));
    },
    held: () => context.getStore() || []
  };
}

// One project's running operations for its card and branch list. An operation on branches the viewer
// does not see is left out; one on the whole project has branch null.
export function activityFor(entries, name, branches) {
  return entries.flatMap(entry => {
    const mine = entry.scopes.filter(scope => scope.project === name);
    if (!mine.length) return [];
    const branch = mine.find(scope => scope.branch && branches.includes(scope.branch))?.branch || null;
    if (!branch && mine.every(scope => scope.branch)) return [];
    return [{ branch, label: entry.label, by: entry.by, since: entry.since }];
  });
}
