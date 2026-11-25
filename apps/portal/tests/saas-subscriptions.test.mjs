import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import test from 'node:test';
import {saasSubscriptionRoutes} from '../chart/app/saas-subscriptions.mjs';

test('only the owner manages grants and viewers can read only while granted', async () => {
  const users = new Map();
  let reads = 0;
  const origin = 'https://portal.example.test';
  const projects = {
    identity: req => req.session,
    isOwner: req => req.session?.id === 1,
    isOwnerIdentity: profile => profile.id === 1,
    lookupGithubUser: async login => login === 'reviewer' ? {id:42, login} : null
  };
  const viewers = {
    hasViewer: async id => users.has(id),
    list: async () => [...users.values()],
    grant: async profile => users.set(profile.id, profile),
    revoke: async id => users.delete(id)
  };
  const id = '2f1db241-4a04-4689-93a1-d17b94ac2360';
  const {route,canView} = saasSubscriptionRoutes({
    viewers, projects, origin, storeUrl:'https://store.example.test', token:'report-test-token',
    fetcher: async (url, options) => {
      reads++;
      assert.equal(options.headers.Authorization,'Bearer report-test-token');
      if (url.searchParams.has('id')) {
        assert.equal(url.href,'https://store.example.test/api/internal/saas-subscriptions?id='+id);
        return Response.json({subscription:{id,company:'Example customer'}});
      }
      if (url.searchParams.has('q')) {
        assert.equal(url.href,'https://store.example.test/api/internal/saas-subscriptions?page=1&q=Odoo+Construction');
      } else {
        assert.equal(url.href,'https://store.example.test/api/internal/saas-subscriptions?page=1');
      }
      return Response.json({subscriptions:[{company:'Example customer'}],hasMore:false});
    }
  });
  const report = '/api/saas-subscriptions';
  const access = '/api/admin/saas-subscription-viewers';
  const owner = {id:1,login:'owner'}, reviewer = {id:42,login:'reviewer'};
  async function call(path, session, method='GET', body, site=origin) {
    const req=Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    Object.assign(req,{session,method,headers:{origin:site,'x-hmlab-project':'1','content-type':'application/json'}});
    let response;
    assert.equal(await route(req,new URL(path,origin),(code,data)=>{response={code,data};}),true);
    return response;
  }
  assert.equal((await call(report,null)).code,403);
  assert.equal((await call(report,reviewer)).code,403);
  assert.equal((await call(access,reviewer,'POST',{login:'reviewer'})).code,403);
  assert.equal((await call(access,owner,'POST',{login:'reviewer'},'https://other.example')).code,403);
  assert.equal(reads,0);
  assert.equal((await call(access,owner,'POST',{login:'reviewer'})).code,200);
  assert.equal(await canView({id:42,login:'renamed'}),true);
  assert.equal(await canView({id:43,login:'reviewer'}),false);
  assert.equal((await call(access,reviewer)).code,403);
  assert.equal((await call(report,reviewer,'POST')).code,405);
  assert.equal((await call(report,reviewer)).data.subscriptions[0].company,'Example customer');
  assert.equal((await call(report+'?q=Odoo+Construction',reviewer)).code,200);
  assert.equal((await call(report+'?q='+'a'.repeat(121),reviewer)).code,422);
  assert.equal((await call(report+'?id='+id,reviewer)).data.subscription.id,id);
  assert.equal((await call(report+'?id=invalid',reviewer)).code,422);
  assert.equal((await call(access,owner,'DELETE',{id:'42'})).code,200);
  assert.equal((await call(report+'?id='+id,reviewer)).code,403);
  assert.equal((await call(report,owner)).code,200);
  assert.equal(reads,4);
});

test('tenant tools bind the approved order to its own Odoo workload and exclude reporting viewers', async () => {
  const id = '2f1db241-4a04-4689-93a1-d17b94ac2360';
  const name = 'kit-' + id;
  const namespace = 'test-tenants';
  const order = {'saas.odootec.com/order':id};
  const labels = {...order, 'saas.odootec.com/role':'odoo'};
  const deployment = {
    metadata:{name, namespace, labels:order},
    spec:{selector:{matchLabels:order}, template:{metadata:{labels}}}
  };
  const requests = [];
  let mismatch = false;
  const routes = saasSubscriptionRoutes({
    projects:{isOwner:req=>req.owner}, viewers:{hasViewer:async()=>true},
    storeUrl:'https://store.example.test', token:'test', runtimeNamespace:namespace,
    fetcher:async url=>Response.json({subscription:{id:url.searchParams.get('id'),status:'ready'}}),
    kubernetes:async path=>{
      requests.push(path);
      if (path.includes('/deployments/')) {
        assert.equal(path,'/apis/apps/v1/namespaces/'+namespace+'/deployments/'+name);
        return {status:200,data:mismatch?{...deployment,metadata:{...deployment.metadata,name:'construction-saas-ket'}}:deployment};
      }
      if (path.includes('/pods?')) return {status:200,data:{items:[
        {metadata:{name:'template-pod',labels:{}},spec:{containers:[{name:'odoo'}]}},
        {metadata:{name:name+'-pod',labels},spec:{containers:[{name:'odoo'}]}}
      ]}};
      assert.match(path,new RegExp('^/api/v1/namespaces/'+namespace+'/pods/'+name+'-pod/log\\?'));
      assert.match(path,/tailLines=3000&limitBytes=2000000$/);
      return {status:200,data:'Odoo log S/session-id\n2026-11-25 20:36:51,089 16 INFO odoo odoo.http.server: 10.0.0.52 S/yGLAOmjF - [25/Nov/2026 20:36:51] "GET /web/login?db=odoo HTTP/1.1" 200 6599 5 0.004 0.008 rw\n'};
    }
  });
  async function logs(owner) {
    let response;
    const url = new URL('https://portal.example.test/api/saas-subscription-logs?project='+id+'&branch=PRD');
    await routes.route({owner,method:'GET'},url,(status,data)=>{response={status,data};});
    return response;
  }
  assert.equal((await logs(false)).status,403);
  assert.equal(requests.length,0);
  assert.equal(await routes.resolveRuntime('construction-saas-ket','PRD'),null);
  assert.equal(await routes.resolveRuntime(id,'STG'),null);
  assert.deepEqual(await logs(true),{status:200,data:{pod:name+'-pod',logs:'Odoo log S/[redacted]\n'}}); // kubelet page check left out
  mismatch = true;
  assert.equal((await logs(true)).status,404);
  assert.equal(requests.length,4);
});

test('managed workspace link is restricted to the administrator and the live tenant hostname', async () => {
  const id = '2f1db241-4a04-4689-93a1-d17b94ac2360';
  const host = 'tenant.example.test';
  const order = {id, status:'ready', instance_url:'https://'+host+'/web/login'};
  let project = {name:'talabat',host};
  let lookups = 0, pilotLookups = 0;
  const {route,resolveRuntime} = saasSubscriptionRoutes({
    projects:{isOwner:req=>req.owner,identity:()=>({id:42})},
    viewers:{hasViewer:async()=>true},
    storeUrl:'https://store.example.test', token:'test', runtimeNamespace:'test-tenants',
    fetcher:async url=>Response.json(url.searchParams.has('id') ? {subscription:order} : {subscriptions:[order]}),
    managedProjects:async ids=>{
      assert.deepEqual(ids,[id]);
      lookups++;
      return new Map([[id,project]]);
    },
    kubernetes:async path=>{
      assert.equal(path,'/apis/apps/v1/namespaces/test-tenants/deployments/kit-'+id);
      pilotLookups++;
      return {status:404};
    }
  });
  async function report(owner, search = '') {
    let response;
    const url = new URL('https://portal.example.test/api/saas-subscriptions'+search);
    await route({owner,method:'GET'},url,(status,data)=>{response={status,data};});
    assert.equal(response.status,200);
    return response.data;
  }
  assert.equal((await report(false)).subscriptions[0].managed_project,undefined);
  assert.equal(lookups,0);
  assert.equal((await report(true)).subscriptions[0].managed_project,'talabat');
  assert.equal((await report(true,'?id='+id)).subscription.managed_project,'talabat');
  assert.equal(await resolveRuntime(id,'PRD'),null);
  assert.equal(pilotLookups,0);
  project = {name:'talabat',host:'workspace.example.test'};
  assert.equal((await report(true)).subscriptions[0].managed_project,undefined);
  project.serving_host = host;
  const linked = (await report(true)).subscriptions[0];
  assert.equal(linked.managed_project,'talabat');
  assert.equal(linked.managed_workspace_only,true);
  assert.equal(linked.instance_url,order.instance_url);
  assert.equal((await report(false)).subscriptions[0].managed_project,undefined);
  await resolveRuntime(id,'PRD');
  assert.equal(pilotLookups,1);
});

test('a disposable subscription stops Odoo traffic and restores the same deployment only when ready', async () => {
  const {envoyResources} = await import('../chart/app/project-envoy.mjs');
  const {subscriptions,pausedAnnotation} = await import('../chart/app/subscriptions.mjs');
  const name = 'disposable-tenant';
  const namespace = 'test-tenants';
  const record = {metadata:{name:'project-'+name},data:{name,provisioned:'true',saasPhase:'ready'}};
  const deployment = {
    metadata:{generation:1,resourceVersion:'1',annotations:{}},
    spec:{replicas:2,template:{metadata:{annotations:{'hmlab.io/git-revision':'disposable-sha'}}}},
    status:{availableReplicas:2,updatedReplicas:2,observedGeneration:1}
  };
  const routes = envoyResources({}, {project:name,workloadNamespace:namespace,host:name+'.example.test'},true)
    .filter(resource=>resource.kind==='HTTPRoute');
  const backend = route => route.spec.rules.flatMap(rule=>rule.backendRefs || [])[0];
  const writes = [];
  const kube = async (path, body, method) => {
    if (path.endsWith(record.metadata.name)) return {status:200,data:record};
    if (path.includes('/configmaps?')) return {status:200,data:{items:[record]}};
    const object = path.includes('/deployments/') ? deployment : routes.find(route=>path.endsWith('/'+route.metadata.name));
    assert.ok(object,path);
    if (method === 'PATCH') {
      writes.push(path);
      Object.assign(object.spec,body.spec);
      if (object === deployment) {
        Object.assign(deployment.metadata.annotations,body.metadata.annotations);
        deployment.metadata.generation++;
      }
    }
    return {status:200,data:object};
  };
  const controller = subscriptions({provisioning:{namespace}},kube);
  record.data.saasSuspended = 'true';
  await controller.refresh();
  assert.ok(routes.every(route=>backend(route).name==='subscription-suspended' && backend(route).port===80));
  assert.equal(deployment.spec.replicas,2);
  await controller.refresh();
  assert.equal(deployment.spec.replicas,0);
  assert.equal(deployment.metadata.annotations[pausedAnnotation],'true');

  delete record.data.saasSuspended;
  record.data.expiresAt = '2000-01-01T00:00:00Z';
  await controller.refresh();
  assert.ok(routes.every(route=>backend(route).name==='subscription-expired'));
  assert.equal(deployment.spec.replicas,0);

  delete record.data.expiresAt;
  await controller.refresh();
  assert.equal(deployment.spec.replicas,2);
  await controller.refresh();
  assert.ok(routes.every(route=>backend(route).name==='subscription-expired'));
  deployment.status.observedGeneration = deployment.metadata.generation;
  await controller.refresh();
  assert.deepEqual(routes.map(backend),[{name:name+'-odoo',port:80},{name:name+'-odoo',port:8072}]);
  assert.equal(deployment.spec.template.metadata.annotations['hmlab.io/git-revision'],'disposable-sha');
  assert.ok(writes.every(path=>path.includes('/deployments/') || path.includes('/httproutes/')));
});
