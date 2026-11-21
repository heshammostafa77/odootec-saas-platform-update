// Data helpers for Settings → Subscriptions (portal /api/subscriptions).
export type Limits = {staging: number; development: number};
export type Bounds = {months: [number, number]; staging: [number, number]; development: [number, number]};
export type SubscriptionProject = {trial?: boolean; removesAt?: string | null; name: string; code: string | null; order?: string | null; expiresAt: string | null; saas: boolean;
  version: string; limits: Limits; staging: number};
export type SubscriptionSettings = {projects: SubscriptionProject[]; bounds: Bounds; defaults: {months: number} & Limits};
export type IssuedCode = {code: string; months: number} & Limits;

export const subscriptionsEndpoint = '/api/subscriptions';

export function parseSubscriptions(value: unknown): SubscriptionSettings {
  const data = value as SubscriptionSettings | null;
  if (!Array.isArray(data?.projects) || !data?.bounds || !data?.defaults) throw Error('Subscriptions are unavailable.');
  return {...data, projects: [...data.projects].sort((a, b) => Number(a.saas) - Number(b.saas) || a.name.localeCompare(b.name))};
}

export function expiryState(expiresAt: string | null, now = Date.now()) {
  const at = expiresAt ? Date.parse(expiresAt) : NaN;
  if (!Number.isFinite(at)) return {tone: 'muted', label: 'No expiry set'};
  const days = Math.ceil((at - now) / 86400000);
  if (days <= 0) return {tone: 'failed', label: 'Expired ' + new Date(at).toLocaleDateString()};
  return {tone: days <= 14 ? 'warning' : 'ok', label: 'Active until ' + new Date(at).toLocaleDateString() + (days <= 14 ? ' · ' + days + (days === 1 ? ' day' : ' days') + ' left' : '')};
}

// End of the chosen local date, as the existing Extend action expects.
export const endOfDay = (date: string) => new Date(date + 'T23:59:59.999').toISOString();

export const monthLabel = (months: number) => months === 1 ? '1 month' : months % 12 === 0 ? months / 12 + (months === 12 ? ' year' : ' years') + ' (' + months + ' months)' : months + ' months';

export async function postSubscriptions(params: Record<string, string>) {
  const response = await fetch(subscriptionsEndpoint + '?' + new URLSearchParams(params), {
    method: 'POST', credentials: 'same-origin', headers: {'X-HMLAB-Subscription': '1'}, signal: AbortSignal.timeout(20000)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(body?.error || 'The request failed. Try again.');
  return body;
}
