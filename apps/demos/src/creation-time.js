// How long a demo took to create: from the request (created_at) until the engine reported it
// ready (ready_at). While it is still being created, the time so far. Pure, so Node tests import it.

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return seconds + ' s';
  const minutes = Math.floor(seconds / 60), rest = seconds % 60;
  if (minutes < 60) return minutes + ' min' + (rest ? ' ' + rest + ' s' : '');
  const hours = Math.floor(minutes / 60), mins = minutes % 60;
  return hours + ' h' + (mins ? ' ' + mins + ' min' : '');
}

// { label, pending } or null when there is nothing to show (failed before ready, missing dates).
export function creationTime(demo, now = Date.now()) {
  const start = new Date(demo?.created_at).getTime();
  if (!Number.isFinite(start)) return null;
  const ready = demo.ready_at ? new Date(demo.ready_at).getTime() : NaN;
  if (Number.isFinite(ready)) {
    const label = formatDuration(ready - start);
    return label ? { label, pending:false } : null;
  }
  if (['requested','provisioning'].includes(demo.status)) {
    const label = formatDuration(Math.max(now - start, 0));
    return { label:label + ' so far', pending:true };
  }
  return null;
}
