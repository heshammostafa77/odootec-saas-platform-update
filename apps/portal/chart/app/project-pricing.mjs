// Settings → Pricing (owner only): OdooTec Projects resource prices, kept by the OdooTec Billing
// service (docs/BILLING.md). The portal checks the owner and passes their GitHub login as the actor;
// Billing validates the change and writes the audit log. The portal token reads only the
// "projects" catalog.
import { smallJson } from './import-sftp.mjs';

const productCode = /^projects-[a-z0-9-]{1,40}$/;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const clusterService = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.svc(?:\.cluster\.local)?$/;

export function billingUrl(value) {
  if (!value) return null;
  const url = new URL(value);
  if (url.username || url.password || !(url.protocol === 'https:' || url.protocol === 'http:' && clusterService.test(url.hostname)))
    throw new Error('BILLING_API_URL needs HTTPS or an in-cluster Service URL.');
  return url;
}

export function projectPricingRoutes({ projects, origin, url, token, fetcher = fetch }) {
  const base = billingUrl(url);
  const enabled = Boolean(base && token);
  async function call(path, { method = 'GET', body } = {}) {
    const response = await fetcher(new URL(path, base), {
      method, redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body)
    });
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    return { status: response.status, data };
  }
  const actor = req => {
    const login = projects.identity(req)?.login;
    return /^[A-Za-z0-9-]{1,39}$/.test(login || '') ? 'github:' + login.toLowerCase() : null;
  };
  // Billing's own answer for a refused change (4xx with an error message); anything else is a 502.
  const relay = (send, { status, data }, ok) => {
    if (status >= 200 && status < 300) return send(ok ?? status, data ?? {});
    if (status >= 400 && status < 500 && typeof data?.error === 'string') return send(status, data);
    console.error('Pricing: billing answered', status);
    send(502, { error: 'The billing service did not respond. Try again.' });
  };

  async function route(req, url, send) {
    const path = url.pathname;
    if (path !== '/api/admin/pricing' && !path.startsWith('/api/admin/pricing/')) return false;
    try {
      if (!projects.isOwner(req)) return send(403, { error: 'Only the platform owner can manage prices.' }), true;
      if (!enabled) return send(503, { error: 'The billing service is not connected.' }), true;
      const parts = path.slice('/api/admin/pricing'.length).split('/').filter(Boolean);
      if (req.method !== 'GET' && (req.headers.origin !== origin || req.headers['x-hmlab-project'] !== '1'))
        return send(403, { error: 'Invalid pricing request.' }), true;
      if (!parts.length && req.method === 'GET') return relay(send, await call('/api/catalogs/projects/prices')), true;
      if (parts.length === 2 && parts[1] === 'versions' && productCode.test(parts[0])) {
        const versions = '/api/catalogs/projects/products/' + parts[0] + '/versions';
        if (req.method === 'GET') return relay(send, await call(versions)), true;
        if (req.method === 'POST') {
          const input = await smallJson(req);
          const { sar, usd, effectiveFrom, note, confirmLargeChange } = input;
          const who = actor(req);
          if (!who) return send(403, { error: 'Sign in again to change prices.' }), true;
          const result = await call(versions, { method: 'POST', body: { sar, usd, effectiveFrom, note, confirmLargeChange, actor: who } });
          if (result.status === 201) console.log('Pricing:', parts[0], 'new price by', who);
          return relay(send, result), true;
        }
      }
      if (parts.length === 2 && parts[0] === 'versions' && uuid.test(parts[1]) && req.method === 'DELETE') {
        const who = actor(req);
        if (!who) return send(403, { error: 'Sign in again to change prices.' }), true;
        const result = await call('/api/catalogs/projects/versions/' + parts[1], { method: 'DELETE', body: { actor: who } });
        if (result.status === 204) console.log('Pricing: cancelled', parts[1], 'by', who);
        return relay(send, result, 200), true;
      }
      send(parts.length ? 404 : 405, { error: parts.length ? 'Price not found.' : 'Method not allowed.' });
    } catch (error) {
      const invalid = [400, 413, 415].includes(error.status);
      if (!invalid) console.error('Pricing:', error.name);
      send(invalid ? error.status : 502, { error: invalid ? 'Send a valid price.' : 'The billing service did not respond. Try again.' });
    }
    return true;
  }
  return { route, enabled };
}
