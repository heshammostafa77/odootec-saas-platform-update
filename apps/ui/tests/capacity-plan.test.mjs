import test from 'node:test';
import assert from 'node:assert/strict';
import {failureHeadroom,maxIfLargestFails,maxNow,parseCapacityPlan,placeOnWorkers,sizeChoices,sizedKind,workerFailureRoom} from '../src/capacity-plan.ts';

const gi = 1024 ** 3;
const node = (name, cpu, memory, usable = true) => ({name, role:'worker', ready:true, usable,
  cpu:{allocatable:cpu[0], booked:cpu[1], used:0}, memory:{allocatable:memory[0] * gi, booked:memory[1] * gi, used:0},
  hostAvailableMemory:null, storageFree:null});
const plan = parseCapacityPlan({complete:true, storage:null, demoNamespaces:['demos', 7],
  nodes:[node('w1', [20, 2], [47, 15]), node('w2', [16, 2], [39, 16]), node('cp', [4, 1], [15, 3], false)],
  alert:{cpu:{allocatable:40, largest:20, booked:5, source:'prometheus'}, memory:{allocatable:101 * gi, largest:47 * gi, booked:34 * gi, source:'pods'}},
  kinds:[{id:'projects', label:'Project', cpu:0.25, memory:1.5 * gi, storage:4 * gi, headroom:{cpu:1.5, memory:8 * gi},
      parts:{odoo:{cpu:0.1, memory:gi / 2}, database:{cpu:0.1, memory:gi}, gateway:{cpu:0.05, memory:0}}, disk:{database:2 * gi, backup:2 * gi}},
    {id:'staging', label:'Staging', cpu:0.1, memory:gi, storage:null, headroom:null, limit:{max:3, current:1}},
    {id:'bad', cpu:'x', memory:1}],
  clients:[{id:'alfares', label:'Alfares', kind:'projects', cpu:1.2, memory:3 * gi, storage:30 * gi}, {id:'x'}],
  sizes:[{id:'small', label:'Small', cpu:0.25, memory:gi / 2}, {id:'large', label:'Large', cpu:1, memory:2 * gi}],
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

test('a platform limit stops placement before resources do', () => {
  const result = maxNow(plan, plan.kinds[1]);
  assert.equal(result.placed.staging, 2);
  assert.match(result.blocked.reason, /platform limit of 3/);
});

test('the overcommit view counts every node; the worker view only workers taking new environments', () => {
  assert.deepEqual(failureHeadroom(plan), {cpu:15, memory:20 * gi});
  // w1 + w2 unbooked (18 + 14 CPU, 32 + 23 GiB) less the largest usable worker (20 CPU, 47 GiB).
  assert.deepEqual(workerFailureRoom(plan), {cpu:12, memory:8 * gi, workers:2});
  assert.deepEqual(maxIfLargestFails(plan, plan.kinds[0]), {count:5, limiting:'Memory'});
  const mix = placeOnWorkers(plan, [{kind:plan.kinds[0], count:4}, {kind:plan.kinds[1], count:1}]);
  assert.equal(mix.blocked, null);
  assert.deepEqual(mix.placed, {projects:4, staging:1});
});

test('the worker-failure count never exceeds fit now and respects a platform limit', () => {
  assert.deepEqual(maxIfLargestFails(plan, plan.kinds[1]), {count:2, limiting:'The platform limit'});
  const huge = {...plan.kinds[0], memory:20 * gi, headroom:null};
  assert.equal(maxNow(plan, huge).placed.projects, 2);
  assert.ok(maxIfLargestFails(plan, huge).count <= 2);
});

test('sizes: presets swap the Odoo requests, workers use the planned sizing, clients copy their bookings', () => {
  const projects = plan.kinds[0];
  assert.deepEqual(sizeChoices(plan, projects).map(c => c.id), ['default', 'small', 'large', 'workers', 'client:alfares']);
  assert.deepEqual(sizeChoices(plan, plan.kinds[1]).map(c => c.id), ['default']);
  const large = sizedKind(plan, projects, {size:'large', workers:0, diskGiB:0, importGiB:0});
  assert.ok(Math.abs(large.cpu - 1.15) < 1e-9);
  assert.equal(large.memory, 3 * gi);
  assert.ok(Math.abs(large.headroom.cpu - 1.65) < 1e-9);
  const four = sizedKind(plan, projects, {size:'workers', workers:4, diskGiB:0, importGiB:0});
  assert.ok(Math.abs(four.cpu - 2.65) < 1e-9);
  assert.equal(four.memory, 2 * gi + gi); // 512 MiB + 4 x 384 MiB for Odoo, plus the 1 GiB database
  const like = sizedKind(plan, projects, {size:'client:alfares', workers:0, diskGiB:0, importGiB:0}, 'row-0');
  assert.deepEqual([like.id, like.label, like.memory, like.storage], ['row-0', 'Project like Alfares', 3 * gi, 30 * gi]);
});

test('disk and import sizes grow the disks like a database import', () => {
  const projects = plan.kinds[0];
  assert.equal(sizedKind(plan, projects, {size:'default', workers:0, diskGiB:10, importGiB:0}).storage, 12 * gi);
  // 8 GiB import: database disk 2 x 8 + 2 = 18 GiB, rollback 3.5 x 8 = 28 GiB.
  assert.equal(sizedKind(plan, projects, {size:'default', workers:0, diskGiB:0, importGiB:8}).storage, 46 * gi);
  assert.equal(sizedKind(plan, projects, {size:'client:alfares', workers:0, diskGiB:0, importGiB:8}).storage, 46 * gi);
});
