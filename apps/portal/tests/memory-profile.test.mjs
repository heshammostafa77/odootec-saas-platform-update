import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resourceProfile,productionResources,stagingResources,memorySettings,postgresParametersFor,productionPostgresParameters} from '../chart/app/staging-capacity.mjs';
import {saasWorkloadResources,saasSizingDefaults} from '../chart/app/saas-sizing.mjs';
import {importMemory,raisedLimit} from '../chart/app/import-memory.mjs';
import {ownProductionDatabase} from '../chart/app/project-workload.mjs';

const lab={
 production:{odoo:{request:'384Mi',limit:'768Mi'},database:{request:'512Mi',limit:'768Mi'}},
 staging:{odoo:{request:'256Mi',limit:'768Mi'},database:{request:'256Mi',limit:'512Mi'}},
 saas:{odoo:{request:'256Mi'}},
 import:{odoo:'2Gi',database:'2Gi'}
};

test('without github.provisioning.memory the DigitalOcean/OCI profiles are unchanged',()=>{
 assert.equal(resourceProfile({},true),productionResources);
 assert.equal(resourceProfile({},false),stagingResources);
 assert.equal(memorySettings({}),null);
});

test('the memory profile sets requests and limits per environment type and keeps CPU',()=>{
 const settings={memory:lab,cpuRequests:{production:{odoo:'100m',database:'150m'},staging:{odoo:'50m',database:'50m'}}};
 const prod=resourceProfile(settings,true),stage=resourceProfile(settings,false);
 assert.deepEqual(prod.odoo,{requests:{cpu:'100m',memory:'384Mi'},limits:{cpu:'1',memory:'768Mi'}});
 assert.deepEqual(prod.database,{requests:{cpu:'150m',memory:'512Mi'},limits:{cpu:'2',memory:'768Mi'}});
 assert.deepEqual(stage.odoo,{requests:{cpu:'50m',memory:'256Mi'},limits:{cpu:'1',memory:'768Mi'}});
 assert.deepEqual(stage.database,{requests:{cpu:'50m',memory:'256Mi'},limits:{cpu:'1',memory:'512Mi'}});
 assert.deepEqual(prod.gateway,productionResources.gateway,'the gateway is not part of the profile');
 // Only a request: the default limit stays.
 assert.deepEqual(resourceProfile({memory:{staging:{odoo:{request:'256Mi'}}}},false).odoo.limits,stagingResources.odoo.limits);
});

test('the memory profile is validated',()=>{
 for(const memory of [{other:{}},{production:{gateway:{request:'64Mi'}}},{production:{odoo:{request:'384'}}},{production:{odoo:{request:'100Mi'}}},
  {saas:{odoo:{limit:'768Mi'}}},{import:{odoo:'1.5Gi'}},{production:{odoo:{request:'1Gi',limit:'768Mi'}}},'768Mi'])
  assert.throws(()=>resourceProfile({memory},true),/github\.provisioning\.memory/,JSON.stringify(memory));
 assert.throws(()=>resourceProfile({memory:{production:{database:{request:'1536Mi'}}}},true),/request cannot be larger/);
});

test('SaaS clients keep their plan limits and only reserve less',()=>{
 const saas=saasWorkloadResources(saasSizingDefaults,{memory:lab});
 assert.deepEqual(saas.odoo.limits,{cpu:'1000m',memory:'1024Mi'});
 assert.equal(saas.odoo.requests.memory,'256Mi');
 assert.deepEqual(saas.database.limits,{cpu:'2000m',memory:'1024Mi'});
 assert.equal(saas.database.requests.memory,'512Mi');
 assert.equal(saasWorkloadResources(saasSizingDefaults,{}).odoo.requests.memory,'512Mi');
 assert.equal(saasWorkloadResources({...saasSizingDefaults,odooMemoryMiB:512},{memory:{saas:{odoo:{request:'768Mi'}}}}).odoo.requests.memory,'512Mi',
  'never above the plan limit');
});

test('PostgreSQL shared buffers follow a database limit under 1 GiB',()=>{
 assert.equal(postgresParametersFor('1Gi'),productionPostgresParameters);
 assert.equal(postgresParametersFor(undefined),productionPostgresParameters);
 assert.deepEqual(postgresParametersFor('768Mi'),{...productionPostgresParameters,shared_buffers:'192MB',effective_cache_size:'384MB'});
 const settings={namespace:'p',storageSize:'10Gi',storageClass:'local',projectCapacity:{enabled:true},memory:lab};
 const {cluster}=ownProductionDatabase({provisioning:settings},{project:'demo',record:{data:{}}});
 assert.equal(cluster.spec.resources.limits.memory,'768Mi');
 assert.equal(cluster.spec.postgresql.parameters.shared_buffers,'192MB');
});

test('the import limit is the configured one or 1 GiB more than now, whichever is larger',()=>{
 assert.equal(raisedLimit('768Mi','2Gi'),'2048Mi');
 assert.equal(raisedLimit('2Gi','2Gi'),'3072Mi');
 assert.equal(raisedLimit('1536Mi','2Gi'),'2560Mi');
});

function cluster(){
 const state={
  deployment:{metadata:{name:'p-odoo',resourceVersion:'1'},spec:{template:{spec:{containers:[
   {name:'odoo',resources:{requests:{memory:'384Mi'},limits:{cpu:'1',memory:'768Mi'}}},{name:'gateway',resources:{limits:{memory:'128Mi'}}}]}}}},
  db:{metadata:{name:'p-db',resourceVersion:'7'},spec:{instances:1,resources:{requests:{memory:'512Mi'},limits:{memory:'768Mi'}}},status:{readyInstances:1}},
  pods:[]};
 const writes=[];
 const k=async(path,body,method)=>{
  if(method==='PATCH'){writes.push({path,body});
   if(path.endsWith('/deployments/p-odoo')){assert.equal(body.metadata.resourceVersion,state.deployment.metadata.resourceVersion);
    state.deployment={...state.deployment,metadata:{...state.deployment.metadata,resourceVersion:String(+state.deployment.metadata.resourceVersion+1)},spec:body.spec};}
   else {assert.equal(body.metadata.resourceVersion,state.db.metadata.resourceVersion);
    state.db={...state.db,metadata:{...state.db.metadata,resourceVersion:String(+state.db.metadata.resourceVersion+1)},
     spec:{...state.db.spec,resources:{...state.db.spec.resources,limits:{...state.db.spec.resources.limits,...body.spec.resources.limits}}}};}
   return {status:200,data:{}};}
  if(path.endsWith('/deployments/p-odoo'))return {status:200,data:state.deployment};
  if(path.endsWith('/clusters/p-db'))return state.db?{status:200,data:state.db}:{status:404};
  if(path.includes('/pods?'))return {status:200,data:{items:state.pods}};
  return {status:404};
 };
 return {state,writes,k};
}

test('an import raises Odoo and its database, waits for the database, and puts both back',async()=>{
 const {state,writes,k}=cluster();
 const memory=importMemory({kubernetes:k,namespace:'projects',settings:{memory:lab}});
 const raised=await memory.plan('p');
 assert.deepEqual(raised,{odoo:{from:'768Mi',to:'2048Mi'},database:{from:'768Mi',to:'2048Mi'}});
 await memory.apply('p',raised);
 const odoo=state.deployment.spec.template.spec.containers;
 assert.deepEqual(odoo[0].resources,{requests:{memory:'384Mi'},limits:{cpu:'1',memory:'2048Mi'}});
 assert.deepEqual(odoo[1],{name:'gateway',resources:{limits:{memory:'128Mi'}}},'other containers go back as read');
 assert.equal(state.db.spec.resources.limits.memory,'2048Mi');
 assert.equal(state.db.spec.resources.requests.memory,'512Mi','only the limit moves');
 assert.equal(await memory.databaseReady('p',raised),false,'no restarted pod yet');
 state.pods=[{metadata:{labels:{}},spec:{containers:[{name:'postgres',resources:{limits:{memory:'2048Mi'}}}]},status:{conditions:[{type:'Ready',status:'True'}]}}];
 assert.equal(await memory.databaseReady('p',raised),true);
 const before=writes.length;await memory.apply('p',raised);assert.equal(writes.length,before,'repeating apply changes nothing');
 await memory.restore('p',raised);
 assert.equal(state.deployment.spec.template.spec.containers[0].resources.limits.memory,'768Mi');
 assert.equal(state.db.spec.resources.limits.memory,'768Mi');
});

test('a limit someone changed during the import is left alone, and nothing moves without the setting',async()=>{
 const {state,writes,k}=cluster();
 const memory=importMemory({kubernetes:k,namespace:'projects',settings:{memory:lab}});
 const raised=await memory.plan('p');await memory.apply('p',raised);
 state.deployment.spec.template.spec.containers[0].resources.limits.memory='4Gi';
 await memory.restore('p',raised);
 assert.equal(state.deployment.spec.template.spec.containers[0].resources.limits.memory,'4Gi');
 const off=importMemory({kubernetes:k,namespace:'projects',settings:{}});
 assert.equal(off.enabled,false);assert.equal(await off.plan('p'),null);
 // A database on a shared SaaS server has no Cluster of its own: only Odoo is raised.
 const shared=cluster();shared.state.db=null;
 assert.deepEqual(await importMemory({kubernetes:shared.k,namespace:'projects',settings:{memory:lab}}).plan('p'),{odoo:{from:'768Mi',to:'2048Mi'}});
 assert.ok(writes.length>0);
});

test('imports raise memory while stopped and put it back when finished, also after a portal restart',()=>{
 const source=readFileSync(new URL('../chart/app/project-imports.mjs',import.meta.url),'utf8');
 const quiescing=source.slice(source.indexOf("if(s.phase==='quiescing')"),source.indexOf("if(s.phase==='backing_up')"));
 assert.ok(quiescing.indexOf('await deployment(s,0)')<quiescing.indexOf('memory.plan'),'raised only once Odoo is stopped');
 assert.ok(quiescing.indexOf('memory.databaseReady')<quiescing.indexOf("'backing_up'"),'the safety backup waits for the restarted database');
 const applying=source.slice(source.indexOf("if(s.phase==='applying')"),source.indexOf("if(s.phase==='starting')"));
 assert.ok(applying.indexOf('memory.restore')<applying.indexOf('await deployment(s,s.previous.replicas'),'the database goes back before Odoo starts');
 assert.match(source,/s\.memoryRaise&&!s\.memoryRestored&&\['completed','failed','rolled_back'\]\.includes\(s\.phase\)/);
});
