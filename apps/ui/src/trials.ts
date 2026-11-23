// Settings → Trials (owner only): GitHub accounts that used their free trial, and on which projects.
export type TrialProject = {name: string; state: 'running' | 'expired' | 'subscribed' | 'deleting' | 'deleted'; expiresAt: string | null; removesAt: string | null};
export type TrialAccount = {id: string; login: string | null; projects: TrialProject[]; canReset: boolean};
const states = ['running', 'expired', 'subscribed', 'deleting', 'deleted'];
const when = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
export function parseTrials(value: unknown): TrialAccount[] {
  const data = value as {accounts?: unknown} | null;
  if (!Array.isArray(data?.accounts)) throw Error('Trials are unavailable.');
  return data.accounts.map(item => {
    const a = item as Record<string, unknown>;
    if (typeof a.id !== 'string' || !/^[1-9]\d{0,15}$/.test(a.id) || !Array.isArray(a.projects)) throw Error('Trials are invalid.');
    return {id: a.id, login: typeof a.login === 'string' && /^[A-Za-z0-9-]{1,39}$/.test(a.login) ? a.login : null, canReset: a.canReset === true,
      projects: a.projects.map(raw => { const p = raw as Record<string, unknown>;
        return {name: String(p.name), state: (states.includes(String(p.state)) ? p.state : 'deleted') as TrialProject['state'], expiresAt: when(p.expiresAt), removesAt: when(p.removesAt)}; })};
  });
}
export const stateLabel: Record<TrialProject['state'], string> = {running: 'Trial running', expired: 'Trial ended', subscribed: 'Now subscribed', deleting: 'Being deleted', deleted: 'Deleted'};
// Search by GitHub login, account ID or project name.
export const matchTrial = (account: TrialAccount, query: string) => { const q = query.trim().toLowerCase();
  return !q || (account.login || '').toLowerCase().includes(q) || account.id.includes(q) || account.projects.some(p => p.name.toLowerCase().includes(q)); };
