import { round2 } from './http.js';

/**
 * Measured selling (weight / volume). Amounts are always stored in the small
 * unit: grams (G) or millilitres (ML). The price is "per" one of these units.
 */
export const PRICE_UNITS = {
  KG: { base: 1000, measure: 'G', label: 'kg' },
  G: { base: 1, measure: 'G', label: 'g' },
  L: { base: 1000, measure: 'ML', label: 'L' },
  ML: { base: 1, measure: 'ML', label: 'ml' },
};

export const SELL_BY = ['PIECE', 'WEIGHT', 'VOLUME'];

/** The measure a product is sold in: 'G', 'ML' or null for pieces. */
export const measureOf = (p) => (p.sellBy === 'WEIGHT' ? 'G' : p.sellBy === 'VOLUME' ? 'ML' : null);

/** Price unit for a product, falling back to per kg / per L. */
export function priceUnitOf(p) {
  const m = measureOf(p);
  if (!m) return null;
  return PRICE_UNITS[p.priceUnit]?.measure === m ? p.priceUnit : m === 'G' ? 'KG' : 'L';
}

/** 250 -> "250 g", 1500 -> "1.5 kg", 500 ml, 2 L */
export function fmtAmount(n, measure = 'G') {
  const [small, big] = measure === 'ML' ? ['ml', 'L'] : ['g', 'kg'];
  return n >= 1000 ? `${Number((n / 1000).toFixed(3))} ${big}` : `${n} ${small}`;
}

/** Price for `amount` (g / ml) at `price` per `priceUnit`. */
export const measuredTotal = (price, priceUnit, amount) => round2((Number(price) * amount) / PRICE_UNITS[priceUnit].base);

/** Smallest sellable amount: 10 g / 10 ml when priced per kg / L, else 1. */
export const minAmount = (priceUnit) => (PRICE_UNITS[priceUnit].base === 1000 ? 10 : 1);
