import {projectsPath} from './ui-location.ts';
import type {DevelopmentInstance,Project} from './projects';
import {idleStoppedLabel} from './projects.ts';
import {validHost} from './create-project.ts';
export interface Branch {name:string;revision:string}
export interface Commit {id:string;message:string;author:string;date:string;avatar:string|null;parents?:string[];mergedBy?:string;merged?:Commit[];mergedTotal?:number}
export interface Build {id:string;sha:string;branch:string;phase:string;message:string;createdAt:string;updatedAt:string;version:string;environment:string;development:boolean;environmentType:string;commits:Commit[];commitMessage:string;author:string;warnings?:string[];notes?:string[];codeOnly?:boolean;previousSha?:string;checked?:boolean}
export interface Diagnostic {date:string;level:string;type:string;message:string}
export interface BuildLog {logs:string;truncated?:boolean;diagnostics:Diagnostic[]}
export interface Selection {project:string;branch:string;page:number;tab?:'builds'|'status'|'logs'|'monitor'|'backups'|'mails'|'settings'|'branch-settings'|'shell'|'audit'}
export type Kind='Production'|'Staging'|'Development';
export const object=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('The portal returned an unexpected response.');return v as Record<string,unknown>;};
const str=(v:unknown)=>typeof v==='string'?v:'';
const sha=(v:unknown)=>/^[a-fA-F0-9]{7,64}$/.test(str(v))?str(v):'';
export const validBranch=(v:string)=>Boolean(v)&&v.length<=255&&!/[\u0000-\u001f\u007f]/.test(v);
export function selection(search:string):Selection {const q=new URLSearchParams(search);return {project:q.get('project')||'',branch:q.get('branch')||'',page:Math.min(1000,Math.max(1,Number.parseInt(q.get('page')||'1',10)||1)),...(['builds','status','audit','logs','monitor','backups','mails','settings','branch-settings','shell'].includes(q.get('tab')||'')?{tab:q.get('tab') as 'builds'|'status'|'logs'|'monitor'|'backups'|'mails'|'settings'|'branch-settings'|'shell'|'audit'}:{})};}
export function previewHref(project='',branch='',page=1,demo=false,tab?:'builds'|'status'|'logs'|'monitor'|'backups'|'mails'|'settings'|'branch-settings'|'shell'|'audit'):string{const q=new URLSearchParams();if(demo)q.set('demo','1');if(project){q.set('project',project);if(branch)q.set('branch',branch);if(page>1)q.set('page',String(page));if(tab)q.set('tab',tab);}return projectsPath()+(q.size?'?'+q:'');}
// A commit message as shown to people: the platform's own trailer lines (who merged or rolled back, shown as
// "merged via OdooTec" instead) are dropped, along with the blank lines left behind.
export const commitText=(message:string)=>message.split('\n').filter(line=>!/^\s*(Merged-by|Rolled-back-by):/i.test(line)).join('\n').replace(/\s+$/,'');
export function legacyHref(project:string,branch:string,tab='History'):string{return '/projects?'+new URLSearchParams({project,...(branch?{branch}:{}),...(tab!=='History'?{tab:tab.toLowerCase()}:{})});}
export function parseBranches(value:unknown):Branch[]{const data=object(value);if(!Array.isArray(data.branches))throw Error('The branch list is unavailable.');return data.branches.map(value=>{const b=object(value),name=str(b.name);if(!validBranch(name))throw Error('The branch list contains an invalid name.');return {name,revision:sha(b.revision)};});}
function parseCommit(value:unknown,nested=true):Commit{const c=object(value),id=sha(c.id);if(!id)throw Error('Commit history contains an invalid revision.');const date=str(c.date);let avatar:string|null=null;try{const u=new URL(str(c.avatar));if(u.protocol==='https:'&&u.hostname==='avatars.githubusercontent.com'&&!u.port&&!u.username&&!u.password)avatar=u.href;}catch{/* Initials remain available. */}const result:Commit={id,message:str(c.message),author:str(c.author),date:date&&Number.isFinite(Date.parse(date))?date:'',avatar};
 if(Array.isArray(c.parents))result.parents=c.parents.map(sha).filter(Boolean);
 if(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(str(c.mergedBy)))result.mergedBy=str(c.mergedBy);
 if(nested&&Array.isArray(c.merged)){result.merged=c.merged.map(m=>parseCommit(m,false));result.mergedTotal=Math.max(result.merged.length,Number.isSafeInteger(c.mergedTotal)?c.mergedTotal as number:0);}
 return result;}
export function parseHistory(value:unknown):{commits:Commit[];hasMore:boolean}{const d=object(value);if(!Array.isArray(d.commits))throw Error('Commit history is unavailable.');return {commits:d.commits.map(c=>parseCommit(c)),hasMore:d.hasMore===true};}
export function parseBuilds(value:unknown):Build[]{const d=object(value);if(!Array.isArray(d.builds))throw Error('Build status is unavailable.');return d.builds.map(value=>{const b=object(value);return {id:/^build-[a-f0-9]{32}$/.test(str(b.id))?str(b.id):'',sha:sha(b.sha),branch:str(b.branch),phase:str(b.phase),message:str(b.message),commitMessage:str(b.commitMessage),author:str(b.author),createdAt:str(b.createdAt),updatedAt:str(b.updatedAt),version:str(b.version),environment:str(b.environment),development:b.development===true,environmentType:str(b.environmentType),commits:Array.isArray(b.commits)?b.commits.map(c=>parseCommit(c,false)):[],warnings:Array.isArray(b.warnings)?b.warnings.filter((w:unknown):w is string=>typeof w==='string').slice(0,5):[],notes:Array.isArray(b.notes)?b.notes.filter((n:unknown):n is string=>typeof n==='string').slice(0,5):[],codeOnly:b.codeOnly===true,previousSha:sha(b.previousSha)||undefined,...(Array.isArray(b.history)?{checked:b.history.some((h:unknown)=>['checked','succeeded'].includes(String(object(h).phase)))}:{})};}).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}
export function parseBuildLog(value:unknown):BuildLog{const d=object(value);return {logs:str(d.logs),truncated:d.truncated===true,diagnostics:Array.isArray(d.diagnostics)?d.diagnostics.map(value=>{const e=object(value);return {date:str(e.date),level:str(e.level),type:str(e.type),message:str(e.message)};}):[]};}
export const terminalPhases=new Set(['succeeded','failed','rolled_back','recovery_required','superseded','skipped']);
export function buildStatus(build:Build){const failed=['failed','rolled_back','recovery_required'].includes(build.phase),active=!terminalPhases.has(build.phase);const labels:Record<string,string>={queued:'Build queued…',installing:'Installing Python packages…',checking:'Running checks…',copying:'Copying Production data…',checked:'Preparing deployment…',refreshing:'Loading fresh Production data…',quiescing:'Preparing upgrade…',backing_up:'Taking backup…',upgrading:'Updating modules…',deploying:'Starting instance…',rollback_stopping:'Preparing recovery…',restoring:'Restoring database…',recovering:'Restarting previous revision…',failed:'Build failed',rolled_back:'Rolled back',recovery_required:'Recovery required',succeeded:'Checks passed',superseded:'Superseded',skipped:'Checks skipped'};return {failed,active,label:build.phase==='queued'&&/Waiting.*database readiness/i.test(build.message)?'Creating instance…':labels[build.phase]||build.phase.replaceAll('_',' '),tone:failed?'failed':build.phase==='succeeded'?(build.warnings?.length?'warning':'passed'):active?'pending':'idle'};}
export function environmentBuilds(builds:Build[],branch:string,kind:Kind,environment:string){return builds.filter(b=>b.branch===branch&&(kind==='Development'?(b.development||b.environmentType==='development'):!b.development&&b.environmentType!=='development'&&(!b.environment||b.environment===environment)));}
export function branchIndicator(project:Project,environment:Project,branch:Branch,kind:Kind,builds:Build[],unavailable=false){const latest=environmentBuilds(builds,branch.name,kind,environment.name).find(b=>kind!=='Development'||b.sha===branch.revision),version=environment.odooVersion||latest?.version||project.odooVersion||'—';const result=(tone:string,label:string)=>({version,tone,label});if(project.expired||environment.expired)return result('idle','Suspended');if(project.deleting||environment.deleting)return result('pending','Deleting environment');if(kind==='Staging'&&environment.idleStopped&&!(latest&&!terminalPhases.has(latest.phase)))return result('idle',idleStoppedLabel(environment));if(kind==='Staging'&&environment.idleResuming&&!environment.ready&&!(latest&&!terminalPhases.has(latest.phase)))return result('pending','Starting Staging…');if(latest&&['failed','rolled_back','recovery_required'].includes(latest.phase))return result('failed',({failed:'Latest build failed',rolled_back:'Latest build rolled back',recovery_required:'Recovery required'} as Record<string,string>)[latest.phase]+(environment.ready?(kind==='Development'?'; previous instance is running':'; previous deployment is ready'):''));if(environment.building||environment.provisioning||latest&&!terminalPhases.has(latest.phase))return result('pending',latest?'Build '+latest.phase.replaceAll('_',' '):environment.provisioning?'Creating instance':'Deploying');if(kind!=='Development'&&environment.ready)return result('ready','Ready');if(kind==='Development'&&environment.ready)return result('ready','Running');if(kind==='Development'&&latest?.phase==='skipped')return result('idle','README-only push; checks skipped');if(kind==='Development'&&latest?.phase==='succeeded')return result('ready','Checks passed; no persistent deployment');if(kind==='Development')return result('idle',unavailable?'Build status unavailable':'No retained build for the current commit');return result(environment.revision?'failed':'idle',environment.revision?'Deployment unavailable':'Not deployed');}
// One card per build head or merge, Odoo.sh style: a merge lists the commits it brought in, and those
// commits do not get cards of their own when the merge is on the same page.
export interface CommitGroup {commit:Commit;commits:Commit[];merged:Commit[];mergedTotal:number}
export function commitGroups(commits:Commit[],builds:Build[]):CommitGroup[]{
 const heads=new Map<string,Build>();for(const b of builds)if(!heads.has(b.sha))heads.set(b.sha,b);
 const nested=new Set<string>();
 for(const b of heads.values())if(commits.some(c=>c.id===b.sha))for(const c of b.commits)if(c.id!==b.sha&&!heads.has(c.id))nested.add(c.id);
 for(const c of commits)for(const m of c.merged||[])if(m.id!==c.id&&!heads.has(m.id))nested.add(m.id);
 return commits.filter(c=>!nested.has(c.id)).map(commit=>{
  const merged=(commit.merged||[]).filter(m=>m.id!==commit.id),mergedIds=new Set(merged.map(m=>m.id));
  const ids=new Set((heads.get(commit.id)?.commits||[]).map(c=>c.id));
  return {commit,commits:commits.filter(c=>c.id===commit.id||ids.has(c.id)&&!heads.has(c.id)&&!mergedIds.has(c.id)),merged,mergedTotal:Math.max(commit.mergedTotal||0,merged.length)};
 });
}
// "12 minutes ago"; the exact time stays in the element's title.
export function relativeTime(date:string,now=Date.now()):string{
 const t=Date.parse(date);if(!Number.isFinite(t))return '';
 const seconds=Math.round((t-now)/1000),abs=Math.abs(seconds);if(abs<45)return 'just now';
 const format=new Intl.RelativeTimeFormat('en',{numeric:'auto'});
 for(const [unit,size] of [['year',31536000],['month',2592000],['week',604800],['day',86400],['hour',3600],['minute',60]] as const)if(abs>=size*(unit==='minute'?0.75:1))return format.format(Math.round(seconds/size),unit);
 return 'just now';
}
// One status per History card: the build's result, Running for the deployed commit, Replaced for an older deployment.
export function historyBadge(build:Build|undefined,current:boolean,kind:Kind,ready:boolean):{label:string;tone:string;active:boolean;failed:boolean;title:string}{
 const outcome=build&&buildStatus(build),running=current&&ready;
 if(build&&outcome&&(outcome.active||outcome.failed))return {label:outcome.label,tone:outcome.tone,active:outcome.active,failed:outcome.failed,title:build.message||outcome.label};
 if(running)return {label:'Running',tone:build?.warnings?.length?'warning':'passed',active:false,failed:false,title:build?.warnings?.length?'Running, with build warnings':'This commit is deployed and running'};
 if(current&&kind!=='Development')return {label:'Not running',tone:'pending',active:false,failed:false,title:'Awaiting a healthy deployment'};
 if(!build||!outcome)return {label:'No build',tone:'idle',active:false,failed:false,title:'No retained build for this commit'};
 if(build.phase==='succeeded'&&kind!=='Development')return {label:'Replaced',tone:'idle',active:false,failed:false,title:'Checks passed; a newer deployment replaced it'};
 return {label:outcome.label,tone:outcome.tone,active:false,failed:false,title:build.message||outcome.label};
}
// Odoo.sh-style test result beside the status: the checks' own outcome, separate from whether the build is still
// running or was replaced. Failed only when the checks failed; a later deploy problem keeps the checks' result.
export function historyTest(build:Build|undefined):{label:string;tone:string;title:string}|null{
 if(!build||build.phase==='skipped')return null;
 if(['queued','installing','copying','checking'].includes(build.phase))return {label:'Test: Running',tone:'pending',title:'Checks are running on a throwaway database'};
 // Without phase history (older records) only a certain outcome gets a label.
 const passed=build.checked??(/^Checks failed/i.test(build.message)?false:build.phase==='succeeded'?true:undefined);
 if(passed===undefined)return null;
 if(!passed)return build.phase==='superseded'?null:{label:'Test: Failed',tone:'failed',title:build.message};
 const warn=build.warnings?.length?build.warnings.join('\n'):'';
 return warn?{label:'Test: Warning',tone:'warning',title:warn}:{label:'Test: Success',tone:'passed',title:'Checks and tests passed'};
}
// The picture beside a History card: the person who merged (their GitHub avatar by login), else the commit author's
// GitHub avatar; null shows the initial instead.
export function commitAvatar(commit:Commit):string|null{
 if(commit.mergedBy)return 'https://avatars.githubusercontent.com/'+encodeURIComponent(commit.mergedBy)+'?s=64';
 return commit.avatar;
}
export const dayLabel=(date:string)=>date?new Date(date).toLocaleDateString([],{year:'numeric',month:'long',day:'numeric'}):'Date unavailable';
export function connectHref(project:Project,environment:Project,kind:Kind):string|null {if(kind==='Development'&&environment.name===project.name)return null;if(project.expired||environment.expired||!environment.ready)return null;if(environment.connect)return '/github/connect?'+new URLSearchParams({project:project.name,...(kind!=='Production'?{environment:environment.branch}:{})});if(kind==='Development')return null;return validHost(environment.host)?'https://'+environment.host:null;}
export function cloneCommand(repository:string|null,branch:string){if(!repository)return '';const repo=new URL(repository);return 'git clone --recurse-submodules --branch '+"'"+branch.replaceAll("'","'\"'\"'")+"'"+' git@'+repo.hostname+':'+repo.pathname.slice(1).replace(/\/$/,'')+'.git';}

// Revalidate commits once when a new push appears, not on every rollout phase.
export function historyRevision(builds:Build[],deployedRevision:string){return JSON.stringify([deployedRevision,...new Set(builds.map(build=>build.sha).filter(Boolean))].sort());}
// A Development branch's live instance as the environment the branch page shows (address, Connect, Shell, Logs).
// A Development branch with no running instance: never shows the Production environment's status, revision or address.
export function idleDevelopmentEnvironment(project:Project,branch=''):Project{
  return {...project,odooVersion:project.branchReleases?.[branch]?.version||project.odooVersion,host:'',ready:false,revision:'',message:'',expiresAt:'',connect:false,canShell:false,canMonitor:false,building:false,provisioning:false,staging:[],development:[]};
}
export function developmentEnvironment(project:Project,instance:DevelopmentInstance):Project{
  return {...project,name:instance.name,host:instance.host,branch:instance.branch,ready:instance.ready,revision:instance.revision,message:instance.message,
    connect:instance.connect,canShell:instance.canShell,canMonitor:false,building:false,provisioning:false,staging:[],development:[],odooVersion:instance.odooVersion||project.odooVersion};
}

// When a running Development instance is removed (3 days after its last build, like Odoo.sh), for the branch page.
export function developmentExpiryText(expiresAt:string|null,now=Date.now()):string{
 if(!expiresAt)return '';
 const at=Date.parse(expiresAt);
 if(!Number.isFinite(at))return '';
 if(at<=now)return ' It is due for removal now; push a commit or Rebuild to keep a fresh one.';
 return ' It is removed on '+new Date(at).toLocaleString([],{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'})+' unless a new build starts first.';
}
