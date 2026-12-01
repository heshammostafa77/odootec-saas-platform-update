import {object} from './branch-history.ts';
import {workerLimitParams,type WorkerLimits} from './worker-limits.ts';
import {validHost,validProjectName,type Fetcher} from './create-project.ts';
export class SettingsUncertain extends Error{}
export interface SftpAccess {
  clientIPs:string[];
  environments:string[];
  branches:{id:string;branch:string;production:boolean}[];
  revision:string;
}
export function parseSftpAccess(value:unknown):SftpAccess {
  const data=object(value);
  if(!Array.isArray(data.clientIPs)||!data.clientIPs.every(ip=>typeof ip==='string')||
      !Array.isArray(data.environments)||!data.environments.every(id=>typeof id==='string')||
      !Array.isArray(data.branches)||typeof data.revision!=='string')throw Error('SSH access settings are unavailable.');
  const branches=data.branches.map(value=>{
    const branch=object(value);
    if(typeof branch.id!=='string'||typeof branch.branch!=='string'||typeof branch.production!=='boolean')
      throw Error('Invalid SSH environment details.');
    return {id:branch.id,branch:branch.branch,production:branch.production};
  });
  return {clientIPs:data.clientIPs,environments:data.environments,branches,revision:data.revision};
}
export const sftpAccessUrl=(project:string)=>'/api/project-ssh-access?'+new URLSearchParams({project});
export function saveSftpAccess(project:string,revision:string,clientIPs:string,environments:string[],fetcher:Fetcher=fetch) {
  const ips=clientIPs.split(/[\s,]+/).filter(Boolean);
  return request(sftpAccessUrl(project),'PATCH',{'Content-Type':'application/json'},data=>{
    parseSftpAccess(data);
    return true;
  },fetcher,JSON.stringify({revision,clientIPs:ips,environments}));
}
const uncertain=()=>new SettingsUncertain('The portal could not confirm the change. Check project status before retrying. This request will not be repeated automatically.');
export interface StorageData {database:{bytes:number;sampledAt:number}|null;attachments:{bytes:number;sampledAt:number}|null;provisioned:string;instances:number|null}
export function parseStorage(value:unknown):StorageData{const d=object(value);const metric=(value:unknown)=>{if(!value)return null;const m=object(value);return typeof m.bytes==='number'&&Number.isFinite(m.bytes)&&m.bytes>=0&&typeof m.sampledAt==='number'&&Number.isFinite(m.sampledAt)?{bytes:m.bytes,sampledAt:m.sampledAt}:null;};return {database:metric(d.database),attachments:metric(d.attachments),provisioned:typeof d.provisioned==='string'?d.provisioned:'Unavailable',instances:typeof d.instances==='number'&&Number.isSafeInteger(d.instances)&&d.instances>0?d.instances:null};}
async function request(url:string,method:string,headers:Record<string,string>,verify:(data:Record<string,unknown>)=>boolean,fetcher:Fetcher,body?:string){let response:Response,d:Record<string,unknown>;try{response=await fetcher(url,{method,credentials:'same-origin',headers:{'X-HMLAB-Project':'1',Accept:'application/json',...headers},signal:AbortSignal.timeout(120000),body});if(!response.headers.get('content-type')?.includes('application/json'))throw uncertain();d=object(await response.json());}catch{throw uncertain();}if(response.status>=400&&response.status<500)throw Error(typeof d.error==='string'?d.error:'The portal refused the change.');if(!response.ok||!verify(d))throw uncertain();return d;}
export function renameProject(project:string,name:string,fetcher:Fetcher=fetch){if(!validProjectName(name))throw Error('Use up to 30 lowercase letters, numbers or hyphens. Start and end with a letter or number.');return request('/api/projects?'+new URLSearchParams({project,rename:name}),'PATCH',{},d=>typeof d.host==='string'&&validHost(d.host),fetcher);}
export function setWorkers(project:string,workers:number,limits?:WorkerLimits|null,fetcher:Fetcher=fetch,cronThreads?:number,allowQueuedMail=false){if(![0,2,3,4].includes(workers))throw Error('Choose threaded mode or 2 to 4 HTTP workers.');if(cronThreads!==undefined&&![0,1,2].includes(cronThreads))throw Error('Choose 0 to 2 cron workers.');return request('/api/projects?'+new URLSearchParams({project,workers:String(workers),...(cronThreads!==undefined&&{cronThreads:String(cronThreads)}),...(allowQueuedMail&&{allowQueuedMail:'true'}),...(workers&&limits?workerLimitParams(limits):{})}),'PATCH',{},d=>d.workers===workers&&(cronThreads===undefined||d.cronThreads===cronThreads),fetcher);}
export interface DevelopmentOptions{onCommit:'build'|'update'|'none';modulePolicy:'all'|'standard'|'selected'|'none';modules:string;tests:'modules'|'off'|'tags';testTags:string}
// Mirrors development-settings.mjs: technical module names, and test tags in Odoo's syntax only.
const TEST_TAG=/^-?(?:[A-Za-z_]\w*)?(?:\/[A-Za-z_]\w*)?(?::[A-Za-z_]\w*)?(?:\.[A-Za-z_]\w*)?(?:\[[A-Za-z0-9_.,:=/-]*\])?$/;
export function developmentParams(o:DevelopmentOptions):Record<string,string>{
 const names=[...new Set(o.modules.split(',').map(v=>v.trim()).filter(Boolean))];
 if(!['build','update','none'].includes(o.onCommit))throw Error('Choose what happens on new commits.');
 if(!['all','standard','selected','none'].includes(o.modulePolicy)||names.length>100||names.some(v=>!/^[A-Za-z_][A-Za-z0-9_]{0,99}$/.test(v))||o.modulePolicy==='selected'&&!names.length)throw Error('Choose a valid policy and module technical names.');
 const tests=o.modulePolicy==='standard'?'off':o.tests;
 const tags=(o.testTags.match(/(?:[^,[]|\[[^\]]*\])+/g)||[]).map(v=>v.trim()).filter(Boolean);
 if(tests==='tags'&&(!tags.length||tags.length>50||tags.some(v=>v==='-'||!TEST_TAG.test(v))))throw Error('Enter valid test tags, for example /my_module or :TestSales.');
 return {developmentOnCommit:o.onCommit,developmentModulePolicy:o.modulePolicy,developmentModules:o.modulePolicy==='selected'?names.join(','):'',developmentTests:tests,developmentTestTags:tests==='tags'?tags.join(','):''};
}
export function setDevelopment(project:string,options:DevelopmentOptions,demoData=true,fetcher:Fetcher=fetch){const params=developmentParams(options);return request('/api/projects?'+new URLSearchParams({project,...params,developmentDemoData:String(demoData)}),'PATCH',{},d=>d.developmentModulePolicy===params.developmentModulePolicy&&d.developmentOnCommit===params.developmentOnCommit&&d.developmentDemoData===demoData,fetcher);}
// One Development branch's own settings, or back to the project defaults (options null).
export function setBranchDevelopment(project:string,branch:string,options:DevelopmentOptions|null,fetcher:Fetcher=fetch){const params:Record<string,string>=options?developmentParams(options):{useDefaults:'true'};return request('/api/projects?'+new URLSearchParams({project,branch,...params}),'PATCH',{},d=>d.branch===branch&&d.useDefaults===(options===null),fetcher);}
// One Development branch's Odoo version: a release id offered for the project, or 'inherit' to follow Production again.
export function setBranchRelease(project:string,branch:string,release:string,fetcher:Fetcher=fetch){if(!/^[a-z0-9][a-z0-9-]{0,63}$/.test(release))throw Error('Choose an Odoo version.');return request('/api/projects?'+new URLSearchParams({project,branch,branchRelease:release}),'PATCH',{},d=>d.branch===branch&&(release==='inherit'?d.inherit===true:d.odooRelease===release),fetcher);}
export function removeProject(project:string,confirmation:string,fetcher:Fetcher=fetch){if(confirmation!==project)throw Error('Type the exact project identifier to confirm deletion.');return request('/api/projects?'+new URLSearchParams({project}),'DELETE',{'X-HMLAB-Confirm-Project':confirmation},d=>d.deleted===project||d.deleting===project,fetcher);}
export function removeStaging(project:string,branch:string,productionBranch:string,confirmation:string,fetcher:Fetcher=fetch){if(branch===productionBranch||confirmation!==branch)throw Error('Type the exact Staging branch name. Production cannot be deleted here.');return request('/api/staging-environment?'+new URLSearchParams({project,branch}),'DELETE',{'X-HMLAB-Confirm-Staging':confirmation},d=>typeof d.message==='string'&&d.message.includes('Staging deleted'),fetcher);}
export function resumeStaging(project:string,branch:string,fetcher:Fetcher=fetch){return request('/api/staging-environment?'+new URLSearchParams({project,branch,action:'resume'}),'POST',{},d=>typeof d.message==='string',fetcher);}
export interface RuntimeView{current:{cronThreads:number;smtpEgress:boolean};target:{cronThreads:number;smtpEgress:boolean};restartsOdoo:boolean;database:{overdueCrons:number;mailServers:number;queuedMail:number};warnings:string[];refusals:string[]}
const count=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:0;
const runtimeState=(v:unknown)=>{const o=object(v);return {cronThreads:count(o.cronThreads),smtpEgress:o.smtpEgress===true};};
const texts=(v:unknown)=>Array.isArray(v)?v.filter((x):x is string=>typeof x==='string'):[];
export function parseRuntime(value:unknown):RuntimeView{const d=object(value),db=object(d.database);return {current:runtimeState(d.current),target:runtimeState(d.target),restartsOdoo:d.restartsOdoo===true,database:{overdueCrons:count(db.overdueCrons),mailServers:count(db.mailServers),queuedMail:count(db.queuedMail)},warnings:texts(d.warnings),refusals:texts(d.refusals)};}
export const runtimeUrl=(project:string,target?:{cronThreads?:number;smtpEgress?:boolean})=>'/api/project-runtime?'+new URLSearchParams({project,...(target?.cronThreads!==undefined&&{cronThreads:String(target.cronThreads)}),...(target?.smtpEgress!==undefined&&{smtpEgress:target.smtpEgress?'on':'off'})});
// Outgoing mail only: cron workers are set with the HTTP workers (setWorkers), so a stale cron value is never sent back.
export function applyMail(project:string,smtpEgress:boolean,allowQueuedMail:boolean,fetcher:Fetcher=fetch){return request(runtimeUrl(project),'POST',{'Content-Type':'application/json'},d=>d.applied===true&&typeof d.message==='string',fetcher,JSON.stringify({smtpEgress,allowQueuedMail}));}

// Project Settings → Production size (/api/project-size).
export interface SizePreset {id:string;label:string;cpu:string;memoryMiB:number}
export interface SizeDisk {id:'database'|'rollback';label:string;sizeGiB:number;usedBytes:number|null;growable:boolean;node:string|null;freeGiB:number|null;networkStorage:boolean}
export interface SizeView {size:{preset:string;cpuMillis:number;memoryMiB:number};presets:SizePreset[];node:string|null;freeMemoryMiB:number|null;readOnly:boolean;staging:boolean;disks:SizeDisk[]}
const finite=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?v:null;
export function parseSize(value:unknown):SizeView{
 const d=object(value),size=object(d.size);
 if(typeof size.preset!=='string'||!Array.isArray(d.presets)||!Array.isArray(d.disks))throw Error('The portal returned an unexpected Production size.');
 return {size:{preset:size.preset,cpuMillis:finite(size.cpuMillis)??0,memoryMiB:finite(size.memoryMiB)??0},
  presets:d.presets.map(object).filter(p=>typeof p.id==='string'&&typeof p.label==='string'&&typeof p.cpu==='string'&&typeof p.memoryMiB==='number')
   .map(p=>({id:p.id as string,label:p.label as string,cpu:p.cpu as string,memoryMiB:p.memoryMiB as number})),
  node:typeof d.node==='string'?d.node:null,freeMemoryMiB:finite(d.freeMemoryMiB),readOnly:d.readOnly===true,staging:d.staging===true,
  disks:d.disks.map(object).filter(x=>(x.id==='database'||x.id==='rollback')&&typeof x.label==='string'&&typeof x.sizeGiB==='number')
   .map(x=>({id:x.id as 'database'|'rollback',label:x.label as string,sizeGiB:x.sizeGiB as number,usedBytes:finite(x.usedBytes),growable:x.growable===true,
    node:typeof x.node==='string'?x.node:null,freeGiB:finite(x.freeGiB),networkStorage:x.networkStorage===true}))};
}
// environment: a Staging environment name (its disks only); omitted for Production.
export const sizeUrl=(project:string,environment?:string)=>'/api/project-size?'+new URLSearchParams({project,...(environment&&{environment})});
export function applySize(project:string,size:string,fetcher:Fetcher=fetch){
 return request(sizeUrl(project),'POST',{'Content-Type':'application/json'},d=>typeof d.message==='string',fetcher,JSON.stringify({size}));
}
export function growDisk(project:string,disk:string,sizeGiB:number,fetcher:Fetcher=fetch,environment?:string){
 if(!Number.isInteger(sizeGiB)||sizeGiB<1)throw Error('Choose a whole number of GiB.');
 return request(sizeUrl(project,environment),'POST',{'Content-Type':'application/json'},d=>d.sizeGiB===sizeGiB,fetcher,JSON.stringify({disk,sizeGiB}));
}
// Trial → subscription: a project Admin applies a SUB- code to a free trial project.
export const validSubscriptionCode=(code:string)=>/^SUB-[A-F0-9]{24}$/.test(code.trim().toUpperCase());
export async function applySubscriptionCode(project:string,code:string,fetcher:Fetcher=fetch){
 const value=code.trim().toUpperCase();if(!validSubscriptionCode(value))throw Error('Enter a valid subscription code.');
 return request('/api/project-subscription?'+new URLSearchParams({project}),'POST',{'Content-Type':'application/json'},d=>typeof d.expiresAt==='string',fetcher,JSON.stringify({code:value}));
}
