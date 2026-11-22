// Customer account: active subscriptions apart from retired, deleted and declined ones, which the
// instance picker hides until the customer asks for them. Order within each group is kept.
export const closedSubscriptionStatuses = ['retired', 'deleted', 'declined'];
export function splitSubscriptions(rows) {
  const closed = row => Boolean(row.deleted_at) || closedSubscriptionStatuses.includes(row.status);
  return { active: rows.filter(row => !closed(row)), closed: rows.filter(closed) };
}
