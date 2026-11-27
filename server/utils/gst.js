import { round2 } from './http.js';

/** Tax % actually charged: none when tax is off or the café is on the GST composition scheme. */
export function taxRateOf(settings) {
  if (settings.taxEnabled === false || settings.gstMode === 'COMPOSITION') return 0;
  return Number(settings.taxPercent || 0);
}

/** Split GST into its central and state halves so the two always add up to the total tax. */
export function splitGst(tax) {
  const cgst = round2(Number(tax) / 2);
  return { cgst, sgst: round2(Number(tax) - cgst) };
}

/** Indian financial year (April - March, India time) as 'YY-YY', e.g. 25 Nov 2026 -> '26-27'. */
export function financialYear(date = new Date()) {
  const ist = new Date(date.getTime() + 5.5 * 60 * 60 * 1000);
  const y = ist.getUTCFullYear();
  const start = ist.getUTCMonth() >= 3 ? y : y - 1; // April = month 3
  const yy = (n) => String(n % 100).padStart(2, '0');
  return `${yy(start)}-${yy(start + 1)}`;
}

/** GSTIN: 2-digit state code, PAN (10), entity number, 'Z', check character - 15 characters. */
export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
