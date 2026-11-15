import test from 'node:test';
import assert from 'node:assert/strict';
import {pilotPolicies,pilotName} from '../../../scripts/envoy-only-pilot.mjs';
test('disposable routes isolate WebSockets from request buffering and shared selectors',()=>{
 const objects=pilotPolicies();const routes=objects.filter(o=>o.kind==='HTTPRoute');
 assert.equal(routes.length,2);assert.ok(routes.every(r=>!r.metadata.labels['hmlab.io/project']));
 const ws=routes.find(r=>r.metadata.name.endsWith('-ws'));assert.equal(ws.spec.rules[0].backendRefs[0].port,8072);assert.equal(ws.spec.rules[0].timeouts.request,'0s');
 const buffered=objects.filter(o=>o.spec.requestBuffer);assert.equal(buffered.length,1);assert.equal(buffered[0].spec.requestBuffer.limit,'128Mi');assert.ok(buffered[0].spec.targetRefs.every(t=>t.name!==ws.metadata.name));
 assert.ok(objects.every(o=>!o.spec.targetSelectors&&o.metadata.labels['hmlab.io/envoy-only-pilot']===pilotName));
 const threaded=pilotPolicies({workerMode:false}).find(o=>o.kind==='HTTPRoute'&&o.metadata.name.endsWith('-ws'));assert.equal(threaded.spec.rules[0].backendRefs[0].port,80);
});
test('renderer refuses changing any existing project or namespace',()=>{
 for(const change of [{name:'shada-custom-addons'},{namespace:'default'},{host:'portal.cloud.odootec.com'}])assert.throws(()=>pilotPolicies(change));
});
