// Settings → Pricing (owner only): Projects prices in OdooTec Billing (docs/BILLING.md).
import { smallJson } from './import-sftp.mjs';
const code = /^projects-[a-z0-9-]{1,40}$/, uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const down = { error: 'The billing service did not respond. Try again.' };
export function billingUrl(value) {
  if (!value) return null;
  const url = new URL(value);
  if (url.username || url.password || !(url.protocol === 'https:' || url.protocol === 'http:' && /^[a-z0-9-]{1,63}\.[a-z0-9-]{1,63}\.svc(\.cluster\.local)?$/.test(url.hostname)))
    throw Error('BILLING_API_URL needs HTTPS or an in-cluster Service URL.');
  return url;
}
export function projectPricingRoutes({ projects, origin, url, token, fetcher = fetch }) {
  const base = billingUrl(url), enabled = Boolean(base && token);
  async function call(path, method = 'GET', body) {
    const r = await fetcher(new URL('/api/catalogs/projects/' + path, base), { method, redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
    return [r.status, r.status === 204 ? {} : await r.json().catch(() => null)];
  }
  async function route(req, url, send) {
    const path = url.pathname, m = req.method;
    if (path !== '/api/admin/pricing' && !path.startsWith('/api/admin/pricing/')) return false;
    const reply = ([status, data], ok) => status < 300 ? send(ok || status, data || {}) :
      status < 500 && typeof data?.error === 'string' ? send(status, data) : (console.error('Pricing: billing', status), send(502, down));
    try {
      if (!projects.isOwner(req)) return send(403, { error: 'Only the platform owner can manage prices.' }), true;
      if (!enabled) return send(503, { error: 'The billing service is not connected.' }), true;
      if (m !== 'GET' && (req.headers.origin !== origin || req.headers['x-hmlab-project'] !== '1')) return send(403, { error: 'Invalid pricing request.' }), true;
      const [a, b, extra] = path.slice(19).split('/').filter(Boolean);
      const login = projects.identity(req)?.login, actor = /^[A-Za-z0-9-]{1,39}$/.test(login || '') && 'github:' + login.toLowerCase();
      if (!a && m === 'GET') reply(await call('prices'));
      else if (!extra && b === 'versions' && code.test(a) && m === 'GET') reply(await call('products/' + a + '/versions'));
      else if (!extra && b === 'versions' && code.test(a) && m === 'POST' && actor) {
        const { sar, usd, effectiveFrom, note, confirmLargeChange } = await smallJson(req);
        reply(await call('products/' + a + '/versions', 'POST', { sar, usd, effectiveFrom, note, confirmLargeChange, actor }));
      } else if (!extra && a === 'versions' && uuid.test(b) && m === 'DELETE' && actor) reply(await call('versions/' + b, 'DELETE', { actor }), 200);
      else send(a ? 404 : 405, { error: a ? 'Price not found.' : 'Method not allowed.' });
    } catch (error) {
      const bad = [400, 413, 415].includes(error.status);
      if (!bad) console.error('Pricing:', error.name);
      send(bad ? error.status : 502, bad ? { error: 'Send a valid price.' } : down);
    }
    return true;
  }
  return { route, enabled };
}
