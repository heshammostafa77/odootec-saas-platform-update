// Production "Roll back this update". Code only: the portal adds a commit on the Production branch with the files
// of the revision that served before the latest successful update; it then builds like any push. Code and data:
// the portal restores the update's Before update backup and deploys that previous revision (follow it in Backups),
// then adds the same commit on GitHub.
import {object, type Build} from './branch-history.ts';
import type {Fetcher} from './create-project.ts';
import {BranchUncertain} from './branch-actions.ts';

export type RollbackMode='code'|'data';
export interface RollbackBackup{id:string;createdAt:string;size:number}
export interface RollbackPreview {project:string;branch:string;buildId:string;from:string;fromMessage:string;deployedAt:string;to:string;toMessage:string;
 files:{name:string;status:string}[];filesMayBeTruncated:boolean;codeOnly:boolean;codeOnlyReason:string;data?:RollbackBackup;dataReason:string}
export type RollbackResult={mode:'code';sha:string;queued:boolean}|{mode:'data';operation:string};
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const text=(v:unknown)=>typeof v==='string'?v:'';

function backup(value:unknown):RollbackBackup|undefined{
 if(!value||typeof value!=='object')return undefined;const b=object(value);
 return typeof b.id==='string'&&/^[a-z0-9-]{1,63}$/.test(b.id)?{id:b.id,createdAt:text(b.createdAt),size:Number.isSafeInteger(b.size)?Number(b.size):0}:undefined;
}

export function parseRollback(value:unknown):RollbackPreview{
 const d=object(value);
 if(typeof d.project!=='string'||typeof d.branch!=='string'||!sha(d.from)||!sha(d.to)||d.from===d.to)throw Error('The rollback preview is unavailable.');
 const data=backup(d.data),codeOnly=d.codeOnly!==false;
 if(!codeOnly&&!data)throw Error('The rollback preview is unavailable.');
 return {project:d.project,branch:d.branch,buildId:text(d.buildId),from:d.from,fromMessage:text(d.fromMessage),deployedAt:text(d.deployedAt),to:d.to,toMessage:text(d.toMessage),
  files:Array.isArray(d.files)?d.files.flatMap(f=>{const file=object(f);return typeof file.name==='string'?[{name:file.name,status:text(file.status)}]:[];}).slice(0,300):[],
  filesMayBeTruncated:d.filesMayBeTruncated===true,codeOnly,codeOnlyReason:text(d.codeOnlyReason),...(data&&{data}),dataReason:text(d.dataReason)};
}

// "Data written since 26 Nov, 08:55 (2 h 5 min ago) will be lost."
export function dataLoss(backup:RollbackBackup,now=Date.now()):string{
 const at=Date.parse(backup.createdAt);if(!Number.isFinite(at))return 'Data written since the Before update backup will be lost.';
 const minutes=Math.max(0,Math.round((now-at)/60000)),hours=Math.floor(minutes/60),days=Math.floor(hours/24);
 const ago=days>=1?days+' day'+(days===1?'':'s'):hours>=1?hours+' h '+(minutes%60)+' min':minutes+' minute'+(minutes===1?'':'s');
 return 'Data written since '+new Date(at).toLocaleString()+' ('+ago+' ago) will be lost.';
}

// The Roll back action is shown on the newest successful Production build only; the server decides whether
// it is allowed (and says why not, e.g. the update upgraded modules and has no Before update backup).
export function rollbackCandidate(builds:Build[],production:string):Build|undefined{
 return builds.filter(b=>b.branch===production&&b.environmentType==='production').sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).find(b=>b.phase==='succeeded');
}

export async function rollbackProduction(preview:RollbackPreview,fetcher:Fetcher=fetch,mode:RollbackMode='code'):Promise<RollbackResult>{
 const p=parseRollback(preview);let response:Response,d:Record<string,unknown>;
 if(mode==='data'&&!p.data)throw Error('Code and data is not available for this update.');
 const query={project:p.project,from:p.from,to:p.to,...(mode==='data'&&p.data&&{mode:'data',backup:p.data.id})};
 try{
  response=await fetcher('/api/project-rollback?'+new URLSearchParams(query),{method:'POST',credentials:'same-origin',
   headers:{'X-HMLAB-Project':'1','X-HMLAB-Confirm-Project':p.project,Accept:'application/json'},signal:AbortSignal.timeout(120000)});
  if(!response.headers.get('content-type')?.includes('application/json'))throw Error();
  d=object(await response.json());
 }catch{throw new BranchUncertain('The result could not be confirmed. Check GitHub, Builds and Backups before trying again. Nothing will be repeated automatically.');}
 if(response.status>=400&&response.status<500)throw Error(typeof d.error==='string'?d.error:'The portal refused the rollback.');
 if(mode==='data'){
  if(!response.ok||d.restoring!==true||typeof d.operation!=='string'||!/^import-[a-z0-9-]{1,55}$/.test(d.operation))
   throw new BranchUncertain('The result could not be confirmed. Check Backups before trying again.');
  return {mode:'data',operation:d.operation};
 }
 if(!response.ok||d.rolledBack!==true||!sha(d.sha))throw new BranchUncertain('The result could not be confirmed. Check GitHub and Builds before trying again.');
 return {mode:'code',sha:d.sha,queued:d.queued===true};
}
