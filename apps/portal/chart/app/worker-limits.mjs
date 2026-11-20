// Odoo worker limits (Project Settings → Odoo Workers). With HTTP workers Odoo recycles a worker
// that passes the memory soft limit, kills one that passes the hard limit, and stops a request that
// runs past the CPU or real-time limit. Odoo's own defaults (2 GiB soft, 2.5 GiB hard) are larger
// than a typical 1 GiB Production pod, so without these limits Kubernetes kills the whole pod for
// running out of memory before Odoo can recycle a single worker.
// Threaded mode ignores most of these and would restart the whole server on the soft limit, so
// the limits are removed when a project returns to threaded mode.
export const workerLimitRanges = {
  memorySoftMiB: [128, 16384],
  memoryHardMiB: [160, 16384],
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

// Every HTTP and cron worker may grow to the soft limit at the same time, and one worker may briefly
// reach the hard limit; both must fit in the pod's memory limit after the reserve.
export function workerLimitProblem(limits, { workers, cronThreads, podMemoryMiB }) {
  if (!limits) return null;
  if (limits.memoryHardMiB <= limits.memorySoftMiB) return 'The memory hard limit must be higher than the soft limit.';
  if (limits.timeReal < limits.timeCpu) return 'The real time limit must be at least the CPU time limit.';
  if (!podMemoryMiB) return null;
  const processes = workers + cronThreads, usable = Math.max(0, podMemoryMiB - reservedMemoryMiB);
  const reserve = ' (the pod memory limit of ' + podMemoryMiB + ' MiB minus ' + reservedMemoryMiB + ' MiB for the main and live-chat processes)';
  if (limits.memoryHardMiB > usable) return 'The memory hard limit must be at most ' + usable + ' MiB' + reserve + '.';
  if (processes * limits.memorySoftMiB > usable) {
    return processes + ' workers (' + workers + ' HTTP + ' + cronThreads + ' cron) × ' + limits.memorySoftMiB +
      ' MiB is more than ' + usable + ' MiB' + reserve + '. Lower the memory soft limit to ' +
      Math.floor(usable / processes) + ' MiB or less.';
  }
  return null;
}

// A starting point the settings form offers when a project still runs Odoo's defaults.
export function suggestedWorkerLimits({ workers, cronThreads, podMemoryMiB }) {
  const processes = Math.max(2, workers + cronThreads), usable = podMemoryMiB && podMemoryMiB - reservedMemoryMiB;
  const soft = podMemoryMiB ? Math.max(128, Math.floor(usable / processes / 32) * 32) : 2048;
  const hard = podMemoryMiB ? Math.max(soft + 32, Math.min(usable, Math.floor(soft * 1.25 / 32) * 32)) : 2560;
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
