// Upgrade tab (Production Branch Settings): readiness for moving Production to a newer Odoo version with Odoo's own
// upgrade service. Read-only; see apps/portal/chart/app/project-upgrade.mjs.
export interface UpgradeBranch {branch:string;sha:string;checksPassed:boolean}
export interface UpgradeTarget {id:string;version:string;branches:UpgradeBranch[]}
export interface UpgradeBackup {id:string;createdAt:string;type:string;size:number;ageHours:number}
export interface UpgradeReadiness {project:string;current:{release:string;version:string;edition:string};productionBranch:string;eligible:boolean;reason:string;targets:UpgradeTarget[];backup:UpgradeBackup|null;communityNote:boolean}
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const text=(v:unknown,max=300)=>typeof v==='string'?v.slice(0,max):'';
const version=(v:unknown)=>typeof v==='string'&&/^[0-9]{1,2}\.[0-9]$/.test(v)?v:'';
const sha=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v)?v:'';
export function parseUpgrade(value:unknown):UpgradeReadiness{
 const d=object(value),current=object(d.current);
 if(typeof d.project!=='string'||!version(current.version))throw Error('The upgrade readiness response is not valid.');
 const targets=(Array.isArray(d.targets)?d.targets:[]).flatMap((t:unknown)=>{const o=object(t);if(typeof o.id!=='string'||!/^[a-z0-9][a-z0-9-]{0,63}$/.test(o.id)||!version(o.version))return [];
  return [{id:o.id,version:o.version as string,branches:(Array.isArray(o.branches)?o.branches:[]).flatMap((b:unknown)=>{const x=object(b);return typeof x.branch==='string'&&x.branch.length<=255?[{branch:x.branch,sha:sha(x.sha),checksPassed:x.checksPassed===true}]:[];}).slice(0,20)}];});
 const b=object(d.backup);
 const backup=typeof b.id==='string'&&typeof b.createdAt==='string'&&Number.isFinite(Date.parse(b.createdAt))?{id:b.id.slice(0,100),createdAt:b.createdAt,type:text(b.type,40),size:typeof b.size==='number'&&b.size>=0?b.size:0,ageHours:typeof b.ageHours==='number'&&b.ageHours>=0?Math.round(b.ageHours):0}:null;
 return {project:d.project,current:{release:text(current.release,64),version:current.version as string,edition:text(current.edition,20)},productionBranch:text(d.productionBranch,255),eligible:d.eligible===true,reason:text(d.reason),targets,backup,communityNote:d.communityNote===true};
}
// The commands Odoo documents for a self-hosted database (https://upgrade.odoo.com/); `target` such as 19.0.
export const upgradeCommand=(kind:'test'|'production',target:string)=>'python <(curl -s https://upgrade.odoo.com/upgrade) '+kind+' -d <database> -t '+target;
