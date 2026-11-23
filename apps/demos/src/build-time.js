// How long a demo took to build: from the request (created_at) to the moment it first became ready
// (ready_at). While it is still being built, the time so far. Nothing for demos that never got ready.
export function formatDuration(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return seconds + ' s';
  const minutes = Math.floor(seconds / 60), rest = seconds % 60;
  if (minutes < 60) return minutes + ' min' + (rest ? ' ' + rest + ' s' : '');
  return Math.floor(minutes / 60) + ' h ' + (minutes % 60) + ' min';
}

export function buildTime(demo, now = Date.now()) {
  const start = Date.parse(demo?.created_at);
  if (!Number.isFinite(start)) return null;
  const ready = Date.parse(demo.ready_at);
  if (Number.isFinite(ready)) return { done: true, ms: ready - start, label: 'Built in ' + formatDuration(ready - start) };
  if (['requested', 'provisioning'].includes(demo.status))
    return { done: false, ms: now - start, label: 'Building · ' + formatDuration(now - start) + ' so far' };
  return null;
}
