// SaaS prices for the public Store, read from /api/prices (set by administrators on the Pricing tab and
// kept by the billing service). Until they load, the plan's estimated prices are shown.
import { useSyncExternalStore } from 'react';

const termMonths = [1, 3, 6, 12, 24];
const estimate = { 1: 0, 3: 5, 6: 10, 12: 15, 24: 20 };
let state = {
  currency: readCurrency(),
  kits: {
    construction: { sar: 145, usd: 39, discounts: estimate },
    property: { sar: 110, usd: 29, discounts: estimate },
    fund: { sar: 185, usd: 49, discounts: estimate }
  },
  vatPercent: 15,
  loaded: false
};
const listeners = new Set();
const emit = () => { for (const listener of listeners) listener(); };

function readCurrency() {
  try { return localStorage.getItem('store-currency') === 'USD' ? 'USD' : 'SAR'; } catch { return 'SAR'; }
}

export function setCurrency(currency) {
  if (!['SAR', 'USD'].includes(currency) || currency === state.currency) return;
  try { localStorage.setItem('store-currency', currency); } catch { /* private mode: not remembered */ }
  state = { ...state, currency };
  emit();
}

export async function loadPrices(fetcher = fetch) {
  try {
    const response = await fetcher('/api/prices', { credentials: 'same-origin' });
    if (!response.ok) return;
    const body = await response.json();
    const kits = { ...state.kits };
    for (const kit of body.kits || []) {
      const sar = Number(kit.sar), usd = Number(kit.usd);
      if (!Object.hasOwn(kits, kit.solution) || !Number.isFinite(sar) || !Number.isFinite(usd)) continue;
      const discounts = Object.fromEntries(termMonths.map(months => [months, Number(kit.termDiscounts?.[months]) || 0]));
      kits[kit.solution] = { sar, usd, discounts };
    }
    state = { ...state, kits, vatPercent: Number(body.vatPercent) || 15, loaded: true };
    emit();
  } catch { /* keep the prices already shown */ }
}

export const priceState = () => state;
export const usePrices = () => useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener); }, priceState);
export const kitPrice = id => state.kits[id]?.[state.currency === 'USD' ? 'usd' : 'sar'] || 0;
export const termDiscount = (id, months) => (state.kits[id]?.discounts?.[months] || 0) / 100;
export const terms = termMonths;
export const money = (value, digits = 0) => new Intl.NumberFormat('en-US', { style: 'currency', currency: state.currency,
  minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
