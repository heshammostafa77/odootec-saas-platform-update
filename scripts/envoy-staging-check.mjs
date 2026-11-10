// Explicit disposable branch on the authorized hmlab-ee20-verify test project.
import {readFileSync} from 'node:fs';import {createHmac} from 'node:crypto';
const c=JSON.parse(readFileSync('/app/github.json')),project='hmlab-ee20-verify',branch='STG-envoy-lifecycle';
if(process.env.NAMESPACE!=='hmlab-platform'||c.origin!=='https://portal.cloud.odootec.com'||!['fork','delete','status'].includes(process.argv[2]))throw Error('Scoped test operation required');
const v=Buffer.from(JSON.stringify({login:c.owner,exp:Date.now()+60000})).toString('base64url'),session=v+'.'+createHmac('sha256',process.env.SETUP_PASSWORD).update(v).digest('base64url');
const action=process.argv[2],path=action==='fork'?'/api/staging-fork?project='+project+'&source=PRD&branch='+branch:action==='delete'?'/api/project-branch?project='+project+'&branch='+branch:'/api/projects';
const r=await fetch('http://127.0.0.1:8080'+path,{method:action==='fork'?'POST':action==='delete'?'DELETE':'GET',headers:{Cookie:'hmlab_session='+session,Origin:c.origin,'X-Hmlab-Project':'1','X-Hmlab-Confirm-Branch':branch}});const b=await r.json();if(!r.ok)throw Error('Scoped staging operation '+r.status+': '+JSON.stringify(b));
if(action==='status'){const p=b.projects.find(p=>p.project===project||p.name===project);console.log(JSON.stringify(p?{name:p.project||p.name,stages:p.stagingEnvironments}:{}));}else console.log(JSON.stringify({action,status:r.status,result:b}));
