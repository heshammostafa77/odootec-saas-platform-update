import {readFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const WS=createRequire(import.meta.url)(existsSync('/terminal/ws.cjs')?'/terminal/ws.cjs':fileURLToPath(new URL('../terminal/ws.cjs',import.meta.url)));
import {randomBytes} from 'node:crypto';
import {buildLock} from './builds.mjs';
import {expired} from './subscriptions.mjs';
import {createInputRecorder} from './shell-input.mjs';
import {odooRuntime} from './odoo-runtime.mjs';
const {WebSocket,WebSocketServer}=WS;
const account='/var/run/secrets/kubernetes.io/serviceaccount/';
export const shellQuote=value=>"'"+String(value).replaceAll("'","'\\''")+"'";
export function shellCommand({project,branch,production,development=false,version,addons}){
 const welcome=`ODOOTEC CLOUD\nConnected to ${production?'PRODUCTION':development?'DEVELOPMENT':'STAGING'} · ${project} · ${branch}\nOdoo ${version} · Changes to this database take effect immediately.\nCommands typed in this session are recorded in its audit log.\nInput not shown on screen, such as passwords, is not recorded.\n\nUseful commands:\n  odoo-bin shell    Open the Odoo Python shell (exit to return)\n  psql              Open PostgreSQL for this environment\n  odootec-storage     Show database and PostgreSQL attachment sizes\n  odoo-restart      Restart Odoo in this pod (asks for confirmation)\n  odootec-help        Show this help\n\nUse the Logs tab for live application logs. Deploy module updates through Builds.\nRepository addons are read-only; push code through GitHub.\n`;
 const rc=`export TERM=xterm-256color HISTFILE=/dev/null LANG=C.UTF-8 LC_ALL=C.UTF-8\nexport TMOUT=900\nreadonly TMOUT\nstty -echoctl 2>/dev/null || true\ncd /mnt/project-addons 2>/dev/null || cd /mnt/extra-addons\nexport PS1=${shellQuote('\\[\\e[35m\\]'+project+' ['+branch+']\\[\\e[0m\\] \\w $ ')}
odootec-help(){ printf '%s\\n' ${shellQuote(welcome)}; }
odoo-bin(){ if [[ "\${1:-}" == shell ]]; then shift; /entrypoint.sh odoo shell -d "\${HMLAB_DATABASE:-odoo}" ${odooRuntime(version).noHttp} --workers=0 --max-cron-threads=0 ${shellQuote('--addons-path='+addons)} "$@"; else printf 'Use odoo-bin shell here; deploy updates through the portal Builds workflow.\\n'; return 1; fi; }
psql(){ PGPASSWORD="$PASSWORD" command psql -h "$HOST" -U "\${USER:-odoo}" -d "\${HMLAB_DATABASE:-odoo}" "$@"; }
odootec-storage(){ psql -X -c "SELECT pg_size_pretty(pg_database_size(current_database())) AS database_including_attachments, pg_size_pretty(coalesce(sum(octet_length(db_datas)),0)::bigint) AS attachment_payloads, count(*) FILTER(WHERE db_datas IS NOT NULL) AS stored_attachments FROM ir_attachment;"; }
# Earlier names, kept so existing habits still work (not listed in the banner).
hmlab-storage(){ odootec-storage "$@"; }
hmlab-help(){ odootec-help "$@"; }
odoo-restart(){ local answer; read -r -p 'Restart Odoo in THIS pod? Type RESTART: ' answer; [[ "$answer" == RESTART ]] || return 1; kill -TERM 1; }
odootec-help
`;
 return ['bash','-c','exec timeout --foreground --signal=HUP 3600 bash --noprofile --rcfile <(printf %s '+shellQuote(rc)+') -i'];
}
export function shellAdmission(req,config,isOwner){
 if(req.headers.origin!==config.origin||!isOwner(req))return false;
 const url=new URL(req.url,'http://localhost');
 return url.pathname==='/api/project-shell/socket'&&Boolean(config.provisioning?.shellEnabled);
}
// audit(req,project,branch,scope,action,result,detail): the project Audit Logs (project-audit.mjs); never throws into the shell.
export function projectShell({config,kubernetes,resolve,isOwner,authorize=async()=>true,actor=()=>config.owner,audit=async()=>{}}){
 const note=(...args)=>{Promise.resolve().then(()=>audit(...args)).catch(()=>{});};
 const sessions=new Map(),server=new WebSocketServer({noServer:true,maxPayload:16384,perMessageDeflate:false});
 const ns=config.provisioning?.namespace;
 // Session records (ConfigMaps labelled hmlab.io/shell-session) are kept 90 days, like the Audit Logs.
 const retentionMs=90*86400000;
 async function prune(at=Date.now()){
  if(!ns)return 0;let removed=0;
  try{
   const list=await kubernetes('/api/v1/namespaces/'+ns+'/configmaps?'+new URLSearchParams({labelSelector:'hmlab.io/shell-session=true'}));
   if(list.status!==200)throw Error('list failed ('+list.status+')');
   for(const item of list.data.items){
    const name=item.metadata.name;
    if(!/^shell-[0-9a-f]{24}$/.test(name)||sessions.has(name)||!(at-Date.parse(item.metadata.creationTimestamp)>retentionMs))continue;
    const r=await kubernetes('/api/v1/namespaces/'+ns+'/configmaps/'+name,{apiVersion:'v1',kind:'DeleteOptions',preconditions:{uid:item.metadata.uid}},'DELETE');
    if([200,202].includes(r.status))removed++;
   }
  }catch(error){console.error('Shell record cleanup:',error.message);}
  return removed;
 }
 if(config.provisioning?.shellEnabled&&ns){setTimeout(()=>void prune(),60000).unref();setInterval(()=>void prune(),3600000).unref();}
 const reject=(socket,status)=>{if(!socket.destroyed)socket.end('HTTP/1.1 '+status+'\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');};
 async function target(project,branch,scope){
  const pilot=await resolve(project,branch,scope);
  if(!pilot||pilot.record.data.deleting||!pilot.record.data.provisioned||expired(pilot.record.data))throw Error('Choose an active deployed Production, Staging or Development branch.');
  const namespace=pilot.workloadNamespace||ns;
  const d=pilot.deployment ? {status:200,data:pilot.deployment} : await kubernetes('/apis/apps/v1/namespaces/'+namespace+'/deployments/'+pilot.workloadDeployment);
  if(d.status!==200||d.data.metadata.annotations?.[buildLock]||!d.data.spec.replicas||!d.data.status?.availableReplicas)throw Error('This environment is not available for a shell.');
  const labels=d.data.spec.selector.matchLabels;
  const selector=new URLSearchParams({labelSelector:Object.entries(labels).map(([key,value])=>key+'='+value).join(',')});
  const pods=await kubernetes('/api/v1/namespaces/'+namespace+'/pods?'+selector);
  if(pods.status!==200)throw Error('Could not locate the Odoo pod.');
  const pod=pods.data.items.find(p=>!p.metadata.deletionTimestamp&&p.status.phase==='Running'&&p.metadata.ownerReferences?.some(o=>o.kind==='ReplicaSet')&&
   Object.entries(labels).every(([key,value])=>p.metadata.labels[key]===value)&&p.spec.containers.some(c=>c.name==='odoo')&&p.status.containerStatuses?.find(c=>c.name==='odoo')?.ready);
  if(!pod)throw Error('No ready Odoo container is available.');
  const app=d.data.spec.template.spec.containers.find(c=>c.name==='odoo');
  return {pilot,namespace,pod:pod.metadata.name,command:shellCommand({project:pilot.project,branch,production:!pilot.parentStateName,development:Boolean(pilot.development),version:pilot.record.data.odooVersion||'20.0',addons:app?.args?.find(a=>a.startsWith('--addons-path='))?.slice(14)||'/mnt/extra-addons'})};
 }
 async function upgrade(req,socket,head){
  if(!shellAdmission(req,config,isOwner)){reject(socket,'403 Forbidden');return;}
  if(sessions.size>=4){reject(socket,'429 Too Many Requests');return;}
  const url=new URL(req.url,'http://localhost'),project=url.searchParams.get('project'),branch=url.searchParams.get('branch'),scope=url.searchParams.get('scope');
  if([...sessions.values()].filter(s=>s.project===project).length>=2){reject(socket,'429 Too Many Requests');return;}
  const id='shell-'+randomBytes(12).toString('hex');
  sessions.set(id,{project});let upstream;
  try{
   if(!await authorize(req,project,branch,scope)){note(req,project,branch,scope,'Open shell','refused','Refused: no shell access to this environment');reject(socket,'403 Forbidden');sessions.delete(id);return;}
   const selected=await target(project,branch,scope);
   if(socket.destroyed||!isOwner(req)||!await authorize(req,project,branch,scope))throw Error('Session unavailable');
   const query=new URLSearchParams({container:'odoo',stdin:'true',stdout:'true',stderr:'false',tty:'true'});selected.command.forEach(c=>query.append('command',c));
   upstream=new WebSocket('wss://kubernetes.default.svc/api/v1/namespaces/'+selected.namespace+'/pods/'+selected.pod+'/exec?'+query,'v5.channel.k8s.io',{
    headers:{Authorization:'Bearer '+readFileSync(account+'token','utf8').trim()},ca:readFileSync(account+'ca.crt'),handshakeTimeout:10000,perMessageDeflate:false,maxPayload:1048576});
   // Buffer the greeting until the browser WebSocket handshake completes.
   const initial=[];let client;const early=data=>{if(initial.length<100)initial.push(Buffer.from(data));};upstream.on('message',early);
   await new Promise((resolve,reject)=>{upstream.once('open',resolve);upstream.once('error',reject);});
   if(socket.destroyed)throw Error('Browser disconnected');
   const auditPath='/api/v1/namespaces/'+ns+'/configmaps/'+id;
   const audit=await kubernetes('/api/v1/namespaces/'+ns+'/configmaps',{apiVersion:'v1',kind:'ConfigMap',metadata:{name:id,labels:{'hmlab.io/project':selected.pilot.project,'hmlab.io/shell-session':'true'}},data:{project,branch,pod:selected.pod,owner:actor(req),startedAt:new Date().toISOString(),state:'connected'}});
   if(audit.status!==201)throw Error('Could not record shell session');
   const recorder=createInputRecorder();
   // Audit writes go out in order so a slow periodic save cannot overwrite the final one.
   // A save that fails ends the session (security audit 2026-11-28): commands must not go unrecorded. It is
   // logged and written to the project Audit Logs once; the final save after stop only logs.
   let writes=Promise.resolve(),saveFailed=false;const record=data=>{writes=writes.then(async()=>{
    let status=0;try{status=(await kubernetes(auditPath,{data},'PATCH')).status;}catch{}
    if(status===200||saveFailed)return;saveFailed=true;
    console.error('Shell audit record:',id,'save failed',status||'error');
    note(req,project,branch,scope,'Shell audit record','failed','The session record could not be saved; the session was ended');
    stopRef('Session audit record could not be saved');
   });};
   let stopRef=()=>{};
   const flush=()=>{const input=recorder.take();if(input!==null)record({input});};
   if(upstream.readyState!==WebSocket.OPEN)throw Error('Remote shell exited before the browser connected');
   server.handleUpgrade(req,socket,head,ws=>{client=ws;});
   if(!client)throw Error('WebSocket handshake failed');
   let timer;let ended=false,lastInput=Date.now(),traffic=0,trafficAt=Date.now();
   const started=Date.now();
   client.send(JSON.stringify({type:'connected',pod:selected.pod,environment:selected.pilot.project,branch}));
   note(req,project,branch,scope,'Open shell','done','Pod '+selected.pod);
   const stop=(reason='disconnected')=>{if(ended)return;ended=true;clearInterval(timer);sessions.delete(id);
    if(upstream.readyState===WebSocket.OPEN){upstream.send(Buffer.from([255,0]));upstream.close();}else upstream.terminate();
    if(client.readyState===WebSocket.OPEN)client.close(1000,reason.slice(0,120));
    const input=recorder.take(true);
    record({state:'closed',endedAt:new Date().toISOString(),reason,...(input!==null&&{input})});
    note(req,project,branch,scope,'Close shell','done',reason+' after '+Math.max(1,Math.round((Date.now()-started)/60000))+' min');
   };
   stopRef=stop;
   const output=buffer=>{if(ended||client.readyState!==WebSocket.OPEN)return;if(client.bufferedAmount>1048576)return stop('Terminal output exceeded the buffer limit');
    const channel=buffer[0];if(channel===1||channel===2){recorder.output(buffer.subarray(1));client.send(buffer.subarray(1));}else if(channel===3){client.send(JSON.stringify({type:'exit',message:'The remote shell has exited.'}));stop('Shell exited');}};
   upstream.off('message',early);upstream.on('message',output);for(const data of initial)output(data);
   client.on('message',(raw,binary)=>{try{
    if(binary||raw.length>12000)throw Error('Invalid terminal input');
    if(Date.now()-trafficAt>1000){traffic=0;trafficAt=Date.now();}traffic+=raw.length;if(traffic>65536)throw Error('Input rate exceeded');
    const data=JSON.parse(raw.toString());if(upstream.readyState!==WebSocket.OPEN)return;
    if(data.type==='input'&&typeof data.data==='string'&&data.data.length<=8192){lastInput=Date.now();recorder.feed(data.data);if(recorder.full())return stop('Session audit record is full; reconnect to continue');upstream.send(Buffer.concat([Buffer.from([0]),Buffer.from(data.data)]));}
    else if(data.type==='resize'&&Number.isInteger(data.cols)&&Number.isInteger(data.rows)&&data.cols>=20&&data.cols<=500&&data.rows>=5&&data.rows<=200){upstream.send(Buffer.concat([Buffer.from([4]),Buffer.from(JSON.stringify({Width:data.cols,Height:data.rows}))]));}
    else throw Error('Invalid terminal message');
   }catch{stop('Invalid terminal input');}});
   client.on('close',()=>stop());client.on('error',()=>stop());upstream.on('close',()=>stop('Remote shell disconnected'));upstream.on('error',()=>stop('Remote shell connection failed'));
   let checking=false,pong=true;client.on('pong',()=>{pong=true;});
   if(ended)return;
   timer=setInterval(async()=>{flush();if(recorder.full())return stop('Session audit record is full; reconnect to continue');if(Date.now()-lastInput>900000||Date.now()-started>3600000||!isOwner(req))return stop('Session expired or inactive');
    if(!pong)return stop('Browser connection inactive');pong=false;if(client.readyState===WebSocket.OPEN)client.ping();
    if(checking)return;checking=true;try{if(!await authorize(req,project,branch,scope))return stop('Project access revoked');const current=await target(project,branch,scope);if(current.pod!==selected.pod)stop('Odoo pod changed; reconnect to continue');}catch{stop('Environment unavailable');}finally{checking=false;}
   },15000);timer.unref();
  }catch(error){sessions.delete(id);upstream?.terminate();console.error('Shell connection:',id,error.message);note(req,project,branch,scope,'Open shell','failed','Failed: the shell could not be opened');reject(socket,'503 Service Unavailable');}
 }
 return {upgrade,prune};
}
