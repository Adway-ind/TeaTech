/*
 * Razorpay online payments.
 *
 * Flow
 *   1. createGatewayOrder  - server asks Razorpay for an order for the bill's exact
 *                            amount (from the database, never from the browser).
 *   2. Customer pays in Razorpay Checkout (UPI / card / netbanking / wallet).
 *   3. verifyPayment       - checks Razorpay's HMAC signature with our secret,
 *                            then asks Razorpay directly that the payment is
 *                            captured for that order and amount -> bill PAID.
 *   4. syncBill / webhook  - safety nets: if the customer closed the page before
 *                            step 3, the bill is still marked paid when anyone
 *                            reopens it, and (in production) via webhook.
 */
import crypto from 'node:crypto';
import { Op } from 'sequelize';
import { env } from '../config/env.js';
import { Bill, Payment } from '../models/index.js';
import { HttpError } from '../utils/http.js';
import { str } from '../utils/validate.js';
import { loadBill, markBillPaid } from './billService.js';
import { getSettings } from './settingsService.js';

const API = 'https://api.razorpay.com/v1';
const paise = (amount) => Math.round(Number(amount) * 100);

export async function razorpayStatus() {
  const settings = await getSettings();
  return {
    configured: env.razorpay.configured,
    testMode: env.razorpay.testMode,
    enabled: env.razorpay.configured && settings.paymentMethods.includes('ONLINE') && settings.currency === 'INR',
    keyId: env.razorpay.configured ? env.razorpay.keyId : null, // public key - safe to share
    webhook: !!env.razorpay.webhookSecret,
  };
}

async function rzp(method, path, body) {
  const auth = Buffer.from(`${env.razorpay.keyId}:${env.razorpay.keySecret}`).toString('base64');
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new HttpError(502, 'Could not reach Razorpay. Please check the internet connection and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = data?.error?.description || `Razorpay error ${res.status}`;
    if (res.status === 401) throw new HttpError(502, 'Razorpay rejected the API keys. Check RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET in server/.env.');
    throw new HttpError(502, reason);
  }
  return data;
}

/** Cheap authenticated call - throws if the keys are wrong. */
export async function checkKeys() {
  await rzp('GET', '/orders?count=1');
}

const methodFor = (p) => ({ upi: 'UPI', card: 'CARD' })[p.method] || 'ONLINE';

async function assertEnabled() {
  const s = await razorpayStatus();
  if (!s.configured) throw new HttpError(409, 'Online payment is not set up (Razorpay keys missing).');
  if (!s.enabled) throw new HttpError(409, 'Online payment is switched off. Turn on "ONLINE" in Admin → Settings → Payment methods.');
}

/** Razorpay order for this bill (reused while unpaid and the amount is unchanged). */
export async function createGatewayOrder(bill) {
  await assertEnabled();
  if (bill.paymentStatus === 'PAID') throw new HttpError(409, 'This bill is already paid');
  if (bill.orders.some((o) => o.status === 'CANCELLED')) throw new HttpError(409, 'This bill contains a cancelled order');

  const amount = paise(bill.total);
  if (amount < 100) throw new HttpError(409, 'Online payment needs a bill of at least ₹1');

  let order = null;
  if (bill.gatewayOrderId) {
    const existing = await rzp('GET', `/orders/${bill.gatewayOrderId}`).catch(() => null);
    if (existing && existing.amount === amount && existing.status !== 'paid') order = existing;
  }
  if (!order) {
    order = await rzp('POST', '/orders', {
      amount,
      currency: 'INR',
      receipt: bill.billNumber,
      notes: { billId: String(bill.id), billNumber: bill.billNumber, table: String(bill.table?.tableNumber ?? '') },
    });
    await Bill.update({ gatewayOrderId: order.id }, { where: { id: bill.id } });
  }

  const settings = await getSettings();
  return {
    keyId: env.razorpay.keyId,
    orderId: order.id,
    amount,
    currency: 'INR',
    name: settings.cafeName,
    description: `Bill ${bill.billNumber} · Table ${bill.table?.tableNumber ?? ''}`,
    testMode: env.razorpay.testMode,
  };
}

/**
 * Turn a captured Razorpay payment into a PAID bill. Idempotent: the same
 * payment arriving twice (checkout + sync + webhook) only records once.
 */
async function applyCapturedPayment(billId, payment) {
  const already = await Payment.findOne({ where: { transactionId: payment.id, gateway: 'RAZORPAY' } });
  if (already) return loadBill(billId);

  const bill = await loadBill(billId);
  if (!bill) throw new HttpError(404, 'Bill not found');
  // Paid via the checkout order, or via the payment-link QR (which has its own order).
  if (payment.order_id !== bill.gatewayOrderId && payment.order_id !== bill.gatewayLinkOrderId) {
    throw new HttpError(400, 'This payment is for a different bill');
  }
  if (payment.amount !== paise(bill.total) || payment.currency !== 'INR') throw new HttpError(400, 'Paid amount does not match the bill');

  if (bill.paymentStatus === 'PAID') {
    // Paid twice (e.g. cash at the counter and online). Give the online money back.
    await rzp('POST', `/payments/${payment.id}/refund`, { notes: { reason: `Bill ${bill.billNumber} was already paid` } }).catch((e) =>
      console.error('[razorpay] automatic refund failed for', payment.id, e.message),
    );
    throw new HttpError(409, 'This bill was already paid, so your online payment is being refunded automatically.');
  }

  return markBillPaid(bill.id, { paymentMethod: methodFor(payment), transactionId: payment.id }, null, { gateway: 'RAZORPAY' });
}

async function ensureCaptured(payment) {
  if (payment.status === 'captured') return payment;
  if (payment.status === 'authorized') {
    return rzp('POST', `/payments/${payment.id}/capture`, { amount: payment.amount, currency: payment.currency });
  }
  return null;
}

/** Called by the browser after Razorpay Checkout succeeds. */
export async function verifyPayment(bill, body) {
  await assertEnabled();
  const orderId = str(body?.razorpay_order_id, 'Order', { required: true, max: 64 });
  const paymentId = str(body?.razorpay_payment_id, 'Payment', { required: true, max: 64 });
  const signature = str(body?.razorpay_signature, 'Signature', { required: true, max: 256 });

  // 1. signature: proves this result really came from Razorpay for our order
  const expected = crypto.createHmac('sha256', env.razorpay.keySecret).update(`${orderId}|${paymentId}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new HttpError(400, 'Payment could not be verified');
  if (orderId !== bill.gatewayOrderId) throw new HttpError(400, 'This payment is for a different bill');

  // 2. ask Razorpay directly (never trust the browser alone)
  const payment = await ensureCaptured(await rzp('GET', `/payments/${paymentId}`));
  if (!payment) throw new HttpError(409, 'The payment is not complete yet. If money was deducted it will be refunded by your bank.');
  return applyCapturedPayment(bill.id, payment);
}

/** Check Razorpay for a finished payment on this bill (customer closed the page, staff "check status"). */
export async function syncBill(bill) {
  if (!env.razorpay.configured || bill.paymentStatus === 'PAID') return { bill, changed: false };
  for (const orderId of [bill.gatewayOrderId, bill.gatewayLinkOrderId].filter(Boolean)) {
    const { items = [] } = await rzp('GET', `/orders/${orderId}/payments`);
    for (const p of items) {
      if (p.status !== 'captured' && p.status !== 'authorized') continue;
      const captured = await ensureCaptured(p);
      if (captured) return { bill: await applyCapturedPayment(bill.id, captured), changed: true };
    }
  }
  return { bill, changed: false };
}

// ------------------------------------------------ payment link (QR) ----

/**
 * A Razorpay payment link for this bill's exact amount, shown as a QR on the
 * customer display and printed on the bill. The customer scans it with their
 * phone camera, pays with any UPI app / card, and the bill turns PAID by itself.
 * Reused while unpaid and the amount is unchanged.
 */
export async function paymentLinkFor(bill) {
  await assertEnabled();
  if (bill.paymentStatus === 'PAID') throw new HttpError(409, 'This bill is already paid');
  const amount = paise(bill.total);
  if (amount < 100) throw new HttpError(409, 'Online payment needs a bill of at least ₹1');

  if (bill.gatewayLinkId) {
    const link = await rzp('GET', `/payment_links/${bill.gatewayLinkId}`).catch(() => null);
    if (link && link.status === 'created' && link.amount === amount) return link.short_url;
    if (link?.status === 'paid') {
      await syncBill(bill);
      throw new HttpError(409, 'This bill has just been paid');
    }
  }
  const settings = await getSettings();
  const link = await rzp('POST', '/payment_links', {
    amount,
    currency: 'INR',
    accept_partial: false,
    description: `${settings.cafeName} - Bill ${bill.billNumber}`.slice(0, 2048),
    reference_id: `${bill.billNumber}-${Date.now().toString(36)}`.slice(0, 40), // must be unique per link
    notify: { sms: false, email: false },
    reminder_enable: false,
    notes: { billId: String(bill.id), billNumber: bill.billNumber },
    expire_by: Math.floor(Date.now() / 1000) + 24 * 3600,
  });
  await Bill.update(
    { gatewayLinkId: link.id, gatewayLinkOrderId: link.order_id || null, gatewayLinkUrl: link.short_url },
    { where: { id: bill.id } },
  );
  return link.short_url;
}

/** Best effort: stop an open link once the bill is paid another way (cash, UPI, card). */
export async function cancelPaymentLink(bill) {
  if (!env.razorpay.configured || !bill.gatewayLinkId) return;
  await rzp('POST', `/payment_links/${bill.gatewayLinkId}/cancel`).catch(() => {});
}

/** Has the link been paid? (Payment links get their order id only after creation.) */
async function checkLink(bill) {
  const link = await rzp('GET', `/payment_links/${bill.gatewayLinkId}`);
  if (link.order_id && link.order_id !== bill.gatewayLinkOrderId) {
    await Bill.update({ gatewayLinkOrderId: link.order_id }, { where: { id: bill.id } });
    bill.gatewayLinkOrderId = link.order_id;
  }
  if (link.status !== 'paid' && link.amount_paid <= 0) return false;
  const { changed } = await syncBill(bill);
  return changed;
}

/**
 * Every few seconds, look for paid payment links on unpaid bills. This is what
 * marks a printed-QR bill PAID with no screen open - and it needs no public
 * website (the server asks Razorpay; Razorpay never has to reach the server).
 */
let watcher = null;
export function startPaymentLinkWatcher() {
  if (watcher || !env.razorpay.configured) return;
  let busy = false;
  watcher = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const bills = await Bill.findAll({
        where: {
          paymentStatus: 'PENDING',
          gatewayLinkId: { [Op.ne]: null },
          updatedAt: { [Op.gte]: new Date(Date.now() - 24 * 3600 * 1000) },
        },
        order: [['updatedAt', 'DESC']],
        limit: 25,
      });
      for (const b of bills) {
        await checkLink(b).catch((err) => console.warn('[razorpay] link check', b.billNumber, err.message));
      }
    } finally {
      busy = false;
    }
  }, 6000);
  watcher.unref?.();
}

/** Razorpay → our server notification (production; needs a public URL + webhook secret). */
export async function handleWebhook(rawBody, signature) {
  if (!env.razorpay.webhookSecret) throw new HttpError(404, 'Webhook not configured');
  const expected = crypto.createHmac('sha256', env.razorpay.webhookSecret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signature || ''));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new HttpError(400, 'Bad webhook signature');

  const event = JSON.parse(rawBody.toString('utf8'));
  const payment = event?.payload?.payment?.entity;
  if (!payment || !['payment.captured', 'order.paid'].includes(event.event)) return;
  const bill = await Bill.findOne({ where: { gatewayOrderId: payment.order_id } });
  if (!bill) return;
  try {
    await applyCapturedPayment(bill.id, payment);
  } catch (err) {
    console.warn('[razorpay] webhook for', payment.id, ':', err.message);
  }
}
