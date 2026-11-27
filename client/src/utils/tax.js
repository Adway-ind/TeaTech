/**
 * GST display helpers. The server decides the real numbers; orders and bills
 * carry a per-rate taxBreakdown so old bills show the rules they were made
 * under, whatever the settings or product rates say today.
 */

/** Heading GST law asks for: registered = Tax Invoice, composition scheme = Bill of Supply. */
export const gstTitle = (settings) => ({ REGULAR: 'TAX INVOICE', COMPOSITION: 'BILL OF SUPPLY' })[settings?.gstMode] || '';

export const COMPOSITION_NOTE = 'Composition taxable person, not eligible to collect tax on supplies';

const r2 = (n) => Math.round(Number(n) * 100) / 100;

/** CGST + SGST halves that always add up to the tax. */
export function splitGst(tax) {
  const cgst = r2(Number(tax) / 2);
  return { cgst, sgst: r2(Number(tax) - cgst) };
}

/** Per-rate tax of an order / bill. Older records without a breakdown become one group. */
export function taxGroups(doc) {
  if (doc?.taxBreakdown?.length) return doc.taxBreakdown;
  return Number(doc?.tax) > 0
    ? [{ rate: Number(doc.taxRate), inclusive: !!doc.taxInclusive, taxable: Number(doc.taxableAmount), tax: Number(doc.tax) }]
    : [];
}

const isGst = (doc, settings) => settings?.gstMode === 'REGULAR' && taxGroups(doc).some((g) => g.rate > 0);

/**
 * [label, amount] rows to show between the subtotal/discount and the total:
 * tax added on top of the prices (CGST + SGST for a registered café) and the round-off.
 */
export function taxRows(doc, settings) {
  const rows = [];
  for (const g of taxGroups(doc).filter((x) => !x.inclusive)) {
    if (isGst(doc, settings)) {
      const { cgst, sgst } = splitGst(g.tax);
      rows.push([`CGST @ ${g.rate / 2}%`, cgst], [`SGST @ ${g.rate / 2}%`, sgst]);
    } else {
      rows.push([`${settings?.taxLabel || 'Tax'}${g.rate ? ` (${g.rate}%)` : ''}`, g.tax]);
    }
  }
  if (Number(doc.roundOff)) rows.push(['Round off', Number(doc.roundOff)]);
  return rows;
}

/** Signed money for a row: round-off shows "+ ₹0.50" / "− ₹0.35". */
export const rowValue = ([label, v], money) => {
  const paise = (s) => s.replace(/(\.\d)$/, '$10'); // ₹0.5 -> ₹0.50
  return label === 'Round off' ? `${v > 0 ? '+' : '−'} ${paise(money(Math.abs(v)))}` : paise(money(v));
};

/** Item line as columns: Qty "2" / "250 g", Rate "90.00" / "400.00/kg" ('' when the price was typed in). */
export function itemColumns(it, { formatWeight, unitLabel }) {
  const measured = it.weightGrams ? formatWeight(it.weightGrams, it.measureUnit || 'G') : null;
  const qty = it.weightLabel || measured || String(it.quantity);
  const rate =
    it.weightLabel || it.manualPrice ? '' : measured ? `${Number(it.unitPrice).toFixed(2)}/${unitLabel(it.priceUnit)}` : Number(it.unitPrice).toFixed(2);
  return { qty, rate, amount: Number(it.totalPrice).toFixed(2) };
}

/** "Includes GST: ₹13.05" under the total for tax already inside the prices (menu prices / MRP). */
export function inclusiveNote(doc, settings, money) {
  const inc = taxGroups(doc).filter((g) => g.inclusive);
  const tax = r2(inc.reduce((t, g) => t + g.tax, 0));
  if (!tax) return '';
  const name = isGst(doc, settings) ? 'GST' : settings?.taxLabel || 'tax';
  return `Includes ${name}${inc.length === 1 ? ` @ ${inc[0].rate}%` : ''}: ${money(tax)}`;
}

/**
 * GST summary for a registered café's bill: one row per rate (Tax % | Taxable | CGST | SGST)
 * plus a total row when there is more than one rate. null when not needed.
 */
export function gstSummary(doc, settings) {
  if (!isGst(doc, settings)) return null;
  const rows = taxGroups(doc).map((g) => ({ rate: `${g.rate}%`, taxable: g.taxable, ...splitGst(g.tax) }));
  if (rows.length > 1) {
    const sum = (k) => r2(rows.reduce((t, x) => t + x[k], 0));
    rows.push({ rate: 'Total', taxable: sum('taxable'), cgst: sum('cgst'), sgst: sum('sgst'), total: true });
  }
  return rows;
}

/** Tax % actually charged right now (0 when tax is off or on the composition scheme). */
export const currentTaxRate = (settings) =>
  settings?.taxEnabled === false || settings?.gstMode === 'COMPOSITION' ? 0 : Number(settings?.taxPercent || 0);

/**
 * Same maths as the server, for cart / counter previews before an order exists.
 * lines: [{ amount, taxable, ownRate }] - ownRate = packaged item's own GST (MRP includes it).
 */
export function estimateTotals(subtotal, lines, settings) {
  const pct = Number(settings?.discountPercent || 0);
  const discount = r2((subtotal * pct) / 100);
  const taxOn = settings?.taxEnabled !== false && settings?.gstMode !== 'COMPOSITION';
  const cafeRate = currentTaxRate(settings);
  const groups = new Map();
  for (const l of lines) {
    if (!taxOn) break;
    const own = l.ownRate !== null && l.ownRate !== undefined;
    const rate = own ? Number(l.ownRate) : l.taxable ? cafeRate : 0;
    if (!(rate > 0)) continue;
    const inclusive = own || !!settings?.pricesIncludeTax;
    const key = `${rate}|${inclusive}`;
    const g = groups.get(key) || { rate, inclusive, base: 0 };
    g.base += Number(l.amount) * (1 - pct / 100);
    groups.set(key, g);
  }
  const taxBreakdown = [...groups.values()].map(({ rate, inclusive, base }) => {
    const tax = r2(inclusive ? (base * rate) / (100 + rate) : (base * rate) / 100);
    return { rate, inclusive, taxable: r2(inclusive ? base - tax : base), tax };
  });
  const tax = r2(taxBreakdown.reduce((t, g) => t + g.tax, 0));
  const exact = r2(subtotal - discount + taxBreakdown.filter((g) => !g.inclusive).reduce((t, g) => t + g.tax, 0));
  const total = settings?.roundOff ? Math.round(exact) : exact;
  return { subtotal, discount, tax, total, roundOff: r2(total - exact), taxBreakdown };
}
