import {object} from './branch-history.ts';

// Project Audit Logs (portal: apps/portal/chart/app/project-audit.mjs).
export type AuditResult='done'|'refused'|'failed';
export interface AuditEntry {id:string;at:string;environment:''|'production'|'staging'|'development';branch:string;login:string;action:string;result:AuditResult;detail:string}
export interface AuditData {rows:AuditEntry[];days:number;retentionDays:number;own:boolean}
export type AuditSort='at'|'login'|'stage'|'action'|'result';
export interface AuditFilter {text:string;user:string;stage:string;result:''|AuditResult}

const text=(value:unknown,max=300)=>typeof value==='string'?value.slice(0,max):'';
const environments=['','production','staging','development'] as const;
const results=['done','refused','failed'] as const;
export function parseAudit(value:unknown):AuditData{
 const data=object(value);
 if(!Array.isArray(data.rows))throw Error('Audit Logs are unavailable.');
 const rows=data.rows.flatMap(item=>{
  const r=object(item),at=text(r.at,40);
  if(!Number.isFinite(Date.parse(at))||!text(r.action))return [];
  const environment=environments.find(e=>e===r.environment)??'',result=results.find(e=>e===r.result)??'done';
  return [{id:text(r.id,24)||at,at,environment,branch:text(r.branch,255),login:text(r.login,64),action:text(r.action,64),result,detail:text(r.detail)}];
 });
 const whole=(v:unknown,fallback:number)=>typeof v==='number'&&Number.isInteger(v)&&v>0&&v<=3660?v:fallback;
 return {rows,days:whole(data.days,30),retentionDays:whole(data.retentionDays,90),own:data.own===true};
}
export const stageLabel=(e:AuditEntry)=>e.environment==='production'?'Production':e.environment==='staging'?'Staging':e.environment==='development'?'Development':'Project';
export const stageText=(e:AuditEntry)=>stageLabel(e)+(e.environment&&e.environment!=='production'&&e.branch?' · '+e.branch:'');
// Date and time in UTC, as Odoo.sh shows them: 2026-11-26 10:04:12.
export const utc=(at:string)=>new Date(at).toISOString().replace('T',' ').slice(0,19);

export function filterAudit(rows:AuditEntry[],f:AuditFilter):AuditEntry[]{
 const needle=f.text.trim().toLocaleLowerCase();
 return rows.filter(r=>(!f.user||r.login===f.user)&&(!f.stage||stageLabel(r)===f.stage)&&(!f.result||r.result===f.result)&&
  (!needle||[r.login,r.action,r.detail,r.branch,stageLabel(r)].some(v=>v.toLocaleLowerCase().includes(needle))));
}
export function sortAudit(rows:AuditEntry[],by:AuditSort,descending:boolean):AuditEntry[]{
 const key=(r:AuditEntry)=>by==='at'?r.at:by==='login'?r.login.toLocaleLowerCase():by==='stage'?stageText(r):by==='action'?r.action:r.result;
 const sorted=rows.slice().sort((a,b)=>{const x=key(a),y=key(b);return x<y?-1:x>y?1:(a.at<b.at?-1:a.at>b.at?1:0);});
 return descending?sorted.reverse():sorted;
}
export const pageSize=50;
export const pageOf=<T>(rows:T[],page:number)=>rows.slice((page-1)*pageSize,page*pageSize);
export const pageCount=(rows:unknown[])=>Math.max(1,Math.ceil(rows.length/pageSize));
export const users=(rows:AuditEntry[])=>[...new Set(rows.map(r=>r.login).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
