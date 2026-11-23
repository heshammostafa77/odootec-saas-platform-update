// SaaS Kit updates: the rollout card. An active rollout (scheduled, running, paused) is shown open;
// a finished one is history, titled with its date and folded, and lists retired customers as such.
export const activeRollout = rollout => ['scheduled', 'running', 'paused'].includes(rollout?.phase);
export function rolloutHeading(rollout, locale) {
  if (activeRollout(rollout)) return 'Rollout';
  const at = Date.parse(rollout?.startAt);
  return 'Last rollout' + (Number.isFinite(at) ? ' · ' + new Date(at).toLocaleDateString(locale, { dateStyle: 'medium' }) : '');
}
export function rolloutSummary(rollout) {
  const targets = Array.isArray(rollout?.targets) ? rollout.targets : [];
  const retired = targets.filter(target => target.retired).length;
  return targets.length + (targets.length === 1 ? ' customer' : ' customers') + (retired ? ' · ' + retired + ' retired since' : '');
}
