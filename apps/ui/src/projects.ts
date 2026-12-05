import {parseWorkerLimits,type WorkerLimits} from './worker-limits.ts';
export interface ProductionChange {id:string;from:string;to:string;phase:'building'|'completed'|'failed'|'recovery_required';message:string;by:string;startedAt:string;finishedAt:string|null}
const branchName=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=255;
export function parseProductionChange(value:unknown):ProductionChange|null{
  if(!value||typeof value!=='object')return null;const c=value as Record<string,unknown>;
  if(typeof c.id!=='string'||!branchName(c.from)||!branchName(c.to)||!['building','completed','failed','recovery_required'].includes(String(c.phase))||typeof c.startedAt!=='string')return null;
  return {id:c.id,from:c.from,to:c.to,phase:c.phase as ProductionChange['phase'],message:typeof c.message==='string'?c.message.slice(0,400):'',by:typeof c.by==='string'?c.by.slice(0,100):'',startedAt:c.startedAt,finishedAt:typeof c.finishedAt==='string'?c.finishedAt:null};
}
// One line for the project page: what the change is doing, or how it ended.
export function productionChangeText(c:ProductionChange){
  if(c.phase==='building')return 'Changing the Production branch from '+c.from+' to '+c.to+(c.message?': '+c.message:'');
  if(c.phase==='completed')return c.to+' is now the Production branch (was '+c.from+'). Production kept its data and address.';
  if(c.phase==='recovery_required')return 'The Production branch change to '+c.to+' needs recovery. '+c.message;
  return 'The Production branch change to '+c.to+' did not finish. '+c.message;
}
export interface Project {
  saasManaged?:boolean;
  // Odoo versions a Development branch may choose, and the branches that chose one (branch-releases.mjs).
  releaseChoices?:ReleaseChoice[]; branchReleases?:Record<string,ReleaseChoice>;
  role?:"admin"|"developer";
  httpWorkers:number|null;workerLimits?:WorkerLimits|null;workerLimitDefaults?:WorkerLimits|null;podMemoryMiB?:number|null;cronThreads?:number;developmentModulePolicy:'all'|'standard'|'selected'|'none';developmentModules:string[];developmentDemoData:boolean;developmentOnCommit:'build'|'update'|'none';developmentTests:'modules'|'off'|'tags';developmentTestTags:string;developmentBranchSettings:Record<string,BranchDevelopment>;idleStopped:boolean;idleStoppedAt:string|null;idleResuming:boolean;idleStopsAt:string|null;idleDays:number;
  name:string; displayName:string; repository:string|null; ready:boolean; expired:boolean; trial?:boolean; trialRemovesAt?:string|null;
  // createdBy: the GitHub user (project creator) who made it; sent to the owner only.
  createdBy?:string|null;
  // Operations running on this project now (scoped locks): branch null means the whole project.
  activity?:Activity[];
  // In a creator's own GitHub account whose Connect GitHub token is gone (never connected, or refused by GitHub).
  githubDisconnected?:boolean;
  githubReconnect?:boolean;
  odooVersion:string; odooEdition:string; branch:string; host:string; provisioning:boolean; revision:string; message:string; expiresAt:string; connect:boolean; building:boolean; deleting:boolean; staging:Project[]; canShell:boolean; canMonitor:boolean; canDelete:boolean; canDeleteBranches?:boolean; canForkStaging:boolean; sftpAccessSettings?:boolean;
  // Change Production branch: offered to administrators; the running or recently finished change.
  canChangeProduction?:boolean; productionChange?:ProductionChange|null;
  // Live Development instances (Odoo.sh style), one per Development branch that has one running.
  development?:DevelopmentInstance[];
}
export interface BranchDevelopment {onCommit:'build'|'update'|'none';modulePolicy:'all'|'standard'|'selected'|'none';modules:string[];tests:'modules'|'off'|'tags';testTags:string}
export function parseBranchDevelopment(value:unknown):Record<string,BranchDevelopment>{
 if(!value||typeof value!=='object'||Array.isArray(value))return {};
 const result:Record<string,BranchDevelopment>={};
 for(const [branch,raw] of Object.entries(value as Record<string,unknown>)){
  if(!raw||typeof raw!=='object')continue;const d=raw as Record<string,unknown>;
  result[branch]={onCommit:d.onCommit==='none'||d.onCommit==='update'?d.onCommit:'build',modulePolicy:['all','standard','selected','none'].includes(String(d.modulePolicy))?d.modulePolicy as BranchDevelopment['modulePolicy']:'all',
   modules:Array.isArray(d.modules)?d.modules.filter((v):v is string=>typeof v==='string'&&/^[A-Za-z_][A-Za-z0-9_]{0,99}$/.test(v)):[],
   tests:d.tests==='off'||d.tests==='tags'?d.tests:'modules',testTags:typeof d.testTags==='string'?d.testTags:''};
 }
 return result;
}
export interface DevelopmentInstance {odooVersion?:string;branch:string;name:string;host:string;revision:string;message:string;builtAt:string|null;expiresAt:string|null;ready:boolean;stopped:boolean;connect:boolean;canShell:boolean;canLogs:boolean}
// Odoo versions a Development branch may choose (Branch Settings), and the branches that chose one.
export interface ReleaseChoice {id:string;version:string}
const releaseChoice=(v:unknown):ReleaseChoice|null=>{if(!v||typeof v!=='object')return null;const d=v as Record<string,unknown>;return typeof d.id==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(d.id)&&typeof d.version==='string'&&/^[0-9]{1,2}\.[0-9]$/.test(d.version)?{id:d.id,version:d.version}:null;};
export function parseReleaseChoices(value:unknown):ReleaseChoice[]{return Array.isArray(value)?value.flatMap(v=>{const c=releaseChoice(v);return c?[c]:[];}):[];}
export function parseBranchReleases(value:unknown):Record<string,ReleaseChoice>{
  const result:Record<string,ReleaseChoice>={};
  if(value&&typeof value==='object'&&!Array.isArray(value))for(const [name,v] of Object.entries(value as Record<string,unknown>)){const c=releaseChoice(v);if(c&&branchName(name))result[name]=c;}
  return result;
}
export function parseDevelopment(value:unknown):DevelopmentInstance[]{
  if(!Array.isArray(value))return [];
  return value.flatMap(v=>{
    if(!v||typeof v!=='object')return [];const d=v as Record<string,unknown>;
    if(!branchName(d.branch)||typeof d.name!=='string'||!/^[a-z0-9][a-z0-9-]{0,62}$/.test(d.name)||typeof d.host!=='string'||!/^[a-z0-9.-]{1,253}$/.test(d.host))return [];
    return [{branch:d.branch,name:d.name,host:d.host,odooVersion:typeof d.odooVersion==='string'&&/^[0-9]{1,2}\.[0-9]$/.test(d.odooVersion)?d.odooVersion:undefined,revision:typeof d.revision==='string'&&/^[a-f0-9]{40}$/.test(d.revision)?d.revision:'',message:typeof d.message==='string'?d.message.slice(0,300):'',
      builtAt:typeof d.builtAt==='string'&&Number.isFinite(Date.parse(d.builtAt))?d.builtAt:null,expiresAt:typeof d.expiresAt==='string'&&Number.isFinite(Date.parse(d.expiresAt))?d.expiresAt:null,ready:d.ready===true,stopped:d.stopped===true,connect:d.connect===true,canShell:d.canShell===true,canLogs:d.canLogs===true}];
  });
}
// accounts: offered only for repositories on these GitHub accounts (for example Odoo 10, OdooTec only).
export interface OdooRelease {id:string;version:string;edition:string;accounts?:string[]}
// creator: set for a project creator (not the owner): new repositories only, up to maxProjects.
// trial: self-service free trial without a code (days, how many, which release IDs).
export interface TrialAllowance {days:number;maxProjects:number;used:number;releases:string[]}
// github: the Odoo.sh model, where projects live in the creator's own GitHub account once connected.
export interface CreatorAllowance {maxProjects:number;used:number;trial?:TrialAllowance|null;github?:{connected:boolean}|null}
export interface Catalog {creator?:CreatorAllowance|null;odooReleases:OdooRelease[];configured:boolean;user:string|null;administrator:boolean;saasSubscriptions?:boolean;saasRuntime?:boolean;saasShell?:boolean;createEnabled:boolean;projects:Project[]}
const object=(x:unknown):Record<string,unknown>=>{if(!x||typeof x!=='object'||Array.isArray(x))throw Error('The Projects API returned an unexpected response.');return x as Record<string,unknown>;};
const text=(x:unknown,fallback='')=>typeof x==='string'?x:fallback;
export function githubRepository(value:unknown):string|null{
  if(typeof value!=='string')return null;
  try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='github.com'&&!u.username&&!u.password&&!u.port&&/^\/[\w.-]+\/[\w.-]+\/?$/.test(u.pathname)&&!u.search&&!u.hash?u.href:null;}catch{return null;}
}
export function parseCatalog(value:unknown):Catalog {
  const data=object(value);if(!Array.isArray(data.projects))throw Error('The Projects API returned an unexpected response.');
  const parseProject=(value:unknown,stage=false):Project=>{
    const p=object(value),name=text(p.name);if(!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,100}$/.test(name))throw Error('The Projects API returned an invalid project name.');
    return {saasManaged:p.saasManaged===true,role:p.role==='developer'?'developer':p.role==='admin'?'admin':undefined,httpWorkers:typeof p.httpWorkers==='number'&&[0,2,3,4].includes(p.httpWorkers)?Number(p.httpWorkers):null,workerLimits:parseWorkerLimits(p.workerLimits),workerLimitDefaults:parseWorkerLimits(p.workerLimitDefaults),podMemoryMiB:typeof p.podMemoryMiB==='number'&&Number.isInteger(p.podMemoryMiB)&&p.podMemoryMiB>0?p.podMemoryMiB:null,cronThreads:typeof p.cronThreads==='number'&&Number.isInteger(p.cronThreads)&&p.cronThreads>=0?p.cronThreads:0,developmentModulePolicy:['all','standard','selected','none'].includes(String(p.developmentModulePolicy))?p.developmentModulePolicy as 'all'|'standard'|'selected'|'none':'all',developmentOnCommit:p.developmentOnCommit==='none'||p.developmentOnCommit==='update'?p.developmentOnCommit:'build',developmentTests:p.developmentTests==='off'||p.developmentTests==='tags'?p.developmentTests:'modules',developmentTestTags:typeof p.developmentTestTags==='string'?p.developmentTestTags:'',developmentBranchSettings:stage?{}:parseBranchDevelopment(p.developmentBranchSettings),releaseChoices:stage?[]:parseReleaseChoices(p.releaseChoices),branchReleases:stage?{}:parseBranchReleases(p.branchReleases),developmentDemoData:p.developmentDemoData!==false,idleStopped:p.idleStopped===true,idleStoppedAt:typeof p.idleStoppedAt==='string'?p.idleStoppedAt:null,idleResuming:p.idleResuming===true,idleStopsAt:typeof p.idleStopsAt==='string'?p.idleStopsAt:null,idleDays:typeof p.idleDays==='number'&&p.idleDays>0?p.idleDays:90,developmentModules:Array.isArray(p.developmentModules)?p.developmentModules.filter((v):v is string=>typeof v==='string'&&/^[A-Za-z_][A-Za-z0-9_]{0,99}$/.test(v)):[],name,displayName:text(p.displayName,name),repository:githubRepository(p.repository),ready:p.ready===true,expired:p.expired===true,trial:p.trial===true,createdBy:typeof p.createdBy==='string'&&/^[A-Za-z0-9-]{1,39}$/.test(p.createdBy)?p.createdBy:null,activity:parseActivity(p.activity),githubDisconnected:p.githubDisconnected===true,githubReconnect:p.githubDisconnected===true&&p.githubReconnect===true,trialRemovesAt:typeof p.trialRemovesAt==='string'&&Number.isFinite(Date.parse(p.trialRemovesAt))?p.trialRemovesAt:null,odooVersion:text(p.odooVersion,'20.0'),odooEdition:text(p.odooEdition,'Community'),branch:text(p.branch,'main'),host:text(p.host),provisioning:p.provisioning===true,revision:text(p.revision),message:text(p.message),expiresAt:text(p.expiresAt),connect:p.connect===true,building:p.building===true,deleting:p.deleting===true,canShell:p.canShell===true,canMonitor:p.canMonitor===true,canDelete:p.canDelete===true,canDeleteBranches:p.canDeleteBranches===true,canForkStaging:p.canForkStaging===true,canChangeProduction:p.canChangeProduction===true,productionChange:stage?null:parseProductionChange(p.productionChange),sftpAccessSettings:p.sftpAccessSettings===true,staging:!stage&&Array.isArray(p.staging)?p.staging.map(v=>parseProject(v,true)):[],development:stage?[]:parseDevelopment(p.development)};
  };
  const projects=data.projects.map(v=>parseProject(v));
  const odooReleases=Array.isArray(data.odooReleases)?data.odooReleases.map(value=>{const r=object(value),accounts=Array.isArray(r.accounts)?r.accounts.filter((a):a is string=>typeof a==='string'&&a!==''):null;return {id:text(r.id),version:text(r.version),edition:text(r.edition),...(accounts&&{accounts})};}).filter(r=>r.id&&r.version&&r.edition):[];
  const c=data.creator&&typeof data.creator==='object'?data.creator as Record<string,unknown>:null;
  const t=c?.trial&&typeof c.trial==='object'?c.trial as Record<string,unknown>:null;
  const trial=t&&Number.isInteger(t.days)&&Number(t.days)>0&&Number.isInteger(t.maxProjects)&&Number(t.maxProjects)>0&&Number.isInteger(t.used)&&Number(t.used)>=0&&Array.isArray(t.releases)?{days:Number(t.days),maxProjects:Number(t.maxProjects),used:Number(t.used),releases:t.releases.filter((r):r is string=>typeof r==='string')}:null;
  const creator=c&&Number.isInteger(c.maxProjects)&&Number.isInteger(c.used)&&Number(c.maxProjects)>0&&Number(c.used)>=0?{maxProjects:Number(c.maxProjects),used:Number(c.used),...(trial&&{trial}),...(c.github&&typeof c.github==='object'?{github:{connected:(c.github as Record<string,unknown>).connected===true}}:{})}:null;
  return {creator,odooReleases,configured:data.configured===true,user:typeof data.user==='string'&&data.user?data.user:null,administrator:data.administrator===true,saasSubscriptions:data.saasSubscriptions===true,saasRuntime:data.saasRuntime===true,saasShell:data.saasShell===true,createEnabled:data.createEnabled===true,projects};
}
// Search matches the project name and, for the owner, the GitHub user who created it.
export const visibleProjects=(catalog:Catalog,query:string)=>{const q=query.trim().toLocaleLowerCase();
  return catalog.projects.filter(p=>!p.saasManaged&&p.repository&&(p.displayName.toLocaleLowerCase().includes(q)||Boolean(p.createdBy&&p.createdBy.toLocaleLowerCase().includes(q))));};
// The owner's Projects page: their own projects first, then those GitHub users created.
export const projectGroups=(projects:Project[])=>({own:projects.filter(p=>!p.createdBy),users:projects.filter(p=>p.createdBy)});
export const projectHref=(name:string)=>'/projects?'+new URLSearchParams({project:name});
export const projectStatus=(project:Project)=>project.expired?'Suspended':project.ready?'Ready':'Pending';
// Staging idle stop wording (dates in UTC, e.g. 15 Feb 2027).
export const idleDate=(value:string|null)=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}):'';
export const idleStoppedLabel=(e:Project)=>'Stopped: no builds for '+e.idleDays+' days (since '+idleDate(e.idleStoppedAt)+'). Data is kept.';
export const idleStopsLabel=(e:Project)=>e.idleStopsAt?'Stops on '+idleDate(e.idleStopsAt)+' if there are no new builds':'';
// The creator's note under Create New: free trial, subscription code and the GitHub connection.
export function creatorNote(creator:CreatorAllowance):string{
  const t=creator.trial,parts:string[]=[];
  if(t&&t.used<t.maxProjects)parts.push('Start with a free '+t.days+'-day trial, or enter a subscription code from OdooTec for a full subscription.');
  else if(t)parts.push('Your free trial is used. Each new project needs a subscription code from OdooTec.');
  else parts.push('Each new project needs a subscription code from OdooTec.');
  if(creator.github&&!creator.github.connected)parts.push('Connect your GitHub account in Create New: your project lives in your own repository.');
  return parts.join(' ');
}

export interface Activity {branch:string|null;label:string;by:string|null;since:string}
export function parseActivity(value:unknown):Activity[]{
  if(!Array.isArray(value))return [];
  return value.slice(0,20).flatMap(item=>{
    const a=item as Record<string,unknown>;
    if(!a||typeof a.label!=='string'||!a.label||a.label.length>120)return [];
    return [{branch:typeof a.branch==='string'&&a.branch.length<=255?a.branch:null,label:a.label,
      by:typeof a.by==='string'&&/^[A-Za-z0-9-]{1,39}$/.test(a.by)?a.by:null,
      since:typeof a.since==='string'&&Number.isFinite(Date.parse(a.since))?a.since:''}];
  });
}
export const activityText=(a:Activity)=>(a.by||'The platform')+' is '+a.label;
// What a new action on this branch (or, with no branch, on the project) would wait for; not the viewer's own work.
export function blockingActivity(project:Project,branch:string|null,account=''){
  return (project.activity||[]).filter(a=>!account||a.by?.toLowerCase()!==account.toLowerCase())
    .filter(a=>!branch||!a.branch||a.branch===branch);
}
