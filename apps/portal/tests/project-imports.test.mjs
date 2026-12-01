import test from 'node:test';
import assert from 'node:assert/strict';
import {projectImports} from '../chart/app/project-imports.mjs';
import {readFileSync} from 'node:fs';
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

function restoreFixture({parentStateName,branch='PRD',refuse}={}){
 const writes=[],key='backups/test/test-daily-1.zip',sha='f'.repeat(64);
 const pilot={project:'test',workloadDeployment:'test-odoo',host:'test.example',...(parentStateName&&{parentStateName}),record:{data:{provisioned:'true',branch:'PRD',odooVersion:'20.0'}}};
 const k=async(path,body,method)=>{if(method){writes.push({path,body,method});return {status:201,data:body};}
  if(path.includes('/configmaps?'))return {status:200,data:{items:[]}};
  if(path.includes('/deployments/'))return {status:200,data:{metadata:{uid:'uid-1',annotations:{}},status:{availableReplicas:1},spec:{replicas:1,template:{metadata:{annotations:{'hmlab.io/git-revision':'a'.repeat(40)}},spec:{}}}}};
  throw Error('Unexpected request '+path);};
 const asked=[];
 const api=projectImports({kubernetes:k,config:{provisioning:{namespace:'projects',backups:{enabled:true,prefix:'backups'}}},store:{},resolve:async()=>pilot,hasBuild:async()=>false,
  backups:{list:async()=>({running:false}),restoreSource:async(p,retirement,id)=>{asked.push({project:p.project,retirement,id});if(refuse)throw Object.assign(Error('This backup is unavailable for restore.'),{status:422});return {id,key,sha256:sha,size:1234,revision:'b'.repeat(40)};}}});
 return {api,writes,asked,key,sha,branch};
}
test('restoring a listed backup queues an isolated check of the stored archive and changes nothing live',async()=>{
 const f=restoreFixture(),result=await f.api.restoreBackup('test','PRD','test-daily-1');
 assert.equal(result.phase,'queued');assert.match(result.id,/^import-test-/);
 assert.deepEqual(f.asked,[{project:'test',retirement:null,id:'test-daily-1'}]);
 assert.equal(f.writes.length,1,'only the import record is written');
 const record=f.writes[0];assert.ok(record.path.endsWith('/configmaps'));
 const s=JSON.parse(record.body.data.state);
 assert.deepEqual({phase:s.phase,sourceKey:s.sourceKey,sourceSha256:s.sourceSha256,size:s.size,restoreBackup:s.restoreBackup},
  {phase:'queued',sourceKey:f.key,sourceSha256:f.sha,size:1234,restoreBackup:{id:'test-daily-1',revision:'b'.repeat(40)}});
 assert.ok(!s.prefix.includes('backups/test/'),'the import works under its own prefix, never the backup key');
});
test('restore needs this project\'s Production backup and passes on the backup checks',async()=>{
 await assert.rejects(restoreFixture().api.restoreBackup('test','STG','x'),/Production backup of this project/);
 const f=restoreFixture({refuse:true});await assert.rejects(f.api.restoreBackup('test','PRD','x'),/unavailable for restore/);assert.equal(f.writes.length,0);
});
test('a restore keeps the environment mail settings and checks the archive size',()=>{
 const source=readFileSync(new URL('../chart/app/project-imports.mjs',import.meta.url),'utf8');
 assert.match(source,/\.\.\.\(\(s\.managedRestore\|\|s\.restoreBackup\) && \{IMPORT_SOURCE_SIZE:String\(s\.size\)\}\)/);
 assert.match(source,/IMPORT_RESTORE_BACKUP:s\.restoreBackup&&!s\.staging\?'true':'false'/);
 for(const file of ['import-worker.py','import-worker-10.py']){
  const worker=readFileSync(new URL('../chart/app/'+file,import.meta.url),'utf8');
  assert.match(worker,/restore_own ?= ?os\.environ\.get\('IMPORT_RESTORE_BACKUP'\) ?== ?'true'/,file);
  assert.match(worker,/if not restore_own(?: and 'active' in env\['ir\.mail_server'\]\._fields)?:/,file);
 }
 // The validation report states what happened: mail is switched off for foreign imports only.
 assert.match(readFileSync(new URL('../chart/app/import-worker.py',import.meta.url),'utf8'),/'mailServersDisabled':os\.environ\.get\('IMPORT_RESTORE_BACKUP'\)!='true'/);
});

test('the SQL replay skips per-statement flush waits, takes no per-table locks, and flushes once at the end',()=>{
 const worker=readFileSync(new URL('../chart/app/import-worker.py',import.meta.url),'utf8');
 const replay=worker.slice(worker.indexOf('def restore('),worker.indexOf('PREPARE=')).split('\n').filter(line=>!line.trim().startsWith('#')).join('\n');
 assert.match(replay,/'PGOPTIONS':\(os\.environ\.get\('PGOPTIONS',''\)\+' -c synchronous_commit=off'\)\.strip\(\)/);
 assert.doesNotMatch(replay,/--single-transaction|'-1'/,'one transaction would lock every created table until commit');
 assert.ok(replay.indexOf('synchronous_commit=off')<replay.indexOf("CREATE TEMP TABLE hmlab_restore_flush(); DROP TABLE hmlab_restore_flush"),'a synchronous commit follows the replay');
});

test('a Production backup loads into a Staging environment through the neutralizing Staging import',async()=>{
 const writes=[],asked=[];
 const production={project:'test',workloadDeployment:'test-odoo',host:'test.example',record:{data:{provisioned:'true',branch:'PRD',odooVersion:'20.0'}}};
 const staging={...production,project:'test-stg-abc',parentStateName:'project-test',workloadDeployment:'test-stg-abc-odoo',host:'stg.example',record:{data:{...production.record.data,branch:'STG-1'}}};
 const k=async(path,body,method)=>{if(method){writes.push({path,body,method});return {status:201,data:body};}
  if(path.includes('/configmaps?'))return {status:200,data:{items:[]}};
  if(path.includes('/deployments/'))return {status:200,data:{metadata:{uid:'uid-2',annotations:{}},status:{availableReplicas:1},spec:{replicas:1,template:{metadata:{annotations:{'hmlab.io/git-revision':'c'.repeat(40)}},spec:{}}}}};
  throw Error('Unexpected request '+path);};
 const api=projectImports({kubernetes:k,config:{provisioning:{namespace:'projects',backups:{enabled:true,prefix:'backups'}}},store:{},hasBuild:async()=>false,
  resolve:async(project,branch,scope)=>scope==='production'?production:branch==='STG-1'?staging:branch==='PRD'?production:null,
  backups:{list:async()=>({running:false}),restoreSource:async(p,retirement,id)=>{asked.push(p.project);return {id,key:'backups/test/'+id+'.zip',sha256:'f'.repeat(64),size:99,revision:'b'.repeat(40)};}}});
 const result=await api.restoreBackup('test','STG-1','test-daily-1');
 assert.equal(result.phase,'queued');assert.deepEqual(asked,['test'],'checked against the Production backups');
 const s=JSON.parse(writes[0].body.data.state);
 assert.deepEqual({environment:s.environment,staging:s.staging,restoreBackup:s.restoreBackup,sourceKey:s.sourceKey},
  {environment:'test-stg-abc',staging:true,restoreBackup:{id:'test-daily-1',revision:'b'.repeat(40),intoStaging:true},sourceKey:'backups/test/test-daily-1.zip'});
 const github=readFileSync(new URL('../chart/app/github.mjs',import.meta.url),'utf8');
 assert.match(github,/if\(scope==='production'\|\|branch===parent\.record\.data\.branch\)return parent;/);
});
test('an upgraded database loads only into the rehearsal Staging at its version, through the usual validation',async()=>{
 const make=(extra)=>{const writes=[],pilot={project:'test-rehearsal',workloadDeployment:'test-rehearsal-odoo',host:'r.example',parentStateName:'test',stagingRehearsal:'19-enterprise',
  record:{data:{provisioned:'true',branch:'upgrade-19',odooVersion:'19.0'}},...extra};
  const k=async(path,body,method)=>{if(method){writes.push({path,body,method});return {status:201,data:body};}
   if(path.includes('/configmaps?'))return {status:200,data:{items:[]}};
   if(path.includes('/deployments/'))return {status:200,data:{metadata:{uid:'uid-1',annotations:{}},status:{availableReplicas:1},spec:{replicas:1,template:{metadata:{annotations:{'hmlab.io/git-revision':'a'.repeat(40)}},spec:{}}}}};
   throw Error('Unexpected request '+path);};
  return {writes,api:projectImports({kubernetes:k,config:{provisioning:{namespace:'projects',backups:{enabled:true,prefix:'backups'}}},store:{},resolve:async()=>pilot,hasBuild:async()=>false,backups:{}})};};
 const source={id:'up-x-0000abcd',key:'backups/odoo-upgrades/test/up-x/upgraded.tar.gz',sha256:'d'.repeat(64),size:638599,member:'upgraded.zip',target:'19.0'};
 const f=make(),result=await f.api.restoreUpgrade('test','upgrade-19',source);
 assert.equal(result.phase,'queued');assert.equal(f.writes.length,1,'only the import record is written');
 const s=JSON.parse(f.writes[0].body.data.state);
 assert.deepEqual({sourceKey:s.sourceKey,sourceSha256:s.sourceSha256,size:s.size,upgradeResult:s.upgradeResult,staging:s.staging,version:s.version},
  {sourceKey:source.key,sourceSha256:source.sha256,size:source.size,upgradeResult:{id:source.id,member:'upgraded.zip',target:'19.0'},staging:true,version:'19.0'});
 await assert.rejects(make({stagingRehearsal:undefined}).api.restoreUpgrade('test','STG',source),/rehearsal Staging/);
 await assert.rejects(make({parentStateName:undefined}).api.restoreUpgrade('test','PRD',source),/rehearsal Staging/);
 await assert.rejects(make({record:{data:{provisioned:'true',odooVersion:'20.0'}}}).api.restoreUpgrade('test','upgrade-20',source),/runs Odoo 20.0, not 19.0/);
 const code=readFileSync(new URL('../chart/app/project-imports.mjs',import.meta.url),'utf8');
 assert.match(code,/s\.upgradeResult && \{IMPORT_SOURCE_SIZE:String\(s\.size\),IMPORT_SOURCE_MEMBER:s\.upgradeResult\.member\}/);
});
