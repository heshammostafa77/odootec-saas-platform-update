import assert from 'node:assert/strict';
import test from 'node:test';
import { InputError, changePercent, parseDiscounts, parseEffectiveFrom, saasQuote, toMinor } from '../server/prices.mjs';
import { tokenCatalogs } from '../server/app.mjs';

test('amounts are parsed to minor units without floating point surprises', () => {
  assert.equal(toMinor('145', 'x'), 14500);
  assert.equal(toMinor('145.5', 'x'), 14550);
  assert.equal(toMinor(' 0.53 ', 'x'), 53);
  assert.equal(toMinor(123.25, 'x'), 12325);
  for (const bad of ['-1', '1.234', '1,000', '', 'abc', null, undefined, '10000000.01', NaN])
    assert.throws(() => toMinor(bad, 'x'), InputError, String(bad));
});

test('term discounts are required for SaaS kits only', () => {
  const discounts = { 1: 0, 3: 5, 6: 10, 12: 15, 24: 20 };
  assert.deepEqual(parseDiscounts('saas', discounts), discounts);
  assert.deepEqual(parseDiscounts('saas', { '1': 0, '3': 5, '6': 10, '12': 15, '24': 20 }), discounts);
  assert.throws(() => parseDiscounts('saas', { ...discounts, 1: 5 }), /1-month term/);
  assert.throws(() => parseDiscounts('saas', { ...discounts, 36: 25 }), /Terms are/);
  assert.throws(() => parseDiscounts('saas', { ...discounts, 12: 15.5 }), /whole percentage/);
  assert.throws(() => parseDiscounts('saas', undefined), /every term/);
  assert.deepEqual(parseDiscounts('projects', undefined), {});
  assert.throws(() => parseDiscounts('projects', discounts), /SaaS kits only/);
});

test('start dates may not be back-dated or more than a year ahead', () => {
  const now = Date.parse('2026-12-01T10:00:00Z');
  assert.equal(parseEffectiveFrom(undefined, now).toISOString(), '2026-12-01T10:00:00.000Z');
  assert.equal(parseEffectiveFrom('2026-12-01T09:58:00Z', now).toISOString(), '2026-12-01T09:58:00.000Z');
  assert.throws(() => parseEffectiveFrom('2026-11-30T00:00:00Z', now), /now or later/);
  assert.throws(() => parseEffectiveFrom('2028-01-01T00:00:00Z', now), /within a year/);
  assert.throws(() => parseEffectiveFrom('tomorrow', now), /now or later/);
});

test('change size and SaaS quote arithmetic', () => {
  assert.equal(changePercent(10000, 12500), 25);
  assert.equal(changePercent(0, 0), 0);
  assert.equal(changePercent(0, 1), Infinity);
  const quote = saasQuote({ id: 'v1', sar: '145.00', usd: '39.00', termDiscounts: { 1: 0, 3: 5, 6: 10, 12: 15, 24: 20 } }, 10, 12);
  assert.equal(quote.discount, 15);
  assert.deepEqual(quote.sar, { list: '145.00', perUser: '123.25', monthly: '1232.50', total: '14790.00', vat: '2218.50', totalWithVat: '17008.50' });
  assert.equal(quote.usd.perUser, '33.15');
  assert.throws(() => saasQuote({ sar: '1', usd: '1', termDiscounts: {} }, 0, 12), /Seats/);
  assert.throws(() => saasQuote({ sar: '1', usd: '1', termDiscounts: {} }, 1, 2), /Terms/);
});

test('portal tokens must be long and each maps to one catalog', () => {
  const store = 's'.repeat(32), portal = 'p'.repeat(40);
  assert.deepEqual(tokenCatalogs({ BILLING_STORE_TOKEN: store, BILLING_PORTAL_TOKEN: portal }).map(t => t.catalog), ['saas', 'projects']);
  assert.deepEqual(tokenCatalogs({}), []);
  assert.throws(() => tokenCatalogs({ BILLING_STORE_TOKEN: 'short' }), /at least 32/);
});
