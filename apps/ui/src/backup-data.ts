import {object} from './branch-history.ts';
import type {Fetcher} from './create-project';
const text=(v:unknown)=>typeof v==='string'?v:'';
const date=(v:unknown)=>Number.isFinite(Date.parse(text(v)))?text(v):'';
const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
export const validBackupId=(id:string)=>/^[a-z0-9-]{1,63}$/.test(id);
export const validImportId=(id:string)=>/^import-[a-z0-9-]{1,55}$/.test(id);
export interface Backup {id:string;createdAt:string;database:string;branch:string;version:string;comment:string;type:string;createdBy:string;revision:string;size:number|null;status:string}
export interface BackupCatalog {schedule:string;retention:string;running:boolean;building?:boolean;backups:Backup[]}
export interface ImportItem {id:string;phase:string;environment:string;message:string;createdAt:string;updatedAt:string;version:string;revision:string;size:number|null;safetyBackupId:string;restoredFrom?:string;rollback?:{from:string;to:string;by:string;commit:string;gitWarning:string};report:null|{partnerCount:number|null;moduleCount:number|null;attachmentCount:number|null;attachmentBytes:number|null}}
export interface ImportCatalog {maxUploadBytes:number;sftpEnabled?:boolean;imports:ImportItem[]}
export function parseBackups(value:unknown):BackupCatalog{const d=object(value);if(!Array.isArray(d.backups)||typeof d.running!=='boolean')throw Error('Backup catalogue is unavailable.');return {schedule:text(d.schedule),retention:text(d.retention),running:d.running,building:d.building===true,backups:d.backups.map(value=>{const b=object(value),id=text(b.id);if(!validBackupId(id))throw Error('Invalid backup identifier.');return {id,createdAt:date(b.createdAt),database:text(b.database),branch:text(b.branch),version:text(b.version),comment:text(b.comment),type:text(b.type),createdBy:/^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(text(b.createdBy))?text(b.createdBy):'',revision:/^[a-f0-9]{7,64}$/i.test(text(b.revision))?text(b.revision):'',size:number(b.size),status:text(b.status)};})};}
// A Production Code and data rollback (project-rollback.mjs) runs as a restore of the update's Before update backup.
const sha40=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v)?v:'';
function rollbackOf(value:unknown){if(!value||typeof value!=='object')return undefined;const r=object(value),from=sha40(r.from),to=sha40(r.to);return from&&to?{from,to,by:text(r.by),commit:sha40(r.commit),gitWarning:text(r.gitWarning)}:undefined;}
export function parseImports(value:unknown):ImportCatalog{const d=object(value);if(!Array.isArray(d.imports)||!Number.isSafeInteger(d.maxUploadBytes)||Number(d.maxUploadBytes)<=0)throw Error('Import catalogue is unavailable.');return {maxUploadBytes:Number(d.maxUploadBytes),...(d.sftpEnabled===true&&{sftpEnabled:true}),imports:d.imports.map(value=>{const i=object(value),id=text(i.id),report=i.report?object(i.report):null;if(!validImportId(id))throw Error('Invalid import identifier.');return {id,phase:text(i.phase),environment:text(i.environment),message:text(i.message),createdAt:date(i.createdAt),updatedAt:date(i.updatedAt),version:text(i.version),revision:/^[a-f0-9]{7,64}$/i.test(text(i.revision))?text(i.revision):'',size:number(i.size),safetyBackupId:text(i.safetyBackupId),...(validBackupId(text(i.restoredFrom))&&{restoredFrom:text(i.restoredFrom)}),...(rollbackOf(i.rollback)&&{rollback:rollbackOf(i.rollback)}),report:report?{partnerCount:number(report.partnerCount),moduleCount:number(report.moduleCount),attachmentCount:number(report.attachmentCount),attachmentBytes:number(report.attachmentBytes)}:null};})};}
export const importsActive=(items:ImportItem[])=>items.some(i=>!['completed','failed','rolled_back','recovery_required','ready'].includes(i.phase));
// The backup list also records each import that replaced (or tried to replace) the database, for every
// Odoo version: a completed import, or a failed one whose safety backup was restored.
export type CatalogRow={kind:'backup';at:string;user:boolean;backup:Backup}|{kind:'import';at:string;user:true;item:ImportItem};
// Before PR "import rows" the safety backup of an import was stored as type 'manual'.
const legacyImportSafety=(b:Backup)=>b.type==='manual'&&/^Before import import-/.test(b.comment);
// User actions: Create Backup and database imports. Everything else the platform takes by itself.
export const userBackup=(b:Backup)=>b.type==='manual'&&!legacyImportSafety(b);
export function backupLabel(b:Backup){return userBackup(b)?'Manual':b.type==='import'||b.type==='rollback'||legacyImportSafety(b)?'Before import':b.type==='update'?'Before update':b.type==='branch-change'?'Before branch change':b.type==='final'?'Final':'Automatic daily';}
export function catalogRows(backups:Backup[],imports:ImportItem[]):CatalogRow[]{
 const replaced=imports.filter(i=>['completed','rolled_back'].includes(i.phase)).map(item=>({kind:'import' as const,at:item.updatedAt||item.createdAt,user:true as const,item}));
 return [...backups.map(backup=>({kind:'backup' as const,at:backup.createdAt,user:userBackup(backup),backup})),...replaced].sort((a,b)=>b.at.localeCompare(a.at));
}
export function backupDownload(project:string,branch:string,entry:Backup){return entry.status==='completed'&&validBackupId(entry.id)?'/api/project-backups/download?'+new URLSearchParams({project,branch,id:entry.id}):null;}
export class OperationUncertain extends Error{}
const uncertain=()=>new OperationUncertain('The portal could not confirm this operation. Check backup/import history before trying again. This request will not be repeated automatically.');
export function acceptedOperation(status:number,value:unknown,kind:'backup'|'import'){let d:Record<string,unknown>;try{d=object(value);}catch{throw uncertain();}if(status>=400&&status<500)throw Error(text(d.error)||'The portal refused this operation.');if(status!==202)throw uncertain();const id=text(d.id);if(!(kind==='backup'?validBackupId(id)&&d.status==='running':validImportId(id)&&['queued','quiescing'].includes(text(d.phase))))throw uncertain();return id;}
async function post(url:string,kind:'backup'|'import',fetcher:Fetcher){let response:Response,data:unknown;try{response=await fetcher(url,{method:'POST',credentials:'same-origin',headers:{'X-HMLAB-Project':'1',Accept:'application/json'},signal:AbortSignal.timeout(20000)});if(!response.headers.get('content-type')?.includes('application/json'))throw uncertain();data=await response.json();}catch{throw uncertain();}return acceptedOperation(response.status,data,kind);}
export function createBackup(project:string,branch:string,comment:string,fetcher:Fetcher=fetch){if(comment.length>200)throw Error('Use a backup comment of at most 200 characters.');return post('/api/project-backups?'+new URLSearchParams({project,branch,comment}),'backup',fetcher);}
export function confirmImport(project:string,branch:string,item:ImportItem,confirmation:string,fetcher:Fetcher=fetch){if(item.phase!=='ready'||!validImportId(item.id)||!item.environment||confirmation!==item.environment)throw Error('Type the exact validated environment name before replacing the database.');return post('/api/project-imports/confirm?'+new URLSearchParams({project,branch,id:item.id,confirmation}),'import',fetcher);}
// Restore a listed Production backup into Production or a Staging environment (`branch`): the server validates it in isolation first; nothing changes until the
// validated import is confirmed with Review and import (fresh safety backup, apply, readiness, rollback on failure).
export function restoreBackup(project:string,branch:string,backup:Backup,fetcher:Fetcher=fetch){if(backup.status!=='completed'||!validBackupId(backup.id))throw Error('Choose a completed Production backup.');return post('/api/project-imports/restore?'+new URLSearchParams({project,branch,backup:backup.id}),'import',fetcher);}
export function validateUpload(file:{name:string;size:number},limit:number){if(!/\.zip$/i.test(file.name)||!Number.isSafeInteger(file.size)||file.size<=0||file.size>limit)throw Error('Choose a non-empty Odoo ZIP within the configured upload limit.');}
export function uploadImport(project:string,branch:string,file:File,limit:number,progress:(percent:number)=>void,signal:AbortSignal,factory=()=>new XMLHttpRequest()):Promise<string>{validateUpload(file,limit);return new Promise((resolve,reject)=>{const xhr=factory();const abort=()=>xhr.abort();const finish=(error:unknown,id?:string)=>{signal.removeEventListener('abort',abort);if(error)reject(error);else resolve(id!);};xhr.open('POST','/api/project-imports?'+new URLSearchParams({project,branch}));xhr.setRequestHeader('Content-Type','application/zip');xhr.setRequestHeader('X-HMLAB-Project','1');xhr.upload.onprogress=e=>{if(e.lengthComputable)progress(Math.min(100,Math.round(e.loaded/e.total*100)));};xhr.onload=()=>{let data:unknown;try{data=JSON.parse(xhr.responseText);}catch{finish(uncertain());return;}try{finish(null,acceptedOperation(xhr.status,data,'import'));}catch(error){finish(error instanceof OperationUncertain?error:xhr.status>=400&&xhr.status<500?error:uncertain());}};xhr.onerror=()=>finish(uncertain());xhr.onabort=()=>finish(uncertain());signal.addEventListener('abort',abort,{once:true});if(signal.aborted){finish(uncertain());return;}xhr.send(file);});}

// Why Create Backup and Import Database are unavailable right now ('' when they are available), so a
// disabled button always says what is happening and what to do.
export function backupBlockedReason({backups,backupsError,imports,importsError,pending}:{backups:BackupCatalog|undefined;backupsError:string;imports:ImportCatalog|undefined;importsError:string;pending:boolean}):string{
  if(importsError||backupsError)return 'Backup status is unavailable right now, so backups and imports are paused. Refresh the page to try again.';
  if(!imports||!backups)return 'Loading backup status…';
  if(imports.imports.some(i=>i.phase==='recovery_required'))return 'A database import needs recovery (see Imports below). Backups and imports are paused until it is resolved.';
  if(importsActive(imports.imports))return 'A database import is in progress. Backups and imports are available again when it finishes.';
  if(pending)return 'Your request was accepted; waiting for it to appear in the list below.';
  if(backups?.running)return 'A backup is running. You can create another one when it finishes; this page refreshes by itself.';
  if(backups?.building)return 'A build or rollout is running on this project. Backups are available again when it finishes (see Builds).';
  return '';
}
