import test from 'node:test';
import assert from 'node:assert/strict';
import {extendMonth, projectLimits, subscriptions, validTerms} from '../chart/app/subscriptions.mjs';

function catalog(records = []) {
  const maps = {};
  const request = async (path, body, method = body ? 'POST' : 'GET') => {
    if (path.endsWith('/configmaps') && method === 'POST') { maps[body.metadata.name] = {metadata:{name:body.metadata.name,resourceVersion:'1'},data:{}}; return {status:201}; }
    if (path.includes('labelSelector=')) return {status:200, data:{items:records}};
    const name = path.split('/').at(-1);
    const target = maps[name] || records.find(record => record.metadata.name === name);
    if (!target) return {status:404};
    if (method === 'GET') return {status:200, data:JSON.parse(JSON.stringify(target))};
    if (body.metadata.resourceVersion !== target.metadata.resourceVersion) return {status:409};
    for (const [key, value] of Object.entries(body.data)) value === null ? delete target.data[key] : target.data[key] = value;
    target.metadata.resourceVersion = String(Number(target.metadata.resourceVersion) + 1);
    return {status:200, data:target};
  };
  return {request, maps};
}

test('codes carry 1–24 months and Staging/Development limits, defaulting to 1 month and 2/2', async () => {
  assert.deepEqual(validTerms({}), {months:1, staging:2, development:2});
  assert.deepEqual(validTerms({months:'24', staging:'0', development:'10'}), {months:24, staging:0, development:10});
  for (const bad of [{months:0}, {months:25}, {months:1.5}, {staging:6}, {development:11}, {development:-1}]) assert.equal(validTerms(bad), null);
  const {request} = catalog();
  const s = subscriptions({provisioning:{namespace:'test'}}, request, request);
  const issued = await s.issue({months:12, staging:1, development:3});
  assert.match(issued.code, /^SUB-[A-F0-9]{24}$/);
  assert.deepEqual(await s.terms(issued.code), {months:12, staging:1, development:3});
  assert.equal(await s.issue({months:30}), null);
  assert.ok(await s.claim(issued.code, 'sample', '42'));
  assert.deepEqual(await s.terms(issued.code), {months:12, staging:1, development:3}, 'terms survive the claim');
});

test('a retired project code is removed with its terms and cannot be claimed again', async () => {
  const {request, maps} = catalog();
  const s = subscriptions({provisioning:{namespace:'test'}}, request, request);
  const {code} = await s.issue({});
  await s.claim(code, 'sample', '42');
  await s.retire('sample');
  assert.deepEqual(maps['subscription-activation-codes'].data, {});
  assert.equal(await s.claim(code, 'other', '43'), false);
});

test('projects without stored limits use 2 Staging and 2 Development; limits can be changed', async () => {
  assert.deepEqual(projectLimits({}), {staging:2, development:2});
  assert.deepEqual(projectLimits({stagingLimit:'0', developmentLimit:'7'}), {staging:0, development:7});
  assert.deepEqual(projectLimits({stagingLimit:'9', developmentLimit:'x'}), {staging:2, development:2});
  const record = {metadata:{name:'project-sample', resourceVersion:'5'}, data:{name:'sample', provisioned:'true'}};
  const {request} = catalog([record]);
  const s = subscriptions({provisioning:{namespace:'test'}}, request, request);
  assert.equal((await s.setLimits('sample', '4', {staging:1, development:1})).status, 409);
  assert.equal((await s.setLimits('sample', '5', {staging:6, development:1})).status, 400);
  const saved = await s.setLimits('sample', '5', {staging:1, development:4});
  assert.deepEqual(saved, {status:200, body:{staging:1, development:4}});
  assert.deepEqual(projectLimits(record.data), {staging:1, development:4});
});

test('a code for N months sets the expiry N calendar months ahead', () => {
  const now = Date.parse('2026-01-31T10:00:00Z');
  assert.equal(extendMonth(undefined, now, 1), '2026-02-28T10:00:00.000Z');
  assert.equal(extendMonth(undefined, now, 24), '2028-01-31T10:00:00.000Z');
});

test('a self-service trial reserves a one-week code per name, never reopens a retired trial, and caps trials per account', async () => {
  const {request} = catalog();
  const s = subscriptions({provisioning:{namespace:'test'}}, request, request);
  const code = 'SUB-' + 'B'.repeat(24), other = 'SUB-' + 'C'.repeat(24), terms = {days:7, staging:1, development:1};
  assert.equal(await s.reserveTrial(code, 'mine', 77, 1, terms), true);
  assert.deepEqual(await s.terms(code), {months:1, staging:1, development:1, trialDays:7});
  assert.equal(await s.reserveTrial(code, 'mine', 77, 1, terms), true, 'a retry with the same name is accepted');
  assert.equal(await s.reserveTrial(other, 'second', 77, 1, terms), false, 'one trial per account');
  assert.equal(await s.reserveTrial(other, 'second', 78, 1, terms), true, 'another account has its own trial');
  assert.equal(await s.claim(code, 'mine', 'new'), true, 'the trial code claims like any code');
  await s.retire('mine');
  assert.equal(await s.reserveTrial(code, 'mine', 77, 1, terms), false, 'a deleted trial is not reopened');
  assert.equal(await s.reserveTrial('not-a-code', 'x', 79, 1, terms), false);
  const issued = await s.issue({months:2});
  assert.equal((await s.terms(issued.code)).trialDays, undefined, 'sold codes carry no trial period');
});

test('a trial project takes a sold code: the code is claimed, the trial code retired and never reopened, retries are safe', async () => {
  const {request, maps} = catalog();
  const s = subscriptions({provisioning:{namespace:'test'}}, request, request);
  const trial = 'SUB-' + 'D'.repeat(24), terms = {days:7, staging:1, development:1};
  assert.equal(await s.reserveTrial(trial, 'shop', 77, 1, terms), true);
  assert.equal(await s.claim(trial, 'shop', '42'), true);
  const sold = (await s.issue({months:12, staging:2, development:3})).code, other = (await s.issue({})).code;
  assert.equal(await s.upgradeTrial('shop', sold, trial, '42'), false, 'arguments in the wrong order are refused');
  assert.equal(await s.upgradeTrial('shop', trial, sold, '42'), true);
  assert.equal(await s.upgradeTrial('shop', trial, sold, '42'), true, 'a retry with the same code succeeds');
  assert.equal(await s.upgradeTrial('shop', trial, other, '42'), false, 'a second code cannot replace the first');
  assert.deepEqual(await s.terms(sold), {months:12, staging:2, development:3});
  const codes = maps['subscription-activation-codes'].data;
  assert.equal(Object.values(codes).filter(v => v === 'shop:42').length, 1);
  assert.equal(await s.reserveTrial(trial, 'shop', 77, 1, terms), false, 'the trial is never reopened');
  assert.equal(await s.claim(other, 'shop', '42'), false, 'the project already holds a code');
});
