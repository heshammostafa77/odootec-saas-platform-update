import {object,validBranch} from './branch-history.ts';
import type {Fetcher} from './create-project.ts';
import {parseContract,parseProductionUpgrade} from './upgrade-data.ts';
import type {UpgradeContract} from './upgrade-data.ts';
import type {ProductionUpgradePreview} from './upgrade-data.ts';
export class BranchUncertain extends Error{}
export type BranchKind='production'|'staging'|'development';
export interface MergePreview {project:string;source:string;target:string;sourceType:string;targetType:BranchKind;baseSha:string;headSha:string;ahead:number;behind:number;checksPassed:boolean;commits:{id:string;message:string}[];files:{name:string;status:string;additions:number;deletions:number}[];filesMayBeTruncated:boolean}
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-fA-F0-9]{40,64}$/.test(v);
export function parseMerge(value:unknown):MergePreview{const d=object(value);if(typeof d.project!=='string'||typeof d.source!=='string'||typeof d.target!=='string'||d.source===d.target||!sha(d.baseSha)||!sha(d.headSha)||!Number.isSafeInteger(d.ahead)||Number(d.ahead)<0||!Number.isSafeInteger(d.behind)||Number(d.behind)<0||typeof d.checksPassed!=='boolean'||!['staging','development'].includes(String(d.sourceType))||d.targetType!==undefined&&!['production','staging','development'].includes(String(d.targetType))||!Array.isArray(d.commits)||!Array.isArray(d.files))throw Error('Invalid merge preview. Close and review again.');return {...d,targetType:(d.targetType as BranchKind|undefined)||'production',commits:d.commits.map(v=>{const c=object(v);if(!sha(c.id)||typeof c.message!=='string')throw Error('Invalid merge commit.');return {id:c.id,message:c.message};}),files:d.files.map(v=>{const f=object(v);if(typeof f.name!=='string'||typeof f.status!=='string'||!Number.isSafeInteger(f.additions)||!Number.isSafeInteger(f.deletions))throw Error('Invalid merge file.');return f;})} as MergePreview;}
export const validStagingName=(name:string,production:string)=>/^[a-zA-Z0-9][a-zA-Z0-9-]{0,47}$/.test(name)&&name!==production;
// Why a new Staging branch name cannot be used ('' when it can). `existing` is every branch the project knows
// (GitHub branches and Staging environments); a name that differs only in letter case counts as taken.
export function stagingNameProblem(name:string,production:string,existing:string[]=[]):string{
 if(!name)return '';
 if(name.length>48)return 'Use at most 48 characters.';
 if(!/^[a-zA-Z0-9]/.test(name))return 'Start with a letter or number.';
 if(!/^[a-zA-Z0-9-]+$/.test(name))return 'Use only letters, numbers and hyphens (no spaces, slashes, dots or underscores).';
 const taken=[production,...existing].find(b=>b.toLowerCase()===name.toLowerCase());
 if(taken===production)return production+' is the Production branch. Choose another name.';
 if(taken)return taken===name?'A branch named '+name+' already exists. Choose another name.':'A branch named '+taken+' already exists (only the letter case differs). Choose another name.';
 return '';
}
async function mutate(path:string,query:URLSearchParams,method:string,headers:Record<string,string>,verify:(d:Record<string,unknown>)=>boolean,fetcher:Fetcher){let response:Response,d:Record<string,unknown>;try{response=await fetcher(path+'?'+query,{method,credentials:'same-origin',headers:{'X-HMLAB-Project':'1',Accept:'application/json',...headers},signal:AbortSignal.timeout(120000)});if(!response.headers.get('content-type')?.includes('application/json'))throw Error();d=object(await response.json());}catch{throw new BranchUncertain('The result could not be confirmed. Check GitHub and Builds before retrying. No request will be repeated automatically.');}if(response.status>=400&&response.status<500)throw Error(typeof d.error==='string'?d.error:'The portal refused this action.');if(!response.ok||!verify(d))throw new BranchUncertain('The result could not be confirmed. Check GitHub and Builds before retrying.');return d;}
// Upgrade rehearsal (docs/BRANCH-ODOO-VERSIONS.md): a Staging at a newer Odoo version on an empty database, built from a Development branch.
export function createUpgradeRehearsal(project:string,source:string,branch:string,fetcher:Fetcher=fetch){if(!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,47}$/.test(branch))throw Error('Enter a name with up to 48 letters, numbers or hyphens.');if(!source)throw Error('Choose the Development branch.');return mutate('/api/project-upgrade-rehearsal',new URLSearchParams({project,source,branch}),'POST',{},d=>d.branch===branch,fetcher);}
// Odoo upgrade transfer (portal upgrade-transfer.mjs): one Production backup goes to Odoo as a TEST request. The data
// leaves the platform, so the person types the project name.
export function sendTestUpgrade(project:string,version:string,confirmation:string,fetcher:Fetcher=fetch){if(!/^[0-9]{1,2}\.[0-9]$/.test(version))throw Error('Choose an Odoo version.');if(confirmation!==project)throw Error('Type the exact project name to confirm.');return mutate('/api/project-upgrade-test',new URLSearchParams({project,version}),'POST',{'X-HMLAB-Confirm-Project':project},d=>typeof d.id==='string'&&d.target===version,fetcher);}
// The project's own Odoo subscription code for upgrades (portal POST/DELETE /api/project-upgrade-contract). Write-only:
// the code goes in the request body, never the address, and the portal answers only whether one is set.
export async function saveUpgradeCode(project:string,code:string|null,fetcher:Fetcher=fetch):Promise<UpgradeContract>{
 const value=code===null?null:code.trim();
 if(value!==null&&!/^[A-Za-z0-9][A-Za-z0-9._-]{5,127}$/.test(value))throw Error('Enter the Odoo subscription code: 6 to 128 letters, digits, dots, dashes or underscores.');
 let response:Response,d:Record<string,unknown>;
 try{response=await fetcher('/api/project-upgrade-contract?'+new URLSearchParams({project}),{method:value===null?'DELETE':'POST',credentials:'same-origin',
   headers:{'X-HMLAB-Project':'1',Accept:'application/json',...(value!==null&&{'Content-Type':'application/json'})},...(value!==null&&{body:JSON.stringify({code:value})}),signal:AbortSignal.timeout(60000)});
  if(!response.headers.get('content-type')?.includes('application/json'))throw Error();d=object(await response.json());}
 catch{throw new BranchUncertain('The result could not be confirmed. Reload the Upgrade tab to see whether a code is set.');}
 if(response.status>=400&&response.status<500)throw Error(typeof d.error==='string'?d.error:'The portal refused this action.');
 const contract=parseContract(d.contract);
 if(!response.ok||contract.set!==(value!==null))throw new BranchUncertain('The result could not be confirmed. Reload the Upgrade tab to see whether a code is set.');
 return contract;
}
// Loads a test upgrade's result into the rehearsal Staging (portal POST /api/project-upgrade-import). It is validated in
// isolation; the Staging's database is replaced only after the typed confirmation in that Staging's Backups tab.
export function loadUpgradedDatabase(project:string,transfer:string,branch:string,fetcher:Fetcher=fetch){if(!/^up-[0-9a-z-]{1,40}$/.test(transfer))throw Error('Choose a test upgrade.');if(!branch)throw Error('Create the rehearsal Staging first.');return mutate('/api/project-upgrade-import',new URLSearchParams({project,transfer,branch}),'POST',{},d=>typeof d.id==='string'&&d.branch===branch,fetcher);}
// Production upgrade (portal production-upgrade.mjs): starts from a reviewed preview; the person types the project name.
export async function reviewProductionUpgrade(project:string,fetcher:Fetcher=fetch){return parseProductionUpgrade(await mutate('/api/project-upgrade-production',new URLSearchParams({project}),'GET',{},d=>d.project===project,fetcher));}
export function upgradeProduction(project:string,preview:ProductionUpgradePreview,confirmation:string,fetcher:Fetcher=fetch){const p=parseProductionUpgrade(preview);if(p.project!==project)throw Error('Review a current preview first.');if(confirmation!==project)throw Error('Type the exact project name to confirm.');return mutate('/api/project-upgrade-production',new URLSearchParams({project,productionSha:p.productionSha,rehearsalSha:p.rehearsal.sha}),'POST',{'X-HMLAB-Confirm-Project':project},d=>typeof d.id==='string'&&d.phase==='upgrade_quiescing',fetcher);}
export function forkStaging(project:string,production:string,branch:string,fetcher:Fetcher=fetch){if(!validStagingName(branch,production))throw Error('Enter a different name with up to 48 letters, numbers or hyphens.');return mutate('/api/staging-fork',new URLSearchParams({project,source:production,branch}),'POST',{},d=>d.branch===branch,fetcher);}
export function createDevelopmentBranch(project:string,source:string,branch:string,release='inherit',fetcher:Fetcher=fetch){if(!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,47}$/.test(branch))throw Error('Enter a name with up to 48 letters, numbers or hyphens.');if(!source)throw Error('Choose the branch to create it from.');return mutate('/api/development-branch',new URLSearchParams({project,source,branch,...(release!=='inherit'&&{release})}),'POST',{},d=>d.branch===branch,fetcher);}
export function mergeCode(project:string,source:string,target:string,preview:MergePreview,fetcher:Fetcher=fetch){const p=parseMerge(preview);if(p.project!==project||p.source!==source||p.target!==target||!p.ahead||!p.checksPassed)throw Error('Review a current, eligible merge preview first.');return mutate('/api/project-merge',new URLSearchParams({project,source,target,baseSha:p.baseSha,headSha:p.headSha}),'POST',{'X-HMLAB-Confirm-Project':project},d=>d.project===project&&d.source===source&&d.target===target&&typeof d.merged==='boolean',fetcher);}
// Change Production branch (portal production-branch.mjs): a Development branch becomes the Production branch and
// Production keeps its database and address. The preview is read-only; the change needs its reviewed commits.
export interface ProductionChangePreview {project:string;current:string;currentSha:string;target:string;targetSha:string;checksPassed:boolean;ahead:number;behind:number;files:number;filesMayBeTruncated:boolean;host:string;backupDays:number}
export function parseProductionChangePreview(value:unknown):ProductionChangePreview{const d=object(value);if(typeof d.project!=='string'||typeof d.current!=='string'||typeof d.target!=='string'||!validBranch(d.current)||!validBranch(d.target)||d.current===d.target||!sha(d.currentSha)||!sha(d.targetSha)||typeof d.checksPassed!=='boolean'||!Number.isSafeInteger(d.ahead)||!Number.isSafeInteger(d.behind)||!Number.isSafeInteger(d.files)||!Number.isSafeInteger(d.backupDays))throw Error('Invalid preview. Close and review again.');return {project:d.project,current:d.current,currentSha:d.currentSha,target:d.target,targetSha:d.targetSha,checksPassed:d.checksPassed,ahead:Number(d.ahead),behind:Number(d.behind),files:Number(d.files),filesMayBeTruncated:d.filesMayBeTruncated===true,host:typeof d.host==='string'?d.host:'',backupDays:Number(d.backupDays)};}
export function changeProductionBranch(project:string,branch:string,preview:ProductionChangePreview,confirmation:string,fetcher:Fetcher=fetch){const p=parseProductionChangePreview(preview);if(p.project!==project||p.target!==branch||!p.checksPassed)throw Error('Review a current, eligible preview first.');if(confirmation!==project)throw Error('Type the exact project name to confirm.');return mutate('/api/project-production-branch',new URLSearchParams({project,branch,currentSha:p.currentSha,targetSha:p.targetSha}),'POST',{'X-HMLAB-Confirm-Project':project},d=>d.project===project&&d.target===branch&&d.changing===true,fetcher);}
export function deleteBranch(project:string,branch:string,production:string,confirmation:string,fetcher:Fetcher=fetch){if(!validBranch(branch)||branch===production||confirmation!==branch)throw Error('Type the exact non-Production branch name.');return mutate('/api/project-branch',new URLSearchParams({project,branch}),'DELETE',{'X-HMLAB-Confirm-Branch':confirmation},d=>typeof d.deletion==='string'&&typeof d.phase==='string',fetcher);}

// Where a Staging or Development branch may be merged: Production first, then the other Staging and
// Development branches. Production is never a merge source.
export interface MergeTarget {name:string;kind:'Production'|'Staging'|'Development'}
export function mergeTargets(project:{branch:string;staging:{branch:string}[]},source:string,development:string[]):MergeTarget[]{
  if(source===project.branch)return [];
  const staging=project.staging.map(s=>s.branch);
  const seen=new Set([source]);
  const add=(name:string,kind:MergeTarget['kind'])=>{if(!name||seen.has(name))return [];seen.add(name);return [{name,kind}];};
  return [...add(project.branch,'Production'),...staging.flatMap(b=>add(b,'Staging')),...development.flatMap(b=>add(b,'Development'))];
}
// The dialog's first choice: the branch it was dropped on, else a Staging branch, else a Development one. Production is
// preselected only when it is the only target, so code reaches Production only when someone picks it.
export function defaultMergeTarget(targets:MergeTarget[],requested?:string):string{
  return (targets.find(t=>t.name===requested)||targets.find(t=>t.kind==='Staging')||targets.find(t=>t.kind==='Development')||targets[0])?.name||'';
}
export function mergeNote(kind:MergeTarget['kind'],target:string){
  return kind==='Production'
    ?'Only code is merged into '+target+'. Production keeps its database, records, attachments and sessions. Source data is never copied back. Addon upgrades can change schema or data; checks, safety backup, maintenance and rollback safeguards still apply.'
    :kind==='Staging'
    ?'Only code is merged into '+target+'. That Staging environment keeps its own database; nothing is copied between environments. '+target+' builds again after the merge.'
    :'Only code is merged into '+target+'. That Development branch runs its checks again after the merge.';
}
