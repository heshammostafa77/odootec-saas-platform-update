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
