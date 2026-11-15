// Explicit pilot entry point. Preview/server.mjs never imports or starts it.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {kubernetesTransport,versionedStore,liveServices} from './cloud-live-io.mjs';
import {createPortalRuntime} from './cloud-portal.mjs';
import {infrastructureMonitor} from './infrastructure.mjs';
const asset=name=>readFileSync(new URL(name,import.meta.url));
const descriptor=JSON.parse(asset('cloud-live.json')),binding=descriptor.runtime;
if(binding?.mode!=='pilot'||!binding.clusterUID||!binding.coordinator?.journalUID||binding.platformNamespace!==process.env.NAMESPACE||descriptor.config.installation!==process.env.PORTAL_DEPLOYMENT)throw Error('Explicit pilot activation binding required');
const transport=kubernetesTransport({binding:{...binding,projectsNamespace:descriptor.config.provisioning.namespace}}),k=transport.request;
const target=await k('/api/v1/namespaces/kube-system');
if(target.data?.metadata?.uid!==binding.clusterUID)throw Error('Pilot cluster identity differs');
const own=await k('/api/v1/namespaces/'+binding.platformNamespace+'/pods/'+process.env.POD_NAME);
if(own.data?.metadata?.uid!==process.env.POD_UID||own.data.metadata.deletionTimestamp)throw Error('Portal Pod identity differs');
const container=own.data.status?.containerStatuses?.find(x=>x.name==='setup'&&x.state?.running);
if(!container?.containerID)throw Error('Portal container identity unavailable');
const holder={namespace:binding.platformNamespace,name:process.env.POD_NAME,uid:process.env.POD_UID,container:'setup',containerID:container.containerID};
const settings=descriptor.config.provisioning.backups;
const store=versionedStore(settings,{accessKey:process.env.BACKUP_ACCESS_KEY_ID,secretKey:process.env.BACKUP_ACCESS_SECRET_KEY,ca:settings.caSecret?readFileSync('/backup-ca/ca.crt'):undefined});
await store.enabled();
const services=liveServices({descriptor,transport,store,holder,exec:{kind:'cloud-live',open:input=>transport.openExec(input)}});
services.credentials={appId:process.env.GITHUB_APP_ID,clientId:process.env.GITHUB_CLIENT_ID,clientSecret:process.env.GITHUB_CLIENT_SECRET,privateKey:process.env.GITHUB_PRIVATE_KEY,webhookSecret:process.env.GITHUB_WEBHOOK_SECRET,projectKey:process.env.PROJECT_CONNECT_KEY,sessionKey:process.env.SETUP_PASSWORD};
if(Object.values(services.credentials).some(x=>!x))throw Error('Fresh selected credential references are incomplete');
services.html=asset('projects.html');const runtime=createPortalRuntime(services),projects=runtime.handler;
const infrastructure=infrastructureMonitor(k,runtime.config,binding.platformNamespace,'platform-db');
const server=createServer({requestTimeout:1800000},async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');
 const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
 try{
  const url=new URL(req.url,'http://localhost');
  if(req.method==='GET'&&url.pathname==='/healthz')return send(200,{ok:true,clusterUID:binding.clusterUID,installation:runtime.config.installation,mode:'pilot',providerAcceptance:false});
  if(req.method==='GET'&&['/','/login'].includes(url.pathname)){
   if(projects.isSignedIn(req)){res.writeHead(303,{Location:'/projects'});return res.end();}
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(asset('login.html'));
  }
  if(url.pathname.startsWith('/terminal-assets/')){
   const name=url.pathname.slice('/terminal-assets/'.length),types={'xterm.js':'text/javascript','addon-fit.js':'text/javascript','xterm.css':'text/css'};
   if(req.method!=='GET'||!types[name]||!projects.isOwner(req))return send(403,{error:'Administrator sign-in required'});
   res.writeHead(200,{'Content-Type':types[name],'Content-Encoding':'gzip'});return res.end(readFileSync('/terminal/'+name+'.gz'));
  }
  if(await projects(req,res,send))return;
  if(!projects.isOwner(req))return send(401,{error:'Sign in as the platform owner'});
  if(req.method==='GET'&&url.pathname==='/subscriptions'){res.writeHead(200,{'Content-Type':'text/html'});return res.end(asset('subscriptions.html'));}
  if(url.pathname==='/api/subscriptions'){
   if(req.method==='GET'){const records=await runtime.subscriptions.list();return send(200,{projects:records.map(({data})=>({name:data.name,code:data.subscriptionCode||null,expiresAt:data.expiresAt||null}))});}
   if(req.method!=='POST'||req.headers.origin!==runtime.config.origin||req.headers['x-hmlab-subscription']!=='1')return send(403,{error:'Invalid subscription request'});
   if(url.searchParams.get('action')==='issue')return send(201,{code:await runtime.subscriptions.issue()});
   const result=await runtime.subscriptions.renew(url.searchParams.get('project'),url.searchParams.get('expiresAt')||null,url.searchParams.get('newExpiry'));return send(result.status,result.body);
  }
  if(req.method==='GET'&&url.pathname==='/api/infrastructure')return send(200,await infrastructure());
  if(req.method==='GET'&&['/infrastructure','/infrastructure.js'].includes(url.pathname)){res.writeHead(200,{'Content-Type':url.pathname.endsWith('.js')?'text/javascript':'text/html'});return res.end(asset(url.pathname.endsWith('.js')?'infrastructure-ui.js':'infrastructure.html'));}
  if(url.pathname==='/api/setup')return send(409,{error:'Platform bootstrap is managed by the reviewed installer plan'});
  return send(404,{error:'Page not found'});
 }catch{send(503,{error:'Operation unavailable; inspect the private workflow state'});}
});
server.on('upgrade',(req,socket,head)=>projects.upgrade(req,socket,head));
let stopped=false;const timers=new Set();
function worker(fn,delay){const next=async()=>{if(stopped)return;try{await fn();}catch{console.error('Pilot worker could not advance; inspect its journal');}if(!stopped){const t=setTimeout(()=>{timers.delete(t);void next();},delay);t.unref();timers.add(t);}};void next();}
for(const [name,method,delay] of [['builds','refresh',3000],['imports','reconcile',3000],['backups','reconcile',60000],['branchCleanup','reconcile',5000]]){
 const handler=projects.simulationWorkers[name];if(handler)worker(()=>handler[method](),delay);
}
worker(()=>runtime.subscriptions.refresh(),15000);
function stop(){stopped=true;for(const timer of timers)clearTimeout(timer);server.close();}
process.on('SIGTERM',stop);process.on('SIGINT',stop);server.listen(8080,'0.0.0.0');
