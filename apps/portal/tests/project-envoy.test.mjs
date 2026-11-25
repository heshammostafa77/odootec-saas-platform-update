import test from 'node:test';
import assert from 'node:assert/strict';
import {envoyResources,setEnvironmentBackend,setEnvoyWorkerRoute,directHealthPath} from '../chart/app/project-envoy.mjs';
const settings={gatewayName:'gateway',gatewayNamespace:'edge',httpsListener:'https',proxy:{maxUploadMiB:128}};
const pilot={project:'test',workloadNamespace:'projects',host:'test.example.com'};
function fixture(){let resources=envoyResources(settings,pilot,true);let objects=new Map(resources.map(r=>[r.metadata.name+':'+r.kind,structuredClone(r)]));let patches=[];
 for(const r of objects.values())Object.assign(r.metadata,{uid:r.metadata.name,resourceVersion:'1'});
 const k=async(path,body,method)=>{let kind=path.includes('httproutes')?'HTTPRoute':'other',name=path.split('/').at(-1),o=objects.get(name+':'+kind);if(!o)return {status:404};if(method==='PATCH'){patches.push(name);if(body.spec)o.spec={...o.spec,...body.spec};if(body.metadata?.annotations)o.metadata.annotations={...o.metadata.annotations,...body.metadata.annotations};return {status:200,data:structuredClone(o)};}return {status:200,data:structuredClone(o)};};return {k,objects,patches};}
test('direct policies buffer only HTTP, own both routes, and keep cookie/header protections',()=>{const r=envoyResources(settings,pilot,true);assert.equal(r.length,5);assert.equal(r[2].spec.requestBuffer.limit,'128Mi');assert.equal(r[3].spec.requestBuffer,undefined);assert.equal(r[1].spec.rules[0].backendRefs[0].port,8072);assert.ok(r.every(x=>x.metadata.labels['hmlab.io/project']==='test'));assert.match(r[4].spec.lua[0].inline,/SameSite=Lax/);assert.match(r[4].spec.lua[0].inline,/route=='\/xmlrpc\/db' or route=='\/xmlrpc\/2\/db'/);assert.equal(directHealthPath({metadata:{labels:{'hmlab.io/proxy-mode':'envoy-only'}}}),'/web/login?db=odoo');assert.equal(directHealthPath({}),'/healthz');});
test('maintenance and expiry change both routes then restore the worker port idempotently',async()=>{const f=fixture();for(const target of ['build-maintenance','subscription-expired','test-odoo']){assert.equal(await setEnvironmentBackend(f.k,'projects','test',target),false);assert.equal(await setEnvironmentBackend(f.k,'projects','test',target),true);for(const name of ['test-odoo','test-odoo-ws']){let b=f.objects.get(name+':HTTPRoute').spec.rules.at(-1).backendRefs[0];assert.equal(b.name,target);assert.equal(b.port,target==='test-odoo'&&name.endsWith('-ws')?8072:80);}}assert.equal(f.patches[0],'test-odoo-ws');});
test('missing or foreign WebSocket route fails before any route changes',async()=>{for(const foreign of [false,true]){const f=fixture();if(foreign)f.objects.get('test-odoo-ws:HTTPRoute').metadata.labels['hmlab.io/project']='other';else f.objects.delete('test-odoo-ws:HTTPRoute');await assert.rejects(()=>setEnvironmentBackend(f.k,'projects','test','build-maintenance'));assert.deepEqual(f.patches,[]);}});
test('worker settings change WebSocket port and can roll back, but block during maintenance',async()=>{const f=fixture();const undo=await setEnvoyWorkerRoute(f.k,'projects','test',0);assert.equal(f.objects.get('test-odoo-ws:HTTPRoute').spec.rules[0].backendRefs[0].port,80);await undo();assert.equal(f.objects.get('test-odoo-ws:HTTPRoute').spec.rules[0].backendRefs[0].port,8072);await setEnvironmentBackend(f.k,'projects','test','build-maintenance');await assert.rejects(()=>setEnvoyWorkerRoute(f.k,'projects','test',2));});

test('real direct provisioner creates one Odoo container, both Service ports and owned policies',async()=>{
 const {provisionProject}=await import('../chart/app/project-workload.mjs');
 for(const mode of ['envoy-only','nginx']){
  const writes=[];const k=async(path,body)=>{writes.push({path,body});return{status:201};};
  await provisionProject(k,{origin:'https://portal.example.com',owner:'owner',provisioning:{...settings,namespace:'projects',odooImage:'odoo:20',postgresImage:'postgres:17',storageClass:'local',storageSize:'10Gi'}},{...pilot,stateName:'project-test',record:{data:{odooRelease:'20-community',proxyMode:mode}}},'test-only-key');
  const d=writes.find(w=>w.body.kind==='Deployment').body;
  assert.equal(d.spec.template.spec.containers.length,mode==='envoy-only'?1:2);
  const svc=writes.find(w=>w.body.kind==='Service').body;
  assert.deepEqual(svc.spec.ports.map(p=>p.port),mode==='envoy-only'?[80,8072]:[80]);
  const policies=writes.filter(w=>w.body.kind==='BackendTrafficPolicy');assert.equal(policies.length,mode==='envoy-only'?2:0);
  if(mode==='envoy-only'){assert.deepEqual(d.spec.template.spec.containers[0].readinessProbe,{tcpSocket:{port:8069},periodSeconds:5});assert.equal(d.spec.template.spec.containers[0].startupProbe.httpGet.path,'/web/login?db=odoo');assert.ok(!d.spec.template.spec.volumes.some(v=>v.name==='gateway'));}
 }
});
