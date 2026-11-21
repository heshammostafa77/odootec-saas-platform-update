// Pipeline Board (ui-pb): pure helpers that summarise a project's environments for the board design.
import type {Project} from '../projects.ts';
export type Tone='ok'|'info'|'warn'|'bad'|'mute';
export interface Stage{label:string;tone:Tone;busy:boolean}
export type Health='healthy'|'deploying'|'attention';
const stage=(label:string,tone:Tone,busy=false):Stage=>({label,tone,busy});
export function environmentStage(e:Pick<Project,'ready'|'expired'|'building'|'provisioning'|'deleting'|'idleStopped'>):Stage{
 if(e.deleting)return stage('Deleting','bad',true);
 if(e.expired)return stage('Suspended','warn');
 if(e.idleStopped)return stage('Stopped (idle)','mute');
 if(e.provisioning||e.building)return stage(e.ready?'Updating':'Deploying','info',true);
 return e.ready?stage('Ready','ok'):stage('Pending','warn');
}
export function stagingStage(project:Pick<Project,'staging'>):Stage|null{
 if(!project.staging.length)return null;
 const all=project.staging.map(environmentStage);
 if(all.some(s=>s.busy))return stage('Building','info',true);
 const ready=all.filter(s=>s.tone==='ok').length;
 if(ready===all.length)return stage(all.length===1?'Ready':all.length+' ready','ok');
 return stage(ready+' of '+all.length+' ready','warn');
}
export function projectHealth(project:Project):Health{const s=environmentStage(project);return s.tone==='ok'?'healthy':s.busy?'deploying':'attention';}
export function healthCounts(projects:Project[]){const counts={healthy:0,deploying:0,attention:0};for(const p of projects)counts[projectHealth(p)]++;return counts;}
export const repositoryPath=(repository:string|null)=>{try{return repository?new URL(repository).pathname.slice(1).replace(/\/$/,''):'';}catch{return '';}};
export const initial=(name:string)=>(name.replace(/^[^a-z0-9]+/i,'')[0]||'?').toUpperCase();
