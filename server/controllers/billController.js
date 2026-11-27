import { Op } from 'sequelize';
import { Bill, CafeTable, Order, Payment, PAYMENT_STATUSES } from '../models/index.js';
import { readSession } from '../middleware/auth.js';
import {
  claimUpiPayment,
  createTableBill,
  upiPaymentFor,
  customerOwnsBill,
  getOrCreateIndividualBill,
  loadBill,
  markBillPaid,
  serializeBill,
  writeBillPdf,
} from '../services/billService.js';
import QRCode from 'qrcode';
import { cancelPaymentLink, createGatewayOrder, paymentLinkFor, razorpayStatus, syncBill, verifyPayment } from '../services/razorpayService.js';
import { emitDisplay } from '../sockets/orderSocket.js';
import { dateRange, HttpError } from '../utils/http.js';
import { idParam, int, oneOf } from '../utils/validate.js';

async function findAccessibleBill(req) {
  const bill = await loadBill(idParam(req.params.id));
  if (!bill || (!req.user && !customerOwnsBill(bill, readSession(req)))) throw new HttpError(404, 'Bill not found');
  return bill;
}

export async function list(req, res) {
  const q = req.query;
  const where = {};
  if (q.paymentStatus) where.paymentStatus = oneOf(q.paymentStatus, 'Payment status', PAYMENT_STATUSES);
  if (q.type) where.type = oneOf(q.type, 'Type', ['INDIVIDUAL', 'TABLE']);
  if (q.tableId) where.tableId = int(q.tableId, 'Table', { min: 1 });
  const { from, to } = dateRange(q);
  if (from || to) where.issuedAt = { ...(from && { [Op.gte]: from }), ...(to && { [Op.lt]: to }) };

  const bills = await Bill.findAll({
    where,
    include: [
      { model: CafeTable, as: 'table', attributes: ['id', 'tableNumber'] },
      { model: Order, as: 'orders', attributes: ['id', 'orderNumber'], through: { attributes: [] } },
      { model: Payment, as: 'payments', attributes: ['id', 'gateway', 'transactionId'] },
    ],
    order: [['issuedAt', 'DESC']],
  });
  res.json({ bills: bills.slice(0, int(q.limit, 'Limit', { min: 1, max: 500 }) || 200) });
}

/** Body: { tableId } for a combined table bill, or { orderId } for one order. */
export async function create(req, res) {
  const body = req.body || {};
  let bill;
  if (body.tableId !== undefined) bill = await createTableBill(int(body.tableId, 'Table', { required: true, min: 1 }), req.user);
  else if (body.orderId !== undefined) bill = await getOrCreateIndividualBill(int(body.orderId, 'Order', { required: true, min: 1 }), req.user);
  else throw new HttpError(400, 'Send a tableId or an orderId');
  res.status(201).json({ bill: serializeBill(bill) });
}

export async function get(req, res) {
  const bill = await findAccessibleBill(req);
  res.json({ bill: serializeBill(bill, { forCustomer: !req.user }) });
}

export async function pdf(req, res) {
  const bill = await findAccessibleBill(req);
  await writeBillPdf(bill, res);
}

/** UPI QR + deep link for this bill (customer who owns it, or staff at the counter). */
export async function upi(req, res) {
  const bill = await findAccessibleBill(req);
  res.json({ upi: await upiPaymentFor(bill) });
}

export async function upiClaim(req, res) {
  const bill = await claimUpiPayment(idParam(req.params.id), req.sessionId, req.body);
  res.json({ bill: serializeBill(bill, { forCustomer: true }) });
}

// ---- Razorpay (customer who owns the bill, or staff)
export async function razorpayOrder(req, res) {
  const bill = await findAccessibleBill(req);
  res.json({ checkout: await createGatewayOrder(bill) });
}

export async function razorpayVerify(req, res) {
  const bill = await findAccessibleBill(req);
  const paid = await verifyPayment(bill, req.body);
  res.json({ bill: serializeBill(paid, { forCustomer: !req.user }) });
}

export async function razorpaySync(req, res) {
  const bill = await findAccessibleBill(req);
  const { bill: latest, changed } = await syncBill(bill);
  res.json({ bill: serializeBill(latest, { forCustomer: !req.user }), changed });
}

/**
 * QR to pay this bill: a Razorpay payment link (confirmed automatically), or -
 * if Razorpay isn't set up - the café UPI QR (staff confirm).
 */
async function payQrFor(bill) {
  const status = await razorpayStatus();
  if (status.enabled) {
    const url = await paymentLinkFor(bill);
    return {
      kind: 'LINK',
      url,
      qrDataUrl: await QRCode.toDataURL(url, { width: 560, margin: 2, errorCorrectionLevel: 'M' }),
      amount: bill.total,
      billNumber: bill.billNumber,
      autoConfirm: true,
      testMode: status.testMode,
    };
  }
  const upi = await upiPaymentFor(bill);
  return { kind: 'UPI', url: upi.url, qrDataUrl: upi.qrDataUrl, amount: bill.total, billNumber: bill.billNumber, autoConfirm: false };
}

export async function payQr(req, res) {
  const bill = await findAccessibleBill(req);
  res.json({ qr: await payQrFor(bill) });
}

/** Staff: show this bill's pay QR on the customer display. */
export async function showOnDisplay(req, res) {
  const bill = await loadBill(idParam(req.body?.billId));
  if (!bill) throw new HttpError(404, 'Bill not found');
  if (bill.paymentStatus === 'PAID') throw new HttpError(409, 'This bill is already paid');
  const qr = await payQrFor(bill);
  emitDisplay('display:show', {
    billId: bill.id,
    billNumber: bill.billNumber,
    tableNumber: bill.table?.tableNumber,
    items: bill.orders.flatMap((o) => o.items.map((i) => ({ name: i.productName, qty: i.weightLabel || (i.weightGrams ? null : i.quantity), total: i.totalPrice }))),
    total: bill.total,
    qr,
    by: req.user.name,
  });
  res.json({ ok: true, qr });
}

export async function clearDisplay(req, res) {
  emitDisplay('display:clear', {});
  res.json({ ok: true });
}

export async function pay(req, res) {
  const bill = await markBillPaid(idParam(req.params.id), req.body, req.user);
  // Paid at the counter: close any open pay-link QR so it can't be paid twice.
  cancelPaymentLink(bill);
  res.json({ bill: serializeBill(bill) });
}
