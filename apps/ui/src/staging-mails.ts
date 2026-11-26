// Mails tab (Staging): what the neutralized Staging database would have sent, read from its own mail queue.
import {object} from './branch-history.ts';

export interface Mail {id:number;state:string;date:string;from:string;to:string;cc:string;subject:string;failure:string;model:string;resId:number|null;attachments:string[]}
export interface MailList {installed:boolean;total:number;limit:number;mails:Mail[]}
const text=(v:unknown)=>typeof v==='string'?v:'';

export function parseMails(value:unknown):MailList{
 const d=object(value);
 if(typeof d.installed!=='boolean'||!Array.isArray(d.mails))throw Error('Mails are unavailable.');
 return {installed:d.installed,total:Number.isSafeInteger(d.total)?Number(d.total):d.mails.length,limit:Number.isSafeInteger(d.limit)?Number(d.limit):100,
  mails:d.mails.flatMap(v=>{const m=object(v);return Number.isSafeInteger(m.id)&&Number(m.id)>0?[{id:Number(m.id),state:text(m.state),date:text(m.date),from:text(m.from),to:text(m.to),cc:text(m.cc),
   subject:text(m.subject),failure:text(m.failure),model:text(m.model),resId:Number.isSafeInteger(m.resId)?Number(m.resId):null,
   attachments:Array.isArray(m.attachments)?m.attachments.filter((a:unknown):a is string=>typeof a==='string'):[]}]:[];})};
}
export function parseMailBody(value:unknown,id:number):string{const d=object(value);if(d.id!==id||typeof d.body!=='string')throw Error('This mail is unavailable.');return d.body;}

// Mail bodies are HTML from the Staging database. They are never rendered: an inert parsed document (no scripts run,
// no images load) gives plain text with line breaks, and the http(s) links are listed separately.
const BLOCK=new Set(['P','DIV','BR','TR','LI','H1','H2','H3','H4','H5','H6','TABLE','UL','OL','BLOCKQUOTE','SECTION','HEADER','FOOTER']);
// Zero-width and combining-joiner characters used to pad preview text.
const INVISIBLE=/[\u034f\u00ad\u200b-\u200d\u2060\ufeff]/g;
export function mailText(html:string,parse:(html:string)=>Document=h=>new DOMParser().parseFromString(h,'text/html')):{text:string;links:{text:string;href:string}[]}{
 const doc=parse(html);
 doc.querySelectorAll('script,style,head,title,noscript').forEach(n=>n.remove());
 // Odoo's mail layout carries a hidden preview line padded with invisible characters; mail clients do not show it.
 doc.querySelectorAll('[style]').forEach(n=>{if(/display\s*:\s*none|mso-hide\s*:\s*all/i.test(n.getAttribute('style')||''))n.remove();});
 const links:{text:string;href:string}[]=[],seen=new Set<string>();
 doc.querySelectorAll('a[href]').forEach(a=>{const href=a.getAttribute('href')||'';if(/^https?:\/\//i.test(href)&&!seen.has(href)){seen.add(href);links.push({text:(a.textContent||'').trim().slice(0,200)||href,href});}});
 const out:string[]=[];
 const walk=(node:Node)=>{if(node.nodeType===3){out.push((node.textContent||'').replace(/\s+/g,' '));return;}if(node.nodeType!==1)return;const tag=(node as Element).tagName;if(BLOCK.has(tag))out.push('\n');node.childNodes.forEach(walk);if(BLOCK.has(tag))out.push('\n');};
 if(doc.body)walk(doc.body);
 return {text:out.join('').replace(INVISIBLE,'').split('\n').map(l=>l.trim()).join('\n').replace(/\n{3,}/g,'\n\n').trim(),links:links.slice(0,50)};
}
export const mailStateLabel=(state:string)=>state==='exception'?'Not sent (Staging)':state==='outgoing'?'Queued (Staging)':state==='cancel'?'Cancelled':state==='sent'?'Sent':state||'Unknown';
