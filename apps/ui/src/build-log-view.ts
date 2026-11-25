// The Build logs dialog's Full log tab: each line with its number and kind, for colour, filtering and
// "jump to first error". Odoo lines look like "2026-11-25 15:47:30,123 7 WARNING odoo …"; step headers
// look like "[check / odoo]".
export type LineKind='section'|'error'|'warning'|'info'|'plain';
export interface LogLine {n:number;text:string;kind:LineKind}
const ERROR=/\b(ERROR|CRITICAL|FATAL)\b|^Traceback \(|^\S*(Error|Exception):|BUILD_FAILED/;
const WARNING=/\bWARNING\b|BUILD_WARNING|BUILD_INSTALL_WARNING/;
const INFO=/\b(INFO|DEBUG)\b/;
export function lineKind(text:string):LineKind{
  if(/^\[[a-z]+ \/ [^\]]+\]$/.test(text)||/^\[earlier lines/.test(text))return 'section';
  if(ERROR.test(text))return 'error';
  if(WARNING.test(text))return 'warning';
  if(INFO.test(text))return 'info';
  return 'plain';
}
export function logLines(text:string):LogLine[]{
  const lines=text.replace(/\r\n/g,'\n').split('\n');
  if(lines.length&&lines[lines.length-1]==='')lines.pop();
  // A traceback's indented frames belong to the error above them.
  let inTrace=false;
  return lines.map((line,i)=>{
    let kind=lineKind(line);
    if(/^Traceback \(/.test(line))inTrace=true;
    else if(inTrace&&(kind==='section'||kind==='info'||/^\d{4}-\d\d-\d\d /.test(line)))inTrace=false;
    if(inTrace&&kind==='plain')kind='error';
    return {n:i+1,text:line,kind};
  });
}
export type LogFilter='all'|'problems'|'errors';
export function filterLines(lines:LogLine[],{query='',level='all'}:{query?:string;level?:LogFilter}){
  const q=query.trim().toLocaleLowerCase();
  return lines.filter(line=>(level==='all'||line.kind==='section'||line.kind==='error'||level==='problems'&&line.kind==='warning')&&
    (!q||line.kind==='section'||line.text.toLocaleLowerCase().includes(q)));
}
export const firstError=(lines:LogLine[])=>lines.find(line=>line.kind==='error')?.n??null;
export const logCounts=(lines:LogLine[])=>({errors:lines.filter(l=>l.kind==='error').length,warnings:lines.filter(l=>l.kind==='warning').length});
// File name for Download: build-<branch>-<sha12>.log, safe for any branch name.
export const logFileName=(branch:string,sha:string)=>'build-'+branch.replace(/[^A-Za-z0-9._-]+/g,'-').replace(/^-+|-+$/g,'')+'-'+sha.slice(0,12)+'.log';
