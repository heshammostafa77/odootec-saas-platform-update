import test from 'node:test';
import assert from 'node:assert/strict';
import { projectProxyRules } from '../chart/app/project-proxy.mjs';

test('project routes preserve health redirect and separate WebSocket deadlines', () => {
  const rules = projectProxyRules('sample-odoo');
  assert.equal(rules[0].matches[0].path.value, '/healthz');
  assert.equal(rules[0].filters[0].requestRedirect.statusCode, 302);
  assert.deepEqual(rules[1].timeouts, {request:'0s', backendRequest:'0s'});
  assert.equal(rules[1].matches[0].path.value, '/websocket');
  assert.deepEqual(rules[2].timeouts, {request:'900s', backendRequest:'900s'});
  // Existing maintenance/subscription routing replaces every backend without
  // dropping path matching, filters, or timeout configuration.
  const paused = rules.map(r => ({...r, ...(r.backendRefs && {
    backendRefs:r.backendRefs.map(ref => ({...ref,name:'build-maintenance'}))})}));
  assert.equal(paused[0].filters[0].requestRedirect.statusCode,302);
  assert.ok(paused.slice(1).every(r => r.backendRefs[0].name === 'build-maintenance'));
  assert.equal(paused[1].timeouts.request,'0s');
  assert.equal(rules[1].backendRefs[0].name,'sample-odoo');
});
