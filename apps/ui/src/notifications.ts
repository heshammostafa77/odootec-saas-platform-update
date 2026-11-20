// Owner notifications (bell in the header): projects made by project creators.
export type GithubAccess = 'granted' | 'missing' | 'unknown';
export interface Notice {id:string;creator:string;project:string;repository:string|null;repositoryUrl:string|null;accessUrl:string|null;createdAt:string|null;deleting:boolean;githubAccess:GithubAccess}
export const notificationsEndpoint = '/api/admin/notifications';
const github = (value:unknown) => {
  if (typeof value !== 'string') return null;
  try { const u = new URL(value); return u.protocol === 'https:' && u.hostname === 'github.com' && !u.username && !u.password && !u.search && !u.hash ? u.href : null; }
  catch { return null; }
};
export function parseNotifications(value:unknown):Notice[] {
  const data = value as {notifications?:unknown} | null;
  if (!Array.isArray(data?.notifications)) throw Error('Notifications are unavailable.');
  return data.notifications.flatMap(item => {
    const n = item as Record<string, unknown>;
    if (typeof n.id !== 'string' || typeof n.creator !== 'string' || typeof n.project !== 'string') return [];
    return [{id:n.id, creator:n.creator, project:n.project,
      repository:typeof n.repository === 'string' ? n.repository : null,
      repositoryUrl:github(n.repositoryUrl), accessUrl:github(n.accessUrl),
      createdAt:typeof n.createdAt === 'string' && Number.isFinite(Date.parse(n.createdAt)) ? n.createdAt : null,
      deleting:n.deleting === true,
      githubAccess:n.githubAccess === 'granted' || n.githubAccess === 'missing' ? n.githubAccess : 'unknown'}];
  });
}
// Unread: created after the last "Mark all as read" (kept per browser).
export const unread = (items:Notice[], seen:number) => items.filter(item => item.createdAt && Date.parse(item.createdAt) > seen);
