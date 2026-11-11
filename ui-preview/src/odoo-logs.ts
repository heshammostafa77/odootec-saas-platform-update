import {object} from './branch-history.ts';
export type Severity='info'|'warning'|'error';
export type Level='all'|'warning'|'error'|'problems';
export interface LogEntry {severity:Severity;lines:string[]}
export interface OdooLogData {pod:string|null;entries:LogEntry[];updatedAt:string;context?:string;message?:string}
export function logEntries(raw:string):LogEntry[]{const entries:LogEntry[]=[];for(const line of raw.trimEnd().split('\n')){if(!line)continue;const match=/^\d{4}-\d{2}-\d{2}[ T]\S+\s+(?:\d+\s+)?(\w+)\b/.exec(line);if(!match&&entries.length){entries.at(-1)!.lines.push(line);continue;}const level=match?.[1];entries.push({severity:level==='ERROR'||level==='CRITICAL'?'error':level==='WARN'||level==='WARNING'?'warning':'info',lines:[line]});}return entries;}
export function parseOdooLogs(value:unknown):OdooLogData{const data=object(value);if(typeof data.logs!=='string'||!(data.pod===null||typeof data.pod==='string'))throw Error('Branch logs returned an unexpected response.');return {pod:data.pod||null,entries:logEntries(data.logs),updatedAt:new Date().toISOString(),context:typeof data.context==='string'?data.context:undefined,message:typeof data.message==='string'?data.message:undefined};}
export function filterLogs(entries:LogEntry[],level:Level,search:string){const term=search.trim().toLocaleLowerCase();return entries.filter(entry=>(level==='all'||level===entry.severity||level==='problems'&&entry.severity!=='info')&&(!term||entry.lines.join('\n').toLocaleLowerCase().includes(term)));}
