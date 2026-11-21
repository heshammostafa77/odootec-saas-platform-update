import type {Project} from '../projects.ts';

// Command Console: ⌘K / Ctrl+K jump box. Lists projects and their Staging branches from the catalogue
// already loaded (no extra API calls). Development branches are reached from the project page.
export interface JumpOption{label:string;detail:string;project:string;branch:string}
export function jumpOptions(projects:Pick<Project,'name'|'displayName'|'branch'|'staging'>[],query:string,limit=8):JumpOption[]{
 const needle=query.trim().toLocaleLowerCase();
 return projects.flatMap(p=>[{label:p.displayName,detail:'Project · Production '+p.branch,project:p.name,branch:''},...p.staging.map(s=>({label:p.displayName+' / '+s.branch,detail:'Staging branch',project:p.name,branch:s.branch}))])
  .filter(option=>!needle||option.label.toLocaleLowerCase().includes(needle)).slice(0,limit);
}
