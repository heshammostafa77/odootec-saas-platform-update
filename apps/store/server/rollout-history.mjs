// A finished rollout is history: mark which of its customers have been retired or deleted since.
// statuses: Map of subscription id → current status ('deleted' when deleted_at is set).
// A customer missing from the Store entirely is treated as gone.
export function markRetiredTargets(targets, statuses) {
  return targets.map(target => ({ ...target,
    retired: Boolean(target?.id) && (!statuses.has(target.id) || ['retired', 'deleted'].includes(statuses.get(target.id))) }));
}
