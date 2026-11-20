// A project creator's own access to their project's GitHub repository (waiting banner, locked Clone).
export type CreatorAccess = {required:false} | {required:true;repository:string|null;githubAccess:'granted'|'missing'|'unknown';checkedAt:string|null};
export const creatorAccessUrl = (project:string, refresh = false) =>
  '/api/project-github-access?' + new URLSearchParams(refresh ? {project, refresh:'1'} : {project});
export function parseCreatorAccess(value:unknown):CreatorAccess {
  const data = value as Record<string, unknown> | null;
  if (!data || typeof data !== 'object') throw Error('GitHub access is unavailable.');
  if (data.required !== true) return {required:false};
  return {required:true,
    repository:typeof data.repository === 'string' && /^[\w.-]+\/[\w.-]+$/.test(data.repository) ? data.repository : null,
    githubAccess:data.githubAccess === 'granted' || data.githubAccess === 'missing' ? data.githubAccess : 'unknown',
    checkedAt:typeof data.checkedAt === 'string' && Number.isFinite(Date.parse(data.checkedAt)) ? data.checkedAt : null};
}
export const cloneLockedReason = (access:CreatorAccess | undefined) =>
  access?.required && access.githubAccess !== 'granted' ? 'Clone is available after you have access to the repository on GitHub.' : '';
// "2 minutes ago" style wording for the last check.
export function checkedAgo(at:string | null, now = Date.now()) {
  if (!at) return '';
  const minutes = Math.max(0, Math.round((now - Date.parse(at)) / 60000));
  return minutes < 1 ? 'Checked just now' : 'Checked ' + minutes + (minutes === 1 ? ' minute ago' : ' minutes ago');
}
