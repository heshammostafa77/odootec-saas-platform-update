// SaaS prices from the OdooTec Billing service (docs/BILLING.md). The Store no longer hard-codes
// prices: the public pages read /api/prices and administrators change prices on the Pricing tab.
import { clusterServiceUrl } from './hmlab.mjs';

const error = (res, status, message, extra = {}) => res.status(status).json({ error: message, ...extra });
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const productCode = /^saas-[a-z0-9-]{1,40}$/;
const CACHE_MS = 60_000;

// Estimated prices from the billing plan. Used only when no billing service is configured (local
// development and tests); a configured but unreachable service never falls back to these.
export const estimatePrices = [
  ['construction', 'Odoo Construction SaaS Kit', '145.00', '39.00'],
  ['property', 'Odoo Property Management Kit', '110.00', '29.00'],
  ['fund', 'Odoo Fund Management Kit', '185.00', '49.00']
].map(([solution, name, sar, usd]) => ({ solution, code: 'saas-' + solution, name, sar, usd,
  termDiscounts: { 1: 0, 3: 5, 6: 10, 12: 15, 24: 20 } }));

export function billingClient(env = process.env) {
  const base = env.BILLING_API_URL, token = env.BILLING_STORE_TOKEN;
  if (!base || !token) return null;
  const origin = new URL(base);
  if (origin.protocol !== 'https:' && !clusterServiceUrl(origin) &&
      !(env.NODE_ENV !== 'production' && ['127.0.0.1', 'localhost'].includes(origin.hostname))) {
    throw new Error('The billing service needs HTTPS or an in-cluster Service URL.');
  }
  async function call(path, { method = 'GET', body } = {}) {
    const response = await fetch(new URL(path, origin), {
      method, redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + token, ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body)
    });
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) throw Object.assign(new Error('Billing request failed (' + response.status + ').'),
      { status: response.status, detail: data });
    return data;
  }
  return {
    prices: () => call('/api/catalogs/saas/prices'),
    versions: code => call('/api/catalogs/saas/products/' + encodeURIComponent(code) + '/versions'),
    addVersion: (code, body) => call('/api/catalogs/saas/products/' + encodeURIComponent(code) + '/versions', { method: 'POST', body }),
    cancelVersion: (id, body) => call('/api/catalogs/saas/versions/' + encodeURIComponent(id), { method: 'DELETE', body })
  };
}

const publicPrice = product => product.current && ({
  solution: product.code.replace(/^saas-/, ''), code: product.code, name: product.name,
  sar: product.current.sar, usd: product.current.usd, termDiscounts: product.current.termDiscounts
});

export function registerPricing(app, { billing, account, admin, log = console }) {
  let cache = null; // { at, prices }
  async function currentPrices() {
    if (!billing) return { prices: estimatePrices, source: 'estimate' };
    if (cache && Date.now() - cache.at < CACHE_MS) return { prices: cache.prices, source: 'billing' };
    try {
      const { products } = await billing.prices();
      cache = { at: Date.now(), prices: products.map(publicPrice).filter(Boolean) };
    } catch (failure) {
      log.warn('Billing prices unavailable', failure.status || failure.name);
      // Keep showing the last prices the billing service gave; never invent prices.
      if (!cache) throw failure;
    }
    return { prices: cache.prices, source: 'billing' };
  }

  app.get('/api/prices', async (_req, res) => {
    try {
      const { prices, source } = await currentPrices();
      res.json({ currencies: ['SAR', 'USD'], vatPercent: 15, source, kits: prices });
    } catch { error(res, 503, 'Prices are being updated. Try again in a minute.'); }
  });

  // Administrator Pricing tab. The Store checks the administrator (with a verified sign-in code) and
  // passes their email; the billing service validates the change and writes the audit log.
  const relay = action => async (req, res) => {
    if (!billing) return error(res, 503, 'The billing service is not connected.');
    try { await action(req, res); }
    catch (failure) {
      if (failure.status && failure.status < 500 && failure.detail?.error) {
        const { error: message, ...extra } = failure.detail;
        return error(res, failure.status, message, extra);
      }
      log.warn('Billing request failed', failure.status || failure.name);
      error(res, 502, 'The billing service did not respond. Try again.');
    }
  };
  app.get('/api/admin/pricing', account, admin, relay(async (_req, res) => res.json(await billing.prices())));
  app.get('/api/admin/pricing/:code/versions', account, admin, relay(async (req, res) => {
    if (!productCode.test(req.params.code)) return error(res, 404, 'Product not found.');
    res.json(await billing.versions(req.params.code));
  }));
  app.post('/api/admin/pricing/:code/versions', account, admin, relay(async (req, res) => {
    if (!productCode.test(req.params.code)) return error(res, 404, 'Product not found.');
    const { sar, usd, termDiscounts, effectiveFrom, note, confirmLargeChange } = req.body || {};
    const result = await billing.addVersion(req.params.code,
      { sar, usd, termDiscounts, effectiveFrom, note, confirmLargeChange, actor: req.account.email });
    cache = null;
    res.status(201).json(result);
  }));
  app.delete('/api/admin/pricing/versions/:id', account, admin, relay(async (req, res) => {
    if (!uuid.test(req.params.id)) return error(res, 404, 'Price not found.');
    await billing.cancelVersion(req.params.id, { actor: req.account.email });
    cache = null;
    res.sendStatus(204);
  }));
}
