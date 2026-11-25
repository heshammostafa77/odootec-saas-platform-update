// Odoo worker limits (Project Settings → Odoo Workers). With HTTP workers Odoo recycles a worker
// that passes the memory soft limit, kills one that passes the hard limit, and stops a request that
// runs past the CPU or real-time limit. Odoo's own defaults (2 GiB soft, 2.5 GiB hard) are larger
// than a typical 1 GiB Production pod, so without these limits Kubernetes kills the whole pod for
// running out of memory before Odoo can recycle a single worker.
// Threaded mode ignores most of these and would restart the whole server on the soft limit, so
// the limits are removed when a project returns to threaded mode.
export const workerLimitRanges = {
  memorySoftMiB: [448, 16384],
  memoryHardMiB: [576, 16384],
  timeCpu: [10, 3600],
  timeReal: [20, 7200],
  request: [100, 1000000]
};
const flags = {
  memorySoftMiB: '--limit-memory-soft=',
  memoryHardMiB: '--limit-memory-hard=',
  timeCpu: '--limit-time-cpu=',
  timeReal: '--limit-time-real=',
  request: '--limit-request='
};
const MiB = 1024 * 1024;
const fields = Object.keys(flags);
const limitArg = arg => fields.some(field => arg.startsWith(flags[field]));

export class WorkerLimitError extends Error {}

const argValue = (args, prefix) => {
  const value = args?.find(arg => arg.startsWith(prefix))?.slice(prefix.length);
  return value !== undefined && /^[0-9]{1,12}$/.test(value) ? Number(value) : null;
};

// The limits a deployment runs with, or null while it uses Odoo's defaults (any limit missing).
export function readWorkerLimits(args) {
  const values = Object.fromEntries(fields.map(field => [field, argValue(args, flags[field])]));
  if (fields.some(field => values[field] === null)) return null;
  values.memorySoftMiB = Math.floor(values.memorySoftMiB / MiB);
  values.memoryHardMiB = Math.floor(values.memoryHardMiB / MiB);
  return values;
}

export const cronThreadsOf = args => argValue(args, '--max-cron-threads=') ?? 0;

// Pod memory limit of a container in MiB, or null when it has none.
export function memoryLimitMiB(container) {
  const value = container?.resources?.limits?.memory;
  const m = /^([0-9]+)(Ki|Mi|Gi|Ti|K|M|G|T)?$/.exec(String(value ?? ''));
  if (!m) return null;
  const scale = { Ki: 1 / 1024, Mi: 1, Gi: 1024, Ti: 1024 * 1024, K: 1000 / MiB, M: 1e6 / MiB, G: 1e9 / MiB, T: 1e12 / MiB }[m[2]] ?? 1 / MiB;
  return Math.floor(Number(m[1]) * scale);
}

// Limits from the PATCH query string: all five together, or none (keep what the deployment has).
export function parseWorkerLimits(params) {
  const names = { memorySoftMiB: 'limitMemorySoft', memoryHardMiB: 'limitMemoryHard', timeCpu: 'limitTimeCpu', timeReal: 'limitTimeReal', request: 'limitRequest' };
  const present = fields.filter(field => params.has(names[field]));
  if (!present.length) return undefined;
  if (present.length !== fields.length) throw new WorkerLimitError('Send all five worker limits together.');
  const limits = {};
  for (const field of fields) {
    const raw = params.get(names[field]);
    const [min, max] = workerLimitRanges[field];
    if (!/^[0-9]{1,7}$/.test(raw) || Number(raw) < min || Number(raw) > max) throw new WorkerLimitError(rangeMessage(field));
    limits[field] = Number(raw);
  }
  return limits;
}
const labels = { memorySoftMiB: 'Memory soft limit', memoryHardMiB: 'Memory hard limit', timeCpu: 'CPU time limit', timeReal: 'Real time limit', request: 'Requests per worker' };
const units = { memorySoftMiB: ' MiB', memoryHardMiB: ' MiB', timeCpu: ' seconds', timeReal: ' seconds', request: '' };
const rangeMessage = field => labels[field] + ' must be ' + workerLimitRanges[field][0] + ' to ' + workerLimitRanges[field][1] + units[field] + '.';

// Odoo's main process and its live-chat (gevent) worker are not HTTP or cron workers but share the
// pod's memory; together they use about 120-180 MiB, so that much is kept free for them.
export const reservedMemoryMiB = 160;

// Odoo's memory limits apply to a worker's address space (virtual memory), not to the memory it holds:
// measured on build-e2e-test (Odoo 20, 2026-11-25), an idle worker had about 285 MB of address space but
// only about 130 MB in memory. So a worker holds about this much less memory than its limits say.
export const addressSpaceOverheadMiB = 160;
// Below this soft limit an idle worker is already over it and is replaced after almost every request.
export const minimumSoftMiB = 448;
// Room above the soft limit for one request to finish (building the 7 MB web asset bundle into the
// database failed with 64 MiB of room, at 288/352 MiB).
export const minimumHeadroomMiB = 128;
// Memory one idle HTTP or cron worker holds.
export const idleWorkerMiB = 150;

// Problems with these limits for this pod, or null. Every worker must be able to sit idle in the pod,
// and one worker at the hard limit must fit beside the main and live-chat processes. Workers are not
// all expected at the soft limit at once: they are replaced when they pass it.
export function workerLimitProblem(limits, { workers, cronThreads, podMemoryMiB }) {
  if (!limits) return null;
  if (limits.memorySoftMiB < minimumSoftMiB) return 'The memory soft limit must be at least ' + minimumSoftMiB +
    ' MiB. Odoo limits address space, and an idle worker already uses about 300 MiB of it, so a lower limit restarts workers after almost every request.';
  if (limits.memoryHardMiB < limits.memorySoftMiB + minimumHeadroomMiB) return 'The memory hard limit must be at least ' +
    minimumHeadroomMiB + ' MiB above the soft limit (' + (limits.memorySoftMiB + minimumHeadroomMiB) +
    ' MiB), so a request that passes the soft limit, such as building the web assets or a large report, can finish.';
  if (limits.timeReal < limits.timeCpu) return 'The real time limit must be at least the CPU time limit.';
  if (!podMemoryMiB) return null;
  const processes = workers + cronThreads, usable = Math.max(0, podMemoryMiB - reservedMemoryMiB);
  const reserve = ' (the pod memory limit of ' + podMemoryMiB + ' MiB minus ' + reservedMemoryMiB + ' MiB for the main and live-chat processes)';
  if (limits.memoryHardMiB - addressSpaceOverheadMiB > usable) return 'The memory hard limit must be at most ' +
    (usable + addressSpaceOverheadMiB) + ' MiB: a worker at the hard limit holds about ' + addressSpaceOverheadMiB +
    ' MiB less than it, which must fit in ' + usable + ' MiB' + reserve + '.';
  if (processes * idleWorkerMiB > usable) {
    return processes + ' workers (' + workers + ' HTTP + ' + cronThreads + ' cron) need about ' + processes * idleWorkerMiB +
      ' MiB even when idle, more than ' + usable + ' MiB' + reserve + '. Use at most ' + Math.floor(usable / idleWorkerMiB) +
      ' workers in total, or a larger size.';
  }
  return null;
}

// A starting point the settings form offers when a project still runs Odoo's defaults: each worker's
// share of the pod plus the address-space overhead and some room, and a hard limit that leaves room
// for one large request. Without a pod memory limit, Odoo's own defaults.
export function suggestedWorkerLimits({ workers, cronThreads, podMemoryMiB }) {
  if (!podMemoryMiB) return { memorySoftMiB: 2048, memoryHardMiB: 2560, timeCpu: 60, timeReal: 120, request: 65536 };
  const processes = Math.max(2, workers + cronThreads), usable = podMemoryMiB - reservedMemoryMiB;
  const soft = Math.max(minimumSoftMiB, Math.floor((usable / processes + addressSpaceOverheadMiB + 128) / 32) * 32);
  const hard = Math.max(soft + minimumHeadroomMiB, Math.min(usable + addressSpaceOverheadMiB, soft + 384));
  return { memorySoftMiB: soft, memoryHardMiB: hard, timeCpu: 60, timeReal: 120, request: 65536 };
}

// New Odoo arguments: workers as before; limits replaced when given, kept when not, and removed in
// threaded mode.
export function workerArgs(args, workers, limits) {
  const kept = args.filter(arg => !arg.startsWith('--workers=') && !arg.startsWith('--gevent-port='));
  if (!workers) return kept.filter(arg => !limitArg(arg));
  const next = limits ? kept.filter(arg => !limitArg(arg)) : kept;
  next.push('--workers=' + workers, '--gevent-port=8072');
  if (limits) {
    next.push(flags.memorySoftMiB + limits.memorySoftMiB * MiB, flags.memoryHardMiB + limits.memoryHardMiB * MiB,
      flags.timeCpu + limits.timeCpu, flags.timeReal + limits.timeReal, flags.request + limits.request);
  }
  return next;
}
