import test from 'node:test';
import assert from 'node:assert/strict';
import {projectImports} from '../chart/app/project-imports.mjs';
function fixture(phase='ready'){
 const s={id:'import-test-123',project:'test',branch:'PRD',environment:'test',phase,revision:'abc',prefix:'imports/test/123',previous:{replicas:1},createdAt:new Date().toISOString()};
 const writes=[];const record=()=>({metadata:{resourceVersion:'1',labels:{'hmlab.io/import-record':'true','hmlab.io/project':s.environment}},data:{state:JSON.stringify(s)}});
 const k=async(path,body,method)=>{if(method){writes.push({path,body,method});if(path.includes('/configmaps/'))Object.assign(s,JSON.parse(body.data.state));return {status:200,data:{}};}
  if(path.includes('/configmaps?'))return {status:200,data:{items:[record()]}};
  if(path.includes('/configmaps/'))return {status:200,data:record()};
  if(path.includes('/deployments/'))return {status:200,data:{metadata:{},spec:{template:{metadata:{annotations:{'hmlab.io/git-revision':'abc'}}}}}};
  if(path.includes('/jobs/'))return {status:200,data:{status:{conditions:[{type:'Failed',status:'True'}]}}};
  if(path.includes('/pods?'))return {status:200,data:{items:[]}};
  throw Error('Unexpected request '+path);};
 const api=projectImports({kubernetes:k,config:{provisioning:{namespace:'projects',backups:{enabled:true,prefix:'backups'}}},store:{},resolve:async()=>({project:'test',record:{data:{provisioned:'true'}}}),hasBuild:async()=>false,backups:{list:async()=>({running:false})}});
 return {api,s,writes};
}
test('replacement requires exact environment confirmation',async()=>{const{api,writes}=fixture();await assert.rejects(api.confirm('test','PRD','import-test-123','wrong'),/exact environment/);assert.equal(writes.length,0);});
test('validated imports only enter stopping phase after confirmation',async()=>{const{api,s,writes}=fixture();await api.confirm('test','PRD','import-test-123','test');assert.equal(s.phase,'quiescing');assert.equal(writes.length,1);assert.ok(writes[0].path.includes('/configmaps/'));});
test('failed isolated validation never changes live deployment',async()=>{const{api,s,writes}=fixture('validating');await api.reconcile();assert.equal(s.phase,'failed');assert.ok(writes.every(w=>w.path.includes('/configmaps/')));});
test('ready import cannot be confirmed for another branch',async()=>{const{api,writes}=fixture();await assert.rejects(api.confirm('test','STG','import-test-123','test'),/validated import/);assert.equal(writes.length,0);});

test('validation has no database egress label while apply and rollback select the target environment',async()=>{
 for(const [phase,type] of [['queued','validate'],['applying','apply'],['rolling_back','rollback']]){
  const state={id:'import-policy-test',project:'sample',environment:'sample-staging',branch:'STG',phase,
   prefix:'imports/sample/test',report:{sha256:'a'.repeat(64)},previous:{replicas:1,template:{spec:{volumes:[],containers:[
    {name:'odoo',image:'synthetic-odoo',env:[],volumeMounts:[],args:[]}
   ]}}}};
  const writes=[];
  const kubernetes=async(path,body,method)=>{
   if(body){writes.push({path,body});return {status:method==='POST'?201:200,data:body};}
   if(path.includes('/configmaps?'))return {status:200,data:{items:[{metadata:{resourceVersion:'1'},data:{state:JSON.stringify(state)}}]}};
   if(path.includes('/deployments/'))return {status:200,data:{metadata:{}}};
   if(path.includes('/clusters/'))return {status:200,data:{spec:{imageName:'synthetic-postgres'}}};
   if(path.includes('/pods?'))return {status:200,data:{items:[]}};
   if(path.includes('/jobs/'))return {status:200,data:{status:{active:1}}};
   throw Error('Unexpected request '+path);
  };
  const api=projectImports({kubernetes,config:{provisioning:{namespace:'projects',backups:{enabled:true,prefix:'backups'}}},
   store:{},resolve:async()=>({project:state.environment,record:{data:{provisioned:'true'}}}),hasBuild:async()=>false});
  await api.reconcile();
  const job=writes.find(write=>write.body.kind==='Job')?.body;
  assert.equal(job?.metadata.name,state.id+'-'+type);
  // hmlab-projects enforces Pod Security restricted: one unhardened container refuses the whole pod.
  const pod=job.spec.template.spec;
  assert.equal(pod.securityContext.runAsNonRoot,true);
  assert.equal(pod.securityContext.seccompProfile.type,'RuntimeDefault');
  for(const container of [...(pod.initContainers||[]),...pod.containers]){
   assert.equal(container.securityContext?.allowPrivilegeEscalation,false,type+' '+container.name);
   assert.deepEqual(container.securityContext?.capabilities?.drop,['ALL'],type+' '+container.name);
  }
  const policy=writes.find(write=>write.body.kind==='NetworkPolicy')?.body;
  if(type==='validate'){
   assert.equal(policy,undefined);
   assert.equal(job.spec.template.metadata.labels['hmlab.io/job-database'],undefined);
  }else{
   assert.equal(job.spec.template.metadata.labels['hmlab.io/job-database'],state.environment);
   assert.equal(policy.spec.egress[0].to[0].podSelector.matchLabels['cnpg.io/cluster'],state.environment+'-db');
  }
 }
});

test('direct-mode imports and import recovery verify Odoo HTTP then restore both routes',async()=>{
 const {envoyResources}=await import('../chart/app/project-envoy.mjs');
 for(const [phase,managedRestore] of [['starting',false],['recovering',false],['starting',true],['recovering',true]]){
  const s={id:'import-direct-test',project:'test',environment:'test',branch:'PRD',phase,managedRestore,previous:{replicas:1},createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
  const writes=[],urls=[],routes=envoyResources({gatewayName:'edge',httpsListener:'https'},{project:'test',workloadNamespace:'projects',host:'test.example.com'},true).slice(0,2);
  for(const r of routes)for(const rule of r.spec.rules)for(const ref of rule.backendRefs||[]){ref.name='build-maintenance';ref.port=80;}
  const record={metadata:{name:s.id,resourceVersion:'1'},data:{state:JSON.stringify(s)}};
  const k=async(path,body,method)=>{
   if(method){writes.push({path,body,method});return{status:200,data:body};}
   if(path.includes('/configmaps?'))return{status:200,data:{items:[record]}};
   if(path.includes('/deployments/'))return{status:200,data:{metadata:{generation:1,resourceVersion:'1',labels:{'hmlab.io/proxy-mode':'envoy-only'},annotations:{}},spec:{replicas:1,template:{metadata:{annotations:{}}}},status:{observedGeneration:1,availableReplicas:1,updatedReplicas:1}}};
   if(path.includes('/httproutes/'))return{status:200,data:routes.find(r=>path.endsWith('/'+r.metadata.name))};
   throw Error('Unexpected '+path);
  };
  const saved=globalThis.fetch;globalThis.fetch=async url=>{urls.push(url);return{status:200};};
  try{const api=projectImports({kubernetes:k,config:{provisioning:{namespace:'projects',backups:{enabled:true,prefix:'backups'}}},store:{},resolve:async()=>({project:'test',record:{data:{provisioned:'true'}}}),hasBuild:async()=>false,backups:{list:async()=>({running:false})}});await api.reconcile();}finally{globalThis.fetch=saved;}
  assert.deepEqual(urls,['http://test-odoo.projects.svc/web/login?db=odoo']);
  assert.equal(writes.filter(w=>w.path.includes('/httproutes/')).length,managedRestore?0:2);
  assert.equal(JSON.parse(writes.at(-1).body.data.state).phase,phase==='starting'?'completed':'rolled_back');
 }
});

test('import log retains phase transitions and excludes other branches and raw restore errors',async()=>{
 const {api,s}=fixture('validating');
 s.message='private database error details';
 s.logEvents=[{phase:'uploading',at:s.createdAt},{phase:'validating',at:s.createdAt}];
 await api.reconcile();
 const result=await api.log('test','PRD','test');
 assert.match(result.logs,/Uploading the backup ZIP/);
 assert.match(result.logs,/isolated database for validation/);
 assert.match(result.logs,/ERROR \[import-test-123\] Database import failed/);
 assert.doesNotMatch(result.logs,/private database error|Kubernetes events/);
 assert.equal((await api.log('test','STG-one','test')).logs,'');
 assert.equal((await api.log('other','PRD','test')).logs,'');
 assert.equal((await api.log('test','PRD','another-environment')).logs,'');
});
