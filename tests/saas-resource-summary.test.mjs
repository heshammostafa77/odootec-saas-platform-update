import assert from 'node:assert/strict';
import test from 'node:test';
import {saasResourceSnapshot} from '../chart/app/project-monitor.mjs';
import {managedSaasRoutes} from '../chart/app/managed-saas.mjs';

test('resource snapshot counts only running SaaS pods, and preserves unavailable metrics', async ()=>{
  const pod = (name,labels,role,ready=true,limit='1Gi')=>({
    metadata:{name,labels}, spec:{containers:[{name:role,resources:{limits:limit?{memory:limit}:{}}}]},
    status:{phase:'Running',containerStatuses:[{name:role,ready}]}
  });
  const pods = [
    pod('odoo-1',{'hmlab.io/project':'saas-one'},'odoo'),
    pod('db-1',{'cnpg.io/cluster':'saas-one-db'},'postgres',true,''),
    pod('build-1',{'hmlab.io/project':'saas-one'},'build'),
    pod('odoo-2',{'hmlab.io/project':'saas-two'},'odoo',false)
  ];
  let nextPage = false;
  let storageClassName = 'isolated-volume';
  const kubernetes = async path=>{
    const url = new URL(path,'http://fixture');
    if (url.pathname.endsWith('/pods')) {
      if (!url.searchParams.has('continue')) return {status:200,data:{items:pods.slice(0,2),metadata:{continue:'page2'}}};
      nextPage = url.searchParams.get('continue')==='page2';
      return {status:200,data:{items:pods.slice(2)}};
    }
    return {status:200,data:{items:[{
      metadata:{name:'claim-1',labels:{'cnpg.io/cluster':'saas-one-db'}},
      spec:{storageClassName},
      status:{phase:'Bound',capacity:{storage:'10Gi'}}
    }]}};
  };
  const sample = (label,name,value)=>({metric:{[label]:name},value:[0,String(value)]});
  const fetcher = async url=>{
    const query=url.searchParams.get('query');
    assert.ok(query.includes('namespace="projects"'));
    if (query.includes('network_transmit')) throw Error('Scrape unavailable');
    const samples = query.includes('database_size') ? [sample('cnpg_cluster','saas-one-db',45)] :
      query.includes('volume_stats') ? [sample('persistentvolumeclaim','claim-1',75)] :
      [sample('pod','odoo-1',3),sample('pod','db-1',2),sample('pod','build-1',600)];
    return Response.json({status:'success',data:{result:samples}});
  };
  const options = {projects:[{id:'one',name:'saas-one'},{id:'two',name:'saas-two'}],
    namespace:'projects',kubernetes,prometheusUrl:'http://prometheus',fetcher};
  const result = await saasResourceSnapshot(options);
  assert.equal(nextPage,true);
  assert.equal(result.partial,true);
  assert.deepEqual(result.instances,[{
    id:'one',cpuCores:5,memoryBytes:5,memoryLimitBytes:null,databaseBytes:45,diskUsedBytes:75,diskCapacityBytes:10*2**30,
    receiveBytesPerSecond:5,transmitBytesPerSecond:null
  }]);
  storageClassName = 'hmlab-project-local';
  const local = (await saasResourceSnapshot(options)).instances[0];
  assert.equal(local.diskUsedBytes,null);
  assert.equal(local.diskCapacityBytes,10*2**30);
});

test('managed resources requires the integration token and is read-only', async ()=>{
  let calls=0;
  const handler=managedSaasRoutes({token:'fixture',resources:async()=>{calls++;return {instances:[]};}});
  const call = async (method,authorization)=>{
    let status;
    await handler({method,headers:{authorization}},new URL('http://fixture/api/internal/managed-saas/resources'),code=>{status=code;});
    return status;
  };
  assert.equal(await call('GET','Bearer wrong'),403);
  assert.equal(await call('POST','Bearer fixture'),405);
  assert.equal(await call('GET','Bearer fixture'),200);
  assert.equal(calls,1);
});
