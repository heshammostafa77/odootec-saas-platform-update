// xterm renders trusted dynamic theme/geometry styles. Scripts remain self-only.
// Fonts and the logo are self-hosted build assets (OdooTec Console); nothing loads from other origins.
export const previewCsp="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; img-src 'self' https://avatars.githubusercontent.com; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
// Static-only preview. No API proxy, credentials, cluster client or mutation routes.
import {createServer} from 'node:http';
import {readFileSync,existsSync,realpathSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
export function previewServer(root,{liveUi=false,base='/ui-preview/'}={}){
 root=resolve(root);
 if(!/^\/ui-[a-z]+\/$/.test(base))throw Error('Invalid UI base path');
 return createServer((req,res)=>{
  const send=(status,body,type='text/plain; charset=utf-8',extra={})=>{res.writeHead(status,{'Content-Type':type,'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin','Content-Security-Policy':previewCsp,...extra});res.end(req.method==='HEAD'?undefined:body);};
  if(!['GET','HEAD'].includes(req.method||''))return send(405,'Read-only UI preview',undefined,{Allow:'GET, HEAD'});
  const url=new URL(req.url,'http://preview.invalid');
  if(url.pathname==='/healthz')return send(200,'ok');
  if(url.pathname===base.slice(0,-1))return send(308,'',undefined,{Location:base});
  const livePath=liveUi&&['/projects','/projects/','/infrastructure','/infrastructure/'].includes(url.pathname);
  if(livePath&&url.pathname.endsWith('/'))return send(308,'',undefined,{Location:url.pathname.slice(0,-1)+url.search});
  if(!livePath&&!url.pathname.startsWith(base))return send(404,'Not found');
  let part;try{part=livePath?'':decodeURIComponent(url.pathname.slice(base.length));}catch{return send(400,'Invalid path');}
  if(part.includes('\\')||part.split('/').some(x=>x==='.'||x==='..')||part.includes('\0'))return send(404,'Not found');
  const file=part===''?'index.html':part;
  if(file!=='index.html'&&!/^assets\/[a-zA-Z0-9_.-]+\.(js|css|woff2|png)$/.test(file))return send(404,'Not found');
  const nested=resolve(root,file+'.gz'),path=existsSync(nested)?nested:resolve(root,file.replaceAll('/','__')+'.gz');if(!path.startsWith(root+sep)||!existsSync(path))return send(404,'Not found');
  const compressed=readFileSync(path),gzip=/\bgzip\b/.test(req.headers['accept-encoding']||'');
  const type=file.endsWith('.js')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':file.endsWith('.woff2')?'font/woff2':file.endsWith('.png')?'image/png':'text/html; charset=utf-8';
  return send(200,gzip?compressed:gunzipSync(compressed),type,{'Cache-Control':file==='index.html'?'no-store':'public, max-age=31536000, immutable',Vary:'Accept-Encoding',...(gzip&&{'Content-Encoding':'gzip'})});
 });
}
if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url))previewServer(process.env.PREVIEW_ROOT||resolve('chart/runtime'),{liveUi:process.env.LIVE_UI==='true',base:process.env.UI_BASE||'/ui-preview/'}).listen(Number(process.env.PORT||4174),process.env.BIND||'127.0.0.1',()=>console.log('UI preview static server ready'));
