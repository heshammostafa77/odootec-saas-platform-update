import {readdirSync,readFileSync,mkdirSync,rmSync,copyFileSync,statSync,writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {resolve,relative,dirname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),dist=resolve(root,'dist'),out=resolve(root,'chart/runtime');
rmSync(out,{recursive:true,force:true});mkdirSync(out,{recursive:true});
let total=0;
function visit(dir){for(const entry of readdirSync(dir,{withFileTypes:true})){const path=resolve(dir,entry.name);if(entry.isDirectory()){visit(path);continue;}const name=relative(dist,path).split(sep).join('/');if(name!=='index.html'&&!/^assets\/[a-zA-Z0-9_.-]+\.(js|css|woff2|png)$/.test(name))throw Error('Unexpected preview build asset');const data=gzipSync(readFileSync(path),{level:9});total+=data.length;const destination=resolve(out,name.replaceAll('/','__')+'.gz');writeFileSync(destination,data);}}
visit(dist);copyFileSync(resolve(root,'server.mjs'),resolve(out,'server.mjs'));total+=statSync(resolve(out,'server.mjs')).size;
// 336 KiB (raised from 280 on 2026-12-01 for the shadcn/ui build and from 320 on 2026-12-02 for the Proxmox cluster section, both approved by Hesham) still leaves room under the 1 MiB ConfigMap limit after base64 (+33 %, about 448 KiB); fonts and logo add about 63 KiB.
if(total>336*1024)throw Error('Preview package exceeds the independent ConfigMap budget');
console.log('Packaged static UI preview: '+total+' bytes; no credentials or API implementation');
