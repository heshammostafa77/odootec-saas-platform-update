import test from 'node:test';
import assert from 'node:assert/strict';
import {billOfMaterials,defaultInputs,estimate,mergeInputs,odooShCost,odooSize,validInputs} from '../src/oci-cost.ts';

const clone = value => JSON.parse(JSON.stringify(value));

test('worker sizing follows the HMLAB rule', () => {
  assert.deepEqual(odooSize(defaultInputs.sizing, 2), {cpu:1.5, memoryGb:1.25});
  assert.deepEqual(odooSize(defaultInputs.sizing, 0), odooSize(defaultInputs.sizing, 1));
});

test('totals add up and each client type has a per-client cost', () => {
  const r = estimate(defaultInputs);
  const sum = r.units.reduce((s, u) => s + u.total, 0);
  assert.ok(Math.abs(sum - r.total) < 1e-6, sum + ' vs ' + r.total);
  assert.ok(r.units.every(u => u.perUnit > 0 && Math.abs(u.total - u.perUnit * u.count) < 1e-9));
  assert.ok(r.nodes >= 2);
});

test('dedicated hosting reserves the full size and costs more than shared', () => {
  const shared = estimate({...defaultInputs, cluster:{...defaultInputs.cluster, wholeNodes:false}});
  const inputs = clone(defaultInputs); inputs.cluster.wholeNodes = false; inputs.units.saas.hosting = 'dedicated';
  const dedicated = estimate(inputs);
  const unit = (r, k) => r.units.find(u => u.kind === k);
  assert.ok(unit(dedicated, 'saas').compute > unit(shared, 'saas').compute * 1.9);
});

test('fewer running hours lower the compute cost', () => {
  const inputs = clone(defaultInputs); inputs.cluster.wholeNodes = false; inputs.units.demos.hours = 365;
  const half = estimate(inputs).units.find(u => u.kind === 'demos');
  inputs.units.demos.hours = 730;
  const full = estimate(inputs).units.find(u => u.kind === 'demos');
  assert.ok(Math.abs(half.compute * 2 - full.compute) < 1e-9);
});

test('invalid input is rejected and saved values merge over defaults', () => {
  const bad = clone(defaultInputs); bad.units.projects.workers = 0;
  assert.equal(validInputs(bad), false);
  const merged = mergeInputs({prices:{sarPerUsd:3.75, ocpuHour:'x'}, units:{demos:{count:9, hosting:'other'}}});
  assert.equal(merged.prices.sarPerUsd, 3.75);
  assert.equal(merged.prices.ocpuHour, defaultInputs.prices.ocpuHour);
  assert.equal(merged.units.demos.count, 9);
  assert.equal(merged.units.demos.hosting, 'shared');
  assert.equal(validInputs(mergeInputs(null)), true);
});

test('automatic node size picks a cheaper fit for a small mix', () => {
  const small = clone(defaultInputs); small.units.saas.count = 0; small.units.demos.count = 0;
  const auto = estimate(small);
  small.cluster.autoNodeSize = false;
  const fixedShape = estimate(small);
  assert.ok(auto.total <= fixedShape.total + 1e-9);
  assert.ok(auto.nodeOcpus * 2 * 0.85 >= 3.5);
  assert.equal(auto.units.find(u => u.kind === 'saas').platformShare, 0);
  assert.ok(Math.abs(auto.units.reduce((s, u) => s + u.total, 0) - auto.total) < 1e-6);
});

test('users per client follow the worker count', async () => {
  const {usersFor} = await import('../src/oci-cost.ts');
  assert.deepEqual(usersFor(defaultInputs.sizing, 2), {concurrentLow:12, concurrentHigh:16, named:50});
  assert.deepEqual(usersFor(defaultInputs.sizing, 0), usersFor(defaultInputs.sizing, 1));
  assert.equal(usersFor(defaultInputs.sizing, 16).named, 400);
});

test('cost-saving defaults: OKE Basic, Network LB, one volume per client, archived backups', () => {
  const p = defaultInputs.prices;
  assert.equal(p.okeClusterHour, 0);
  assert.equal(p.loadBalancerHour + p.loadBalancerMbpsHour, 0);
  assert.ok(['projects', 'saas', 'demos'].every(k => defaultInputs.units[k].volumes === 1));
  const standard = clone(defaultInputs); standard.prices.archivedPercent = 0;
  assert.ok(estimate(defaultInputs).storageTotal < estimate(standard).storageTotal);
  const bad = clone(defaultInputs); bad.prices.archivedPercent = 101;
  assert.equal(validInputs(bad), false);
});

test('Odoo.sh comparison prices workers, storage and staging, and follows the billing period', () => {
  const inputs = clone(defaultInputs); inputs.units.projects.workers = 2; inputs.units.projects.blockGb = 30; inputs.units.projects.extraEnvironments = 1;
  assert.ok(Math.abs(odooShCost(inputs, 'projects') - (2 * 57.6 + 30 * 0.2 + 14.4)) < 1e-9);
  inputs.odoosh.billing = 'monthly';
  assert.ok(Math.abs(odooShCost(inputs, 'projects') - (2 * 72 + 30 * 0.25 + 18)) < 1e-9);
  inputs.units.projects.hosting = 'dedicated';
  assert.ok(Math.abs(odooShCost(inputs, 'projects') - (2 * 72 + 30 * 0.25 + 18 + 600)) < 1e-9);
  const merged = mergeInputs({odoosh:{billing:'weekly', workerAnnual:60}});
  assert.equal(merged.odoosh.billing, 'annual');
  assert.equal(merged.odoosh.workerAnnual, 60);
  assert.equal(validInputs(mergeInputs(null)), true);
});

test('the bill of materials adds up to the estimate for whole nodes, exact capacity and non-default prices', () => {
  const variants = [defaultInputs, (() => { const v = clone(defaultInputs); v.cluster.wholeNodes = false; return v; })(),
   (() => { const v = clone(defaultInputs); v.prices.okeClusterHour = 0.1; v.prices.loadBalancerHour = 0.0113; v.prices.loadBalancerMbpsHour = 0.0001; v.prices.archivedPercent = 0; v.units.saas.count = 0; return v; })()];
  for (const inputs of variants) {
    const e = estimate(inputs), rows = billOfMaterials(inputs, e);
    assert.ok(Math.abs(rows.reduce((t, r) => t + r.monthly, 0) - e.total) < 1e-6, rows.reduce((t, r) => t + r.monthly, 0) + ' vs ' + e.total);
    assert.ok(rows.every(r => r.quantity > 0 && Math.abs(r.quantity * r.unitPrice - r.monthly) < 1e-9 || r.quantity === 1));
  }
  const names = billOfMaterials(defaultInputs, estimate(defaultInputs)).map(r => r.name);
  assert.ok(names.includes('OKE cluster (Basic)') && names.includes('Network Load Balancer'));
});
