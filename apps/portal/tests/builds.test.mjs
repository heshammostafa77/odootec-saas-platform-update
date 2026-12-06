import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildJobRetention, buildPipeline, clearSchema, updateBackupName } from '../chart/app/builds.mjs';
const sha = 'a'.repeat(40);
const previous = { replicas: 2, template: { metadata: { annotations: {} }, spec: { containers: [
  { name: 'odoo', image: 'pinned-image', args: ['odoo', '--workers=4', '--addons-path=/mnt/extra-addons'], env: [] }
], initContainers: [] } } };
// Every Job and pod template any test below writes must pass Pod Security `restricted`, because the
// projects namespaces enforce it (security review N8).
const fixtureWrites = [];
function assertRestricted(spec, where) {
  const pod = spec.securityContext || {};
  assert.equal(pod.seccompProfile?.type, 'RuntimeDefault', where + ': pod seccompProfile');
  assert.ok(!spec.hostNetwork && !spec.hostPID && !spec.hostIPC, where + ': host namespaces');
  assert.ok(!(spec.volumes || []).some(v => v.hostPath), where + ': hostPath volume');
  for (const c of [...(spec.initContainers || []), ...(spec.containers || [])]) {
    const sc = c.securityContext || {};
    const name = where + ' container ' + c.name;
    assert.equal(sc.runAsNonRoot ?? pod.runAsNonRoot, true, name + ': runAsNonRoot');
    assert.notEqual(sc.runAsUser ?? pod.runAsUser, 0, name + ': runAsUser 0');
    assert.equal(sc.allowPrivilegeEscalation, false, name + ': allowPrivilegeEscalation');
    assert.ok(!sc.privileged, name + ': privileged');
    assert.deepEqual(sc.capabilities?.drop, ['ALL'], name + ': capabilities');
    assert.ok(!(sc.capabilities?.add || []).some(cap => cap !== 'NET_BIND_SERVICE'), name + ': added capabilities');
  }
}
// Jobs the build pipeline builds itself. Pre-update `update-*` Jobs come from the backup template
// (project-backups.mjs, its own tests); Deployments keep the live template, which pod-hardening covers.
afterEach(() => {
  for (const writes of fixtureWrites.splice(0))
    for (const w of writes) {
      const spec = w.body?.spec?.template?.spec;
      if (w.path?.endsWith('/jobs') && spec && !w.body.metadata?.name?.startsWith('update-')) assertRestricted(spec, 'Job ' + w.body.metadata.name);
    }
});
function fixture(phase, options = {}) {
  const writes = [];
  fixtureWrites.push(writes);
  const state = { id: 'build-' + 'b'.repeat(32), environment: 'sample', project: 'sample', branch: 'PRD', sha,
    parentStateName: 'project-sample', previous, phase, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    parts: [{name:'bundle',part:'part-000'}], image:'pinned-image', previousModules:['hmlab_build_probe'], addonsPath:'/mnt/extra-addons', ...options.state };
  const record = { metadata: { name: state.id, resourceVersion: '1' }, data: { state: JSON.stringify(state) } };
  const k = async (path, body, method = body ? 'POST' : 'GET') => {
    if (body) { writes.push({path,body,method}); return {status:method==='POST'?201:200,data:body}; }
    if (options.read) return options.read(path);
    if (path.includes('/deployments/')) return {status:200,data:{metadata:{resourceVersion:'1',generation:1,annotations:{}},spec:previous,status:{observedGeneration:1,availableReplicas:2,updatedReplicas:2}}};
    if (path.includes('/jobs/')) return {status:200,data:{status:{conditions:[{type:'Failed',status:'True'}]}}};
    if (path.includes('/pods?')) return {status:200,data:{items:[]}};
    throw Error('Unexpected read '+path);
  };
  const env = {record:{data:{name:'sample', ...(options.expired && {expiresAt:'2000-01-01'}), ...options.data}}};
  const pipeline = buildPipeline({kubernetes:k,config:{prometheusUrl:'http://prometheus.test',provisioning:{namespace:'test',postgresImage:'postgres',...options.settings}},
    resolveEnvironment:async()=>env,installationToken:async()=>'test-token',backupTemplate:options.backupTemplate,
    apiRequest:async()=>({commit:{sha:options.head || sha}})});
  return {pipeline,record,state,writes};
}
test('failed isolated checks never patch production or its route', async () => {
  const f=fixture('checking');await f.pipeline.step(f.record);
  assert.equal(JSON.parse(f.writes.at(-1).body.data.state).phase,'failed');
  assert.ok(f.writes.every(w=>w.path.includes('/configmaps/')));
});
test('newer PRD head supersedes a checked build before maintenance',async()=>{
  const f=fixture('checked',{head:'c'.repeat(40)});await f.pipeline.step(f.record);
  assert.equal(JSON.parse(f.writes.at(-1).body.data.state).phase,'superseded');
  assert.ok(f.writes.every(w=>w.path.includes('/configmaps/')));
});
test('expired subscription prevents a production rollout',async()=>{
  const f=fixture('checked',{expired:true});await f.pipeline.step(f.record);
  assert.equal(JSON.parse(f.writes.at(-1).body.data.state).phase,'failed');
});
test('a capped rollback volume uses its worker free-space sample before maintenance', async t => {
  let available = 25 * 1024**3;
  t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url.pathname,'/api/v1/query');
    const query=url.searchParams.get('query');
    assert.match(query,/mountpoint="\/"/);
    assert.match(query,/nodename="test-worker"/);
    assert.match(query,/< 120/);
    return Response.json({status:'success',data:{resultType:'vector',result:available===null?[]:[{value:[0,String(available)]}]}});
  });
  for (const [sample,phase,message] of [
    [available,'quiescing',/Maintenance/],
    [5*1024**3,'failed',/headroom/],
    [null,'failed',/stale/]
  ]) {
    available=sample;
    const f=fixture('checked',{settings:{checkLocalCapacity:true},read:async path=>{
      if (path.endsWith('/sample-build-backups')) return {status:200,data:{status:{phase:'Bound',capacity:{storage:'2Gi'}},spec:{volumeName:'capped'}}};
      assert.equal(path,'/api/v1/persistentvolumes/capped');
      return {status:200,data:{spec:{local:{path:'/volumes/capped'},nodeAffinity:{required:{nodeSelectorTerms:[
        {matchExpressions:[{key:'kubernetes.io/hostname',operator:'In',values:['test-worker']}]}
      ]}}}}};
    }});
    await f.pipeline.step(f.record);
    const state=JSON.parse(f.writes.at(-1).body.data.state);
    assert.equal(state.phase,phase);
    assert.match(state.message,message);
    assert.equal(f.writes.length,1);
  }
});
test('failed live upgrade restores the database before old code is restarted',async()=>{
  const f=fixture('upgrading');await f.pipeline.step(f.record);
  const restore=f.writes.find(w=>w.path.endsWith('/jobs'));
  assert.equal(restore.body.spec.template.metadata.labels['hmlab.io/job-database'],'sample');
  const command=restore.body.spec.template.spec.containers[0].command[2];
  assert.match(command,/DROP SCHEMA public CASCADE/);
  assert.match(command,/pg_restore[\s\S]+GRANT USAGE ON SCHEMA public TO cnpg_metrics_exporter/);
  assert.match(command,/GRANT SELECT ON public.hmlab_filestore_metrics TO cnpg_metrics_exporter/);
  assert.equal(JSON.parse(f.writes.at(-1).body.data.state).phase,'restoring');
  assert.ok(!f.writes.some(w=>w.path.includes('/deployments/')));
});
test('candidate retains worker settings while installing immutable source without a live database init',()=>{
  const f=fixture('deploying');const candidate=f.pipeline.candidate(f.state);
  assert.ok(candidate.spec.containers[0].args.includes('--workers=4'));
  assert.deepEqual(candidate.spec.initContainers.map(c=>c.name),['source']);
  assert.equal(candidate.metadata.annotations['hmlab.io/git-revision'],sha);
  assert.deepEqual(candidate.spec.volumes.map(volume=>volume.name),['runner','bundle','source']);
});

test('first Production build creates an isolated check with no platform volume mounts', async t => {
  const f=fixture('queued');
  t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array([1,2,3])));
  const k=async(path,body)=>{
    if(body){
      f.writes.push({path,body});
      return {status:path.endsWith(f.state.id)?200:201,data:body};
    }
    if(path.includes('/deployments/')) return {status:200,data:{metadata:{},spec:previous}};
    if(path.includes('/clusters/')) return {status:200,data:{spec:{imageName:'postgres'}}};
    throw Error('Unexpected '+path);
  };
  const pipeline=buildPipeline({kubernetes:k,config:{provisioning:{namespace:'test'}},
    resolveEnvironment:async()=>({record:{data:{}}}),installationToken:async()=>'synthetic',
    apiRequest:async()=>({commit:{sha}})});
  await pipeline.step(f.record);
  const job=f.writes.find(write=>write.path.endsWith('/jobs')).body;
  assert.equal(job.spec.ttlSecondsAfterFinished,604800);
  const pod=job.spec.template;
  assert.deepEqual(pod.spec.containers[0].volumeMounts.map(mount=>mount.name),['runner','bundle','source']);
  assert.equal(pod.spec.containers[0].securityContext.runAsNonRoot,true);
  assert.equal(pod.metadata.labels['hmlab.io/job-database'],'sample');
  assert.equal(JSON.parse(f.writes.at(-1).body.data.state).phase,'checking');
});

test('disks that grew raise the snapshot budget and the check database room of a build', async t => {
  t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array([1,2,3])));
  for (const [disk,budget,room] of [['8Gi','8Gi','7Gi'],['1Gi',undefined,'4Gi']]) {
    const f=fixture('queued');
    const k=async(path,body)=>{
      if(body){f.writes.push({path,body});return {status:path.endsWith(f.state.id)?200:201,data:body};}
      if(path.includes('/deployments/')) return {status:200,data:{metadata:{},spec:previous}};
      if(path.includes('/clusters/')) return {status:200,data:{spec:{imageName:'postgres',storage:{size:disk==='8Gi'?'7Gi':'2Gi'}}}};
      if(path.endsWith('-build-backups')) return {status:200,data:{spec:{resources:{requests:{storage:disk}}}}};
      throw Error('Unexpected '+path);
    };
    const pipeline=buildPipeline({kubernetes:k,config:{provisioning:{namespace:'test',buildBackupSize:'2Gi'}},
      resolveEnvironment:async()=>({record:{data:{}}}),installationToken:async()=>'synthetic',apiRequest:async()=>({commit:{sha}})});
    await pipeline.step(f.record);
    const volumes=f.writes.find(write=>write.path.endsWith('/jobs')).body.spec.template.spec.volumes;
    assert.equal(volumes.find(v=>v.name==='checkdb').emptyDir.sizeLimit,room);
    assert.equal(f.writes.find(write=>write.path.endsWith('/jobs')).body.spec.activeDeadlineSeconds,room==='7Gi'?900+840:900);
    assert.equal(JSON.parse(f.writes.at(-1).body.data.state).backupVolumeSize,budget);
  }
});

test('Production checks test the modules whose files changed since the deployed revision', async t => {
  t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array([1,2,3])));
  const deployed='c'.repeat(40);
  for (const [compare,expected] of [
    [{files:[{filename:'e2e_probe/tests/test_probe.py'},{filename:'addons/other_mod/models/x.py'},{filename:'README.md'},{filename:'new_mod/a.py',previous_filename:'old_mod/a.py'}]},['e2e_probe','new_mod','old_mod','other_mod']],
    [{files:Array.from({length:300},(_,i)=>({filename:'m'+i+'/a.py'}))},['*']],
    [null,['*']]
  ]) {
    const f=fixture('queued');
    const k=async(path,body)=>{
      if(body){f.writes.push({path,body});return {status:path.endsWith(f.state.id)?200:201,data:body};}
      if(path.includes('/deployments/')) return {status:200,data:{metadata:{},spec:{...previous,template:{...previous.template,metadata:{annotations:{'hmlab.io/git-revision':deployed}}}}}};
      if(path.includes('/clusters/')) return {status:200,data:{spec:{imageName:'postgres'}}};
      throw Error('Unexpected '+path);
    };
    const asked=[];
    const pipeline=buildPipeline({kubernetes:k,config:{provisioning:{namespace:'test'}},
      resolveEnvironment:async()=>({record:{data:{}}}),installationToken:async()=>'synthetic',
      apiRequest:async path=>{asked.push(path);if(path.includes('/compare/')){if(!compare)throw Error('GitHub unavailable');return compare;}return {commit:{sha}};}});
    await pipeline.step(f.record);
    assert.ok(asked.some(path=>path.endsWith('/compare/'+deployed+'...'+sha)));
    const env=f.writes.find(write=>write.path.endsWith('/jobs')).body.spec.template.spec.containers[0].env;
    assert.deepEqual(JSON.parse(env.find(e=>e.name==='BUILD_TEST_MODULES').value),expected);
  }
});

test('HTTP readiness connection failures trigger rollback rather than an endless wait',async t=>{
  const f=fixture('deploying',{state:{enteredAt:'2000-01-01T00:00:00Z'}});
  t.mock.method(globalThis,'fetch',async()=>{throw Error('connection refused');});
  await f.pipeline.step(f.record);
  assert.equal(JSON.parse(f.writes.at(-1).body.data.state).phase,'rollback_stopping');
  assert.equal(f.writes.find(w=>w.path.includes('/deployments/')).body.spec.replicas,0);
  assert.ok(!f.writes.some(w=>w.path.endsWith('/jobs')));
});
test('failed backup restarts unchanged code behind maintenance until readiness passes',async()=>{
  const f=fixture('backing_up');await f.pipeline.step(f.record);
  assert.equal(JSON.parse(f.writes.at(-1).body.data.state).phase,'recovering');
  assert.ok(!f.writes.some(w=>w.path.includes('/httproutes/')));
});

test('failed first deployment unlocks after restore without waiting for a nonexistent previous pod',async()=>{
  const original=JSON.parse(JSON.stringify(previous));original.replicas=0;
  const f=fixture('recovering',{state:{previous:original}});await f.pipeline.step(f.record);
  assert.equal(JSON.parse(f.writes.at(-1).body.data.state).phase,'failed');
  assert.equal(f.writes.find(w=>w.path.includes('/deployments/')).body.metadata.annotations['hmlab.io/build-lock'],null);
});

test('rolled-back build logs include the original upgrade error and the restore result', async()=>{
 const id='build-'+'d'.repeat(32);
 const k=async(path)=>{
  if(path.endsWith('/configmaps/'+id))return {status:200,data:{metadata:{labels:{'hmlab.io/build-record':'true'}},data:{state:JSON.stringify({phase:'rolled_back',jobType:'restore'})}}};
  if(path.includes('/pods?')){
   const phase=decodeURIComponent(path).split(id+'-')[1];
   return {status:200,data:{items:['upgrade','restore'].includes(phase)?[{metadata:{name:phase+'-pod'},status:{containerStatuses:[{name:'odoo',state:{terminated:{exitCode:phase==='upgrade'?1:0}}}]}}]:[]}};
  }
  if(path.includes('/upgrade-pod/log'))return {status:200,data:'RuntimeError: original upgrade failure'};
  if(path.includes('/restore-pod/log'))return {status:200,data:'Database restore completed'};
  throw Error('Unexpected '+path);
 };
 const pipeline=buildPipeline({kubernetes:k,config:{provisioning:{namespace:'test'}},resolveEnvironment:async()=>null});
 const result=await pipeline.logs(id);
 assert.match(result.logs,/original upgrade failure/);
 assert.match(result.logs,/Database restore completed/);
});

test('diagnostic rows retain warnings and standalone Python errors with their build phase', async()=>{
 const {buildDiagnostics}=await import('../chart/app/builds.mjs');
 const rows=buildDiagnostics('[check / odoo]\n2026-11-07 10:00:00,123 8 WARNING odoo.module: missing author\n2026-11-07 10:00:01,123 8 INFO odoo: next\n[upgrade / source]\nTraceback (most recent call last):\n  File "demo.py", line 1\nSyntaxError: invalid syntax');
 assert.equal(rows.length,2);
 assert.equal(rows[0].level,'WARNING');assert.equal(rows[0].type,'check / odoo');
 assert.equal(rows[1].level,'ERROR');assert.match(rows[1].message,/SyntaxError/);
});

test('listing tells the Production rollback what served before a build and whether it changed modules',async()=>{
 const state=(id,extra)=>({data:{state:JSON.stringify({id,project:'sample',branch:'PRD',environment:'sample',development:false,createdAt:'2026-11-0'+id.slice(-1)+'T10:00:00Z',phase:'succeeded',
  previous:{template:{metadata:{annotations:{'hmlab.io/git-revision':'a'.repeat(40)}}}},...extra})}});
 const records=[state('build-1',{modulePlan:{install:[],upgrade:[]}}),state('build-2',{modulePlan:{install:[],upgrade:['sale']}}),state('build-3',{}),state('build-4',{fresh:true,modulePlan:{install:[],upgrade:[]}})];
 const pipeline=buildPipeline({kubernetes:async()=>({status:200,data:{items:records}}),config:{provisioning:{namespace:'test'}},resolveEnvironment:async()=>null});
 const byId=Object.fromEntries((await pipeline.list('sample')).map(b=>[b.id,b]));
 assert.equal(byId['build-1'].previousSha,'a'.repeat(40));assert.equal(byId['build-1'].codeOnly,true);
 assert.equal(byId['build-2'].codeOnly,false,'upgraded a module');assert.equal(byId['build-3'].codeOnly,false,'no module plan recorded');
 assert.equal(byId['build-4'].codeOnly,false,'first deployment');
 assert.ok(!('previous' in byId['build-1'])&&!('modulePlan' in byId['build-1']),'the pod template and plan stay private');
});

test('store files left out of a build are listed as a note, not a warning, also on older builds',async()=>{
 const record={id:'build-1',project:'sample',branch:'PRD',environment:'sample',createdAt:'2026-11-01T10:00:00Z',phase:'succeeded',trimmed:{files:171,bytes:255*1024**2},
  warnings:['The repository is over the build size limit, so 171 large files in static/description (255 MiB of store images and videos) were left out of the build.','Cannot install extra: KeyError']};
 const pipeline=buildPipeline({kubernetes:async()=>({status:200,data:{items:[{data:{state:JSON.stringify(record)}}]}}),config:{provisioning:{namespace:'test'}},resolveEnvironment:async()=>null});
 const [build]=await pipeline.list('sample');
 assert.deepEqual(build.warnings,['Cannot install extra: KeyError']);
 assert.equal(build.notes.length,1);assert.match(build.notes[0],/^171 large store images and videos \(255 MiB/);
});

test('project-wide listing includes production, staging and development records together',async()=>{
 const records=[['PRD','sample',false],['STG','sample-stg-abc',false],['main','sample',true]].map(([branch,environment,development],n)=>({data:{state:JSON.stringify({id:'build-'+n,project:'sample',branch,environment,development,createdAt:'2026-11-07T10:00:00Z',phase:'succeeded'})}}));
 const k=async()=>({status:200,data:{items:records}});
 const pipeline=buildPipeline({kubernetes:k,config:{provisioning:{namespace:'test'}},resolveEnvironment:async()=>null});
 const all=await pipeline.list('sample');
 assert.equal(all.length,3);
 assert.deepEqual(all.map(b=>b.environmentType),['production','staging','development']);
 assert.equal((await pipeline.list('sample','STG')).length,1);
});

test('deleted branch cancels pre-rollout checks without changing the live database',async()=>{
 for(const phase of ['queued','checking','checked']){
  const f=fixture(phase);const pipeline=buildPipeline({kubernetes:async(path,body,method)=>{f.writes.push({path,body,method});return{status:200,data:body};},config:{provisioning:{namespace:'test'}},resolveEnvironment:async()=>({branchDeleted:true,record:{data:{}}})});
  await pipeline.step(f.record);assert.equal(JSON.parse(f.writes.at(-1).body.data.state).phase,'superseded');assert.ok(f.writes.every(w=>w.path.includes('/configmaps/')));
 }
});

test('a SaaS first build and existing projects wait for PostgreSQL readiness before fetching source or starting snapshot checks',async()=>{
 const f=fixture('queued');const writes=[];
 const k=async(path,body)=>{
  if(body){writes.push({path,body});return{status:200,data:body};}
  if(path.includes('/clusters/'))return{status:200,data:{spec:{imageName:'postgres'},status:{conditions:[{type:'Ready',status:'False'}]}}};
  if(path.includes('/cnpg-controller-manager'))return{status:200,data:{metadata:{generation:1},status:{observedGeneration:1,availableReplicas:1}}};
  if(path.includes('/deployments/'))return{status:200,data:{metadata:{annotations:{}},spec:previous}};
  throw Error('Unexpected '+path);
 };
 const pipeline=buildPipeline({kubernetes:k,config:{provisioning:{namespace:'test',projectCapacity:{enabled:true}}},resolveEnvironment:async()=>({record:{data:{saasOrderId:'order-1'}}}),installationToken:async()=>'synthetic',apiRequest:async()=>({commit:{sha}})});
 await pipeline.step(f.record);const saved=JSON.parse(writes.at(-1).body.data.state);assert.equal(saved.phase,'queued');assert.match(saved.message,/PostgreSQL readiness/);assert.ok(saved.databaseWaitStartedAt);assert.ok(writes.every(w=>w.path.includes('/configmaps/')));
});

test('Envoy-only build readiness and recovery use direct Odoo HTTP and both routes',async()=>{
 for(const phase of ['deploying','recovering']){
  const f=fixture(phase),writes=[],urls=[];
  const routes=(await import('../chart/app/project-envoy.mjs')).envoyResources({gatewayName:'edge',httpsListener:'https'},{project:'sample',workloadNamespace:'test',host:'test.example.com'},true).slice(0,2);
  for(const r of routes)Object.assign(r.metadata,{uid:r.metadata.name,resourceVersion:'1'});
  const k=async(path,body,method)=>{
   if(body){writes.push({path,body,method});return{status:200,data:body};}
   if(path.includes('/deployments/'))return{status:200,data:{metadata:{generation:1,resourceVersion:'1',labels:{'hmlab.io/proxy-mode':'envoy-only'}},spec:previous,status:{observedGeneration:1,availableReplicas:2,updatedReplicas:2}}};
   if(path.includes('/httproutes/'))return{status:200,data:routes.find(r=>path.endsWith('/'+r.metadata.name))};
   throw Error('Unexpected '+path);
  };
  const saved=globalThis.fetch;globalThis.fetch=async url=>{urls.push(url);return{status:200};};
  try{const p=buildPipeline({kubernetes:k,config:{provisioning:{namespace:'test'}},resolveEnvironment:async()=>({record:{data:{}}})});await p.step(f.record);}finally{globalThis.fetch=saved;}
  assert.deepEqual(urls,['http://sample-odoo.test.svc/web/login?db=odoo']);
  assert.ok(writes.some(w=>w.path.includes('/configmaps/')));
  assert.equal(JSON.parse(writes.at(-1).body.data.state).phase,phase==='deploying'?'succeeded':'rolled_back');
 }
});

test('dependency log uses only an owned check pod and returns fixed messages instead of raw output',async()=>{
 const id='build-'+'e'.repeat(32),jobName=id+'-check',calls=[];
 const state={id,project:'sample',environment:'sample-stg',branch:'STG',phase:'checking',createdAt:'2026-11-11T00:00:00Z'};
 const job={metadata:{uid:'owned-job',labels:{'hmlab.io/project':'sample-stg','hmlab.io/build':'true'}}};
 const pod={metadata:{name:'check-pod',labels:{'hmlab.io/project':'sample-stg'},ownerReferences:[{kind:'Job',name:jobName,uid:'foreign-job'}]},
   status:{initContainerStatuses:[{name:'source',state:{terminated:{exitCode:1}}}]}};
 const k=async(path,body)=>{
   assert.equal(body,undefined);calls.push(path);
   if(path.includes('/configmaps?'))return {status:200,data:{items:[{data:{state:JSON.stringify(state)}}]}};
   if(path.endsWith('/jobs/'+jobName))return {status:200,data:job};
   if(path.includes('/pods?'))return {status:200,data:{items:[pod]}};
   if(path.includes('/check-pod/log?container=source'))return {status:200,data:'HMLAB_REQUIREMENTS:blocked\nprivate index credential'};
   throw Error('Unexpected request '+path);
 };
 const pipeline=buildPipeline({kubernetes:k,config:{provisioning:{namespace:'test'}}});
 assert.equal((await pipeline.dependencyLog('sample','PRD','sample')).logs,'');
 assert.equal((await pipeline.dependencyLog('sample','STG','sample-stg')).logs,'');
 assert.ok(calls.every(path=>!path.includes('/log?')));
 pod.metadata.ownerReferences[0].uid='owned-job';
 const output=await pipeline.dependencyLog('sample','STG','sample-stg');
 assert.match(output.logs,/ERROR requirements\.txt contains Python dependencies/);
 assert.doesNotMatch(output.logs,/credential/);
 state.dependencyCheck={outcome:'empty',at:state.createdAt};
 calls.length=0;
 assert.match((await pipeline.dependencyLog('sample','STG','sample-stg')).logs,/INFO requirements\.txt is empty/);
 assert.equal(calls.length,1);
});

test('only a verified README edit on Development skips the Odoo job', async () => {
  const before = 'b'.repeat(40);
  const file = {filename:'README.md',status:'modified',patch:'@@ -1 +1 @@'};
  const compare = {status:'ahead',merge_base_commit:{sha:before},files:[file]};
  for (const example of [
    {name:'README edit', skip:true},
    {name:'Production', development:false},
    {name:'new or forced branch', before:''},
    {name:'source changed too', compare:{...compare,files:[file,{filename:'addon/__manifest__.py'}]}},
    {name:'rename to README', compare:{...compare,files:[{...file,status:'renamed',previous_filename:'addon.py'}]}},
    {name:'binary README', compare:{...compare,files:[{...file,patch:undefined}]}},
    {name:'unverified comparison', compare:null},
    {name:'diverged branch', compare:{...compare,status:'diverged'}},
  ]) {
    const f = fixture('queued', {state:{branch:'main',fullName:'owner/sample',before,development:true,...example}});
    const reads = [];
    const pipeline = buildPipeline({
      config:{provisioning:{namespace:'test'}},
      resolveEnvironment:async()=>({record:{data:{}}}),
      installationToken:async()=>'synthetic',
      apiRequest:async path=>{
        if (!path.includes('/compare/')) return {commit:{sha}};
        assert.equal(path, '/repos/owner/sample/compare/'+before+'...'+sha+'?per_page=1');
        if (example.compare===null) throw Error('GitHub unavailable');
        return example.compare??compare;
      },
      kubernetes:async (path,body)=>{
        if (!body) {
          reads.push(path);
          throw Error('Continue with normal checks');
        }
        f.writes.push({path,body});
        return {status:200,data:body};
      },
    });
    if (example.skip) {
      await pipeline.step(f.record);
      assert.equal(reads.length, 0, example.name);
      assert.equal(JSON.parse(f.writes[0].body.data.state).phase, 'skipped');
    } else {
      await assert.rejects(pipeline.step(f.record), /Continue with normal checks/, example.name);
      assert.equal(f.writes.length, 0, example.name);
    }
  }
});

test('manual checks on a skipped Development commit queue a full build of the same SHA', async () => {
  const f = fixture('skipped', {state:{development:true,branch:'main',before:'c'.repeat(40)}});
  f.record.metadata.labels = {'hmlab.io/build-record':'true'};
  const pipeline = buildPipeline({
    config:{provisioning:{namespace:'test'}},
    kubernetes:async (path,body)=>{
      if (!body) return {status:200,data:f.record};
      f.writes.push(body);
      return {status:201,data:body};
    },
  });
  const result = await pipeline.retry(f.state.id);
  const queued = JSON.parse(f.writes[0].data.state);
  assert.equal(queued.id, result.build);
  assert.equal(queued.sha, f.state.sha);
  assert.equal(queued.phase, 'queued');
  assert.equal(queued.before, undefined);
});

test('build Job retention defaults to 7 days and rejects unsafe values',()=>{
  assert.equal(buildJobRetention({}),604800);
  assert.equal(buildJobRetention({buildJobRetentionSeconds:2592000}),2592000);
  for(const value of [0,60,'604800',1.5]) assert.throws(()=>buildJobRetention({buildJobRetentionSeconds:value}),/at least 3600/);
});

function sourcePruneFixture(builds, { pods = [], deployments = {}, development = [] } = {}) {
  const deletes = [], reads = [];
  const items = [];
  for (const b of builds) {
    if (b.record !== false) items.push({ metadata: { name: b.id, labels: { 'hmlab.io/build': 'true', 'hmlab.io/build-record': 'true' } },
      data: { state: JSON.stringify({ id: b.id, environment: b.environment, phase: b.phase, createdAt: b.at, updatedAt: b.at, ...b.state }) } });
    for (const name of [b.id + '-src-0', b.id + '-src-1', b.id + '-runner'])
      items.push({ metadata: { name, labels: { 'hmlab.io/build': 'true', 'hmlab.io/project': b.environment } } });
  }
  const k = async (path, body, method = body ? 'POST' : 'GET', options = {}) => {
    if (method === 'DELETE') {
      const name = path.split('/').at(-1); deletes.push(name);
      items.splice(items.findIndex(item => item.metadata.name === name), 1);
      return { status: 200, data: {} };
    }
    reads.push(path);
    const selector = decodeURIComponent(path.split('labelSelector=')[1] || '');
    if (selector === 'hmlab.io/build-record=true') return { status: 200, data: { items: items.filter(item => item.metadata.labels['hmlab.io/build-record']) } };
    if (selector === 'hmlab.io/build=true,!hmlab.io/build-record') {
      // The source listing must never download the archives (the real client caps responses at 16 MiB).
      assert.equal(options.metadataOnly, true);
      return { status: 200, data: { items: items.filter(item => !item.metadata.labels['hmlab.io/build-record']).map(({ metadata }) => ({ metadata })) } };
    }
    const single = /\/configmaps\/([^/?]+)$/.exec(path);
    if (single) { const item = items.find(i => i.metadata.name === single[1]); return item ? { status: 200, data: item } : { status: 404, data: {} }; }
    const deployment = /\/deployments\/(.+)-odoo$/.exec(path);
    if (deployment) return deployments[deployment[1]] ? { status: 200, data: { spec: { template: { spec: deployments[deployment[1]] } } } } : { status: 404, data: {} };
    if (path.endsWith('/pods')) return { status: 200, data: { items: pods } };
    if (selector === 'hmlab.io/development-of') return { status: 200, data: { items: development.map(spec => ({ spec: { template: { spec } } })) } };
    throw Error('Unexpected read ' + path);
  };
  const pipeline = buildPipeline({ kubernetes: k, config: { provisioning: { namespace: 'test' } }, resolveEnvironment: async () => null,
    installationToken: async () => '', apiRequest: async () => ({}) });
  return { pipeline, deletes, reads, remove: name => items.splice(items.findIndex(item => item.metadata.name === name), 1) };
}
const buildId = c => 'build-' + c.repeat(32);
const sourceMount = id => ({ volumes: [{ name: 'runner', configMap: { name: id + '-runner' } },
  { name: 'bundle', projected: { sources: [{ configMap: { name: id + '-src-0' } }, { configMap: { name: id + '-src-1' } }] } }] });
const hourAgo = new Date(Date.now() - 3600e3).toISOString();

test('finished build sources are pruned unless a Deployment or running pod mounts them', async () => {
  const [old, live, running, recent, orphan, gone] = ['a', 'b', 'c', 'd', 'e', 'f'].map(buildId);
  const f = sourcePruneFixture([
    { id: old, environment: 'shop', phase: 'succeeded', at: hourAgo },
    { id: live, environment: 'shop', phase: 'succeeded', at: hourAgo },
    { id: running, environment: 'shop-stg', phase: 'failed', at: hourAgo },
    { id: recent, environment: 'shop', phase: 'rolled_back', at: new Date().toISOString() },
    { id: orphan, environment: 'shop', phase: 'succeeded', at: hourAgo, record: false },
    { id: gone, environment: 'deleted-project', phase: 'superseded', at: hourAgo }
  ], { deployments: { shop: sourceMount(live) },
    pods: [{ status: { phase: 'Running' }, spec: sourceMount(running) }, { status: { phase: 'Succeeded' }, spec: sourceMount(old) }] });
  assert.equal(await f.pipeline.pruneSources(), 6);
  assert.deepEqual(f.deletes.sort(), [old + '-runner', old + '-src-0', old + '-src-1', gone + '-runner', gone + '-src-0', gone + '-src-1'].sort());
  // Build records (portal history) are never deleted.
  assert.ok(f.deletes.every(name => /-(src-\d+|runner)$/.test(name)));
  // Throttled: a second pass within the interval does nothing.
  const reads = f.reads.length;
  assert.equal(await f.pipeline.pruneSources(), 0);
  assert.equal(f.reads.length, reads);
});

test('a live Development instance keeps its build sources (a pod restart installs from them again)', async () => {
  const [instance, old] = ['a', 'b'].map(buildId);
  const f = sourcePruneFixture([
    { id: instance, environment: 'shop', phase: 'succeeded', at: hourAgo, state: { development: true } },
    { id: old, environment: 'shop', phase: 'succeeded', at: hourAgo, state: { development: true } }
  ], { development: [sourceMount(instance)] });
  await f.pipeline.pruneSources();
  assert.ok(!f.deletes.some(name => name.startsWith(instance)), 'instance sources kept');
  assert.ok(f.deletes.some(name => name.startsWith(old)), 'older Development sources pruned');
});

test('the code that served before the newest Production update is kept for a Code and data rollback', async () => {
  const [before, update, older, staging] = ['a', 'b', 'c', 'd'].map(buildId);
  const minutes = n => new Date(Date.now() - n * 60e3).toISOString();
  const f = sourcePruneFixture([
    { id: older, environment: 'shop', phase: 'succeeded', at: minutes(300) },
    { id: before, environment: 'shop', phase: 'succeeded', at: minutes(200) },
    { id: update, environment: 'shop', phase: 'succeeded', at: minutes(100), state: { project: 'shop', previous: { template: { spec: sourceMount(before) } } } },
    { id: staging, environment: 'shop-stg', phase: 'succeeded', at: minutes(90), state: { project: 'shop', previous: { template: { spec: sourceMount(older) } } } }
  ], { deployments: { shop: sourceMount(update) } });
  await f.pipeline.pruneSources();
  assert.ok(!f.deletes.some(name => name.startsWith(before)), 'rollback target kept');
  assert.ok(!f.deletes.some(name => name.startsWith(update)), 'live kept');
  assert.ok(f.deletes.some(name => name.startsWith(older)), 'Staging rollback targets are not kept for this');
});

test('the rollback template is offered only while its sources still exist', async () => {
  const before = buildId('a'), update = buildId('b');
  const f = sourcePruneFixture([
    { id: before, environment: 'shop', phase: 'succeeded', at: hourAgo },
    { id: update, environment: 'shop', phase: 'succeeded', at: hourAgo, state: { project: 'shop', previous: { template: { metadata: {}, spec: sourceMount(before) } } } }]);
  assert.deepEqual((await f.pipeline.rollbackTemplate(update)).spec, sourceMount(before));
  f.remove(before + '-runner');
  assert.equal(await f.pipeline.rollbackTemplate(update), null);
});

test('build sources are not pruned while any build is active', async () => {
  const f = sourcePruneFixture([
    { id: buildId('a'), environment: 'shop', phase: 'succeeded', at: hourAgo },
    { id: buildId('b'), environment: 'shop', phase: 'upgrading', at: hourAgo }
  ]);
  assert.equal(await f.pipeline.pruneSources(), 0);
  assert.deepEqual(f.deletes, []);
  assert.ok(!f.reads.some(path => path.includes('/deployments/')));
});

test('source pruning deletes at most one batch per pass', async () => {
  const builds = Array.from({ length: 70 }, (_, i) => ({ id: 'build-' + i.toString(16).padStart(32, '0'), environment: 'shop', phase: 'succeeded', at: hourAgo }));
  const f = sourcePruneFixture(builds);
  assert.equal(await f.pipeline.pruneSources(), 200);
  assert.equal(await f.pipeline.pruneSources(Date.now() + 11 * 60e3), 10);
});

const backupSettings={backups:{enabled:true}};
const updateTemplate=calls=>async(pilot,type,comment)=>{calls.push({pilot,type,comment});
  return {metadata:{labels:{'hmlab.io/project':'sample','hmlab.io/backup-job':'true'}},spec:{template:{spec:{containers:[{name:'backup',env:[{name:'BACKUP_TYPE',value:type}]}]}}}};};
const jobReader=statuses=>async path=>{
  if (path.includes('/deployments/')) return {status:200,data:{metadata:{resourceVersion:'1',generation:1,annotations:{}},spec:previous,status:{observedGeneration:1,availableReplicas:2,updatedReplicas:2}}};
  if (path.includes('/pods?')) return {status:200,data:{items:[]}};
  if (path.includes('/httproutes/')) { const name=path.split('/httproutes/')[1]; return {status:200,data:{metadata:{name,labels:{}},spec:{rules:[{backendRefs:[{name,port:80}]}]}}}; }
  const name=path.split('/jobs/')[1];
  if (name && name in statuses) return {status:200,data:statuses[name]==='passed'?{status:{succeeded:1}}:statuses[name]==='failed'?{status:{conditions:[{type:'Failed',status:'True'}]}}:{status:{active:1}}};
  throw Error('Unexpected read '+path);
};
test('production maintenance starts the local rollback dump and an off-node update backup together',async()=>{
  const calls=[];const f=fixture('quiescing',{settings:backupSettings,backupTemplate:updateTemplate(calls),read:jobReader({})});
  await f.pipeline.step(f.record);
  const jobs=f.writes.filter(w=>w.path.endsWith('/jobs'));
  assert.deepEqual(jobs.map(w=>w.body.metadata.name),[f.state.id+'-backup',updateBackupName(f.state)]);
  assert.match(updateBackupName(f.state),/^update-[a-f0-9]{32}$/);
  const update=jobs[1].body;
  assert.equal(update.metadata.labels['hmlab.io/backup-job'],'true');
  assert.equal(update.metadata.labels['hmlab.io/build'],undefined);
  assert.deepEqual(calls.map(c=>[c.type,c.comment]),[['update','Before update to '+sha.slice(0,8)]]);
  const state=JSON.parse(f.writes.at(-1).body.data.state);
  assert.equal(state.phase,'backing_up');
  assert.equal(state.updateBackup,updateBackupName(f.state));
});
test('build Jobs meet Pod Security restricted: every container runs as non-root without privileges',async()=>{
  const f=fixture('quiescing',{settings:backupSettings,backupTemplate:updateTemplate([]),read:jobReader({})});
  await f.pipeline.step(f.record);
  const job=f.writes.find(w=>w.path.endsWith('/jobs')&&w.body.metadata.name===f.state.id+'-backup').body;
  const pod=job.spec.template.spec;
  assert.equal(pod.securityContext.seccompProfile.type,'RuntimeDefault');
  for(const c of [...(pod.initContainers||[]),...pod.containers]){
    const sc={...pod.securityContext,...c.securityContext};
    assert.equal(sc.runAsNonRoot,true,c.name+' runAsNonRoot');
    assert.notEqual(sc.runAsUser,0,c.name+' uid');
    assert.equal(c.securityContext.allowPrivilegeEscalation,false,c.name);
    assert.deepEqual(c.securityContext.capabilities?.drop,['ALL'],c.name);
  }
});
test('staging, first builds and disabled backups keep only the local rollback dump',async()=>{
  for (const [settings,state] of [[backupSettings,{environment:'sample-stg-1'}],[backupSettings,{fresh:true}],[{backups:{enabled:true,preUpdateBackup:false}},{}],[{},{}]]) {
    const calls=[];const f=fixture('quiescing',{settings,state,backupTemplate:updateTemplate(calls),read:jobReader({})});
    await f.pipeline.step(f.record);
    assert.deepEqual(f.writes.filter(w=>w.path.endsWith('/jobs')).map(w=>w.body.metadata.name),[f.state.id+'-backup']);
    assert.equal(calls.length,0);
    assert.equal(JSON.parse(f.writes.at(-1).body.data.state).updateBackup,undefined);
  }
});
test('a pre-update backup that cannot start restarts the unchanged revision',async()=>{
  const f=fixture('quiescing',{settings:backupSettings,backupTemplate:async()=>{throw Error('cluster unavailable');},read:jobReader({})});
  await f.pipeline.step(f.record);
  const state=JSON.parse(f.writes.at(-1).body.data.state);
  assert.equal(state.phase,'recovering');
  assert.equal(state.noDatabaseChange,true);
  assert.match(state.failureMessage,/pre-update backup.*cluster unavailable/);
  assert.equal(f.writes.filter(w=>w.path.includes('/deployments/')).at(-1).body.spec.replicas,previous.replicas);
});
test('the upgrade waits for both backups and never runs after a failed update backup',async()=>{
  const id='build-'+'b'.repeat(32),update=updateBackupName({id});
  for (const [statuses,phase] of [
    [{[id+'-backup']:'passed',[update]:'running'},null],
    [{[id+'-backup']:'running',[update]:'failed'},null],
    [{[id+'-backup']:'passed',[update]:'failed'},'recovering'],
    [{[id+'-backup']:'passed',[update]:'passed'},'upgrading']
  ]) {
    const f=fixture('backing_up',{settings:backupSettings,state:{updateBackup:update},read:jobReader(statuses)});
    await f.pipeline.step(f.record);
    const saved=f.writes.filter(w=>w.path.includes('/configmaps/'));
    assert.equal(saved.length?JSON.parse(saved.at(-1).body.data.state).phase:null,phase);
    const upgrade=f.writes.some(w=>w.path.endsWith('/jobs')&&w.body.metadata.name===id+'-upgrade');
    assert.equal(upgrade,phase==='upgrading');
    if (phase==='recovering') assert.match(JSON.parse(saved.at(-1).body.data.state).failureMessage,/^Pre-update backup to backup storage failed; previous code retained/);
  }
});
test('the backup prunes old rollback files only when off-node update backups are on',async()=>{
  const spec=async settings=>{
    const f=fixture('quiescing',{settings,read:jobReader({})});await f.pipeline.step(f.record);
    return f.writes.find(w=>w.path.endsWith('/jobs')).body.spec.template.spec.containers[0].command.join(' ');
  };
  assert.match(await spec({...backupSettings,buildLocalSnapshots:3}),/print\('Pruned rollback files:',prune\('\/backups',3\)\)/);
  assert.match(await spec(backupSettings),/prune\('\/backups',2\)\)/);
  assert.doesNotMatch(await spec({backups:{enabled:true,preUpdateBackup:false}}),/Pruned rollback files/);
  assert.doesNotMatch(await spec({}),/Pruned rollback files/);
  assert.throws(()=>fixture('queued',{settings:{buildLocalSnapshots:0}}),/buildLocalSnapshots/);
});
test('the PRD check pod always deletes its copy of the production dump',async t=>{
  t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array([31,139,8,0])));
  const f=fixture('queued',{state:{previous:undefined,parts:undefined,fullName:'owner/sample'},read:async path=>{
    if (path.includes('/deployments/')) return {status:200,data:{metadata:{annotations:{}},spec:previous}};
    if (path.includes('/clusters/')) return {status:200,data:{status:{image:'postgres'},spec:{}}};
    throw Error('Unexpected read '+path);
  }});
  await f.pipeline.step(f.record);
  const check=f.writes.find(w=>w.path.endsWith('/jobs')).body.spec.template.spec;
  const restore=check.initContainers.find(c=>c.name==='restore').command.at(-1);
  assert.match(restore,new RegExp("^trap 'rm -f /backups/"+f.state.id+"-check.dump' EXIT; createdb odoo; \\{ pg_restore --exit-on-error --single-transaction "));
});

const stagingState={environment:'sample-stg-1',project:'sample',freshData:true};
test('a fresh Staging build copies Production first, through a Job scoped to the Production database',async t=>{
  t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array([31,139,8,0])));
  const f=fixture('queued',{state:{...stagingState,previous:undefined,parts:undefined,fullName:'owner/sample'},read:async path=>{
    if (path.includes('/deployments/')) return {status:200,data:{metadata:{annotations:{}},spec:{...previous,template:{...previous.template,metadata:{annotations:{'hmlab.io/git-revision':'f'.repeat(40)}}}}}};
    if (path.includes('/clusters/')) return {status:200,data:{status:{image:'postgres',conditions:[{type:'Ready',status:'True'}]},spec:{}}};
    throw Error('Unexpected read '+path);
  }});
  await f.pipeline.step(f.record);
  const jobs=f.writes.filter(w=>w.path.endsWith('/jobs'));
  assert.deepEqual(jobs.map(w=>w.body.metadata.name),[f.state.id+'-copy']);
  const pod=jobs[0].body.spec.template;
  assert.equal(pod.metadata.labels['hmlab.io/job-database'],'sample');
  assert.equal(pod.metadata.labels['hmlab.io/project'],'sample-stg-1');
  const env=Object.fromEntries(pod.spec.containers[0].env.map(e=>[e.name,e.value??e.valueFrom.secretKeyRef.name]));
  assert.deepEqual(env,{PGHOST:'sample-db-rw',PGUSER:'odoo',PGDATABASE:'odoo',PGPASSWORD:'sample-db-app'});
  const script=pod.spec.containers[0].command[2];
  assert.match(script,/pg_advisory_lock_shared\(704821914241\)/);
  assert.match(script,/check_space\('\/backups'/);
  assert.match(script,new RegExp(f.state.id+'-source.dump'));
  assert.equal(pod.spec.volumes.find(v=>v.name==='backups').persistentVolumeClaim.claimName,'sample-stg-1-build-backups');
  assert.ok(f.writes.some(w=>w.path.endsWith('/networkpolicies')&&w.body.metadata.name==='sample-job-db'));
  assert.equal(JSON.parse(f.writes.at(-1).body.data.state).phase,'copying');
});
test('a build of a SaaS client on a shared server records bucket snapshots and creates no rollback volume',async t=>{
  t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array([31,139,8,0])));
  const f=fixture('queued',{settings:{...objectStore,buildBackups:undefined},data:{sharedDatabase:'saas-db-1'},
    state:{environment:'saas-abc123',project:'saas-abc123',previous:undefined,parts:undefined,fullName:'owner/sample'},read:async path=>{
    if (path.includes('/deployments/')) return {status:200,data:{metadata:{annotations:{}},spec:{...previous,template:{...previous.template,metadata:{annotations:{'hmlab.io/git-revision':'f'.repeat(40)}}}}}};
    if (path.endsWith('/clusters/saas-db-1')) return {status:200,data:{status:{image:'postgres',conditions:[{type:'Ready',status:'True'}]},spec:{}}};
    throw Error('Unexpected read '+path);
  }});
  await f.pipeline.step(f.record);
  assert.ok(!f.writes.some(w=>w.path.endsWith('/persistentvolumeclaims')));
  const saved=JSON.parse(f.writes.at(-1).body.data.state);
  assert.equal(saved.objectSnapshots,true);
  const check=f.writes.find(w=>w.path.endsWith('/jobs')).body.spec.template;
  assert.equal(check.metadata.labels['hmlab.io/build-snapshot'],'true');
  assert.ok(check.spec.volumes.find(v=>v.name==='backups').emptyDir);
});
test('the first Staging build and Production never take a fresh copy',async t=>{
  t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array([31,139,8,0])));
  for (const state of [{...stagingState},{freshData:true}]) {
    const f=fixture('queued',{state:{...state,previous:undefined,parts:undefined,fullName:'owner/sample'},read:async path=>{
      if (path.includes('/deployments/')) return {status:200,data:{metadata:{annotations:{}},spec:previous}};
      if (path.includes('/clusters/')) return {status:200,data:{status:{image:'postgres'},spec:{}}};
      throw Error('Unexpected read '+path);
    }});
    await f.pipeline.step(f.record);
    assert.deepEqual(f.writes.filter(w=>w.path.endsWith('/jobs')).map(w=>w.body.metadata.name),[f.state.id+'-check']);
    assert.equal(JSON.parse(f.writes.at(-1).body.data.state).freshData,undefined);
  }
});
test('the check uses the Production copy, and the rollout refreshes Staging after its rollback backup',async()=>{
  const id='build-'+'b'.repeat(32);
  let f=fixture('copying',{state:stagingState,read:jobReader({[id+'-copy']:'passed'})});
  await f.pipeline.step(f.record);
  const check=f.writes.find(w=>w.path.endsWith('/jobs')).body.spec.template.spec;
  assert.deepEqual(check.initContainers.map(c=>c.name),['source','postgres','restore']);
  assert.match(check.initContainers.at(-1).command.at(-1),new RegExp('pg_restore --exit-on-error --no-owner --no-acl --dbname=odoo /backups/'+id+'-source.dump; \\}; \\}$'));
  assert.equal(JSON.parse(f.writes.at(-1).body.data.state).phase,'checking');
  f=fixture('copying',{state:stagingState,read:jobReader({[id+'-copy']:'failed'})});
  await f.pipeline.step(f.record);
  assert.match(JSON.parse(f.writes.at(-1).body.data.state).message,/Could not copy the Production database; Staging was not changed/);
  f=fixture('backing_up',{state:stagingState,read:jobReader({[id+'-backup']:'passed'})});
  await f.pipeline.step(f.record);
  const refresh=f.writes.find(w=>w.path.endsWith('/jobs')).body;
  assert.equal(refresh.metadata.name,id+'-refresh');
  assert.equal(refresh.spec.template.metadata.labels['hmlab.io/job-database'],'sample-stg-1');
  const command=refresh.spec.template.spec.containers[0].command.at(-1);
  assert.match(command,/DROP SCHEMA public CASCADE/);
  assert.match(command,new RegExp("trap 'rm -f /backups/"+id+"-source.dump' EXIT"));
  assert.match(command,/TRUNCATE hmlab_http_session/);
  // Kubernetes collapses "$$" in container commands to "$" (live failure 2026-11-17: DO $ BEGIN).
  for (const c of refresh.spec.template.spec.containers) assert.doesNotMatch(JSON.stringify([c.command,c.args]),/\$\$/);
  assert.match(command,/DO \$hmlab\$ BEGIN[\s\S]*END \$hmlab\$;/);
  assert.match(command,/DELETE FROM ir_config_parameter WHERE key IN \('hmlab.connect_initialized', 'web.base.url'\)/);
  assert.equal(JSON.parse(f.writes.at(-1).body.data.state).phase,'refreshing');
});
test('a failed refresh restores the previous Staging database; a passed one upgrades',async()=>{
  const id='build-'+'b'.repeat(32);
  for (const [status,job,phase] of [['failed','restore','restoring'],['passed','upgrade','upgrading']]) {
    const f=fixture('refreshing',{state:stagingState,read:jobReader({[id+'-refresh']:status})});
    await f.pipeline.step(f.record);
    assert.equal(f.writes.find(w=>w.path.endsWith('/jobs')).body.metadata.name,id+'-'+job);
    assert.equal(JSON.parse(f.writes.at(-1).body.data.state).phase,phase);
  }
});
test('Rebuild reruns the latest Development or Staging build; Staging rebuilds take fresh data',async()=>{
  const records=[];const writes=[];
  const record=(id,state)=>({metadata:{name:id,labels:{'hmlab.io/build-record':'true'}},data:{state:JSON.stringify({id,project:'sample',sha,...state})}});
  const k=async(path,body,method)=>{
    if (body) { writes.push(body); return {status:201,data:body}; }
    if (path.includes('labelSelector=hmlab.io%2Fbuild-record')) return {status:200,data:{items:records}};
    const found=records.find(r=>path.endsWith('/'+r.metadata.name));
    return found?{status:200,data:found}:{status:404};
  };
  const pipeline=buildPipeline({kubernetes:k,config:{provisioning:{namespace:'test'}},resolveEnvironment:async()=>null,installationToken:async()=>'',apiRequest:async()=>({})});
  const id=n=>'build-'+String(n).repeat(32);
  records.push(record(id(1),{environment:'sample-stg-1',branch:'STG',phase:'succeeded',environmentType:'staging',createdAt:'2026-11-17T01:00:00Z',jobType:'upgrade',backup:'x'}),
    record(id(2),{environment:'sample-stg-1',branch:'STG',phase:'failed',environmentType:'staging',createdAt:'2026-11-16T01:00:00Z'}),
    record(id(3),{environment:'sample',branch:'feature',phase:'succeeded',development:true,environmentType:'development',createdAt:'2026-11-17T01:00:00Z',before:'c'.repeat(40)}),
    record(id(4),{environment:'sample',branch:'PRD',phase:'succeeded',environmentType:'production',createdAt:'2026-11-17T01:00:00Z'}));
  const staging=await pipeline.rebuild(id(1));
  assert.equal(staging.freshData,true);
  const queued=JSON.parse(writes.at(-1).data.state);
  assert.equal(queued.phase,'queued');assert.equal(queued.sha,sha);assert.equal(queued.freshData,true);
  assert.equal(queued.jobType,undefined);assert.equal(queued.backup,undefined);
  const development=await pipeline.rebuild(id(3));
  assert.equal(development.freshData,false);
  assert.equal(JSON.parse(writes.at(-1).data.state).before,undefined);
  await assert.rejects(pipeline.rebuild(id(2)),/Only the latest build/);
  await assert.rejects(pipeline.rebuild(id(4)),/Production cannot be rebuilt/);
  records.push(record(id(5),{environment:'sample-stg-1',branch:'STG',phase:'checking',environmentType:'staging',createdAt:'2026-11-17T02:00:00Z'}));
  await assert.rejects(pipeline.rebuild(id(1)),/still running/);
  assert.throws(()=>buildPipeline({kubernetes:k,config:{provisioning:{namespace:'test',stagingFreshData:'sometimes'}}}),/stagingFreshData/);
});
test('A Development Rebuild builds the branch head (pushes under "Do nothing" leave no build record)',async()=>{
  const head='d'.repeat(40),writes=[];
  const records=[{metadata:{name:'build-'+'3'.repeat(32),labels:{'hmlab.io/build-record':'true'}},data:{state:JSON.stringify({id:'build-'+'3'.repeat(32),project:'sample',sha,fullName:'o/sample',
    environment:'sample',branch:'feature',phase:'superseded',development:true,environmentType:'development',createdAt:'2026-11-17T01:00:00Z'})}}];
  const k=async(path,body)=>{ if (body) { writes.push(body); return {status:201,data:body}; }
    if (path.includes('labelSelector=hmlab.io%2Fbuild-record')) return {status:200,data:{items:records}};
    const found=records.find(r=>path.endsWith('/'+r.metadata.name)); return found?{status:200,data:found}:{status:404}; };
  const requested=[];
  const pipeline=buildPipeline({kubernetes:k,config:{provisioning:{namespace:'test'}},resolveEnvironment:async()=>null,installationToken:async()=>'t',
    apiRequest:async path=>{requested.push(path);return {commit:{sha:head,author:{login:'dev'},commit:{message:'Newest\n\nbody',author:{name:'Dev',date:'2026-11-17T02:00:00Z'}}}};}});
  await pipeline.rebuild('build-'+'3'.repeat(32));
  const queued=JSON.parse(writes.at(-1).data.state);
  assert.deepEqual(requested,['/repos/o/sample/branches/feature']);
  assert.equal(queued.sha,head);assert.equal(queued.commitMessage,'Newest\n\nbody');assert.equal(queued.author,'dev');
  assert.equal(queued.developmentReset,true);assert.match(queued.message,/latest commit/);
});
test('Cancel stops a queued, copying or checking build and deletes its Jobs; later phases cannot be cancelled',async()=>{
  const id=n=>'build-'+String(n).repeat(32);
  const records={};const writes=[];
  const put=(n,phase)=>{records[id(n)]={metadata:{name:id(n),resourceVersion:'7',labels:{'hmlab.io/build-record':'true'}},data:{state:JSON.stringify({id:id(n),project:'sample',sha,branch:'feature',phase,development:true,history:[{phase,at:'2026-12-01T00:00:00Z'}]})}};};
  put(1,'checking');put(2,'upgrading');put(3,'succeeded');put(4,'queued');
  const k=async(path,body,method='GET')=>{
    if (method!=='GET') { writes.push({path,body,method}); return {status:path.endsWith(id(4))&&method==='PATCH'?409:200,data:body}; }
    const found=Object.values(records).find(r=>path.endsWith('/'+r.metadata.name));return found?{status:200,data:found}:{status:404};
  };
  const pipeline=buildPipeline({kubernetes:k,config:{provisioning:{namespace:'test'}},resolveEnvironment:async()=>null,installationToken:async()=>'',apiRequest:async()=>({})});
  assert.deepEqual(await pipeline.cancel(id(1),'owner'),{build:id(1),phase:'failed'});
  const patch=writes.find(w=>w.method==='PATCH');
  assert.equal(patch.body.metadata.resourceVersion,'7','never overwrites a newer state');
  const saved=JSON.parse(patch.body.data.state);
  assert.equal(saved.phase,'failed');assert.match(saved.message,/^Cancelled by owner; nothing was changed/);assert.equal(saved.cancelled,true);
  assert.deepEqual(writes.filter(w=>w.method==='DELETE').map(w=>w.path.split('/').pop()),[id(1)+'-check',id(1)+'-copy']);
  await assert.rejects(pipeline.cancel(id(2)),/changing its environment/);
  await assert.rejects(pipeline.cancel(id(3)),/already finished/);
  await assert.rejects(pipeline.cancel(id(4)),/moved on/);
  await assert.rejects(pipeline.cancel('build-x'),/Invalid build identifier/);
});
test("stagingFreshData 'always' marks every configured Staging push for a fresh copy",async()=>{
  for (const [setting,pilot,expected] of [['always',{parentStateName:'project-sample'},true],['rebuild',{parentStateName:'project-sample'},undefined],
    ['always',{},undefined],['always',{parentStateName:'project-sample',stagingPending:true},undefined]]) {
    const writes=[];
    const pipeline=buildPipeline({kubernetes:async(path,body)=>{writes.push(body);return {status:201};},config:{provisioning:{namespace:'test',stagingFreshData:setting}}});
    await pipeline.enqueue({project:'sample-stg-1',stateName:'s',record:{data:{name:'sample',fullName:'o/sample'}},...pilot},{after:sha,ref:'refs/heads/STG',commits:[]});
    assert.equal(JSON.parse(writes[0].data.state).freshData,expected);
  }
  const writes=[];
  const pipeline=buildPipeline({kubernetes:async(path,body)=>{writes.push(body);return {status:201};},config:{provisioning:{namespace:'test'}}});
  await pipeline.enqueue({project:'sample',stateName:'s',record:{data:{name:'sample',fullName:'o/sample'}}},{after:sha,ref:'refs/heads/feature',commits:[]},undefined,true);
  assert.equal(JSON.parse(writes[0].data.state).freshData,undefined);
});

// Failure reasons (2026-11-17 end-to-end test): the card shows the first message line, so it must name the cause.
const odooLog = (level, logger, text) => '2026-11-17 08:51:16,288 15 ' + level + ' odoo ' + logger + ': ' + text;
const runnerWrapper = ['Traceback (most recent call last):', '  File "/runner/runner.py", line 249, in _execute', '    subprocess.run(command, check=True)',
  "subprocess.CalledProcessError: Command '['/entrypoint.sh', 'odoo']' returned non-zero exit status 1."];
test('failure reasons name failed tests, the real exception and its file, not the runner wrapper', async()=>{
 const {failureReason}=await import('../chart/app/builds.mjs');
 assert.equal(failureReason([odooLog('ERROR','odoo.addons.e2e_probe.tests.test_probe','FAIL: TestProbe.test_release_record'),
   'Traceback (most recent call last):','  File "/work/addons/e2e_probe/tests/test_probe.py", line 7, in test_release_record','AssertionError: False is not true',
   odooLog('ERROR','odoo.tests.result',"1 failed, 0 error(s) of 1 tests when loading database 'odoo'"),...runnerWrapper].join('\n')),
  'Tests failed (1 failed, 0 error(s) of 1 tests): TestProbe.test_release_record (e2e_probe): AssertionError: False is not true');
 assert.equal(failureReason([odooLog('INFO','odoo.modules.loading','loading e2e_extra/security/ir.model.access.csv'),
   odooLog('ERROR','odoo.registry','Failed to load registry'),'Traceback (most recent call last):','  File "/usr/lib/python3/dist-packages/odoo/tools/convert.py", line 771',
   "KeyError: 'ir.model.access'",...runnerWrapper].join('\n')), "KeyError: 'ir.model.access' while loading e2e_extra/security/ir.model.access.csv");
 assert.equal(failureReason(['Traceback (most recent call last):','  File "/work/addons/e2e_probe/models/probe.py", line 11','    def broken(self)','                    ^',
   "SyntaxError: expected ':'"].join('\n')), "SyntaxError: expected ':' in e2e_probe/models/probe.py line 11");
 assert.equal(failureReason(['Traceback (most recent call last):','  File "/work/addons/e2e_probe/migrations/20.0.1.0.2/pre-migrate.py", line 8, in migrate',
   'RuntimeError: drill',...runnerWrapper].join('\n')), 'RuntimeError: drill in e2e_probe/migrations/20.0.1.0.2/pre-migrate.py line 8');
 // Browser test 11.3: Odoo raises a bare Exception whose cause is on the next line; it must win over the generic CRITICAL line.
 assert.equal(failureReason([odooLog('INFO','odoo.modules.loading','loading e2e_probe/security/ir.access.csv'),
   odooLog('CRITICAL','odoo.service.server','Failed to initialize database `odoo`.'),'Traceback (most recent call last):',
   '  File "/usr/lib/python3/dist-packages/odoo/tools/convert.py", line 775, in convert_csv_import',
   'Exception: Module loading e2e_probe failed: file e2e_probe/security/ir.access.csv could not be processed:',
   "No matching record found for name 'e2e.missing.model' in field 'Model'",...runnerWrapper].join('\n')),
   "Exception: Module loading e2e_probe failed: file e2e_probe/security/ir.access.csv could not be processed: No matching record found for name 'e2e.missing.model' in field 'Model'");
 // A post-migration runs after the data files load: the migration is named, not the last data file (browser test 10.14).
 assert.equal(failureReason([odooLog('INFO','odoo.modules.loading','loading e2e_probe/data/probe.xml'),'Traceback (most recent call last):',
   '  File "/odoo/odoo/modules/migration.py", line 190, in migrate_module','  File "/work/addons/e2e_probe/migrations/20.0.1.0.9/post-migrate.py", line 2, in migrate',
   'RuntimeError: Scenario 14: deliberate migration failure',...runnerWrapper].join('\n')), 'RuntimeError: Scenario 14: deliberate migration failure in e2e_probe/migrations/20.0.1.0.9/post-migrate.py line 2');
 // An earlier, unrelated traceback from repository code does not name the file of a later Odoo-internal error.
 assert.equal(failureReason(['Traceback (most recent call last):','  File "/work/addons/e2e_probe/models/probe.py", line 3','ValueError: earlier',
   odooLog('INFO','odoo.modules.loading','loading e2e_probe/data/probe.xml'),'Traceback (most recent call last):','  File "/odoo/odoo/tools/convert.py", line 600',
   'ParseError: bad record',...runnerWrapper].join('\n')), 'ParseError: bad record while loading e2e_probe/data/probe.xml');
 assert.equal(failureReason(odooLog('CRITICAL','odoo.service.server','Failed to initialize database `odoo`.')+'\n   ^^^^^^^^\n'), 'Failed to initialize database `odoo`.');
 assert.equal(failureReason('ERROR: password authentication failed for user "odoo"\n'), '');
});

test('a failed check leads with the reason and keeps a redacted log excerpt in the record', async()=>{
 const id='build-'+'b'.repeat(32);
 const log=[odooLog('ERROR','odoo.addons.demo.tests.test_x','FAIL: TestX.test_y'),'AssertionError: 1 != 2','PGPASSWORD=hunter2 leaked line',...runnerWrapper].join('\n');
 const f=fixture('checking',{read:async path=>{
  if(path.includes('/jobs/'+id+'-check'))return {status:200,data:{status:{failed:1,conditions:[{type:'Failed',status:'True'}]}}};
  if(path.includes('/pods?'))return {status:200,data:{items:[{metadata:{name:'check-pod'},status:{containerStatuses:[{name:'odoo',state:{terminated:{exitCode:1,reason:'Error'}}}]}}]}};
  if(path.includes('/check-pod/log'))return {status:200,data:log};
  throw Error('Unexpected read '+path);
 }});
 await f.pipeline.step(f.record);
 const state=JSON.parse(f.writes.at(-1).body.data.state);
 assert.equal(state.phase,'failed');
 assert.equal(state.message.split('\n')[0],'Checks failed: Tests failed: TestX.test_y (demo): AssertionError: 1 != 2');
 assert.match(state.failureLogs.check,/FAIL: TestX.test_y/);
 assert.doesNotMatch(JSON.stringify(state),/hunter2/);
});

test('a rollback keeps the upgrade failure as its first message line', async()=>{
 const f=fixture('recovering',{state:{failureReason:'RuntimeError: drill in demo/migrations/1.0/pre-migrate.py line 8'}}),writes=[];
 const routes=(await import('../chart/app/project-envoy.mjs')).envoyResources({gatewayName:'edge',httpsListener:'https'},{project:'sample',workloadNamespace:'test',host:'test.example.com'},true).slice(0,2);
 for(const r of routes)Object.assign(r.metadata,{uid:r.metadata.name,resourceVersion:'1'});
 const k=async(path,body,method)=>{
  if(body){writes.push({path,body,method});return{status:200,data:body};}
  if(path.includes('/deployments/'))return{status:200,data:{metadata:{generation:1,resourceVersion:'1',labels:{'hmlab.io/proxy-mode':'envoy-only'}},spec:previous,status:{observedGeneration:1,availableReplicas:2,updatedReplicas:2}}};
  if(path.includes('/httproutes/'))return{status:200,data:routes.find(r=>path.endsWith('/'+r.metadata.name))};
  throw Error('Unexpected '+path);
 };
 const saved=globalThis.fetch;globalThis.fetch=async()=>({status:200});
 try{await buildPipeline({kubernetes:k,config:{provisioning:{namespace:'test'}},resolveEnvironment:async()=>({record:{data:{}}})}).step(f.record);}finally{globalThis.fetch=saved;}
 const state=JSON.parse(writes.at(-1).body.data.state);
 assert.equal(state.phase,'rolled_back');
 assert.equal(state.message,'Rolled back: RuntimeError: drill in demo/migrations/1.0/pre-migrate.py line 8\nPrevious database and code restored');
});

test('build logs fall back to the saved excerpt once the failed pod is gone', async()=>{
 const id='build-'+'e'.repeat(32);
 const k=async path=>{
  if(path.endsWith('/configmaps/'+id))return {status:200,data:{metadata:{labels:{'hmlab.io/build-record':'true'}},data:{state:JSON.stringify({phase:'failed',jobType:'check',failureLogs:{check:'[odoo]\nKeyError: x'}})}}};
  if(path.includes('/pods?'))return {status:200,data:{items:[]}};
  throw Error('Unexpected '+path);
 };
 const result=await buildPipeline({kubernetes:k,config:{provisioning:{namespace:'test'}},resolveEnvironment:async()=>null}).logs(id);
 assert.match(result.logs,/\[check \/ saved when the step failed\]\n\[odoo\]\nKeyError: x/);
 assert.ok(result.diagnostics.some(row=>/KeyError/.test(row.message)));
});

test('a build refused before any pod started shows the full reason in its log', async()=>{
 const id='build-'+'d'.repeat(32),message='Development branch limit reached (2). Delete a Development branch on GitHub (sales_concrete, main) or ask the administrator for a higher limit, then push again.';
 const k=async path=>{
  if(path.endsWith('/configmaps/'+id))return {status:200,data:{metadata:{labels:{'hmlab.io/build-record':'true'}},data:{state:JSON.stringify({phase:'failed',refused:true,message})}}};
  if(path.includes('/pods?'))return {status:200,data:{items:[]}};
  throw Error('Unexpected '+path);
 };
 const result=await buildPipeline({kubernetes:k,config:{provisioning:{namespace:'test'}},resolveEnvironment:async()=>null}).logs(id);
 assert.ok(result.logs.includes(message));
 assert.doesNotMatch(result.logs,/No build pod logs/);
});

test('the full build log keeps up to 5,000 lines and 256 KB per step, not only the tail', async()=>{
 const id='build-'+'f'.repeat(32),reads=[];
 const big=Array.from({length:3000},(_,i)=>'2026-11-25 10:00:00,000 7 INFO odoo line '+i).join('\n');
 const k=async(path,body,method,options)=>{
  if(path.endsWith('/configmaps/'+id))return {status:200,data:{metadata:{labels:{'hmlab.io/build-record':'true'}},data:{state:JSON.stringify({phase:'failed',jobType:'check'})}}};
  if(path.includes('/pods?'))return {status:200,data:{items:path.includes('-check')?[{metadata:{name:'p'},status:{containerStatuses:[{name:'odoo',state:{terminated:{}}}]}}]:[]}};
  if(path.includes('/log?')){reads.push([path,options]);return {status:200,data:big};}
  throw Error('Unexpected '+path);
 };
 const result=await buildPipeline({kubernetes:k,config:{provisioning:{namespace:'test'}},resolveEnvironment:async()=>null}).logs(id);
 assert.match(reads[0][0],/tailLines=5000&limitBytes=262144/);
 assert.ok(result.logs.includes('line 0\n') && result.logs.includes('line 2999'),'the whole step log, not the last 16,000 characters');
 assert.equal(result.truncated,false);
});

// No-downtime code rollouts (finding 6 of the 2026-11-17 end-to-end test).
const emptyPlan = { install: [], upgrade: [] };
const deploymentWrites = f => f.writes.filter(w => w.path.includes('/deployments/'));
test('a passed check records its module plan for the rollout decision', async()=>{
 const id='build-'+'b'.repeat(32);
 const f=fixture('checking',{read:async path=>{
  if(path.includes('/jobs/'+id+'-check'))return {status:200,data:{status:{succeeded:1,conditions:[{type:'Complete',status:'True'}]}}};
  if(path.includes('/pods?'))return {status:200,data:{items:[{metadata:{name:'check-pod'},status:{}}]}};
  if(path.includes('container=source'))return {status:200,data:'BUILD_MODULES:["demo"]'};
  if(path.includes('container=odoo&limitBytes'))return {status:200,data:'restoring\nBUILD_MODULE_PLAN:{"available": ["new"], "install": [], "upgrade": []}\nodoo starts'};
  throw Error('Unexpected read '+path);
 }});
 await f.pipeline.step(f.record);
 const state=JSON.parse(f.writes.at(-1).body.data.state);
 assert.equal(state.phase,'checked');
 assert.deepEqual(state.modulePlan,emptyPlan);
});

test('nothing to install or upgrade: Odoo keeps serving, no maintenance route, no backups', async()=>{
 const f=fixture('checked',{state:{modulePlan:emptyPlan}});
 await f.pipeline.step(f.record);
 const state=JSON.parse(f.writes.at(-1).body.data.state);
 assert.equal(state.phase,'upgrading'); assert.equal(state.live,true);
 const jobs=f.writes.filter(w=>w.path.endsWith('/jobs'));
 assert.deepEqual(jobs.map(w=>w.body.metadata.name),[state.id+'-upgrade']);
 const env=jobs[0].body.spec.template.spec.containers[0].env;
 assert.ok(env.some(e=>e.name==='BUILD_REQUIRE_NO_CHANGES'&&e.value==='true'));
 assert.ok(!f.writes.some(w=>w.path.includes('/httproutes/')));
 assert.ok(deploymentWrites(f).every(w=>w.body.spec.replicas===undefined));
});

test('a code-only Production update still takes the off-site pre-update backup, online, before anything changes', async()=>{
 const calls=[];const f=fixture('checked',{state:{modulePlan:emptyPlan},settings:backupSettings,backupTemplate:updateTemplate(calls),read:jobReader({})});
 await f.pipeline.step(f.record);
 const state=JSON.parse(f.writes.at(-1).body.data.state);
 assert.equal(state.phase,'backing_up'); assert.equal(state.live,true); assert.equal(state.updateBackup,updateBackupName(f.state));
 assert.deepEqual(f.writes.filter(w=>w.path.endsWith('/jobs')).map(w=>w.body.metadata.name),[updateBackupName(f.state)],'no local dump, no upgrade yet');
 assert.deepEqual(calls.map(c=>[c.type,c.comment]),[['update','Before update to '+sha.slice(0,8)]]);
 assert.equal(deploymentWrites(f).length,0,'Production is not touched while the backup runs');
 assert.ok(!f.writes.some(w=>w.path.includes('/httproutes/')),'no maintenance page');
});
test('the online pre-update backup gates the live rollout; a failure leaves Production untouched', async()=>{
 const id='build-'+'b'.repeat(32),update=updateBackupName({id});
 for (const [status,phase] of [['running',null],['failed','failed'],['passed','upgrading']]) {
  const f=fixture('backing_up',{settings:backupSettings,state:{live:true,modulePlan:emptyPlan,updateBackup:update},read:jobReader({[update]:status})});
  await f.pipeline.step(f.record);
  const saved=f.writes.filter(w=>w.path.includes('/configmaps/'));
  const state=saved.length?JSON.parse(saved.at(-1).body.data.state):null;
  assert.equal(state?.phase??null,phase,status);
  assert.equal(f.writes.some(w=>w.path.endsWith('/jobs')&&w.body.metadata.name===id+'-upgrade'),phase==='upgrading');
  if (phase==='failed') { assert.match(state.message,/^Pre-update backup to backup storage failed; Production kept serving the previous revision/); assert.equal(deploymentWrites(f).length,0); }
  if (phase==='upgrading') assert.match(state.message,/Pre-update backup complete; Odoo keeps serving/);
 }
});
test('a code-only update whose backup cannot start fails without touching Production', async()=>{
 const f=fixture('checked',{state:{modulePlan:emptyPlan},settings:backupSettings,backupTemplate:async()=>{throw Error('cluster unavailable');},read:jobReader({})});
 await f.pipeline.step(f.record);
 const state=JSON.parse(f.writes.at(-1).body.data.state);
 assert.equal(state.phase,'failed'); assert.match(state.message,/Could not start the pre-update backup; Production kept serving.*cluster unavailable/);
 assert.equal(deploymentWrites(f).length,0);
});
test('module changes, fresh databases, fresh copies and the opt-out keep the full maintenance path', async()=>{
 for (const [state, settings] of [[{modulePlan:{install:[],upgrade:['demo']}}], [{modulePlan:{install:['demo'],upgrade:[]}}], [{}],
   [{modulePlan:emptyPlan,fresh:true}], [{modulePlan:emptyPlan,freshData:true}], [{modulePlan:emptyPlan},{buildLiveRollouts:false}]]) {
  const f=fixture('checked',{state,settings});
  await f.pipeline.step(f.record);
  const saved=JSON.parse(f.writes.at(-1).body.data.state);
  assert.equal(saved.phase,'quiescing',JSON.stringify(state)); assert.ok(!saved.live);
 }
 assert.throws(()=>fixture('checked',{settings:{buildLiveRollouts:'yes'}}),/buildLiveRollouts/);
});

test('a live rollout rolls the new revision out pod by pod after the upgrade job passes', async()=>{
 const f=fixture('upgrading',{state:{live:true,modulePlan:emptyPlan},read:jobReader({['build-'+'b'.repeat(32)+'-upgrade']:'passed'})});
 await f.pipeline.step(f.record);
 const patch=deploymentWrites(f).at(-1).body.spec;
 assert.deepEqual(patch.strategy,{type:'RollingUpdate',rollingUpdate:{maxSurge:1,maxUnavailable:0}});
 assert.equal(patch.replicas,2); assert.ok(patch.template);
 assert.equal(JSON.parse(f.writes.at(-1).body.data.state).phase,'deploying');
});

test('a failed live upgrade job leaves Production serving, unlocked and without a restore', async()=>{
 const f=fixture('upgrading',{state:{live:true},read:jobReader({['build-'+'b'.repeat(32)+'-upgrade']:'failed'})});
 await f.pipeline.step(f.record);
 const state=JSON.parse(f.writes.at(-1).body.data.state);
 assert.equal(state.phase,'failed');
 assert.match(state.message,/Production kept serving the previous revision/);
 assert.ok(!f.writes.some(w=>w.path.endsWith('/jobs')));
 assert.equal(deploymentWrites(f).at(-1).body.metadata.annotations['hmlab.io/build-lock'],null);
});

const liveDeploying=(extra,{healthy=true,unschedulable=false}={})=>{
 const f=fixture('deploying',{state:{live:true,enteredAt:new Date(Date.now()-extra).toISOString()},read:async path=>{
  if(path.includes('/deployments/'))return {status:200,data:{metadata:{resourceVersion:'1',generation:1,annotations:{}},spec:previous,status:{observedGeneration:1,availableReplicas:healthy?2:1,updatedReplicas:healthy?2:1}}};
  if(path.includes('/pods?'))return {status:200,data:{items:unschedulable?[{metadata:{labels:{},annotations:{'hmlab.io/build-id':'build-'+'b'.repeat(32)}},status:{conditions:[{type:'PodScheduled',status:'False'}]}}]:[]}};
  throw Error('Unexpected read '+path);
 }});
 return f;
};
test('a healthy live rollout restores the Recreate strategy and unlocks', async t=>{
 t.mock.method(globalThis,'fetch',async()=>({status:200}));
 const f=liveDeploying(1000); await f.pipeline.step(f.record);
 const last=deploymentWrites(f).at(-1).body;
 assert.deepEqual(last.spec.strategy,{type:'Recreate',rollingUpdate:null});
 assert.equal(last.metadata.annotations['hmlab.io/build-lock'],null);
 assert.match(JSON.parse(f.writes.at(-1).body.data.state).message,/without downtime/);
});
test('no room for a second Odoo pod switches to an in-place restart instead of failing', async()=>{
 const f=liveDeploying(40000,{healthy:false,unschedulable:true}); await f.pipeline.step(f.record);
 assert.deepEqual(deploymentWrites(f).at(-1).body.spec,{strategy:{type:'Recreate',rollingUpdate:null}});
 const state=JSON.parse(f.writes.at(-1).body.data.state);
 assert.equal(state.phase,'deploying'); assert.equal(state.restartedInPlace,true);
});
test('a live rollout that never becomes ready returns to the previous revision without a restore', async()=>{
 const f=liveDeploying(181000,{healthy:false}); await f.pipeline.step(f.record);
 const spec=deploymentWrites(f).at(-1).body.spec;
 assert.deepEqual(spec.template,previous.template); assert.equal(spec.strategy.type,'RollingUpdate');
 const state=JSON.parse(f.writes.at(-1).body.data.state);
 assert.equal(state.phase,'recovering');
 assert.ok(!f.writes.some(w=>w.path.endsWith('/jobs')));
});

test('a rolling update is not finished while the previous pod still runs beside an unready new one', async t=>{
 // Live 2026-11-17: available (old pod) and updated (new pod) both matched mid-rollout; switching back to Recreate then cut 3 s.
 t.mock.method(globalThis,'fetch',async()=>({status:200}));
 for (const [status, done] of [[{observedGeneration:1,availableReplicas:1,updatedReplicas:1,replicas:2},false],[{observedGeneration:1,availableReplicas:1,updatedReplicas:1,replicas:1},true]]) {
  const f=fixture('deploying',{state:{live:true,enteredAt:new Date().toISOString()},read:async path=>{
   if(path.includes('/deployments/'))return {status:200,data:{metadata:{resourceVersion:'1',generation:1,annotations:{}},spec:{...previous,replicas:1},status}};
   if(path.includes('/pods?'))return {status:200,data:{items:[]}};
   throw Error('Unexpected read '+path);
  }});
  await f.pipeline.step(f.record);
  assert.equal(f.writes.some(w=>w.path.includes('/deployments/')),done);
  if(done)assert.equal(JSON.parse(f.writes.at(-1).body.data.state).phase,'succeeded');
 }
});

test('deployed Odoo pods drain for 5 s before stopping, so a rolling update drops no request', async()=>{
 const f=fixture('upgrading',{state:{live:true,modulePlan:emptyPlan},read:jobReader({['build-'+'b'.repeat(32)+'-upgrade']:'passed'})});
 await f.pipeline.step(f.record);
 const odoo=deploymentWrites(f).at(-1).body.spec.template.spec.containers.find(c=>c.name==='odoo');
 assert.deepEqual(odoo.lifecycle.preStop,{sleep:{seconds:5}});
});

test('a build moves the Odoo readiness probe off /web/login to the port; startup keeps the page check', async()=>{
 const odooPrevious=previous.template.spec.containers[0],login={httpGet:{path:'/web/login?db=odoo',port:8069},periodSeconds:5};
 Object.assign(odooPrevious,{startupProbe:{...login,failureThreshold:90},readinessProbe:{...login}});
 try {
  const f=fixture('upgrading',{state:{live:true,modulePlan:emptyPlan},read:jobReader({['build-'+'b'.repeat(32)+'-upgrade']:'passed'})});
  await f.pipeline.step(f.record);
  const odoo=deploymentWrites(f).at(-1).body.spec.template.spec.containers.find(c=>c.name==='odoo');
  assert.deepEqual(odoo.readinessProbe,{tcpSocket:{port:8069},periodSeconds:5});
  assert.deepEqual(odoo.startupProbe,{...login,failureThreshold:90});
 } finally { delete odooPrevious.startupProbe; delete odooPrevious.readinessProbe; }
});

test('install warnings from the check are kept on the build and listed, never failing it', async()=>{
 const id='build-'+'b'.repeat(32);
 const f=fixture('checking',{read:async path=>{
  if(path.includes('/jobs/'+id+'-check'))return {status:200,data:{status:{succeeded:1,conditions:[{type:'Complete',status:'True'}]}}};
  if(path.includes('/pods?'))return {status:200,data:{items:[{metadata:{name:'check-pod'},status:{}}]}};
  if(path.includes('container=source'))return {status:200,data:'BUILD_MODULES:["demo","extra"]'};
  if(path.includes('container=odoo&limitBytes'))return {status:200,data:'BUILD_MODULE_PLAN:{"available": ["extra"], "install": [], "upgrade": []}'};
  if(path.includes('container=odoo&tailLines'))return {status:200,data:'odoo output\nBUILD_INSTALL_WARNING:{"modules": ["extra"], "reason": "KeyError: \'ir.model.access\' while loading extra/security/ir.model.access.csv"}\nBUILD_CHECK_PASSED'};
  throw Error('Unexpected read '+path);
 }});
 await f.pipeline.step(f.record);
 const state=JSON.parse(f.writes.at(-1).body.data.state);
 assert.equal(state.phase,'checked');
 assert.deepEqual(state.warnings,["Cannot install extra: KeyError: 'ir.model.access' while loading extra/security/ir.model.access.csv"]);
});
test('the install check can be switched off and is validated', ()=>{
 assert.throws(()=>fixture('checked',{settings:{buildInstallCheck:'no'}}),/buildInstallCheck/);
});

// Finding 5 (2026-11-17): a new project's first check no longer waits ~45 s for PostgreSQL creation.
test('the first check of a new project runs on an empty local database without a snapshot', async()=>{
 const f=fixture('copying',{state:{emptyDatabase:true,fresh:true},read:jobReader({['build-'+'b'.repeat(32)+'-copy']:'passed'})});
 await f.pipeline.step(f.record);
 const check=f.writes.find(w=>w.path.endsWith('/jobs')).body.spec.template.spec;
 assert.ok(!check.initContainers.some(c=>c.name==='snapshot'));
 assert.equal(check.initContainers.find(c=>c.name==='restore').command.at(-1),'createdb odoo');
});
test('after an early first check the rollout waits for PostgreSQL, then proceeds, and gives up after five minutes', async()=>{
 const run=async(ready,startedAgo)=>{
  const f=fixture('checked',{state:{emptyDatabase:true,fresh:true,databaseWaitStartedAt:new Date(Date.now()-startedAgo).toISOString()},read:async path=>{
   if(path.includes('/clusters/'))return {status:200,data:{status:{conditions:[{type:'Ready',status:ready?'True':'False'}]}}};
   if(path.includes('/deployments/'))return {status:200,data:{metadata:{resourceVersion:'1',generation:1,annotations:{}},spec:previous,status:{}}};
   if(path.includes('/pods?'))return {status:200,data:{items:[]}};
   throw Error('Unexpected read '+path);
  }});
  await f.pipeline.step(f.record);
  return JSON.parse(f.writes.at(-1).body.data.state);
 };
 let state=await run(false,60000); assert.equal(state.phase,'checked'); assert.match(state.message,/waiting for PostgreSQL readiness/);
 state=await run(false,301000); assert.equal(state.phase,'failed');
 state=await run(true,60000); assert.equal(state.phase,'quiescing');
});

// Finding 7 (2026-11-17): object-by-object restores took 86-183 s on HMLAB volumes; one transaction takes 1-3 s.
test('database restores run as one transaction and fall back to object by object', async()=>{
 const f=fixture('upgrading');await f.pipeline.step(f.record);
 const command=f.writes.find(w=>w.path.endsWith('/jobs')).body.spec.template.spec.containers[0].command[2];
 const single=command.indexOf('pg_restore --exit-on-error --single-transaction --no-owner --no-acl --use-list=');
 const fallback=command.indexOf('Single-transaction restore failed; retrying object by object');
 const reset=command.indexOf('DROP SCHEMA public CASCADE', fallback);
 const plain=command.indexOf('pg_restore --exit-on-error --no-owner --no-acl --use-list=', reset);
 assert.ok(single>0 && fallback>single && reset>fallback && plain>reset, command);
 assert.doesNotMatch(command,/\$\$/);
});

test('an older module version than the database is kept as a build warning', async()=>{
 const id='build-'+'b'.repeat(32);
 const f=fixture('checking',{read:async path=>{
  if(path.includes('/jobs/'+id+'-check'))return {status:200,data:{status:{succeeded:1,conditions:[{type:'Complete',status:'True'}]}}};
  if(path.includes('/pods?'))return {status:200,data:{items:[{metadata:{name:'check-pod'},status:{}}]}};
  if(path.includes('container=source'))return {status:200,data:'BUILD_MODULES:["demo"]'};
  if(path.includes('container=odoo&limitBytes'))return {status:200,data:'BUILD_MODULE_PLAN:{"available": [], "install": [], "upgrade": []}'};
  if(path.includes('container=odoo&tailLines'))return {status:200,data:'BUILD_WARNING:"demo: the database has 20.0.1.0.3 but this commit has 20.0.1.0.2 (older). Odoo does not downgrade modules; merge Production into this branch."\nBUILD_CHECK_PASSED'};
  throw Error('Unexpected read '+path);
 }});
 await f.pipeline.step(f.record);
 const state=JSON.parse(f.writes.at(-1).body.data.state);
 assert.equal(state.phase,'checked');
 assert.deepEqual(state.warnings,['demo: the database has 20.0.1.0.3 but this commit has 20.0.1.0.2 (older). Odoo does not downgrade modules; merge Production into this branch.']);
});

// Odoo.sh-style demo data: only a Development build's new database, and only while the project allows it.
test('demo data reaches only Development check Jobs on a new database', async()=>{
 const demoFlag=async state=>{
  const f=fixture('copying',{state:{fresh:true,...state},read:jobReader({['build-'+'b'.repeat(32)+'-copy']:'passed'})});
  await f.pipeline.step(f.record);
  return f.writes.find(w=>w.path.endsWith('/jobs')).body.spec.template.spec.containers[0].env.find(e=>e.name==='BUILD_DEMO_DATA')?.value;
 };
 assert.equal(await demoFlag({development:true,developmentDemoData:true}),'true');
 assert.equal(await demoFlag({development:true,developmentDemoData:false}),'false');
 assert.equal(await demoFlag({developmentDemoData:true}),'false');
 assert.equal(await demoFlag({development:true,developmentDemoData:true,fresh:false}),'false');
});

test('a push to a Staging stopped for inactivity starts it again before the checks', async()=>{
 const stopped={'hmlab.io/staging-idle-stopped':'2027-02-15T12:00:00.000Z','hmlab.io/staging-resume-replicas':'1'};
 const f=fixture('queued',{state:{environment:'sample-stg',branch:'STG',fullName:'owner/sample'},read:async path=>{
  if(path.includes('/deployments/'))return {status:200,data:{metadata:{resourceVersion:'1',generation:1,annotations:stopped},spec:{...previous,replicas:0},status:{}}};
  throw Error('Unexpected read '+path);
 }});
 await f.pipeline.step(f.record);
 const resume=f.writes.find(w=>w.path.endsWith('/deployments/sample-stg-odoo'));
 assert.equal(resume.body.spec.replicas,1);
 assert.equal(resume.body.metadata.annotations['hmlab.io/staging-idle-stopped'],null);
 const state=JSON.parse(f.writes.at(-1).body.data.state);
 assert.equal(state.phase,'queued');
 assert.equal(state.message,'Starting the stopped Staging environment, then running checks');
});
const haReader=(statuses,{primary='sample-db-1',target=primary,timeline=1}={})=>async path=>{
  if (path.endsWith('/clusters/sample-db')) return {status:200,data:{spec:{instances:2},status:{currentPrimary:primary,targetPrimary:target,timelineID:timeline}}};
  return jobReader(statuses)(path);
};
const lastState=f=>JSON.parse(f.writes.filter(w=>w.path.includes('/configmaps/')).at(-1).body.data.state);
test('HA builds record the database primary before the rollback snapshot and stop during a switchover',async()=>{
  const ha={databaseInstances:2};
  let f=fixture('quiescing',{settings:ha,read:haReader({})});await f.pipeline.step(f.record);
  assert.deepEqual(lastState(f).primaryEpoch,{pod:'sample-db-1',timeline:1});
  assert.ok(f.writes.some(w=>w.path.endsWith('/jobs')&&w.body.metadata.name===f.state.id+'-backup'));
  f=fixture('quiescing',{settings:ha,read:haReader({},{target:'sample-db-2'})});await f.pipeline.step(f.record);
  assert.equal(lastState(f).phase,'recovering');assert.equal(lastState(f).noDatabaseChange,true);
  assert.ok(!f.writes.some(w=>w.path.endsWith('/jobs')));
  // Single-instance settings never read the cluster (HMLAB path unchanged).
  f=fixture('quiescing',{read:jobReader({})});await f.pipeline.step(f.record);
  assert.equal(lastState(f).primaryEpoch,null);
});
test('a failover during the snapshot keeps the database unchanged; during the upgrade it restores',async()=>{
  const id='build-'+'b'.repeat(32),ha={databaseInstances:2},epoch={pod:'sample-db-1',timeline:1};
  for (const [phase,statuses,cluster,next,jobName] of [
    ['backing_up',{[id+'-backup']:'passed'},{},'upgrading',id+'-upgrade'],
    ['backing_up',{[id+'-backup']:'passed'},{primary:'sample-db-2',timeline:2},'recovering',null],
    ['upgrading',{[id+'-upgrade']:'passed'},{},'deploying',null],
    ['upgrading',{[id+'-upgrade']:'passed'},{primary:'sample-db-2',timeline:2},'restoring',id+'-restore']
  ]) {
    const f=fixture(phase,{settings:ha,state:{primaryEpoch:epoch,backup:id+'-production.dump'},read:haReader(statuses,cluster)});
    await f.pipeline.step(f.record);
    const state=lastState(f);
    assert.equal(state.phase,next,phase+' '+JSON.stringify(cluster));
    const jobsCreated=f.writes.filter(w=>w.path.endsWith('/jobs')).map(w=>w.body.metadata.name);
    assert.deepEqual(jobsCreated,jobName?[jobName]:[]);
    if (next==='recovering') assert.match(state.failureMessage,/primary changed during the rollback snapshot/);
  }
});
const objectStore={buildBackups:{target:'objectStore'},buildBackupSize:'3Gi',
  backups:{enabled:true,endpoint:'https://fra1.digitaloceanspaces.com',bucket:'platform-backups',prefix:'/portal-project-backups/',existingSecret:'spaces',caSecret:'spaces-ca'}};
const createdJob=f=>f.writes.find(w=>w.path.endsWith('/jobs')).body;
test('object-stored build snapshots need configured backup storage',()=>{
  assert.throws(()=>fixture('queued',{settings:{buildBackups:{target:'objectStore'}}}),/needs backups.enabled/);
  assert.throws(()=>fixture('queued',{settings:{buildBackups:{target:'nfs'}}}),/must be 'volume' or 'objectStore'/);
});
test('object-stored rollback snapshots upload after the dump and download before a restore',async()=>{
  let f=fixture('quiescing',{settings:objectStore,read:jobReader({})});await f.pipeline.step(f.record);
  const backup=createdJob(f),pod=backup.spec.template.spec,id=f.state.id;
  assert.deepEqual(pod.volumes.find(v=>v.name==='backups'),{name:'backups',emptyDir:{sizeLimit:'3Gi'}});
  assert.ok(pod.volumes.some(v=>v.name==='snapshot-ca'&&v.secret.secretName==='spaces-ca'));
  assert.equal(backup.spec.template.metadata.labels['hmlab.io/build-snapshot'],'true');
  const db=pod.containers[0],env=Object.fromEntries(db.env.filter(e=>e.value!==undefined).map(e=>[e.name,e.value]));
  assert.equal(env.SNAPSHOT_PREFIX,'portal-project-backups/build-snapshots/sample/');
  assert.equal(env.BACKUP_BUCKET,'platform-backups');
  assert.deepEqual(db.env.find(e=>e.name==='ACCESS_KEY_ID').valueFrom.secretKeyRef,{name:'spaces',key:'ACCESS_KEY_ID'});
  const script=db.command.at(-1);
  assert.match(script,new RegExp('mv /backups/'+id+'-production.tmp /backups/'+id+'-production.dump; python3 -c \\\\"\\$SNAPSHOT_STORE\\\\" put /backups/'+id+'-production.dump '+id+'-production.dump; python3 -c \\\\"\\$SNAPSHOT_STORE\\\\" prune -production.dump 2'));
  // The transfer helper must be valid Python.
  const {spawnSync}=await import('node:child_process');
  const parsed=spawnSync('python3',['-c','import ast,sys; ast.parse(sys.stdin.read())'],{input:env.SNAPSHOT_STORE});
  assert.equal(parsed.status,0,String(parsed.stderr));
  f=fixture('upgrading',{settings:objectStore,state:{backup:id+'-production.dump'},read:jobReader({[id+'-upgrade']:'failed'})});
  await f.pipeline.step(f.record);
  const restore=f.writes.find(w=>w.path.endsWith('/jobs')&&w.body.metadata.name===id+'-restore').body.spec.template.spec.containers[0];
  assert.ok(restore.command.at(-1).includes('python3 -c \\"$SNAPSHOT_STORE\\" get '+id+'-production.dump /backups/'+id+'-production.dump; test -s /backups/'+id+'-production.dump'));
});
test('volume-stored build snapshots keep the claim and never load the snapshot transfer',async()=>{
  const f=fixture('quiescing',{settings:backupSettings,read:jobReader({})});await f.pipeline.step(f.record);
  const pod=createdJob(f).spec.template.spec;
  assert.deepEqual(pod.volumes.find(v=>v.name==='backups').persistentVolumeClaim,{claimName:'sample-build-backups'});
  assert.ok(!pod.containers[0].env.some(e=>e.name==='SNAPSHOT_STORE'));
  assert.doesNotMatch(pod.containers[0].command.join(' '),/SNAPSHOT_STORE/);
  assert.equal(createdJob(f).spec.template.metadata.labels['hmlab.io/build-snapshot'],undefined);
});
test('a build recorded as object-stored (SaaS client on a shared server) uses the bucket while others keep the volume',async()=>{
  const settings={...objectStore,buildBackups:undefined};
  let f=fixture('quiescing',{settings,state:{objectSnapshots:true},read:jobReader({})});await f.pipeline.step(f.record);
  let pod=createdJob(f).spec.template.spec;
  assert.deepEqual(pod.volumes.find(v=>v.name==='backups'),{name:'backups',emptyDir:{sizeLimit:'3Gi'}});
  assert.equal(createdJob(f).spec.template.metadata.labels['hmlab.io/build-snapshot'],'true');
  assert.match(pod.containers[0].command.at(-1),/SNAPSHOT_STORE\\" put /);
  f=fixture('quiescing',{settings,read:jobReader({})});await f.pipeline.step(f.record);
  pod=createdJob(f).spec.template.spec;
  assert.deepEqual(pod.volumes.find(v=>v.name==='backups').persistentVolumeClaim,{claimName:'sample-build-backups'});
  assert.equal(createdJob(f).spec.template.metadata.labels['hmlab.io/build-snapshot'],undefined);
});
test('object-stored fresh Staging copies are downloaded for the refresh and deleted afterwards',async()=>{
  const id='build-'+'b'.repeat(32);
  const f=fixture('backing_up',{settings:objectStore,state:{environment:'sample-stg',freshData:true},read:jobReader({[id+'-backup']:'passed'})});
  await f.pipeline.step(f.record);
  const refresh=f.writes.find(w=>w.path.endsWith('/jobs')&&w.body.metadata.name===id+'-refresh').body.spec.template.spec.containers[0];
  const script=refresh.command.at(-1);
  assert.ok(script.includes("trap 'rm -f /backups/"+id+'-source.dump; python3 -c \\"$SNAPSHOT_STORE\\" delete '+id+"-source.dump' EXIT; "+
    'python3 -c \\"$SNAPSHOT_STORE\\" get '+id+'-source.dump /backups/'+id+'-source.dump; '));
  assert.equal(Object.fromEntries(refresh.env.filter(e=>e.value).map(e=>[e.name,e.value])).SNAPSHOT_PREFIX,'portal-project-backups/build-snapshots/sample-stg/');
});
test('a short GitHub outage keeps a queued build queued; a long one fails it', async () => {
  const { transientNetworkError } = await import('../chart/app/builds.mjs');
  assert.ok(transientNetworkError(new TypeError('fetch failed')));
  assert.ok(transientNetworkError(Object.assign(Error('x'), { status: 502 })));
  assert.ok(!transientNetworkError(Object.assign(Error('Not Found'), { status: 404 })));
  assert.ok(!transientNetworkError(Error('Invalid build identifier')));
  const run = async (state) => {
    const record = { metadata: { name: state.id, resourceVersion: '1' }, data: { state: JSON.stringify(state) } };
    const writes = [];
    const k = async (path, body, method = body ? 'POST' : 'GET') => {
      if (body) { writes.push(body); return { status: 200, data: body }; }
      if (path.includes('labelSelector=hmlab.io%2Fbuild-record')) return { status: 200, data: { items: [record] } };
      throw Error('Unexpected read ' + path);
    };
    const pipeline = buildPipeline({ kubernetes: k, config: { provisioning: { namespace: 'test', postgresImage: 'postgres' } },
      resolveEnvironment: async () => ({ record: { data: { name: 'sample' } } }), installationToken: async () => 'test-token',
      apiRequest: async () => { throw new TypeError('fetch failed'); } });
    const errors = console.error; console.error = () => {};
    try { await pipeline.refresh(); } finally { console.error = errors; }
    return JSON.parse(writes.at(-1).data.state);
  };
  const base = { id: 'build-' + 'c'.repeat(32), environment: 'sample', project: 'sample', branch: 'PRD', sha, fullName: 'o/sample',
    phase: 'queued', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
  const retried = await run(base);
  assert.equal(retried.phase, 'queued');
  assert.match(retried.message, /retrying/);
  assert.ok(retried.networkErrorSince);
  const expired = await run({ ...base, networkErrorSince: new Date(Date.now() - 16 * 60000).toISOString() });
  assert.equal(expired.phase, 'failed');
  assert.equal(expired.message, 'fetch failed');
});
test('a pinned demo build keeps its exact template commit when the template branch moves on',async()=>{
  const f=fixture('checked',{head:'c'.repeat(40),state:{pinned:true}});await f.pipeline.step(f.record);
  assert.ok(f.writes.length>0);
  assert.notEqual(JSON.parse(f.writes.find(w=>w.path.includes('/configmaps/'))?.body.data?.state ?? '{}').phase,'superseded');
  assert.ok(f.writes.every(w=>!w.body?.data?.state || JSON.parse(w.body.data.state).phase!=='superseded'));
});
test('only a pinned demo build renames the Odoo company to the prospect name',async()=>{
  const id='build-'+'b'.repeat(32),update=updateBackupName({id});
  for (const [pinned,expected] of [[true,true],[false,false]]) {
    const f=fixture('backing_up',{settings:backupSettings,state:{updateBackup:update,saasBootstrap:'initial_database',pinned},
      read:jobReader({[id+'-backup']:'passed',[update]:'passed'})});
    await f.pipeline.step(f.record);
    const env=f.writes.find(w=>w.path.endsWith('/jobs')&&w.body.metadata.name===id+'-upgrade').body.spec.template.spec.containers[0].env;
    assert.ok(env.some(e=>e.name==='SAAS_COMPANY'));
    assert.equal(env.some(e=>e.name==='SAAS_RENAME_COMPANY'&&e.value==='true'),expected);
  }
});

// Browser retest 2026-11-28 (R2): STG-1 kept the platform image it was created with, so Connect as never reached it;
// rebuilds and pushes reused the Staging Deployment's image. Staging now follows Production's pinned image.
test('a Staging build checks and rolls out on Production\'s newer platform image', async t => {
  t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array([31,139,8,0])));
  const newer='registry.test/odoo-platform@sha256:'+'c'.repeat(64);
  const run=async productionImage=>{
    const f=fixture('queued',{state:{...stagingState,freshData:undefined,previous:undefined,parts:undefined,fullName:'owner/sample'},read:async path=>{
      if (path.endsWith('/deployments/sample-odoo')) return {status:200,data:{metadata:{annotations:{}},spec:{...previous,template:{...previous.template,spec:{...previous.template.spec,containers:[{...previous.template.spec.containers[0],image:productionImage}]}}}}};
      if (path.endsWith('/deployments/sample-stg-1-odoo')) return {status:200,data:{metadata:{annotations:{}},spec:previous}};
      if (path.includes('/clusters/')) return {status:200,data:{status:{image:'postgres'},spec:{}}};
      throw Error('Unexpected read '+path);
    }});
    await f.pipeline.step(f.record);
    const check=f.writes.find(w=>w.path.endsWith('/jobs')).body.spec.template.spec;
    return {state:JSON.parse(f.writes.at(-1).body.data.state),images:[...check.initContainers,...check.containers].filter(c=>['source','odoo'].includes(c.name)).map(c=>c.image),f};
  };
  const updated=await run(newer);
  assert.equal(updated.state.image,newer);
  assert.equal(updated.state.baseImage,newer);
  assert.deepEqual([...new Set(updated.images)],[newer]);
  const candidate=updated.f.pipeline.candidate({...updated.state,previous});
  assert.equal(candidate.spec.containers.find(c=>c.name==='odoo').image,newer);
  assert.equal(previous.template.spec.containers[0].image,'pinned-image','the rollback template keeps the old image');
  for (const same of ['pinned-image','not-a-digest:latest']) {
    const kept=await run(same);
    assert.equal(kept.state.image,'pinned-image');
    assert.equal(kept.state.baseImage,'pinned-image');
  }
});
test('Production builds keep their own image',async t=>{
  t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array([31,139,8,0])));
  const reads=[];
  const f=fixture('queued',{state:{previous:undefined,parts:undefined,fullName:'owner/sample'},read:async path=>{
    reads.push(path);
    if (path.includes('/deployments/')) return {status:200,data:{metadata:{annotations:{}},spec:previous}};
    if (path.includes('/clusters/')) return {status:200,data:{status:{image:'postgres'},spec:{}}};
    throw Error('Unexpected read '+path);
  }});
  await f.pipeline.step(f.record);
  assert.equal(JSON.parse(f.writes.at(-1).body.data.state).image,'pinned-image');
  assert.equal(reads.filter(p=>p.includes('/deployments/')).length,1);
});

// Change Production branch (production-branch.mjs): the tagged build always takes the full path with a 90-day
// branch-change backup labelled with the branch that served the data, and refuses older module code.
const change = {id:'chg-0123456789ab',from:'PRD',to:'main'};
test('a Production branch change takes the full path and a branch-change backup of the old branch', async()=>{
 const checked=fixture('checked',{state:{branch:'main',modulePlan:emptyPlan,branchChange:change},data:{branch:'main'},settings:backupSettings,backupTemplate:updateTemplate([]),read:jobReader({})});
 await checked.pipeline.step(checked.record);
 const next=JSON.parse(checked.writes.at(-1).body.data.state);
 assert.equal(next.phase,'quiescing','never the live path, even without module changes');assert.ok(!next.live);
 const calls=[];const f=fixture('quiescing',{state:{branch:'main',branchChange:change},data:{branch:'main'},settings:backupSettings,backupTemplate:updateTemplate(calls),read:jobReader({})});
 await f.pipeline.step(f.record);
 const state=JSON.parse(f.writes.filter(w=>w.path.includes('/configmaps/')).at(-1).body.data.state);
 assert.equal(state.phase,'backing_up');
 assert.deepEqual(calls.map(c=>[c.type,c.comment,c.pilot.record.data.branch]),[['branch-change','Before Production branch change from PRD to main','PRD']]);
 assert.equal(state.updateBackup,updateBackupName(f.state));
});
test('a Production build of a branch that no longer feeds Production is superseded before any change', async()=>{
 for (const phase of ['queued','checking','checked']) {
  const f=fixture(phase,{state:{branch:'PRD'},data:{branch:'main'}});await f.pipeline.step(f.record);
  const state=JSON.parse(f.writes.at(-1).body.data.state);
  assert.equal(state.phase,'superseded',phase);assert.match(state.message,/PRD is no longer the Production branch/);
  assert.ok(f.writes.every(w=>w.path.includes('/configmaps/')));
 }
});
test('a Production branch change needs the off-site backup', async()=>{
 const f=fixture('queued',{state:{branch:'main',branchChange:change},data:{branch:'main'}});await f.pipeline.step(f.record);
 const state=JSON.parse(f.writes.at(-1).body.data.state);
 assert.equal(state.phase,'failed');assert.match(state.message,/Off-site backups/);
});
test('a Production branch change fails its check on older module versions and asks the check to refuse them', async()=>{
 const id='build-'+'b'.repeat(32);
 const f=fixture('checking',{state:{branch:'main',branchChange:change},data:{branch:'main'},read:async path=>{
  if(path.includes('/jobs/'+id+'-check'))return {status:200,data:{status:{succeeded:1,conditions:[{type:'Complete',status:'True'}]}}};
  if(path.includes('/pods?'))return {status:200,data:{items:[{metadata:{name:'check-pod'},status:{}}]}};
  if(path.includes('container=source'))return {status:200,data:'BUILD_MODULES:["demo"]'};
  if(path.includes('container=odoo&limitBytes'))return {status:200,data:'BUILD_MODULE_PLAN:{"available": [], "install": [], "upgrade": []}'};
  if(path.includes('container=odoo&tailLines'))return {status:200,data:'BUILD_WARNING:"demo: the database has 20.0.1.0.3 but this commit has 20.0.1.0.2 (older). Odoo does not downgrade modules; merge Production into this branch."\nBUILD_CHECK_PASSED'};
  throw Error('Unexpected read '+path);
 }});
 await f.pipeline.step(f.record);
 const state=JSON.parse(f.writes.at(-1).body.data.state);
 assert.equal(state.phase,'failed');assert.match(state.message,/^Checks failed: demo: .*merge PRD into main first\.$/);
});
test('a branch-change check Job carries the older-module refusal; other checks do not', async()=>{
 const flag=async state=>{
  const f=fixture('copying',{state:{fresh:false,...state},data:{branch:state.branch||'PRD'},read:jobReader({['build-'+'b'.repeat(32)+'-copy']:'passed'})});
  await f.pipeline.step(f.record);
  return f.writes.find(w=>w.path.endsWith('/jobs')).body.spec.template.spec.containers[0].env.find(e=>e.name==='BUILD_REFUSE_OLDER_MODULES')?.value;
 };
 assert.equal(await flag({branch:'main',branchChange:change}),'true');
 assert.equal(await flag({}),undefined);
});
test('enqueue tags a branch-change build and keeps it apart from earlier builds of the branch', async()=>{
 const created=[];const pipeline=buildPipeline({kubernetes:async(path,body)=>{created.push(body);return {status:201,data:body};},config:{provisioning:{namespace:'test'}},resolveEnvironment:async()=>null});
 const pilot={project:'sample',stateName:'project-sample',record:{data:{name:'sample',fullName:'o/sample',repositoryId:'1'}}};
 const event={ref:'refs/heads/main',after:sha,head_commit:{message:'x'}};
 const plain=await pipeline.enqueue(pilot,event,undefined,true);
 const tagged=await pipeline.enqueue(pilot,event,undefined,false,{branchChange:{...change,toSha:sha},idSalt:'change:'+change.id});
 assert.notEqual(plain.build,tagged.build);
 assert.deepEqual(JSON.parse(created.at(-1).data.state).branchChange,change);
 assert.equal(JSON.parse(created[0].data.state).branchChange,undefined);
});

// Odoo's ai module needs the vector extension, which only a superuser can create (2026-12-03).
test('restores empty the database without dropping extensions that odoo cannot create again', async()=>{
 const worker=readFileSync(new URL('../chart/app/import-worker.py',import.meta.url),'utf8');
 assert.equal(worker.split("CLEAR_SCHEMA='''")[1].split("'''")[0],clearSchema);
 assert.doesNotMatch(clearSchema,/'|\$\$|\$\(|\\/);
 const f=fixture('upgrading');await f.pipeline.step(f.record);
 const command=f.writes.find(w=>w.path.endsWith('/jobs')).body.spec.template.spec.containers[0].command[2];
 assert.match(command,/COMMENT - EXTENSION/);
 assert.ok(command.includes('extowner <> me'));
});
