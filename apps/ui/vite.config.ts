import {defineConfig} from 'vite';
import {readFileSync} from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import {previewCsp} from './server.mjs';
// UI_BASE selects a separate preview path such as /ui-pb/; the default keeps the live build unchanged.
const base=process.env.UI_BASE||'/ui-preview/';
if(!/^\/ui-[a-z]+\/$/.test(base))throw Error('UI_BASE must look like /ui-name/');
export default defineConfig({base,plugins:[tailwindcss(),{name:'local-terminal-assets',configureServer(server){server.middlewares.use((req,res,next)=>{if(req.method==='GET'&&/^\/(?:projects|infrastructure)\/?(?:\?|$)/.test(req.url||'')){const u=new URL(req.url!,'http://local.invalid');req.url=base+u.search;}const name=({'/terminal-assets/xterm.js':'xterm.js','/terminal-assets/addon-fit.js':'addon-fit.js','/terminal-assets/xterm.css':'xterm.css'} as Record<string,string>)[req.url||''];if(!name||req.method!=='GET'){next();return;}const bytes=readFileSync(new URL('../portal/chart/terminal/'+name+'.gz',import.meta.url));res.writeHead(200,{'Content-Type':name.endsWith('.css')?'text/css':'application/javascript','Content-Encoding':'gzip','Cache-Control':'no-store'});res.end(bytes);});}}],server:{host:'127.0.0.1',headers:{'Content-Security-Policy':previewCsp}},build:{target:'es2022',sourcemap:false,assetsInlineLimit:(file:string)=>file.endsWith('odootec-icon.png')?false:undefined}});
