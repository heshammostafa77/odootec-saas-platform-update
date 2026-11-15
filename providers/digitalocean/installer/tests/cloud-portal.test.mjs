import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createHmac,generateKeyPairSync} from 'node:crypto';
import {fixture,portalModule,paths} from './helpers/lifecycle-fixture.mjs';
const sha='a'.repeat(40),next='b'.repeat(40),I='odoo-platform.io/installation';
const clone=structuredClone;
function create(){
 const f=fixture(),production=f.input('contract-only').contract,staging=f.input('contract-stage','source').contract;
 f.api.objects.delete(paths.maps+'/project-contract-only');f.api.objects.delete(paths.maps+'/project-contract-stage');
 const config={...clone(f.config),owner:'fresh-owner',installationId:'900',allowedUsers:['fresh-owner'],personal:true,platformNamespace:'platform',prometheusUrl:'http://metrics.platform.svc:9090'};
 Object.assign(config.provisioning,{buildsEnabled:true,shellEnabled:true,odooReleases:[{id:'18-enterprise',version:'18.0',edition:'Enterprise',image:'registry.new.invalid/enterprise@sha256:'+'1'.repeat(64),imagePullSecret:'fresh-pull',sharedStateConfigMap:'project-shared-state-18',addonsPath:'/opt/odoo/enterprise,/mnt/extra-addons'}],
 backups:{enabled:true,prefix:'platform/projects',endpoint:'https://storage.new.invalid',bucket:'fresh-backups',region:'fresh-1',existingSecret:'fresh-backup',image:'worker:fake',scratchSize:'10Gi'}});
 const descriptor={capacity:{maxStagingPerProject:f.c.policy.maxPerProject,maxStagingTotal:f.c.policy.maxTotal,maxAgeSeconds:f.c.policy.maxAgeSeconds,reserve:clone(f.c.policy.reserve)},context:'new-cloud-target',config,contracts:{production,staging},dns:{mode:'manual',zone:'example.com',gatewayNamespace:'platform',gatewayName:'gateway'},productionTransportEnabled:false,providerAcceptance:false};
 const transport={...f.api.transport(),context:descriptor.context,clusterUID:f.c.clusterUID,now:()=>1800000000};
 const credentials={appId:'900',clientId:'fresh-client',clientSecret:'synthetic-oauth',webhookSecret:'synthetic-hook',sessionKey:'synthetic-session',projectKey:'synthetic-project',privateKey:generateKeyPairSync('rsa',{modulusLength:2048}).privateKey};
 const calls=[],repos=new Map(),branches=new Map();let login='fresh-owner';
 const response=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>clone(data),body:{cancel:async()=>{} }});
 const http={kind:'in-memory-test',async dns({host,clusterUID}){return {host,clusterUID,matchesGateway:true,tlsCovered:true};},async fetch(url,options={}){
  const u=new URL(url),path=u.pathname,method=options.method||'GET',body=typeof options.body==='string'?JSON.parse(options.body):options.body;
  calls.push({host:u.host,path,method});
  if(u.host==='github.com'&&path==='/login/oauth/access_token')return response({access_token:'synthetic-user-token'});
  if(u.host==='api.github.com'){
   if(path==='/user')return response({login});
   if(path==='/app/installations/900')return response({account:{login:'fresh-owner'}});
   if(path==='/app/installations/900/access_tokens')return response({token:'synthetic-installation-token'});
   if(path==='/installation/repositories')return response({repositories:[...repos.values()],total_count:repos.size});
   if(path==='/user/repos'&&method==='POST'){const repo=repository(body.name);repo.description=body.description;repos.set(repo.full_name,repo);branches.set(repo.full_name+'/main',sha);return response(repo,201);}
   const match=/^\/repos\/([^/]+\/[^/]+)(.*)$/.exec(path);
   if(match){const [,full,rest]=match,repo=repos.get(full);if(!repo)return response({},404);
    if(!rest)return response(repo);
    if(rest.startsWith('/contents/addons/hmlab_build_probe'))return response([{name:'__init__.py'}]);
    if(rest.startsWith('/branches/')){const branch=decodeURIComponent(rest.slice(10)),head=branches.get(full+'/'+branch);return head?response({commit:{sha:head,commit:{message:'Synthetic update',tree:{sha}}}}):response({},404);}
    if(rest==='/branches')return response([...branches.keys()].filter(k=>k.startsWith(full+'/')).map(k=>({name:k.slice(full.length+1),commit:{sha:branches.get(k)}})));
    if(rest.startsWith('/git/ref/heads/')){const branch=decodeURIComponent(rest.slice(15)),head=branches.get(full+'/'+branch);return head?response({object:{sha:head}}):response({},404);}
    if(rest==='/git/refs'&&method==='POST'){const branch=body.ref.slice(11);branches.set(full+'/'+branch,body.sha);return response({object:{sha:body.sha}},201);}
    if(rest.startsWith('/compare/'))return response({status:'ahead',ahead_by:1,behind_by:0,merge_base_commit:{sha},commits:[],files:[]});
    if(rest==='/merges'&&method==='POST'){branches.set(full+'/PRD',next);return response({sha:next},201);}
    if(rest==='/commits')return response([{sha,author:{login:'fresh-owner'},commit:{message:'Synthetic commit',committer:{date:'2026-11-10T12:00:00Z'},author:{name:'Fresh'}}}]);
   }
   throw Error('Unexpected fake GitHub route '+path);
  }
  if(u.host==='metrics.platform.svc:9090')return response({status:'success',data:{result:[]}});
  if(u.host.endsWith('.projects.svc'))return response({},200);
  throw Error('Unexpected external host '+u.host);
 }};
 const store={kind:'in-memory-test',endpoint:config.provisioning.backups.endpoint,bucket:config.provisioning.backups.bucket,list:async()=>[],json:async()=>({}),get:async()=>({}),upload:async(_key,req)=>{let size=0;for await(const x of req)size+=x.length;return {size,sha256:'c'.repeat(64),versionId:'version-synthetic'};},remove:async()=>{throw Error('Unexpected object deletion');}};
 const exec={kind:'in-memory-test',open:async()=>{throw Error('No real shell socket is permitted in this test');}};
 const probe=async({address})=>({inRecovery:false,address,started:'2026-11-10T00:00:00Z'});
 const portal=portalModule.portalSimulation({descriptor,transport,http,store,exec,c:f.c,holder:f.holder,metrics:f.metrics,probe,credentials,html:'<main>preserved portal</main>'});
 function repository(name='sample'){return {id:123,name,full_name:'fresh-owner/'+name,html_url:'https://github.com/fresh-owner/'+name,private:true,owner:{login:'fresh-owner'},default_branch:'main'};}
 async function request(url,{method='GET',headers={},body='',cookie}={}){
  const req=Readable.from(body?[Buffer.from(body)]:[]);Object.assign(req,{url,method,headers:{...headers,...(cookie?{cookie}:{})}});
  const result={headers:{}};const res={setHeader:(k,v)=>result.headers[k]=v,writeHead:(status,h)=>{result.status=status;Object.assign(result.headers,h);},end:data=>result.text=String(data||'')};
  result.handled=await portal.handler(req,res,(status,data)=>Object.assign(result,{status,data}));return result;
 }
 const session=()=>{const v=Buffer.from(JSON.stringify({login,exp:Date.now()+60000})).toString('base64url');return 'hmlab_session='+v+'.'+createHmac('sha256',credentials.sessionKey).update(v).digest('base64url');};
 const auth={origin:config.origin,'x-hmlab-project':'1'};
 function seedProject(name='sample',extra={}){
  const repo=repository(name);repos.set(repo.full_name,repo);branches.set(repo.full_name+'/main',sha);branches.set(repo.full_name+'/PRD',sha);
  return f.api.seed(paths.maps,{apiVersion:'v1',kind:'ConfigMap',metadata:{name:'project-'+name,namespace:'projects',labels:{[I]:'platform','hmlab.io/project':name,'hmlab.io/project-record':'true'}},data:{name,host:name+'.apps.example.com',repository:repo.html_url,repositoryId:'123',fullName:repo.full_name,branch:'PRD',odooVersion:'20.0',odooEdition:'Community',odooRelease:'20-community',...extra}});
 }
 async function provision(name='sample',sourceProject){
  const state=f.api.objects.get(paths.maps+'/project-'+name);const pilot={project:name,stateName:state.metadata.name,host:state.data.host,workloadNamespace:'projects',workloadDeployment:name+'-odoo',record:clone(state)};
  const result=await portal.coordinator.provision({config:portal.config,pilot,key:credentials.projectKey,sourceProject,contract:sourceProject?staging:production});return {result,pilot};
 }
 function materialize(name='sample',instances=3){
  const entry=f.api.journal().entries[name],db=f.api.objects.get(paths.db+'/'+name+'-db'),labels={...db.metadata.labels,'cnpg.io/cluster':name+'-db'};
  db.status={conditions:[{type:'Ready',status:'True'}],readyInstances:instances,currentPrimary:name+'-db-1'};
  for(let i=1;i<=instances;i++){
   const claim=f.api.seed(paths.claims,{apiVersion:'v1',kind:'PersistentVolumeClaim',metadata:{name:name+'-db-'+i,namespace:'projects',labels,ownerReferences:[{kind:'Cluster',uid:db.metadata.uid}]},spec:{storageClassName:'platform-csi',volumeName:name+'-disk-'+i,resources:{requests:{storage:'10Gi'}}},status:{phase:'Bound'}});
   f.api.seed('/api/v1/persistentvolumes',{kind:'PersistentVolume',metadata:{name:claim.spec.volumeName},spec:{storageClassName:'platform-csi',persistentVolumeReclaimPolicy:'Delete',csi:{driver:'dobs.csi.digitalocean.com',volumeHandle:name+'-handle-'+i},claimRef:{namespace:'projects',name:claim.metadata.name,uid:claim.metadata.uid}},status:{phase:'Bound'}});
   f.api.seed('/api/v1/namespaces/projects/pods',{kind:'Pod',metadata:{name:name+'-db-'+i,namespace:'projects',labels,ownerReferences:[{kind:'Cluster',uid:db.metadata.uid}]},spec:{nodeName:'worker'+(i-1),containers:clone((sourceProjectFor(name)?staging:production).podSpec.containers)},status:{phase:'Running',podIP:'10.20.0.'+i,conditions:[{type:'Ready',status:'True'}]}});
  }
  const d=f.api.objects.get('/apis/apps/v1/namespaces/projects/deployments/'+name+'-odoo');d.metadata.generation=1;d.spec.template.metadata.annotations={'hmlab.io/git-revision':sha};d.status={observedGeneration:1,availableReplicas:d.spec.replicas,updatedReplicas:d.spec.replicas};
  function sourceProjectFor(){return instances===1;}
 }
 async function ready(name='sample'){
  seedProject(name);await provision(name);materialize(name);await provision(name);
  const d=f.api.objects.get('/apis/apps/v1/namespaces/projects/deployments/'+name+'-odoo');d.spec.replicas=1;d.status.availableReplicas=1;d.status.updatedReplicas=1;
  const state=f.api.objects.get(paths.maps+'/project-'+name);state.data.provisioned='true';return state;
 }
 return {...f,portal,descriptor,request,session,auth,credentials,calls,repos,branches,seedProject,provision,materialize,ready,setLogin:x=>login=x,http,store,exec};
}

test('actual OAuth handler uses fresh App, PKCE and redirects to Projects',async()=>{
 const f=create(),first=await f.request('/github/login');assert.equal(first.status,303);
 const u=new URL(first.headers.Location);assert.equal(u.searchParams.get('client_id'),'fresh-client');assert.equal(u.searchParams.get('redirect_uri'),'https://portal.apps.example.com/github/callback');assert.ok(u.searchParams.get('code_challenge'));
 const cookie=first.headers['Set-Cookie'].split(';')[0];const callback=await f.request('/github/callback?code=synthetic&state='+u.searchParams.get('state'),{cookie});
 assert.equal(callback.status,303);assert.equal(callback.headers.Location,'/projects');assert.ok(callback.headers['Set-Cookie'].some(c=>c.startsWith('hmlab_session=')));
 f.setLogin('unauthorized');const denied=await f.request('/github/callback?code=x&state='+u.searchParams.get('state'),{cookie});assert.equal(denied.status,403);
});
test('live/forged adapters, wrong cluster, foreign records and anonymous mutations are refused',async()=>{
 assert.throws(()=>portalModule.cloudPortalLive(),/disabled/);
 const f=create();assert.equal((await f.request('/api/projects?repository=123&name=fresh-owner/sample',{method:'POST'})).status,401);
 f.api.objects.get('/api/v1/namespaces/kube-system').metadata.uid='changed';await assert.rejects(f.portal.kubernetes(paths.maps+'/project-test'),/identity/);
});
test('actual project list and Connect bind current selected domain and serving environment',async()=>{
 const f=create();await f.ready();
 const listed=await f.request('/api/projects',{cookie:f.session()});assert.equal(listed.status,200);assert.equal(listed.data.projects[0].ready,true,JSON.stringify({project:listed.data.projects[0],deployment:f.api.objects.get('/apis/apps/v1/namespaces/projects/deployments/sample-odoo')?.status,gen:f.api.objects.get('/apis/apps/v1/namespaces/projects/deployments/sample-odoo')?.metadata.generation}));assert.equal(listed.data.projects[0].host,'sample.apps.example.com');
 const connected=await f.request('/github/connect?project=sample',{cookie:f.session()});assert.equal(connected.status,200);assert.match(connected.text,/https:\/\/sample.apps.example.com\/hmlab\/connect/);assert.equal(connected.headers['Cache-Control'],'no-store');
 assert.equal(f.calls.some(c=>c.host.includes('odootec.com')),false);
});
test('signed pushes enqueue the actual cloud build record once; invalid signatures do not mutate',async()=>{
 const f=create();await f.ready();const event={installation:{id:900},repository:{id:123,full_name:'fresh-owner/sample'},ref:'refs/heads/PRD',after:next,head_commit:{message:'New code'}};
 const body=JSON.stringify(event),headers={'x-github-event':'push','x-hub-signature-256':'sha256='+createHmac('sha256',f.credentials.webhookSecret).update(body).digest('hex')};
 const a=await f.request('/github/webhook',{method:'POST',headers,body}),b=await f.request('/github/webhook',{method:'POST',headers,body});assert.equal(a.status,202,JSON.stringify(a.data));assert.equal(b.status,202,JSON.stringify(b.data));assert.equal(a.data.build,b.data.build);
 const record=f.api.objects.get(paths.maps+'/'+a.data.build);assert.equal(record.metadata.labels[I],'platform');assert.equal(JSON.parse(record.data.state).cloudSnapshotContext.databaseUID,f.api.journal().entries.sample.databaseUID);
 const before=f.api.calls.filter(c=>c.method!=='GET').length;const bad=await f.request('/github/webhook',{method:'POST',headers:{...headers,'x-hub-signature-256':'sha256='+'0'.repeat(64)},body});assert.equal(bad.status,401);assert.equal(f.api.calls.filter(c=>c.method!=='GET').length,before);
});
test('Create Project reserves PRD from main and resumes owned CSI creation before queuing its first build',async()=>{
 const f=create(),repo={id:321,name:'new-project',full_name:'fresh-owner/new-project',html_url:'https://github.com/fresh-owner/new-project',private:true,owner:{login:'fresh-owner'},default_branch:'main'};
 f.repos.set(repo.full_name,repo);f.branches.set(repo.full_name+'/main',sha);
 const code=await f.portal.subscriptions.issue();const url='/api/projects?repository=321&name=fresh-owner/new-project';
 const options={method:'POST',headers:f.auth,cookie:f.session(),body:JSON.stringify({code,releaseId:'18-enterprise'})};
 const first=await f.request(url,options);assert.equal(first.status,409,JSON.stringify(first.data));assert.match(first.data.error,/CSI/);
 assert.equal(f.branches.get(repo.full_name+'/PRD'),sha);assert.equal(f.branches.get(repo.full_name+'/main'),sha);
 const state=f.api.objects.get(paths.maps+'/project-new-project'),uid=state.metadata.uid;
 assert.equal(state.data.provisioned,undefined);const db=f.api.objects.get(paths.db+'/new-project-db');assert.equal(db.spec.instances,3);
 const app=f.api.objects.get('/apis/apps/v1/namespaces/projects/deployments/new-project-odoo');assert.match(app.spec.template.spec.containers.find(c=>c.name==='odoo').image,/registry.new.invalid\/enterprise@sha256:/);
 f.materialize('new-project');const second=await f.request(url,options);assert.equal(second.status,201,JSON.stringify(second.data));
 assert.equal(f.api.objects.get(paths.maps+'/project-new-project').metadata.uid,uid);assert.equal(f.api.objects.get(paths.maps+'/project-new-project').data.provisioned,'true');
 assert.equal([...f.api.objects.values()].filter(o=>o.metadata.labels?.['hmlab.io/build-record']==='true').length,1);
});
test('actual Staging fork retains Production source, custom branch name and its own neutralized database',async()=>{
 const f=create();await f.ready();
 const url='/api/staging-fork?project=sample&source=PRD&branch=qa-team';const options={method:'POST',cookie:f.session(),headers:f.auth};
 const first=await f.request(url,options);assert.equal(first.status,409,JSON.stringify(first.data));
 const parent=f.api.objects.get(paths.maps+'/project-sample'),stage=JSON.parse(parent.data.stagingEnvironments)[0];assert.equal(stage.branch,'qa-team');
 const copyDb=f.api.objects.get(paths.db+'/'+stage.name+'-db');assert.equal(copyDb.spec.instances,1);assert.equal(copyDb.spec.bootstrap.initdb.import.source.externalCluster,'production');assert.equal(copyDb.spec.externalClusters[0].connectionParameters.host,'sample-db-rw');
 const deployment=f.api.objects.get('/apis/apps/v1/namespaces/projects/deployments/'+stage.name+'-odoo');assert.match(deployment.spec.template.spec.initContainers.find(c=>c.name==='build-addon').args.join(' '),/neutralize/);
 f.materialize(stage.name,1);const second=await f.request(url,options);assert.equal(second.status,201,JSON.stringify(second.data));
 assert.equal(f.branches.get('fresh-owner/sample/qa-team'),sha);assert.equal(f.api.objects.get(paths.db+'/sample-db').spec.instances,3);
 assert.equal(JSON.parse(f.api.objects.get(paths.maps+'/project-sample').data.stagingEnvironments)[0].configured,true);
});
test('manual backup and coordinated daily scheduler reserve real Job budgets and pin the primary',async()=>{
 const f=create();await f.ready();
 const result=await f.request('/api/project-backups?project=sample&branch=PRD&comment=before-test',{method:'POST',cookie:f.session(),headers:f.auth});assert.equal(result.status,202,JSON.stringify(result.data));
 const job=f.api.objects.get('/apis/batch/v1/namespaces/projects/jobs/'+result.data.id);assert.ok(job.metadata.uid);assert.equal(job.metadata.labels[I],'platform');
 assert.equal(job.spec.template.spec.volumes.some(v=>v.persistentVolumeClaim),false);
 const env=Object.fromEntries(job.spec.template.spec.containers[0].env.map(e=>[e.name,e.value]));assert.equal(env.PGHOSTADDR,'10.20.0.1');assert.equal(JSON.parse(env.CLOUD_PRIMARY).podUID,f.api.objects.get('/api/v1/namespaces/projects/pods/sample-db-1').metadata.uid);assert.ok(env.CLOUD_MANUAL_CONTEXT);
 assert.ok(f.api.journal().entries.sample.manualJobs);const denied=await f.request('/api/project-backups?project=sample&branch=QA',{method:'POST',cookie:f.session(),headers:f.auth});assert.equal(denied.status,400);
 job.status={succeeded:1};await f.portal.handler.simulationWorkers.backups.reconcile();await f.portal.handler.simulationWorkers.backups.reconcile();
 assert.equal([...f.api.objects.values()].filter(o=>o.kind==='Job'&&o.metadata.name.startsWith('backup-auto-')).length,1);assert.equal([...f.api.objects.values()].filter(o=>o.kind==='CronJob').length,0);
});
test('browser import uploads a versioned object then uses an isolated validation Job',async()=>{
 const f=create();await f.ready();
 const result=await f.request('/api/project-imports?project=sample&branch=PRD',{method:'POST',cookie:f.session(),headers:{...f.auth,'content-type':'application/zip','content-length':'4'},body:'ZIP!'});
 assert.equal(result.status,202,JSON.stringify(result.data));const record=f.api.objects.get(paths.maps+'/'+result.data.id);assert.equal(JSON.parse(record.data.state).sourceVersionId,'version-synthetic');assert.equal(record.metadata.labels[I],'platform');
 await f.portal.handler.simulationWorkers.imports.reconcile();
 const job=f.api.objects.get('/apis/batch/v1/namespaces/projects/jobs/'+result.data.id+'-validate');assert.ok(job);assert.equal(job.spec.template.spec.volumes.some(v=>v.persistentVolumeClaim),false);assert.ok(job.spec.template.spec.initContainers.some(c=>c.name==='postgres'&&c.restartPolicy==='Always'));
 const source=job.spec.template.spec.initContainers.find(c=>c.name==='download');assert.equal(source.env.find(e=>e.name==='IMPORT_SOURCE_VERSION').value,'version-synthetic');assert.equal(f.api.objects.get('/apis/apps/v1/namespaces/projects/deployments/sample-odoo').spec.replicas,1);
});
test('new-repository tab creates a private repository, main and PRD, and resumes its initial build',async()=>{
 const f=create(),code=await f.portal.subscriptions.issue(),url='/api/projects?newRepository=created-here';
 const options={method:'POST',headers:f.auth,cookie:f.session(),body:JSON.stringify({code,releaseId:'20-community'})};
 const first=await f.request(url,options);assert.equal(first.status,409,JSON.stringify(first.data));assert.ok(f.repos.get('fresh-owner/created-here').private);assert.equal(f.branches.get('fresh-owner/created-here/PRD'),sha);
 f.materialize('created-here');const second=await f.request(url,options);assert.equal(second.status,201,JSON.stringify(second.data));assert.equal(f.api.objects.get(paths.maps+'/project-created-here').data.provisioned,'true');
});
test('Monitor, storage, commit history and log APIs use selected namespaces and reject other branches',async()=>{
 const f=create();await f.ready();
 const monitor=await f.request('/api/project-monitor?project=sample&branch=PRD&hours=1',{cookie:f.session()});assert.equal(monitor.status,200);assert.ok(monitor.data.panels.length>5);
 const storage=await f.request('/api/project-storage?project=sample',{cookie:f.session()});assert.equal(storage.status,200);assert.equal(storage.data.instances,3);
 const history=await f.request('/api/project-commits?project=sample&branch=PRD',{cookie:f.session()});assert.equal(history.data.commits[0].message,'Synthetic commit');
 const pod=f.api.seed('/api/v1/namespaces/projects/pods',{kind:'Pod',metadata:{name:'sample-app',namespace:'projects',creationTimestamp:'2026-11-10T12:00:00Z',labels:{[I]:'platform','hmlab.io/project':'sample'}},spec:{nodeName:'worker0',containers:[{name:'odoo',resources:{requests:{cpu:'100m',memory:'128Mi'}}}]},status:{phase:'Running'}});
 f.api.hook=({path})=>path.endsWith('/sample-app/log')?{status:200,data:'WARNING synthetic warning\nERROR synthetic failure S/private-ticket'}:undefined;
 const logs=await f.request('/api/project-logs?project=sample&branch=PRD',{cookie:f.session()});assert.equal(logs.status,200);assert.match(logs.data.logs,/ERROR synthetic failure/);assert.doesNotMatch(logs.data.logs,/S\/private-ticket/);
 assert.equal((await f.request('/api/project-monitor?project=sample&branch=unknown',{cookie:f.session()})).status,404);
 assert.equal(f.calls.filter(c=>c.host.includes('odootec.com')).length,0);
});
test('code-only promotion freezes reviewed SHAs, queues PRD and never replaces its database',async()=>{
 const f=create();await f.ready();const record=f.api.objects.get(paths.maps+'/project-sample');
 record.data.stagingEnvironments=JSON.stringify([{name:'sample-stg-test',branch:'QA',configured:true,host:'sample-stg-test.apps.example.com'}]);f.branches.set('fresh-owner/sample/QA',next);
 const prd=f.api.objects.get('/apis/apps/v1/namespaces/projects/deployments/sample-odoo');const stage=clone(prd);stage.metadata.name='sample-stg-test-odoo';stage.metadata.labels['hmlab.io/project']='sample-stg-test';stage.spec.template.metadata.annotations['hmlab.io/git-revision']=next;f.api.seed('/apis/apps/v1/namespaces/projects/deployments',stage);
 const before=clone(f.api.objects.get(paths.db+'/sample-db'));const url='/api/project-merge?project=sample&source=QA';
 const preview=await f.request(url,{cookie:f.session()});assert.equal(preview.status,200,JSON.stringify(preview.data));
 const merged=await f.request(url+'&baseSha='+sha+'&headSha='+next,{method:'POST',cookie:f.session(),headers:{...f.auth,'x-hmlab-confirm-project':'sample'}});assert.equal(merged.status,200,JSON.stringify(merged.data));assert.equal(merged.data.merged,true);assert.deepEqual(f.api.objects.get(paths.db+'/sample-db'),before);assert.ok(f.calls.some(c=>c.path.endsWith('/merges')&&c.method==='POST'));
});
test('import confirmation requires validation and exact environment; failover leaves maintenance and recovery',async()=>{
 const f=create();await f.ready();
 const started=await f.request('/api/project-imports?project=sample&branch=PRD',{method:'POST',cookie:f.session(),headers:{...f.auth,'content-type':'application/zip','content-length':'4'},body:'ZIP!'});const id=started.data.id;
 await f.portal.handler.simulationWorkers.imports.reconcile();
 f.api.objects.get('/apis/batch/v1/namespaces/projects/jobs/'+id+'-validate').status={succeeded:1};f.store.json=async()=>({sha256:'d'.repeat(64),versionId:'validated-version',size:100});
 await f.portal.handler.simulationWorkers.imports.reconcile();
 const url='/api/project-imports/confirm?project=sample&branch=PRD&id='+id;
 assert.equal((await f.request(url+'&confirmation=wrong',{method:'POST',cookie:f.session(),headers:f.auth})).status,422);
 assert.equal((await f.request(url+'&confirmation=sample',{method:'POST',cookie:f.session(),headers:f.auth})).status,202);
 await f.portal.handler.simulationWorkers.imports.reconcile();
 assert.equal(f.api.objects.get('/apis/apps/v1/namespaces/projects/deployments/sample-odoo').spec.replicas,0);assert.ok(f.api.journal().entries.sample.manualEpoch);
 f.api.objects.get(paths.db+'/sample-db').status.currentPrimary='sample-db-2';
 await f.portal.handler.simulationWorkers.imports.reconcile();
 assert.ok(f.api.journal().entries.sample.recovery);assert.equal(JSON.parse(f.api.objects.get(paths.maps+'/'+id).data.state).phase,'recovery_required');
 assert.equal(f.api.objects.get('/apis/apps/v1/namespaces/projects/deployments/sample-odoo').spec.replicas,0);
});
test('backup download requests the verified S3 version and returns matching synthetic bytes',async()=>{
 const {Writable}=await import('node:stream');const f=create();await f.ready();const bytes=Buffer.from('synthetic-zip-attachments-and-sessions');const id='backup-owned';let requested;
 f.store.list=async()=>[{id,project:'sample',key:'platform/projects/sample/'+id+'.zip',size:bytes.length,sha256:'e'.repeat(64),versionId:'immutable-version'}];
 f.store.get=async(key,query)=>{requested={key,query};const stream=Readable.from([bytes]);stream.statusCode=200;stream.headers={'x-amz-version-id':'immutable-version','content-length':String(bytes.length)};return stream;};
 const chunks=[],response=new Writable({write(chunk,_encoding,done){chunks.push(chunk);done();}});let status,headers;response.writeHead=(s,h)=>{status=s;headers=h;};const finished=new Promise(resolve=>response.on('finish',resolve));
 const req=Readable.from([]);Object.assign(req,{url:'/api/project-backups/download?project=sample&branch=PRD&id='+id,method:'GET',headers:{cookie:f.session()}});
 await f.portal.handler(req,response,(s,data)=>{throw Error('Unexpected '+s+' '+JSON.stringify(data));});await finished;
 assert.equal(status,200);assert.deepEqual(requested.query,{versionId:'immutable-version'});assert.deepEqual(Buffer.concat(chunks),bytes);assert.equal(headers['Cache-Control'],'no-store');
});
test('administrator shell uses selected Pod identity and self-hosted WebSocket assets',async t=>{
 const {createServer}=await import('node:http'),{EventEmitter}=await import('node:events'),{createRequire}=await import('node:module');
 const {WebSocket}=createRequire(import.meta.url)('../vendor/hmlab/chart/terminal/ws.cjs');
 const f=create();await f.ready();const entry=f.api.journal().entries.sample,dep=f.api.objects.get(entry.deploymentPath),labels=clone(dep.spec.selector.matchLabels);
 const rs=f.api.seed('/apis/apps/v1/namespaces/projects/replicasets',{kind:'ReplicaSet',metadata:{name:'sample-rs',namespace:'projects',labels:{...labels,[I]:'platform'},ownerReferences:[{kind:'Deployment',uid:dep.metadata.uid} ]}});
 const pod=f.api.seed('/api/v1/namespaces/projects/pods',{kind:'Pod',metadata:{name:'sample-shell-pod',namespace:'projects',labels:{...labels,[I]:'platform'},ownerReferences:[{kind:'ReplicaSet',name:rs.metadata.name,uid:rs.metadata.uid}]},spec:{nodeName:'worker0',containers:[{name:'odoo'}]},status:{phase:'Running',containerStatuses:[{name:'odoo',ready:true}]}});
 let input,upstream;f.exec.open=async value=>{input=value;upstream=new EventEmitter();upstream.readyState=0;upstream.sent=[];upstream.send=bytes=>upstream.sent.push(bytes);upstream.close=()=>{upstream.readyState=3;upstream.emit('close');};upstream.terminate=upstream.close;setImmediate(()=>{upstream.readyState=1;upstream.emit('open');});return upstream;};
 const server=createServer((_req,res)=>{res.writeHead(404);res.end();});server.on('upgrade',(req,socket,head)=>f.portal.handler.upgrade(req,socket,head));
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const ws=new WebSocket('ws://127.0.0.1:'+server.address().port+'/api/project-shell/socket?project=sample&branch=PRD',{headers:{Origin:f.portal.config.origin,Cookie:f.session()}});t.after(()=>{ws.terminate();upstream?.terminate();});
 const connected=await new Promise((resolve,reject)=>{ws.once('message',data=>resolve(JSON.parse(data)));ws.once('error',reject);setTimeout(()=>reject(Error('Local shell test deadline')),2000).unref();});
 assert.equal(connected.type,'connected');assert.equal(input.namespace,'projects');assert.equal(input.pod,'sample-shell-pod');assert.equal(input.podUID,pod.metadata.uid);assert.equal(input.container,'odoo');assert.ok(input.query.getAll('command').join(' ').includes('sample'));
 ws.send(JSON.stringify({type:'input',data:'echo synthetic\n'}));await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setTimeout(resolve,20));assert.ok(upstream.sent.some(x=>x[0]===0));ws.close();await new Promise(resolve=>ws.once('close',resolve));
 const audit=[...f.api.objects.values()].find(o=>o.metadata.labels?.['hmlab.io/shell-session']==='true');assert.equal(audit.metadata.labels[I],'platform');assert.equal(audit.metadata.labels['odoo-platform.io/reservation'],entry.token);
});
test('validated import completes through a verified safety backup without copying another environment',async()=>{
 const f=create();await f.ready();
 const started=await f.request('/api/project-imports?project=sample&branch=PRD',{method:'POST',cookie:f.session(),headers:{...f.auth,'content-type':'application/zip','content-length':'4'},body:'ZIP!'}),id=started.data.id;
 const state=()=>JSON.parse(f.api.objects.get(paths.maps+'/'+id).data.state),workers=f.portal.handler.simulationWorkers;
 await workers.imports.reconcile();f.api.objects.get('/apis/batch/v1/namespaces/projects/jobs/'+id+'-validate').status={succeeded:1};
 f.store.json=async key=>key.endsWith('/report.json')?{sha256:'d'.repeat(64),versionId:'validated-version',size:100}:{key:'platform/projects/sample/'+id+'-safety.zip',sha256:'e'.repeat(64),versionId:'safety-version',size:110};
 await workers.imports.reconcile();assert.equal(state().phase,'ready');
 await f.request('/api/project-imports/confirm?project=sample&branch=PRD&id='+id+'&confirmation=sample',{method:'POST',cookie:f.session(),headers:f.auth});
 await workers.imports.reconcile();assert.equal(state().phase,'backing_up');
 // Automatic backup must not race the import's safety backup/replacement.
 await assert.rejects(workers.backups.reconcile(),/import owns/);
 await workers.imports.reconcile();const safety=f.api.objects.get('/apis/batch/v1/namespaces/projects/jobs/'+id+'-safety');assert.ok(safety);safety.status={succeeded:1};
 await workers.imports.reconcile();assert.equal(state().phase,'applying');
 await workers.imports.reconcile();const apply=f.api.objects.get('/apis/batch/v1/namespaces/projects/jobs/'+id+'-apply');assert.ok(apply);
 const env=Object.fromEntries(apply.spec.template.spec.containers[0].env.map(e=>[e.name,e.value]));assert.equal(env.IMPORT_APPLY_VERSION,'validated-version');assert.equal(env.PGHOSTADDR,'10.20.0.1');
 apply.status={succeeded:1};await workers.imports.reconcile();assert.equal(state().phase,'starting');
 await workers.imports.reconcile();assert.equal(state().phase,'completed');assert.equal(f.api.journal().entries.sample.manualActive,undefined);assert.equal(f.api.journal().entries.sample.manualEpoch,undefined);
 assert.equal(f.api.objects.get('/apis/apps/v1/namespaces/projects/deployments/sample-odoo').spec.replicas,1);
});
test('daily backup waits for its UTC schedule and blocks invalid schedules without Jobs',async()=>{
 const f=create();await f.ready();f.portal.config.provisioning.backups.schedule='59 23 * * *';
 await f.portal.handler.simulationWorkers.backups.reconcile();assert.equal([...f.api.objects.values()].filter(x=>x.kind==='Job').length,0);
 f.portal.config.provisioning.backups.schedule='*/1 * * * *';await assert.rejects(f.portal.handler.simulationWorkers.backups.reconcile(),/daily UTC/);
});

test('Envoy-only worker settings preserve source and flip the saved WebSocket port',async()=>{
 const f=create();await f.ready();const dep='/apis/apps/v1/namespaces/projects/deployments/sample-odoo',ws='/apis/gateway.networking.k8s.io/v1/namespaces/projects/httproutes/sample-odoo-ws';
 const original=clone(f.api.objects.get(dep).spec.template.spec.initContainers);
 for(const workers of [2,0,4]){
  const result=await f.request('/api/projects?project=sample&workers='+workers,{method:'PATCH',cookie:f.session(),headers:f.auth});assert.equal(result.status,200,JSON.stringify(result.data));
  const d=f.api.objects.get(dep),r=f.api.objects.get(ws);assert.deepEqual(d.spec.template.spec.containers.map(c=>c.name),['odoo']);assert.deepEqual(d.spec.template.spec.initContainers,original);
  assert.equal(r.metadata.annotations['hmlab.io/websocket-port'],workers?'8072':'80');assert.equal(r.spec.rules[0].backendRefs[0].port,workers?8072:80);
 }
});
test('real expiry and renewal coordinate both routes and preserve worker port/source',async()=>{
 const f=create(),record=await f.ready();await f.request('/api/projects?project=sample&workers=2',{method:'PATCH',cookie:f.session(),headers:f.auth});
 record.data.subscriptionCode='synthetic-expiry';record.data.expiresAt='2000-01-01T00:00:00.000Z';
 await f.portal.subscriptions.refresh();await f.portal.subscriptions.refresh();
 const dep='/apis/apps/v1/namespaces/projects/deployments/sample-odoo',routes='/apis/gateway.networking.k8s.io/v1/namespaces/projects/httproutes/';
 for(const suffix of ['sample-odoo','sample-odoo-ws'])for(const rule of f.api.objects.get(routes+suffix).spec.rules)for(const b of rule.backendRefs||[]){assert.equal(b.name,'subscription-expired');assert.equal(b.port,80);}
 assert.equal(f.api.objects.get(dep).spec.replicas,0);
 const renewed=await f.portal.subscriptions.renew('sample',record.data.expiresAt);assert.equal(renewed.status,200);
 await f.portal.subscriptions.refresh();await f.portal.subscriptions.refresh();
 assert.equal(f.api.objects.get(dep).spec.replicas,1);assert.equal(f.api.objects.get(routes+'sample-odoo-ws').spec.rules[0].backendRefs[0].port,8072);
});
test('foreign WebSocket identity and active builds block worker control writes',async()=>{
 for(const mode of ['foreign','build']){
  const f=create();await f.ready();const ws='/apis/gateway.networking.k8s.io/v1/namespaces/projects/httproutes/sample-odoo-ws';
  if(mode==='foreign')f.api.objects.get(ws).metadata.uid='replacement';else{const cm=f.api.objects.get(paths.maps+'/reservations'),j=JSON.parse(cm.data.journal);j.entries.sample.activeBuild={id:'another-build',uid:'another-uid'};cm.data.journal=JSON.stringify(j);}
  const start=f.api.calls.length,r=await f.request('/api/projects?project=sample&workers=2',{method:'PATCH',cookie:f.session(),headers:f.auth});assert.ok(r.status>=409);
  assert.equal(f.api.calls.slice(start).filter(x=>x.method==='PATCH'&&(x.path.includes('/httproutes/')||x.path.includes('/deployments/'))).length,0);
 }
});

test('failed worker workload patch compensates the WebSocket route under the same coordinator',async()=>{
 const f=create();await f.ready();const dep='/apis/apps/v1/namespaces/projects/deployments/sample-odoo',ws='/apis/gateway.networking.k8s.io/v1/namespaces/projects/httproutes/sample-odoo-ws';
 f.api.hook=async({path,method})=>path===dep&&method==='PATCH'?{status:409}:undefined;
 const r=await f.request('/api/projects?project=sample&workers=2',{method:'PATCH',cookie:f.session(),headers:f.auth});assert.equal(r.status,409);
 assert.equal(f.api.objects.get(ws).metadata.annotations['hmlab.io/websocket-port'],'80');assert.equal(f.api.objects.get(ws).spec.rules[0].backendRefs[0].port,80);assert.ok(!f.api.objects.get(dep).spec.template.spec.containers[0].args.some(x=>x==='--workers=2'));
});
