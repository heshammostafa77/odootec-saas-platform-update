// DEV-only fixtures for Settings → Pricing (?demo=1): the estimated prices from the billing plan.
import type {PricedProduct, PriceVersion} from './pricing';
const seed = (sar: string, usd: string): PriceVersion => ({id: crypto.randomUUID(), sar, usd, effectiveFrom: '2026-11-30T00:00:00Z', createdBy: 'billing plan', note: 'Estimated price'});
export const demoProducts = (): PricedProduct[] => ([
  ['projects-small', 'Hosting, Small (1 CPU, 1 GiB)', 'project-month', '300.00', '80.00'],
  ['projects-medium', 'Hosting, Medium (2 CPU, 2 GiB)', 'project-month', '550.00', '147.00'],
  ['projects-large', 'Hosting, Large (4 CPU, 4 GiB)', 'project-month', '1000.00', '267.00'],
  ['projects-staging', 'Extra staging environment', 'environment-month', '150.00', '40.00'],
  ['projects-development', 'Extra development environment', 'environment-month', '75.00', '20.00'],
  ['projects-disk', 'Extra disk', 'gib-month', '2.00', '0.53']
] as const).map(([code, name, unit, sar, usd]) => ({code, name, unit, current: seed(sar, usd), scheduled: []}));
