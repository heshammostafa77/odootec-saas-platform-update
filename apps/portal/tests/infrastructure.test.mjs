import test from 'node:test';
import assert from 'node:assert/strict';
import { infrastructureMonitor, projectResourceUsage } from '../chart/app/infrastructure.mjs';

test('environment totals exclude build compute and show missing measurements', () => {
  const pod = {namespace:'projects',environment:'kit',phase:'Running',node:'worker',cpuRequest:0.25,memoryRequest:512,createdAt:'2026-11-13T00:00:00Z'};
  const pods = [
    {...pod,name:'odoo'}, {...pod,name:'postgres'},
    {...pod,name:'check',buildJob:'build-check',scratchLimit:4096,phase:'Succeeded'},
    {...pod,name:'unrelated',namespace:'other'}
  ];
  const claim = {namespace:'projects',environment:'kit',requestBytes:1024};
  const series = (label, name, value) => ({labels:{[label]:name},value});
  const result = projectResourceUsage('projects', pods, [claim,{...claim,buildStorage:true}], {
    podCpu:[series('pod','odoo',0.1),series('pod','postgres',0.2),series('pod','check',1)],
    podMemory:[series('pod','odoo',300)],
    buildCpu:[series('pod','check',1.2)], buildMemory:[series('pod','check',750)],
    databaseSize:[series('cnpg_cluster','kit-db',640)]
  });
  const [environment] = result.environments;
  const [job] = result.jobs;
  assert.equal(environment.activePods, 2);
  assert.ok(Math.abs(environment.cpu - 0.3) < 1e-12);
  assert.equal(environment.memory, null);
  assert.equal(environment.cpuRequest, 0.5);
  assert.equal(environment.databaseBytes, 640);
  assert.equal(environment.storageRequest, 1024);
  assert.equal(environment.buildStorageRequest, 1024);
  assert.equal(job.cpu, 0);
  assert.equal(job.peakCpu, 1.2);
  assert.equal(job.peakMemory, 750);
  assert.equal(job.scratchLimit, 4096);
});

test('historical scopes resolve names and retained build IDs from inventory', async () => {
  const {historyScope, infrastructureHistory} = await import('../chart/app/infrastructure-history.mjs');
  const build = 'build-' + 'a'.repeat(32);
  const inventory = {
    environments:[{name:'kit', project:'kit'}, {name:'kit-stage', project:'kit'}, {name:'tenant', subscription:'subscription-one'}],
    jobs:[{name:build+'-check',project:'kit'}, {name:build+'-backup',project:'kit'}],
  };
  const scope = query => historyScope(new URLSearchParams(query), inventory);
  assert.deepEqual(scope('scope=project&id=kit&hours=168'), {hours:168,environments:['kit','kit-stage'],builds:[build]});
  assert.deepEqual(scope('scope=subscription&id=subscription-one').environments, ['tenant']);
  assert.deepEqual(scope('scope=build&id='+build), {hours:24,environments:[],builds:[build]});
  assert.equal(scope('scope=project&id=other'), null);
  assert.equal(scope('hours=10'), null);
  const queries = [];
  const result = await infrastructureHistory({
    scope:scope('scope=build&id='+build),namespace:'projects',prometheusUrl:'http://prometheus.example',
    fetcher:async (url, options)=>{
      assert.equal(url.pathname, '/api/v1/query_range');
      queries.push(options.body.get('query'));
      return Response.json({status:'success',data:{resultType:'matrix',result:[]}});
    }
  });
  assert.equal(queries.length,5);
  assert.ok(queries.every(query=>query.includes(build) && !query.includes('cnpg_')));
  assert.ok(queries.some(query=>query.includes('container_fs_writes_bytes_total')));
  assert.ok(result.panels.every(panel=>!panel.error));
});


test('inventory collection preserves build pod attribution', async()=>{
  const name='build-'+'a'.repeat(32)+'-check';
  const pod={metadata:{name:name+'-pod',namespace:'hmlab-projects',creationTimestamp:'2026-11-13T00:00:00Z',
    labels:{'hmlab.io/project':'kit','hmlab.io/build':'true'},ownerReferences:[{kind:'Job',name}]},
    spec:{nodeName:'worker',containers:[],volumes:[{emptyDir:{sizeLimit:'1Gi'}}]},status:{phase:'Succeeded'}};
  const snapshot=await infrastructureMonitor(async path=>({status:200,data:{items:path.startsWith('/api/v1/pods?')?[pod]:[]}}),{},'platform','db')();
  assert.equal(snapshot.projectResources.jobs[0].name,name);
  assert.equal(snapshot.projectResources.jobs[0].scratchLimit,2**30);
  assert.ok(!snapshot.errors.some(error=>error.source==='pods'));
});

test('database disk follows the current claim and falls back to kubelet volume usage', () => {
  const pod = {namespace:'projects',environment:'kit',phase:'Running',node:'worker',cpuRequest:0.25,memoryRequest:512,name:'odoo'};
  const claims = [{namespace:'projects',environment:'kit',name:'kit-db-2',requestBytes:3},{namespace:'projects',environment:'kit',name:'kit-build-backups',buildStorage:true,requestBytes:2},
    {namespace:'projects',environment:'kit-stg',name:'kit-stg-db-1',requestBytes:1}];
  const series = (labels, value) => ({labels,value});
  const result = projectResourceUsage('projects', [pod,{...pod,environment:'kit-stg'}], claims, {
    podCpu:[], podMemory:[], buildCpu:[], buildMemory:[], databaseSize:[],
    volumeDisk:[series({claim:'kit-build-backups'},700)],
    volumeUsage:[series({namespace:'projects',persistentvolumeclaim:'kit-db-2'},216),series({namespace:'projects',persistentvolumeclaim:'kit-build-backups'},999),
      series({namespace:'other',persistentvolumeclaim:'kit-stg-db-1'},5)]
  });
  const kit = result.environments.find(e => e.name === 'kit'), stage = result.environments.find(e => e.name === 'kit-stg');
  assert.equal(kit.volumeDisk, 216, 'after a switchover the database claim is -db-2');
  assert.equal(kit.backupDisk, 700, 'the local probe wins when it has a value');
  assert.equal(stage.volumeDisk, null, 'other namespaces are ignored');
});

test('OpenEBS view joins logical volumes to claims and lists leaks', async()=>{
  const lv=(name,node,state='Ready')=>({metadata:{name,creationTimestamp:'2026-11-21T00:00:00Z'},spec:{ownerNodeID:node,volGroup:'hmlab-lvm',capacity:'2147483648'},status:{state}});
  const pv=(name,claim,phase='Bound')=>({metadata:{name},spec:{capacity:{storage:'2Gi'},storageClassName:'hmlab-lvm',persistentVolumeReclaimPolicy:'Retain',
    claimRef:{namespace:'hmlab-projects',name:claim},csi:{driver:'local.csi.openebs.io'}},status:{phase}});
  const items={
    '/apis/local.openebs.io/v1alpha1/lvmnodes':[{metadata:{name:'k8s-w01'},volumeGroups:[{name:'hmlab-lvm',size:'307196Mi',free:'266236Mi',lvCount:3,pvCount:1}]}],
    '/apis/local.openebs.io/v1alpha1/lvmvolumes':[lv('pvc-a','k8s-w01'),lv('pvc-b','k8s-w01'),lv('pvc-orphan','k8s-w01')],
    '/api/v1/persistentvolumes':[pv('pvc-a','kit-db-1'),pv('pvc-b','old-db-1','Released'),pv('pvc-gone','lost-db-1')]
  };
  const snapshot=await infrastructureMonitor(async path=>({status:200,data:{items:items[path.split('?')[0]]||[]}}),{},'platform','db')();
  const {nodes,volumes,missing}=snapshot.openebs;
  assert.deepEqual(nodes,[{name:'k8s-w01',node:'k8s-w01',volumeGroup:'hmlab-lvm',sizeBytes:307196*2**20,freeBytes:266236*2**20,volumes:3,physicalVolumes:1}]);
  assert.deepEqual(volumes.map(v=>[v.name,v.namespace,v.pvPhase,v.capacityBytes]),[
    ['kit-db-1','hmlab-projects','Bound',2**31],['old-db-1','hmlab-projects','Released',2**31],['pvc-orphan','','No PersistentVolume',2**31]]);
  assert.deepEqual(missing,[{name:'pvc-gone',claim:'hmlab-projects/lost-db-1',phase:'Bound'}]);
  assert.ok(!snapshot.errors.some(error=>error.source.startsWith('OpenEBS')));
});

test('OpenEBS view is absent without the OpenEBS API, and denied access is reported', async()=>{
  const without=await infrastructureMonitor(async path=>path.startsWith('/apis/local.openebs.io/')?{status:404,data:{}}:{status:200,data:{items:[]}},{},'platform','db')();
  assert.equal(without.openebs,null);
  assert.ok(!without.errors.some(error=>error.source.startsWith('OpenEBS')));
  const denied=await infrastructureMonitor(async path=>path.startsWith('/apis/local.openebs.io/')?{status:403,data:{}}:{status:200,data:{items:[]}},{},'platform','db')();
  assert.deepEqual(denied.openebs,{nodes:[],volumes:[],missing:[]});
  assert.deepEqual(denied.errors.filter(error=>error.source.startsWith('OpenEBS')).map(error=>error.message),
    ['Kubernetes returned HTTP 403','Kubernetes returned HTTP 403']);
});

test('capacity planner splits booked and used by area and books new environments from settings', async () => {
  const {capacityPlanner} = await import('../chart/app/infrastructure.mjs');
  const gi = 1024 ** 3;
  const node = (name, cpu, memory, role) => ({metadata:{name, labels:role ? {['node-role.kubernetes.io/' + role]:''} : {}},
    spec:role ? {taints:[{effect:'NoSchedule'}]} : {}, status:{allocatable:{cpu, memory}, conditions:[{type:'Ready', status:'True'}]}});
  const pod = (namespace, name, nodeName, environment, cpu, memory, extra = {}) => ({namespace, name, node:nodeName, environment,
    phase:'Running', cpuRequest:cpu, memoryRequest:memory, createdAt:'2026-11-30T00:00:00Z', ...extra});
  const pods = [
    pod('projects', 'kit-odoo', 'w1', 'kit', 0.1, 0.5 * gi, {hmlabProject:true}),
    pod('projects', 'shop-odoo', 'w1', 'shop', 0.1, 0.5 * gi, {hmlabProject:true}),
    pod('projects', 'build-x-check', 'w2', 'kit', 1, gi, {buildJob:'build-x-check'}),
    pod('demos', 'hr-odoo', 'w2', 'hr', 0.1, 0.5 * gi, {hmlabProject:true, createdAt:'2026-11-29T00:00:00Z'}),
    pod('demos', 'new-odoo', 'w2', 'new', 0.1, 0.5 * gi, {hmlabProject:true}),
    pod('demos', 'new-db-1', 'w2', 'new', 0.1, gi, {cluster:'new-db'}),
    pod('platform', 'portal', 'cp', 'platform', 0.05, 0.25 * gi, {cluster:'platform-db'}),
    pod('projects', 'old', 'w1', 'kit', 5, 5 * gi, {phase:'Succeeded'})
  ];
  const names = new Map([['kit', {project:'kit'}], ['shop', {project:'shop', subscription:'order-1'}], ['kit-stage', {project:'kit', staging:true}]]);
  const settings = {projectCapacity:{enabled:true}, stagingCapacity:{enabled:true, maxTotal:12, maxPerProject:2}, databaseInstances:1,
    storageSize:'2Gi', buildBackupSize:'2Gi', growableStorageClass:'lvm', growableNewEnvironments:true, proxy:{mode:'envoy-only'},
    cpuRequests:{production:{odoo:'100m', database:'150m'}}};
  const plan = capacityPlanner({settings, projectNamespace:'projects', pods, names,
    nodes:[node('cp', '4', '15Gi', 'control-plane'), node('w1', '20', '47Gi'), node('w2', '16', '39Gi')],
    pvcs:[{namespace:'demos', environment:'new', requestBytes:gi}, {namespace:'demos', environment:'new', requestBytes:2 * gi}],
    podCpu:[{labels:{namespace:'projects', pod:'kit-odoo'}, value:0.02}], podMemory:[{labels:{namespace:'demos', pod:'new-db-1'}, value:300}],
    alertCpu:[{labels:{}, value:7.3}], alertMemory:[], openebs:{nodes:[{node:'w1', freeBytes:100 * gi}]}});
  const area = id => plan.areas.find(row => row.id === id);
  assert.equal(area('projects').environments, 1);
  assert.equal(area('saas').environments, 1);
  assert.equal(area('demos').environments, 2);
  assert.equal(area('builds').cpu.booked, 1);
  assert.equal(area('platform').cpu.booked, 0.05);
  assert.equal(area('projects').cpu.used, 0.02);
  assert.equal(area('demos').memory.used, 300);
  assert.deepEqual(plan.demoNamespaces, ['demos']);
  assert.equal(plan.nodes.find(n => n.name === 'cp').usable, false);
  assert.equal(plan.nodes.find(n => n.name === 'w1').cpu.booked, 0.2);
  assert.equal(plan.nodes.find(n => n.name === 'w1').storageFree, 100 * gi);
  // The alert view: CPU from the Prometheus rule, memory summed from pod requests when the rule is absent.
  assert.deepEqual(plan.alert.cpu, {allocatable:40, largest:20, booked:7.3, source:'prometheus'});
  assert.equal(plan.alert.memory.source, 'pods');
  const kind = id => plan.kinds.find(row => row.id === id);
  assert.ok(Math.abs(kind('projects').cpu - 0.25) < 1e-9);
  assert.equal(kind('projects').memory, 1.5 * gi);
  assert.equal(kind('projects').storage, 4 * gi);
  assert.deepEqual(kind('projects').headroom, {cpu:1.5, memory:8 * gi});
  // stagingCapacity.maxTotal is ignored (PR 660): only the per-project limit and resources decide.
  assert.equal(kind('staging').limit, null);
  assert.equal(kind('staging').perProject, 2);
  assert.deepEqual(kind('projects').parts.odoo, {cpu:0.1, memory:512 * 1024 ** 2});
  assert.deepEqual(kind('projects').disk, {database:2 * gi, backup:2 * gi});
  assert.equal(plan.nodes.find(n => n.name === 'cp').reason, 'control plane');
  assert.equal(plan.nodes.find(n => n.name === 'w1').reason, null);
  // A build job: extraction and snapshot run first; the in-pod PostgreSQL sidecar runs beside the check.
  assert.ok(Math.abs(kind('builds').cpu - 0.15) < 1e-9);
  assert.equal(kind('builds').memory, 320 * 1024 ** 2);
  assert.equal(kind('development'), undefined);
  // Running Production environments become "a client like this one" presets.
  assert.deepEqual(plan.clients.map(c => [c.id, c.kind]), [['kit', 'projects'], ['shop', 'saas']]);
  assert.deepEqual(plan.sizes.map(s => s.id), ['small', 'medium', 'large']);
  assert.equal(kind('saas').storage, 4 * gi);
  assert.equal(kind('demos').source, 'Newest running demo (new)');
  assert.ok(Math.abs(kind('demos').cpu - 0.2) < 1e-9);
  assert.equal(kind('demos').storage, 3 * gi);
});

test('capacity planner books a Development instance like its admission check and counts running ones', async () => {
  const {capacityPlanner} = await import('../chart/app/infrastructure.mjs');
  const node = {metadata:{name:'w1', labels:{}}, spec:{taints:[{key:'dedicated', value:'alfares', effect:'NoSchedule'}]},
    status:{allocatable:{cpu:'20', memory:'47Gi'}, conditions:[{type:'Ready', status:'True'}]}};
  const pods = [{namespace:'projects', name:'kit-dev-0123456789ab-odoo-1', node:'w1', environment:'kit-dev-0123456789ab', phase:'Running',
    cpuRequest:0.1, memoryRequest:1}];
  const plan = capacityPlanner({settings:{buildsEnabled:true, developmentInstances:{enabled:true, maxInstances:4}, storageSize:'2Gi'},
    projectNamespace:'projects', pods, names:new Map(), nodes:[node], pvcs:[]});
  const dev = plan.kinds.find(kind => kind.id === 'development');
  // Running containers (odoo 50m/384Mi, gateway 10m/16Mi, postgres 25m/96Mi) against install + postgres (125m/480Mi).
  assert.ok(Math.abs(dev.cpu - 0.125) < 1e-9);
  assert.equal(dev.memory, 496 * 1024 ** 2);
  assert.deepEqual(dev.limit, {max:4, current:1});
  assert.equal(plan.nodes[0].reason, 'tainted dedicated=alfares');
  assert.equal(plan.nodes[0].usable, false);
});

test('capacity planner books new SaaS clients and demos as Odoo plus a share of their shared database server', async () => {
  const {capacityPlanner} = await import('../chart/app/infrastructure.mjs');
  const gi = 1024 ** 3;
  const node = {metadata:{name:'w1', labels:{}}, spec:{}, status:{allocatable:{cpu:'20', memory:'47Gi'}, conditions:[{type:'Ready', status:'True'}]}};
  const pod = (namespace, name, environment, extra = {}) => ({namespace, name, node:'w1', environment, phase:'Running', cpuRequest:0.1, memoryRequest:0.5 * gi,
    createdAt:'2026-12-05T00:00:00Z', hmlabProject:true, ...extra});
  const server = (namespace, name) => ({namespace, name, desired:2, cpuRequest:0.25, memoryRequest:1.5 * gi});
  const base = {settings:{buildsEnabled:true, storageSize:'2Gi', databaseInstances:1, proxy:{mode:'envoy-only'}, cpuRequests:{production:{odoo:'100m', database:'150m'}}}, projectNamespace:'projects',
    pods:[pod('projects', 'shop-odoo', 'shop'), pod('demos', 'a-odoo', 'a'), pod('demos', 'b-odoo', 'b')],
    names:new Map([['shop', {project:'shop', subscription:'order-1'}]]), nodes:[node], pvcs:[],
    databases:[server('projects', 'saas-db-1'), server('projects', 'saas-staging-db-1'), server('demos', 'demos-shared-db')]};
  const kind = (plan, id) => plan.kinds.find(row => row.id === id);
  const on = capacityPlanner({...base, saasShared:{provisionNew:true, cap:25}});
  // 2 instances x 250m / 1.5 GiB over 25 clients: 20m and 120 MiB each, on top of Odoo.
  assert.ok(Math.abs(kind(on, 'saas').cpu - 0.12) < 1e-9);
  assert.equal(kind(on, 'saas').memory, 0.5 * gi + 3 * gi / 25);
  assert.equal(kind(on, 'saas').storage, null);
  assert.equal(kind(on, 'saas').disk, null);
  assert.equal(kind(on, 'saas').sharedDatabase.servers, 1);
  assert.equal(kind(on, 'saas').sharedDatabase.clients, 1);
  assert.ok(Math.abs(on.clients[0].cpu - 0.12) < 1e-9);
  // Demos: the server's 3 GiB over the 2 demos running now.
  assert.ok(Math.abs(kind(on, 'demos').cpu - 0.35) < 1e-9);
  assert.equal(kind(on, 'demos').memory, 0.5 * gi + 1.5 * gi);
  // Placement off: SaaS keeps its own-database booking.
  const off = capacityPlanner({...base, saasShared:{provisionNew:false, cap:25}});
  assert.equal(kind(off, 'saas').memory, 1.5 * gi);
  assert.equal(kind(off, 'saas').sharedDatabase, undefined);
});
