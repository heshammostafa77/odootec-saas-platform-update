// OdooTec Billing internal API (docs/BILLING.md). Cluster-internal only: its Service is never attached
// to a Gateway route. Each portal has its own bearer token, and a token can use only its own catalog:
// BILLING_STORE_TOKEN → saas (Store Admin), BILLING_PORTAL_TOKEN → projects (Projects portal).
// The calling portal authenticates the administrator (with two-factor sign-in) and passes their
// email as `actor`; this service records it in the audit log.
import express from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { transaction } from './db.mjs';
import { InputError, addVersion, cancelVersion, catalogs, history, listPrices, saasQuote } from './prices.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const productCode = /^[a-z0-9][a-z0-9-]{1,47}$/;
const digest = value => createHash('sha256').update(value).digest();

export function tokenCatalogs(env = process.env) {
  const tokens = [];
  for (const [name, catalog] of [['BILLING_STORE_TOKEN', 'saas'], ['BILLING_PORTAL_TOKEN', 'projects']]) {
    const value = env[name];
    if (!value) continue;
    if (value.length < 32) throw new Error(name + ' must be at least 32 characters.');
    tokens.push({ hash: digest(value), catalog });
  }
  return tokens;
}

export function billingApp({ db, env = process.env, log = console }) {
  const tokens = tokenCatalogs(env);
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));
  app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  app.get('/healthz', async (req, res) => {
    try { await db.query('SELECT 1'); res.json({ ok: true }); }
    catch { res.status(503).json({ ok: false }); }
  });

  // Bearer token → the one catalog it may use. Compared by hash so the comparison takes constant time.
  function authorize(req, res, next) {
    const match = /^Bearer (.+)$/.exec(req.get('authorization') || '');
    const presented = match && digest(match[1]);
    const grant = presented && tokens.find(token => timingSafeEqual(token.hash, presented));
    if (!grant) return res.status(403).json({ error: 'Not allowed.' });
    if (!catalogs.has(req.params.catalog) || req.params.catalog !== grant.catalog) return res.status(404).json({ error: 'Catalog not found.' });
    next();
  }

  const handle = action => async (req, res) => {
    try { await action(req, res); }
    catch (error) {
      if (error instanceof InputError) return res.status(error.status).json({ error: error.message, ...error.extra });
      log.error('Billing request failed', error.code || error.name);
      res.status(500).json({ error: 'The request failed. Try again.' });
    }
  };

  app.get('/api/catalogs/:catalog/prices', authorize, handle(async (req, res) => {
    res.json({ catalog: req.params.catalog, currencies: ['SAR', 'USD'], products: await listPrices(db, req.params.catalog) });
  }));

  app.get('/api/catalogs/:catalog/products/:code/versions', authorize, handle(async (req, res) => {
    if (!productCode.test(req.params.code)) throw new InputError('Product not found.', 404);
    res.json({ versions: await history(db, req.params.catalog, req.params.code) });
  }));

  app.post('/api/catalogs/:catalog/products/:code/versions', authorize, handle(async (req, res) => {
    if (!productCode.test(req.params.code)) throw new InputError('Product not found.', 404);
    const version = await transaction(db, client => addVersion(client, req.params.catalog, req.params.code, req.body));
    res.status(201).json({ version });
  }));

  app.delete('/api/catalogs/:catalog/versions/:id', authorize, handle(async (req, res) => {
    if (!uuid.test(req.params.id)) throw new InputError('Only a scheduled price that has not started can be cancelled.', 409);
    await transaction(db, client => cancelVersion(client, req.params.catalog, req.params.id, req.body));
    res.sendStatus(204);
  }));

  // GET /api/catalogs/saas/quote?product=saas-construction&seats=10&term=12
  app.get('/api/catalogs/:catalog/quote', authorize, handle(async (req, res) => {
    if (req.params.catalog !== 'saas') throw new InputError('Quotes are available for SaaS kits only.', 404);
    const products = await listPrices(db, 'saas');
    const product = products.find(item => item.code === req.query.product);
    if (!product?.current) throw new InputError('Product not found.', 404);
    res.json({ product: product.code, ...saasQuote(product.current, Number(req.query.seats), Number(req.query.term)) });
  }));

  app.use((req, res) => res.status(404).json({ error: 'Not found.' }));
  // Malformed JSON and oversized bodies arrive here from express.json().
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    res.status(error.status === 413 ? 413 : 400).json({ error: 'The request body is not valid JSON.' });
  });
  return app;
}
