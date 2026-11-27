const moneyFormatters = new Map();

export function formatMoney(value, currency = 'INR') {
  if (!moneyFormatters.has(currency)) {
    let f;
    try {
      f = new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2, minimumFractionDigits: 0 });
    } catch {
      f = { format: (v) => `${currency} ${Number(v).toFixed(2)}` };
    }
    moneyFormatters.set(currency, f);
  }
  return moneyFormatters.get(currency).format(Number(value) || 0);
}

export const formatTime = (d) => new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

export const formatDateTime = (d) =>
  new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export const formatDate = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export function minutesSince(d) {
  return Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 60000));
}

export function timeAgo(d) {
  const m = minutesSince(d);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h ${m % 60} min ago` : formatDateTime(d);
}

/** yyyy-mm-dd in local time, for date inputs and report filters. */
export function isoDate(d = new Date()) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

export const itemCount = (order) => order.items?.reduce((s, i) => s + i.quantity, 0) ?? 0;

// ---- measured selling: weight (g / kg) and volume (ml / L) ----
// Amounts are always in the small unit: grams ('G') or millilitres ('ML').
export const PRICE_UNITS = {
  KG: { base: 1000, measure: 'G', label: 'kg' },
  G: { base: 1, measure: 'G', label: 'g' },
  L: { base: 1000, measure: 'ML', label: 'L' },
  ML: { base: 1, measure: 'ML', label: 'ml' },
};
/** 'G' for weight items, 'ML' for volume items, null for pieces. */
export const measureOf = (p) => (p?.sellBy === 'WEIGHT' ? 'G' : p?.sellBy === 'VOLUME' ? 'ML' : null);
/** Sold by weight or volume (needs an amount instead of a quantity). Name kept from the first version. */
export const isWeight = (p) => !!measureOf(p);
/** What the price is "per": product's choice, or per kg / per L. */
export const priceUnitOf = (p) => {
  const m = measureOf(p);
  if (!m) return null;
  return PRICE_UNITS[p.priceUnit]?.measure === m ? p.priceUnit : m === 'G' ? 'KG' : 'L';
};
export const unitLabel = (pu) => PRICE_UNITS[pu || 'KG'].label;
/** 250 -> "250 g", 1500 -> "1.5 kg"; with 'ML': "500 ml", "2 L" */
export const formatWeight = (n, measure = 'G') => {
  const [small, big] = measure === 'ML' ? ['ml', 'L'] : ['g', 'kg'];
  return n >= 1000 ? `${Number((n / 1000).toFixed(3))} ${big}` : `${Math.round(n)} ${small}`;
};
/** Price of `amount` (g / ml) at `price` per `priceUnit`, rounded to paise like the server. */
export const weightPrice = (price, amount, priceUnit = 'KG') => Math.round((Number(price) * amount * 100) / PRICE_UNITS[priceUnit].base) / 100;
/** Smallest amount: 10 g / 10 ml when priced per kg / L, otherwise 1. */
export const minAmount = (priceUnit) => (PRICE_UNITS[priceUnit || 'KG'].base === 1000 ? 10 : 1);
/** "250 g" / "500 ml" for measured lines, "2×" for piece lines. */
export const qtyLabel = (it) =>
  it.weightLabel ? it.weightLabel : it.weightGrams ? formatWeight(it.weightGrams, it.measureUnit || 'G') : `${it.quantity}×`;
/** "2× Tea, 250 g Mixture" */
export const itemsSummary = (items = []) => items.map((i) => `${qtyLabel(i)} ${i.productName}`).join(', ');

export const STATUS_LABEL = {
  PLACED: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  READY: 'Ready',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

export const ORDER_TYPE_LABEL = { DINE_IN: 'Dine-in', PARCEL: 'Parcel' };

/** Status message for the customer; parcel orders are picked up, not served. */
export function customerStatusMessage(order) {
  if (order.orderType === 'PARCEL') {
    if (order.status === 'READY') return 'Your parcel is packed and ready to collect';
    if (order.status === 'DELIVERED') return 'Parcel handed over. Enjoy!';
  }
  if (order.status === 'CANCELLED' && order.cancelReason?.startsWith('Cancelled by customer')) return 'You cancelled this order';
  return CUSTOMER_STATUS_MESSAGE[order.status];
}

export const CUSTOMER_STATUS_MESSAGE = {
  PLACED: 'Order placed - waiting for staff to accept',
  ACCEPTED: 'Your order was accepted',
  PREPARING: 'Your order is being prepared',
  READY: 'Your order is ready and on its way',
  DELIVERED: 'Your order has been delivered. Enjoy!',
  CANCELLED: 'Your order was cancelled',
};
