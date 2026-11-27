import { env } from '../config/env.js';
import { Setting } from '../models/index.js';
import { taxRateOf } from '../utils/gst.js';

let cache = null;

export async function getSettings() {
  if (cache) return cache;
  const [row] = await Setting.findOrCreate({ where: { id: 1 }, defaults: { id: 1 } });
  cache = row.get({ plain: true });
  return cache;
}

export async function updateSettings(patch) {
  const row = await Setting.findByPk(1);
  await row.update(patch);
  cache = null;
  return getSettings();
}

/** Fields that are safe to show to customers. */
export function publicSettings(s) {
  const rzp = env.razorpay;
  return {
    // Razorpay online payment (public key only - the secret never leaves the server)
    onlinePayEnabled: rzp.configured && s.paymentMethods.includes('ONLINE') && s.currency === 'INR',
    onlinePayTestMode: rzp.testMode,
    razorpayConfigured: rzp.configured,
    cafeName: s.cafeName,
    logo: s.logo,
    address: s.address,
    phone: s.phone,
    email: s.email,
    currency: s.currency,
    taxEnabled: s.taxEnabled,
    counterTaxEnabled: s.counterTaxEnabled,
    receiptWidth: s.receiptWidth,
    printPayQr: s.printPayQr,
    taxLabel: s.taxLabel,
    taxPercent: taxRateOf(s),
    gstMode: s.gstMode,
    gstin: s.gstin,
    pricesIncludeTax: !!s.pricesIncludeTax,
    roundOff: !!s.roundOff,
    billFooter: s.billFooter,
    discountPercent: s.discountPercent,
    paymentMethods: s.paymentMethods,
    openingHours: s.openingHours,
    brandColor: s.brandColor,
    // UPI scan & pay needs a UPI ID, UPI enabled, and rupees (UPI is INR only)
    upiEnabled: !!s.upiId && s.paymentMethods.includes('UPI') && s.currency === 'INR',
  };
}
