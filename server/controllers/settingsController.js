import { GST_MODES, PAYMENT_METHODS } from '../models/index.js';
import { GSTIN_PATTERN } from '../utils/gst.js';
import { buildUpiPayment } from '../services/billService.js';
import { checkKeys, razorpayStatus } from '../services/razorpayService.js';
import { getSettings, publicSettings, updateSettings } from '../services/settingsService.js';
import { activeSeason, publicSeason } from '../services/seasonService.js';
import { compact, HttpError } from '../utils/http.js';
import { bool, imageUrl, num, oneOf, str } from '../utils/validate.js';

export async function getPublic(req, res) {
  // festival = the season running today (India time) or null; customer screens theme themselves from it
  res.json({ settings: { ...publicSettings(await getSettings()), festival: publicSeason(await activeSeason()) } });
}

export async function getAll(req, res) {
  res.json({ settings: await getSettings() });
}

/** ₹1 test payment to a UPI ID (saved or typed in), so the admin can check it works before going live. */
export async function upiTest(req, res) {
  const settings = await getSettings();
  const upiId = str(req.query.upiId ?? settings.upiId, 'UPI ID', {
    required: true,
    max: 100,
    pattern: /^[A-Za-z0-9._-]{2,256}@[A-Za-z0-9]{2,64}$/,
    patternMessage: 'UPI ID must look like cafename@okaxis',
  });
  const payeeName = str(req.query.name, 'Name', { max: 100 }) || settings.upiPayeeName || settings.cafeName;
  res.json({ upi: await buildUpiPayment({ upiId, payeeName, amount: 1, note: 'Teatech test payment', billNumber: 'TEST' }) });
}

/** Is Razorpay set up, and do the keys actually work? (admin) */
export async function razorpay(req, res) {
  const status = await razorpayStatus();
  if (status.configured) {
    try {
      await checkKeys();
      status.keysWork = true;
    } catch (err) {
      status.keysWork = false;
      status.error = err.message;
    }
  }
  res.json({ razorpay: status });
}

export async function update(req, res) {
  const b = req.body || {};
  const prefix = (v, field) =>
    str(v, field, { required: true, max: 10, pattern: /^[A-Za-z0-9-]+$/, patternMessage: `${field} may only use letters, numbers and dashes` });

  let paymentMethods;
  if (b.paymentMethods !== undefined) {
    if (!Array.isArray(b.paymentMethods) || !b.paymentMethods.length || b.paymentMethods.some((m) => !PAYMENT_METHODS.includes(m))) {
      throw new HttpError(400, `Choose at least one payment method from: ${PAYMENT_METHODS.join(', ')}`);
    }
    paymentMethods = [...new Set(b.paymentMethods)];
  }

  const patch = compact({
    cafeName: b.cafeName === undefined ? undefined : str(b.cafeName, 'Café name', { required: true, max: 100 }),
    logo: imageUrl(b.logo, 'Logo'),
    address: str(b.address, 'Address', { max: 500 }),
    phone: str(b.phone, 'Phone', { max: 20 }),
    email: str(b.email, 'Email', { max: 150, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/, patternMessage: 'Email is not valid' }),
    currency: b.currency === undefined ? undefined : str(b.currency, 'Currency', { required: true, pattern: /^[A-Z]{3}$/, patternMessage: 'Currency must be a 3-letter code like INR' }),
    taxPercent: num(b.taxPercent, 'Tax %', { min: 0, max: 100 }) ?? undefined,
    taxEnabled: bool(b.taxEnabled, 'Charge tax'),
    counterTaxEnabled: bool(b.counterTaxEnabled, 'Tax on counter items'),
    receiptWidth: b.receiptWidth === undefined ? undefined : ['58', '80'].includes(String(b.receiptWidth)) ? String(b.receiptWidth) : (() => {
      throw new HttpError(400, 'Receipt width must be 58 or 80 mm');
    })(),
    printPayQr: bool(b.printPayQr, 'Print pay QR on bill'),
    taxLabel: b.taxLabel === undefined ? undefined : str(b.taxLabel, 'Tax name', { required: true, max: 20 }),
    discountPercent: num(b.discountPercent, 'Discount %', { min: 0, max: 100 }) ?? undefined,
    invoicePrefix: b.invoicePrefix === undefined ? undefined : prefix(b.invoicePrefix, 'Invoice prefix'),
    orderPrefix: b.orderPrefix === undefined ? undefined : prefix(b.orderPrefix, 'Order prefix'),
    paymentMethods,
    openingHours: str(b.openingHours, 'Opening hours', { max: 255 }),
    upiId: str(b.upiId, 'UPI ID', {
      max: 100,
      pattern: /^[A-Za-z0-9._-]{2,256}@[A-Za-z0-9]{2,64}$/,
      patternMessage: 'UPI ID must look like cafename@okaxis',
    }),
    upiPayeeName: str(b.upiPayeeName, 'UPI payee name', { max: 100 }),
    brandColor: b.brandColor === undefined ? undefined : str(b.brandColor, 'Brand colour', { required: true, pattern: /^#[0-9a-fA-F]{6}$/, patternMessage: 'Brand colour must look like #7a4a2a' }),
    gstMode: oneOf(b.gstMode, 'GST registration', GST_MODES),
    gstin: str(typeof b.gstin === 'string' ? b.gstin.toUpperCase() : b.gstin, 'GSTIN', {
      max: 15,
      pattern: GSTIN_PATTERN,
      patternMessage: 'GSTIN must be 15 characters, like 32ABCDE1234F1Z5',
    }),
    pricesIncludeTax: bool(b.pricesIncludeTax, 'Menu prices include tax'),
    fyInvoiceNumbers: bool(b.fyInvoiceNumbers, 'Year-wise invoice numbers'),
    roundOff: bool(b.roundOff, 'Round off bill totals'),
    sacCode: b.sacCode === undefined ? undefined : str(b.sacCode, 'SAC code', { required: true, max: 10, pattern: /^[0-9]{4,8}$/, patternMessage: 'SAC code is 4 to 8 digits' }),
    billFooter: str(typeof b.billFooter === 'string' ? b.billFooter.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n') : b.billFooter, 'Bill footer', { max: 300 }),
  });

  // GST: a registered café needs its GSTIN on every tax invoice; invoice numbers may be at most 16 characters.
  const next = { ...(await getSettings()), ...patch };
  if (next.gstMode === 'REGULAR' && !next.gstin) throw new HttpError(400, 'Enter your GSTIN - it must be printed on every tax invoice');
  if (next.fyInvoiceNumbers && next.invoicePrefix.length > 5) {
    throw new HttpError(400, 'For year-wise numbers keep the invoice prefix to 5 characters (GST allows 16 in total, e.g. INV/26-27/0001)');
  }
  res.json({ settings: await updateSettings(patch) });
}
