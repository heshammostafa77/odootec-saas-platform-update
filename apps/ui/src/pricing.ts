// Settings → Pricing (owner only): OdooTec Projects resource prices from OdooTec Billing
// (docs/BILLING.md). Prices are per project, environment or GiB a month, before 15% VAT.
export type PriceVersion = {id: string; sar: string; usd: string; effectiveFrom: string; createdBy: string; note: string | null};
export type PricedProduct = {code: string; name: string; unit: string; current: PriceVersion | null; scheduled: PriceVersion[]};
const amount = /^\d{1,7}\.\d{2}$/;
const when = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
function version(value: unknown): PriceVersion {
  const v = (value ?? {}) as Record<string, unknown>;
  const effectiveFrom = when(v.effectiveFrom);
  if (typeof v.id !== 'string' || !amount.test(String(v.sar)) || !amount.test(String(v.usd)) || !effectiveFrom) throw Error('Prices are invalid.');
  return {id: v.id, sar: String(v.sar), usd: String(v.usd), effectiveFrom,
    createdBy: typeof v.createdBy === 'string' ? v.createdBy : '', note: typeof v.note === 'string' ? v.note : null};
}
export function parsePrices(value: unknown): PricedProduct[] {
  const data = value as {products?: unknown} | null;
  if (!Array.isArray(data?.products)) throw Error('Prices are unavailable.');
  return data.products.map(item => {
    const p = item as Record<string, unknown>;
    if (typeof p.code !== 'string' || !/^projects-[a-z0-9-]{1,40}$/.test(p.code) || typeof p.name !== 'string') throw Error('Prices are invalid.');
    return {code: p.code, name: p.name, unit: typeof p.unit === 'string' ? p.unit : '',
      current: p.current ? version(p.current) : null, scheduled: Array.isArray(p.scheduled) ? p.scheduled.map(version) : []};
  });
}
export function parseVersions(value: unknown): PriceVersion[] {
  const data = value as {versions?: unknown} | null;
  if (!Array.isArray(data?.versions)) throw Error('Price history is unavailable.');
  return data.versions.map(version);
}
export const unitLabel: Record<string, string> = {
  'project-month': 'per project / month', 'environment-month': 'per environment / month', 'gib-month': 'per GiB / month'};
export const money = (currency: 'SAR' | 'USD', value: string | number) =>
  currency + ' ' + Number(value).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
// "300", "300.5" or "300.50": what the billing service accepts.
export const validAmount = (value: string) => /^\d{1,7}(?:\.\d{1,2})?$/.test(value.trim()) && Number(value) <= 1_000_000;
// A month of a Medium project with one staging environment and 20 GiB extra disk, before and with VAT.
export function exampleMonth(products: PricedProduct[], currency: 'sar' | 'usd') {
  const price = (code: string) => Number(products.find(p => p.code === code)?.current?.[currency] ?? NaN);
  const total = price('projects-medium') + price('projects-staging') + 20 * price('projects-disk');
  return Number.isFinite(total) ? {total, vat: Math.round(total * 15) / 100} : null;
}
