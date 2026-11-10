// Administrator-only disposable lab harness; run inside the existing portal Pod.
// No GitHub writes, customer database copies or changes to serving templates.
import {readFileSync} from 'node:fs';
import {request} from 'node:https';
import {createHmac} from 'node:crypto';
import {provisionProject} from '/app/project-workload.mjs';
import {stagingAdmission,stagingResources} from '/app/staging-capacity.mjs';
import {ensureProjectDns} from '/app/project-dns.mjs';
import {deleteEnvironment} from '/app/project-delete.mjs';
const name='hmlab-envoy-only-check',ns='hmlab-projects',state='project-'+name;
if(process.env.NAMESPACE!=='hmlab-platform'||!process.argv.includes('--disposable-hmlab-only'))throw Error('Explicit disposable HMLAB scope required');
const config=JSON.parse(readFileSync('/app/github.json'));
if(config.origin!=='https://portal.cloud.odootec.com'||config.provisioning.namespace!==ns)throw Error('Unexpected portal identity');
const account='/var/run/secrets/kubernetes.io/serviceaccount/';
function k(path,body,method=body?'POST':'GET',opts={}){return new Promise((resolve,reject)=>{const raw=body&&JSON.stringify(body);const q=request({hostname:'kubernetes.default.svc',path,method,ca:readFileSync(account+'ca.crt'),headers:{Authorization:'Bearer '+readFileSync(account+'token','utf8').trim(),...(opts.metadataOnly&&{Accept:'application/json;as=PartialObjectMetadataList;g=meta.k8s.io;v=v1'}),...(raw&&{'Content-Type':method==='PATCH'?'application/merge-patch+json':'application/json','Content-Length':Buffer.byteLength(raw)})}},async r=>{try{let value='',length=0;for await(const part of r){length+=part.length;if(length>16*1024*1024)throw Error('Response exceeded limit');value+=part;}resolve({status:r.statusCode,data:r.statusCode===404?null:JSON.parse(value)});}catch(e){reject(e);}});q.setTimeout(15000,()=>q.destroy(Error('Kubernetes timeout')));q.on('error',reject);q.end(raw);});}
const core='/api/v1/namespaces/'+ns;
const path=(group,resource,suffix='')=>'/apis/'+group+'/namespaces/'+ns+'/'+resource+suffix;
const cm=core+'/configmaps/'+state,dep=path('apps/v1','deployments','/'+name+'-odoo');
const pilot={project:name,stateName:state,host:name+'.cloud.odootec.com',workloadNamespace:ns,workloadDeployment:name+'-odoo',dynamic:true};
async function ok(p,b,m,codes=[200,201]){const r=await k(p,b,m);if(!codes.includes(r.status))throw Error('Scoped operation failed: '+p+' ('+r.status+', '+r.data?.reason+')');return r.data;}
async function owned(p){const r=await k(p);if(r.status!==200||r.data.metadata.labels?.['hmlab.io/project']!==name)throw Error('Disposable ownership mismatch');return r.data;}
const action=process.argv.find(a=>['create','start','register','connect','cleanup','workers0','workers2','maintenance','normal','expire','renew'].includes(a));
if(action==='create'){
 if((await k(dep)).status!==404||(await k(cm)).status!==404)throw Error('Disposable target already exists; inspect instead of overwriting');
 // Use the existing Staging-sized admission profile, including its full reserves.
 // hmlab-ee20-verify supplies read-only admission context; no database is copied
 // and no parent project/branch record is changed by this standalone experiment.
 const records=(await ok(core+'/configmaps?labelSelector=hmlab.io%2Fproject-record%3Dtrue')).items;
 const parent=records.find(r=>r.data.name==='hmlab-ee20-verify');
 if(!parent)throw Error('Expected disposable test-project admission context');
 const admission=stagingAdmission(k,config),placement=await admission({project:'hmlab-ee20-verify',stages:JSON.parse(parent.data.stagingEnvironments||'[]'),projects:records.map(record=>({record}))});
 const testConfig=structuredClone(config);
 console.log(JSON.stringify({phase:'capacity',node:placement.node,backupVolume:placement.backupVolume}));
 pilot.record={data:{odooRelease:'20-community',proxyMode:'envoy-only'}};
 const testK=(p,b,m,opts)=>{if(b?.kind==='Cluster'&&b.metadata.name===name+'-db'){b.spec.resources=stagingResources.database;b.spec.postgresql.parameters.shared_buffers='128MB';b.spec.postgresql.parameters.effective_cache_size='512MB';}return k(p,b,m,opts);};
 await provisionProject(testK,testConfig,pilot,process.env.PROJECT_CONNECT_KEY,undefined,placement);
 const labels={'hmlab.io/project':name};
 const controller=`import hashlib,time\nfrom odoo import http\nfrom odoo.http import request\nclass ProxyCheck(http.Controller):\n @http.route('/hmlab/proxy-check',type='http',auth='user',csrf=False)\n def check(self,**kw):\n  h=request.httprequest.headers\n  return request.make_json_response({'uid':request.env.uid,'scheme':request.httprequest.scheme,'remote':request.httprequest.remote_addr,'xff':h.get('X-Forwarded-For'),'xreal':h.get('X-Real-IP'),'xfhost':h.get('X-Forwarded-Host'),'xfproto':h.get('X-Forwarded-Proto'),'authorization':bool(h.get('Authorization')),'prefix':h.get('X-Forwarded-Prefix'),'forwarded':h.get('Forwarded'),'partner':request.env.ref('hmlab_build_probe.envoy_partner').id})\n @http.route('/hmlab/proxy-upload',type='http',auth='user',methods=['POST'],csrf=False)\n def upload(self,**kw):\n  b=request.httprequest.get_data()\n  return request.make_json_response({'size':len(b),'sha256':hashlib.sha256(b).hexdigest()})\n @http.route('/hmlab/proxy-slow',type='http',auth='user',csrf=False)\n def slow(self,**kw):\n  time.sleep(125)\n  return request.make_json_response({'slept':125})\n`;
 const xml=`<odoo><record id="envoy_partner" model="res.partner"><field name="name">Envoy-only disposable proof</field></record><record id="proxy_report_action" model="ir.actions.report"><field name="name">Envoy-only PDF proof</field><field name="model">res.partner</field><field name="report_type">qweb-pdf</field><field name="report_name">hmlab_build_probe.proxy_test_report</field></record><template id="proxy_test_report"><t t-call="web.html_container"><t t-foreach="docs" t-as="o"><t t-call="web.external_layout"><div class="page"><h1>Envoy-only PDF proof</h1><p t-field="o.name"/><p>Fresh disposable database. No production data.</p></div></t></t></t></template></odoo>`;
 await ok(core+'/configmaps',{apiVersion:'v1',kind:'ConfigMap',metadata:{name:name+'-addon',labels},data:{'__init__.py':'from . import controllers\n','__manifest__.py':"{'name':'Envoy-only disposable checks','version':'20.0.1.0.0','depends':['web'],'data':['probe.xml'],'license':'LGPL-3'}",'controllers.py':controller,'probe.xml':xml}});
 await ensureProjectDns(config.provisioning.cloudflareDns,process.env.PROJECT_CLOUDFLARE_DNS_TOKEN,pilot.host);
 console.log(JSON.stringify({phase:'created',name,host:pilot.host,containers:['odoo'],workers:2}));
}else if(action==='start'){
 for(let attempt=0;attempt<6;attempt++){
 const d=await owned(dep),pod=d.spec.template.spec,o=pod.containers.find(c=>c.name==='odoo');
 if(pod.containers.length!==1||d.metadata.labels['hmlab.io/proxy-mode']!=='envoy-only')throw Error('Not a direct-mode canary');
 o.args=o.args.filter(a=>!a.startsWith('--workers=')&&!a.startsWith('--gevent-port='));o.args.push('--workers=2','--gevent-port=8072','--limit-time-real=900','--limit-time-cpu=600');
 pod.volumes.find(v=>v.name==='custom-addon').configMap.name=name+'-addon';
 const result=await k(dep,{metadata:{resourceVersion:d.metadata.resourceVersion},spec:{replicas:1,template:d.spec.template}},'PATCH');
 if(result.status===200)break;if(result.status!==409||attempt===5)throw Error('Canary startup failed');
 }
 const {setEnvoyWorkerRoute}=await import('/app/project-envoy.mjs');await setEnvoyWorkerRoute(k,ns,name,2);
 await ensureProjectDns(config.provisioning.cloudflareDns,process.env.PROJECT_CLOUDFLARE_DNS_TOKEN,pilot.host);
 console.log(JSON.stringify({phase:'started',name}));
}else if(action==='register'){
 await owned(dep);
 await ok(core+'/configmaps',{apiVersion:'v1',kind:'ConfigMap',metadata:{name:state,labels:{'hmlab.io/project-record':'true','hmlab.io/project':name}},data:{name,proxyMode:'envoy-only',host:pilot.host,repository:'https://github.com/'+config.owner+'/hmlab-ee20-verify',branch:'PRD',provisioned:'true',odooRelease:'20-community',odooVersion:'20.0',odooEdition:'Community',expiresAt:new Date(Date.now()+86400000).toISOString()}});
 console.log(JSON.stringify({phase:'registered',name}));
}else if(['workers0','workers2'].includes(action)){
 const v=Buffer.from(JSON.stringify({login:config.owner,exp:Date.now()+60000})).toString('base64url');const session=v+'.'+createHmac('sha256',process.env.SETUP_PASSWORD).update(v).digest('base64url');
 const r=await fetch('http://127.0.0.1:8080/api/projects?project='+name+'&workers='+action.at(-1),{method:'PATCH',headers:{Cookie:'hmlab_session='+session,Origin:config.origin,'X-Hmlab-Project':'1'}});
 if(r.status!==200)throw Error('Real worker API failed: '+r.status+' '+await r.text());console.log(JSON.stringify({phase:action,status:r.status}));
}else if(['maintenance','normal'].includes(action)){
 const {setEnvironmentBackend}=await import('/app/project-envoy.mjs');await setEnvironmentBackend(k,ns,name,action==='normal'?name+'-odoo':'build-maintenance');console.log(JSON.stringify({phase:action}));
}else if(['expire','renew'].includes(action)){
 const {subscriptions,newSubscription}=await import('/app/subscriptions.mjs');
 if(action==='expire'){const r=await ok(cm);await ok(cm,{metadata:{resourceVersion:r.metadata.resourceVersion},data:{subscriptionCode:newSubscription().subscriptionCode,expiresAt:new Date(Date.now()-60000).toISOString()}},'PATCH');}
 const scoped=async(p,b,m,opts)=>{const r=await k(p,b,m,opts);if(!b&&p===core+'/configmaps?labelSelector=hmlab.io%2Fproject-record%3Dtrue')r.data.items=r.data.items.filter(x=>x.metadata.name===state);return r;};
 const sub=subscriptions(config,scoped);
 if(action==='renew'){const r=await ok(cm);const result=await sub.renew(name,r.data.expiresAt,new Date(Date.now()+86400000).toISOString());if(result.status!==200)throw Error('Renew failed');}
 await sub.refresh();await sub.refresh();console.log(JSON.stringify({phase:action}));
}else if(action==='connect'){
 const v=Buffer.from(JSON.stringify({login:config.owner,exp:Date.now()+60000})).toString('base64url');
 const session=v+'.'+createHmac('sha256',process.env.SETUP_PASSWORD).update(v).digest('base64url');
 const r=await fetch('http://127.0.0.1:8080/github/connect?project='+name,{headers:{Cookie:'hmlab_session='+session},redirect:'manual'});
 if(r.status!==200)throw Error('Actual portal Connect failed: '+r.status);
 process.stdout.write(await r.text()); // Ephemeral ticket only; pipe privately to a test client, never log.
}else if(action==='cleanup'){
 await deleteEnvironment(k,config.provisioning,process.env.PROJECT_CLOUDFLARE_DNS_TOKEN,pilot);
 console.log(JSON.stringify({phase:'deleted',name}));
}else throw Error('Choose a scoped action');
