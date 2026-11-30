// Price lists for the Pricing screens (docs/BILLING.md). Every change is a new price version with an
// effective date; a version already in force is never edited or removed.

export const catalogs = new Set(['saas', 'projects']);
export const saasTerms = [1, 3, 6, 12, 24];
export const VAT_PERCENT = 15;
// A change bigger than this (either currency) needs confirmLargeChange, so a typo such as a missing
// digit cannot silently reprice every new order.
export const LARGE_CHANGE_PERCENT = 25;
const maxMinor = 100_000_000; // 1,000,000.00 in either currency
const day = 86_400_000;

export class InputError extends Error {
  constructor(message, status = 422, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

// "145", "145.5", "145.50" or 145.5 → 14550 minor units. Never goes through floating point for strings.
export function toMinor(value, label) {
  const text = typeof value === 'number' && Number.isFinite(value) ? value.toFixed(2) : value;
  const match = typeof text === 'string' && /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) throw new InputError(label + ' must be an amount with at most two decimals.');
  const minor = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  if (minor > maxMinor) throw new InputError(label + ' must be at most 1,000,000.');
  return minor;
}

export const fromMinor = minor => (Number(minor) / 100).toFixed(2);

export function parseDiscounts(catalog, input) {
  if (catalog !== 'saas') {
    if (input && Object.keys(input).length) throw new InputError('Term discounts apply to SaaS kits only.');
    return {};
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new InputError('Give a discount for every term.');
  const discounts = {};
  for (const months of saasTerms) {
    const value = input[months] ?? input[String(months)];
    if (!Number.isInteger(value) || value < 0 || value > 90) throw new InputError('Each term discount must be a whole percentage from 0 to 90.');
    discounts[months] = value;
  }
  if (Object.keys(input).some(key => !saasTerms.includes(Number(key)))) throw new InputError('Terms are 1, 3, 6, 12 and 24 months.');
  if (discounts[1] !== 0) throw new InputError('The 1-month term has no discount.');
  return discounts;
}

export function parseEffectiveFrom(value, now = Date.now()) {
  if (value === undefined || value === null || value === '') return new Date(now);
  const at = typeof value === 'string' ? Date.parse(value) : NaN;
  // A few minutes of clock skew between the portal and this service is fine; back-dating is not.
  if (!Number.isFinite(at) || at < now - 5 * 60_000) throw new InputError('The start date must be now or later.');
  if (at > now + 366 * day) throw new InputError('The start date must be within a year.');
  return new Date(at);
}

export function parseActor(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 254) throw new InputError('The administrator making the change is missing.');
  return value.trim().toLowerCase();
}

export const changePercent = (from, to) => from === 0 ? (to === 0 ? 0 : Infinity) : Math.abs(to - from) / from * 100;

const version = row => row && ({
  id: row.id, sar: fromMinor(row.sar_minor), usd: fromMinor(row.usd_minor), termDiscounts: row.term_discounts,
  effectiveFrom: new Date(row.effective_from).toISOString(), createdAt: new Date(row.created_at).toISOString(),
  createdBy: row.created_by, note: row.note
});

// Current price and any scheduled changes for each active product in a catalog.
export async function listPrices(db, catalog) {
  const { rows: products } = await db.query(
    'SELECT code, name, unit FROM products WHERE catalog=$1 AND active ORDER BY sort, code', [catalog]);
  const { rows: versions } = await db.query(`SELECT v.* FROM price_versions v JOIN products p ON p.code=v.product_code
    WHERE p.catalog=$1 AND p.active AND v.effective_from >= coalesce((SELECT max(c.effective_from) FROM price_versions c
      WHERE c.product_code=v.product_code AND c.effective_from <= now()), '-infinity')
    ORDER BY v.effective_from`, [catalog]);
  const now = Date.now();
  return products.map(product => {
    const own = versions.filter(row => row.product_code === product.code);
    return { ...product, current: version(own.find(row => new Date(row.effective_from) <= now)) || null,
      scheduled: own.filter(row => new Date(row.effective_from) > now).map(version) };
  });
}

export async function history(db, catalog, code, limit = 50) {
  const { rows } = await db.query(`SELECT v.* FROM price_versions v JOIN products p ON p.code=v.product_code
    WHERE p.catalog=$1 AND p.code=$2 ORDER BY v.effective_from DESC LIMIT $3`, [catalog, code, limit]);
  return rows.map(version);
}

// Adds a price version. Runs inside the caller's transaction (client) and writes the audit row.
export async function addVersion(client, catalog, code, body, now = Date.now()) {
  const { rows: [product] } = await client.query(
    'SELECT code FROM products WHERE catalog=$1 AND code=$2 AND active FOR UPDATE', [catalog, code]);
  if (!product) throw new InputError('Product not found.', 404);
  const actor = parseActor(body?.actor);
  const sar = toMinor(body?.sar, 'The SAR price');
  const usd = toMinor(body?.usd, 'The USD price');
  const termDiscounts = parseDiscounts(catalog, body?.termDiscounts);
  const effectiveFrom = parseEffectiveFrom(body?.effectiveFrom, now);
  const note = typeof body?.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 500) : null;
  const { rows: [previous] } = await client.query(`SELECT sar_minor, usd_minor FROM price_versions
    WHERE product_code=$1 AND effective_from <= $2 ORDER BY effective_from DESC LIMIT 1`, [code, effectiveFrom]);
  if (previous) {
    const change = Math.max(changePercent(Number(previous.sar_minor), sar), changePercent(Number(previous.usd_minor), usd));
    if (change > LARGE_CHANGE_PERCENT && body?.confirmLargeChange !== true)
      throw new InputError('This changes the price by more than ' + LARGE_CHANGE_PERCENT + '%. Confirm to save it.', 409,
        { needsConfirmation: true, changePercent: Number.isFinite(change) ? Math.round(change) : null });
  }
  const { rows: [row] } = await client.query(`INSERT INTO price_versions
      (product_code, sar_minor, usd_minor, term_discounts, effective_from, created_by, note)
    VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (product_code, effective_from) DO NOTHING RETURNING *`,
    [code, sar, usd, termDiscounts, effectiveFrom, actor, note]);
  if (!row) throw new InputError('A price for this product already starts at that time.', 409);
  await client.query('INSERT INTO audit_log (actor, action, subject, detail) VALUES ($1,$2,$3,$4)',
    [actor, 'price.added', code, { id: row.id, sar: fromMinor(sar), usd: fromMinor(usd), termDiscounts, effectiveFrom }]);
  return version(row);
}

// Cancels a version that has not started yet.
export async function cancelVersion(client, catalog, id, body) {
  const actor = parseActor(body?.actor);
  const { rows: [row] } = await client.query(`DELETE FROM price_versions v USING products p
    WHERE v.id=$1 AND p.code=v.product_code AND p.catalog=$2 AND v.effective_from > now() RETURNING v.*`, [id, catalog]);
  if (!row) throw new InputError('Only a scheduled price that has not started can be cancelled.', 409);
  await client.query('INSERT INTO audit_log (actor, action, subject, detail) VALUES ($1,$2,$3,$4)',
    [actor, 'price.cancelled', row.product_code, { id: row.id, effectiveFrom: new Date(row.effective_from).toISOString() }]);
}

// A SaaS quote at the current price: the same arithmetic the Store's calculator shows, in minor units.
export function saasQuote(current, seats, term) {
  if (!Number.isInteger(seats) || seats < 1 || seats > 1000) throw new InputError('Seats must be from 1 to 1000.');
  if (!saasTerms.includes(term)) throw new InputError('Terms are 1, 3, 6, 12 and 24 months.');
  const discount = current.termDiscounts?.[term] ?? 0;
  const result = {};
  for (const currency of ['sar', 'usd']) {
    const list = toMinor(current[currency], currency);
    const perUser = Math.round(list * (100 - discount) / 100);
    const monthly = perUser * seats, total = monthly * term, vat = Math.round(total * VAT_PERCENT / 100);
    result[currency] = { list: fromMinor(list), perUser: fromMinor(perUser), monthly: fromMinor(monthly),
      total: fromMinor(total), vat: fromMinor(vat), totalWithVat: fromMinor(total + vat) };
  }
  return { seats, term, discount, vatPercent: VAT_PERCENT, priceVersion: current.id, ...result };
}
