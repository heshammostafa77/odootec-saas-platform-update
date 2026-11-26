// Production "Roll back this update" (code only): the portal adds a commit on the Production branch with the
// files of the revision that served before the latest successful update; it then builds like any push.
import {object, type Build} from './branch-history.ts';
import type {Fetcher} from './create-project.ts';
import {BranchUncertain} from './branch-actions.ts';

export interface RollbackPreview {project:string;branch:string;buildId:string;from:string;fromMessage:string;deployedAt:string;to:string;toMessage:string;
 files:{name:string;status:string}[];filesMayBeTruncated:boolean}
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v);
const text=(v:unknown)=>typeof v==='string'?v:'';

export function parseRollback(value:unknown):RollbackPreview{
 const d=object(value);
 if(typeof d.project!=='string'||typeof d.branch!=='string'||!sha(d.from)||!sha(d.to)||d.from===d.to)throw Error('The rollback preview is unavailable.');
 return {project:d.project,branch:d.branch,buildId:text(d.buildId),from:d.from,fromMessage:text(d.fromMessage),deployedAt:text(d.deployedAt),to:d.to,toMessage:text(d.toMessage),
  files:Array.isArray(d.files)?d.files.flatMap(f=>{const file=object(f);return typeof file.name==='string'?[{name:file.name,status:text(file.status)}]:[];}).slice(0,300):[],
  filesMayBeTruncated:d.filesMayBeTruncated===true};
}

// The Roll back action is shown on the newest successful Production build only; the server decides whether
// it is allowed (and says why not, e.g. the update upgraded modules).
export function rollbackCandidate(builds:Build[],production:string):Build|undefined{
 return builds.filter(b=>b.branch===production&&b.environmentType==='production').sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).find(b=>b.phase==='succeeded');
}

export async function rollbackProduction(preview:RollbackPreview,fetcher:Fetcher=fetch){
 const p=parseRollback(preview);let response:Response,d:Record<string,unknown>;
 try{
  response=await fetcher('/api/project-rollback?'+new URLSearchParams({project:p.project,from:p.from,to:p.to}),{method:'POST',credentials:'same-origin',
   headers:{'X-HMLAB-Project':'1','X-HMLAB-Confirm-Project':p.project,Accept:'application/json'},signal:AbortSignal.timeout(120000)});
  if(!response.headers.get('content-type')?.includes('application/json'))throw Error();
  d=object(await response.json());
 }catch{throw new BranchUncertain('The result could not be confirmed. Check GitHub and Builds before trying again. Nothing will be repeated automatically.');}
 if(response.status>=400&&response.status<500)throw Error(typeof d.error==='string'?d.error:'The portal refused the rollback.');
 if(!response.ok||d.rolledBack!==true||!sha(d.sha))throw new BranchUncertain('The result could not be confirmed. Check GitHub and Builds before trying again.');
 return {sha:d.sha,queued:d.queued===true};
}
