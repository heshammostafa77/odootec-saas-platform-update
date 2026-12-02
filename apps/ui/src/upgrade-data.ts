// Upgrade tab (Production Branch Settings): readiness for moving Production to a newer Odoo version with Odoo's own
// upgrade service. Read-only; see apps/portal/chart/app/project-upgrade.mjs.
export interface UpgradeBranch {branch:string;sha:string;checksPassed:boolean}
export interface UpgradeTarget {id:string;version:string;branches:UpgradeBranch[]}
export interface UpgradeBackup {id:string;createdAt:string;type:string;size:number;ageHours:number}
export interface UpgradeTransfer {id:string;status:'running'|'succeeded'|'failed';target:string;backup:string;requestedBy:string;createdAt:string;file:string;size:number;error:string}
// Test upgrades sent to Odoo by the platform (off unless the administrator enabled them; `allowed`: this project may send).
// `rehearsal`: the project's upgrade rehearsal Staging, where a succeeded result can be loaded.
// `contract`: whether this project's own Odoo subscription code is set (never the code itself).
export interface UpgradeContract {set:boolean;setAt:string;setBy:string}
// `unsupported`: target versions Odoo's upgrade service does not accept yet (administrator setting).
export interface UpgradeTransfers {enabled:boolean;allowed:boolean;contract:UpgradeContract;unsupported:string[];transfers:UpgradeTransfer[];error:string;rehearsal:{branch:string;version:string;ready:boolean}|null}
export interface UpgradeReadiness {project:string;current:{release:string;version:string;edition:string};productionBranch:string;eligible:boolean;reason:string;targets:UpgradeTarget[];backup:UpgradeBackup|null;communityNote:boolean;transfer:UpgradeTransfers}
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const text=(v:unknown,max=300)=>typeof v==='string'?v.slice(0,max):'';
const version=(v:unknown)=>typeof v==='string'&&/^[0-9]{1,2}\.[0-9]$/.test(v)?v:'';
const sha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v)?v:'';
export function parseContract(value:unknown):UpgradeContract{const c=object(value);return c.set===true?{set:true,setAt:text(c.setAt,40),setBy:text(c.setBy,64)}:{set:false,setAt:'',setBy:''};}
export function parseTransfers(value:unknown):UpgradeTransfers{
 const t=object(value);
 const transfers=(Array.isArray(t.transfers)?t.transfers:[]).flatMap((v:unknown):UpgradeTransfer[]=>{const x=object(v);const status:UpgradeTransfer['status']=x.status==='succeeded'||x.status==='failed'?x.status:'running';
  return typeof x.id==='string'&&/^up-[0-9a-z-]{1,40}$/.test(x.id)?[{id:x.id,status,target:version(x.target),backup:text(x.backup,80),requestedBy:text(x.requestedBy,64),createdAt:text(x.createdAt,40),file:text(x.file,200),size:typeof x.size==='number'&&x.size>=0?x.size:0,error:text(x.error,600)}]:[];}).slice(0,20);
 const r=object(t.rehearsal);
 const rehearsal=typeof r.branch==='string'&&/^[A-Za-z0-9][A-Za-z0-9._\/-]{0,99}$/.test(r.branch)&&version(r.version)?{branch:r.branch,version:r.version as string,ready:r.ready===true}:null;
 return {enabled:t.enabled===true,allowed:t.allowed===true,contract:parseContract(t.contract),unsupported:(Array.isArray(t.unsupported)?t.unsupported:[]).map(version).filter(Boolean).slice(0,20),transfers,error:text(t.error),rehearsal};
}
export function parseUpgrade(value:unknown):UpgradeReadiness{
 const d=object(value),current=object(d.current);
 if(typeof d.project!=='string'||!version(current.version))throw Error('The upgrade readiness response is not valid.');
 const targets=(Array.isArray(d.targets)?d.targets:[]).flatMap((t:unknown)=>{const o=object(t);if(typeof o.id!=='string'||!/^[a-z0-9][a-z0-9-]{0,63}$/.test(o.id)||!version(o.version))return [];
  return [{id:o.id,version:o.version as string,branches:(Array.isArray(o.branches)?o.branches:[]).flatMap((b:unknown)=>{const x=object(b);return typeof x.branch==='string'&&x.branch.length<=255?[{branch:x.branch,sha:sha(x.sha),checksPassed:x.checksPassed===true}]:[];}).slice(0,20)}];});
 const b=object(d.backup);
 const backup=typeof b.id==='string'&&typeof b.createdAt==='string'&&Number.isFinite(Date.parse(b.createdAt))?{id:b.id.slice(0,100),createdAt:b.createdAt,type:text(b.type,40),size:typeof b.size==='number'&&b.size>=0?b.size:0,ageHours:typeof b.ageHours==='number'&&b.ageHours>=0?Math.round(b.ageHours):0}:null;
 return {project:d.project,current:{release:text(current.release,64),version:current.version as string,edition:text(current.edition,20)},productionBranch:text(d.productionBranch,255),eligible:d.eligible===true,reason:text(d.reason),targets,backup,communityNote:d.communityNote===true,transfer:parseTransfers(d.transfer)};
}
// Production upgrade preview (portal production-upgrade.mjs, GET /api/project-upgrade-production): what moves and the
// commits the confirmation names. mode 'test' (default) means Odoo gets a TEST request and returns a neutralized database.
export interface ProductionUpgradePreview {project:string;productionBranch:string;productionSha:string;current:{release:string;version:string};target:{release:string;version:string};rehearsal:{branch:string;sha:string;loadedFrom:string;loadedAt:string};mode:'test'|'production';backupDays:number}
const releaseId=(v:unknown)=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(v)?v:'';
export function parseProductionUpgrade(value:unknown):ProductionUpgradePreview{
 const d=object(value),current=object(d.current),target=object(d.target),r=object(d.rehearsal);
 const preview={project:text(d.project,100),productionBranch:text(d.productionBranch,255),productionSha:sha(d.productionSha),
  current:{release:releaseId(current.release),version:version(current.version)},target:{release:releaseId(target.release),version:version(target.version)},
  rehearsal:{branch:text(r.branch,255),sha:sha(r.sha),loadedFrom:text(r.loadedFrom,80),loadedAt:text(r.loadedAt,40)},
  mode:d.mode==='production'?'production' as const:'test' as const,backupDays:typeof d.backupDays==='number'&&d.backupDays>0?Math.round(d.backupDays):90};
 if(!preview.project||!preview.productionBranch||!preview.productionSha||!preview.rehearsal.sha||!preview.rehearsal.branch||!preview.target.version||!preview.target.release||!preview.current.version)
  throw Error('The production upgrade preview is not valid.');
 return preview;
}
// The commands Odoo documents for a self-hosted database (https://upgrade.odoo.com/); `target` such as 19.0.
export const upgradeCommand=(kind:'test'|'production',target:string)=>'python <(curl -s https://upgrade.odoo.com/upgrade) '+kind+' -d <database> -t '+target;
