import test from 'node:test';
import assert from 'node:assert/strict';
import {failureHeadroom,maxIfLargestFails,maxNow,parseCapacityPlan,placeOnWorkers} from '../src/capacity-plan.ts';

const gi = 1024 ** 3;
const node = (name, cpu, memory, usable = true) => ({name, role:'worker', ready:true, usable,
  cpu:{allocatable:cpu[0], booked:cpu[1], used:0}, memory:{allocatable:memory[0] * gi, booked:memory[1] * gi, used:0},
  hostAvailableMemory:null, storageFree:null});
const plan = parseCapacityPlan({complete:true, storage:null, demoNamespaces:['demos', 7],
  nodes:[node('w1', [20, 2], [47, 15]), node('w2', [16, 2], [39, 16]), node('cp', [4, 1], [15, 3], false)],
  alert:{cpu:{allocatable:40, largest:20, booked:5, source:'prometheus'}, memory:{allocatable:101 * gi, largest:47 * gi, booked:34 * gi, source:'pods'}},
  kinds:[{id:'projects', label:'Project', cpu:0.25, memory:1.5 * gi, storage:null, headroom:{cpu:1.5, memory:8 * gi}},
    {id:'staging', label:'Staging', cpu:0.1, memory:gi, storage:null, headroom:null, limit:{max:3, current:1}},
    {id:'bad', cpu:'x', memory:1}],
  areas:[{id:'saas', label:'SaaS', environments:2, cpu:{booked:1}, memory:{}}]});

test('the plan parser keeps valid kinds and fills missing numbers', () => {
  assert.deepEqual(plan.kinds.map(kind => kind.id), ['projects', 'staging']);
  assert.deepEqual(plan.demoNamespaces, ['demos']);
  assert.deepEqual(plan.areas[0].memory, {booked:0, used:0});
  assert.equal(parseCapacityPlan(null), null);
});

test('placement keeps the create-check headroom free on the chosen worker', () => {
  // w1 has 32 GiB unbooked: (32 - 8) / 1.5 + 1 = 17; w2 has 23 GiB: (23 - 8) / 1.5 + 1 = 11.
  const result = maxNow(plan, plan.kinds[0]);
  assert.equal(result.placed.projects, 28);
  assert.match(result.blocked.reason, /memory/);
  assert.ok(result.workers.every(worker => worker.name !== 'cp'));
});

test('a configured limit stops placement before resources do', () => {
  const result = maxNow(plan, plan.kinds[1]);
  assert.equal(result.placed.staging, 2);
  assert.match(result.blocked.reason, /limit of 3/);
});

test('the largest-node-failure view matches the overcommit rule', () => {
  assert.deepEqual(failureHeadroom(plan), {cpu:15, memory:20 * gi});
  assert.deepEqual(maxIfLargestFails(plan, plan.kinds[0]), {count:13, limiting:'Memory'});
  const mix = placeOnWorkers(plan, [{kind:plan.kinds[0], count:4}, {kind:plan.kinds[1], count:1}]);
  assert.equal(mix.blocked, null);
  assert.deepEqual(mix.placed, {projects:4, staging:1});
});

test('the largest-node-failure count also respects a configured limit', () => {
  assert.deepEqual(maxIfLargestFails(plan, plan.kinds[1]), {count:2, limiting:'The configured limit'});
});
