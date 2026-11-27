import { Op } from 'sequelize';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import {
  sequelize,
  Bill,
  BillOrder,
  CafeTable,
  InvoiceCounter,
  Order,
  OrderItem,
  Payment,
  PAYMENT_METHODS,
  User,
} from '../models/index.js';
import { emitBillUpdated, emitOrderUpdated } from '../sockets/orderSocket.js';
import { HttpError, round2 } from '../utils/http.js';
import { financialYear, splitGst } from '../utils/gst.js';
import { num, oneOf, str } from '../utils/validate.js';
import { fmtAmount, PRICE_UNITS } from '../utils/units.js';
import { loadOrder, serializeOrder } from './orderService.js';
import { getSettings } from './settingsService.js';
import { activeSeason, publicSeason } from './seasonService.js';

export const billInclude = [
  {
    model: Order,
    as: 'orders',
    through: { attributes: [] },
    attributes: ['id', 'orderNumber', 'orderType', 'customerSessionId', 'status', 'subtotal', 'discount', 'tax', 'total', 'taxRate', 'taxInclusive', 'taxableAmount', 'roundOff', 'taxBreakdown', 'paymentStatus', 'createdAt'],
    include: [{ model: OrderItem, as: 'items' }],
  },
  { model: CafeTable, as: 'table', attributes: ['id', 'tableNumber'] },
  { model: Payment, as: 'payments', include: [{ model: User, as: 'receiver', attributes: ['id', 'name'] }] },
  { model: User, as: 'creator', attributes: ['id', 'name'] },
];

const billSort = [
  [{ model: Order, as: 'orders' }, 'id', 'ASC'],
  [{ model: Order, as: 'orders' }, { model: OrderItem, as: 'items' }, 'id', 'ASC'],
];

export function loadBill(id) {
  return Bill.findByPk(id, { include: billInclude, order: billSort });
}

export function serializeBill(bill, { forCustomer = false } = {}) {
  const b = bill.toJSON();
  if (forCustomer) {
    b.orders = b.orders.map(({ customerSessionId, ...o }) => o);
    b.payments = b.payments.map(({ receiver, receivedBy, ...p }) => p);
    delete b.creator;
  }
  return b;
}

export function customerOwnsBill(bill, sessionId) {
  return !!sessionId && bill.orders.some((o) => o.customerSessionId === sessionId);
}

async function finishBill(billId, extra = {}) {
  const bill = await loadBill(billId);
  emitBillUpdated({ ...bill.toJSON(), ...extra });
  return bill;
}

/**
 * Give a new bill its invoice number.
 * Year-wise numbering: INV/26-27/0001, counting again from 1 every April (India time).
 * The counter row is locked, so two bills made at the same moment never share a number.
 * Otherwise the original style: INV + 10000 + bill id.
 */
async function numberBill(bill, settings, transaction) {
  if (settings.fyInvoiceNumbers) {
    const fy = financialYear(bill.issuedAt || new Date());
    let counter = await InvoiceCounter.findByPk(fy, { transaction, lock: transaction.LOCK.UPDATE });
    if (!counter) {
      try {
        counter = await InvoiceCounter.create({ fy, last: 0 }, { transaction });
      } catch (err) {
        if (err?.name !== 'SequelizeUniqueConstraintError') throw err;
        counter = await InvoiceCounter.findByPk(fy, { transaction, lock: transaction.LOCK.UPDATE });
      }
    }
    counter.last += 1;
    await counter.save({ transaction });
    bill.fy = fy;
    bill.billNumber = `${settings.invoicePrefix}/${fy}/${String(counter.last).padStart(4, '0')}`;
  } else {
    bill.billNumber = `${settings.invoicePrefix}${10000 + bill.id}`;
  }
  await bill.save({ transaction });
}

/** Add up the per-rate tax of several orders (combined table bill). */
function mergeBreakdowns(orders) {
  const groups = new Map();
  for (const o of orders) {
    for (const g of taxGroups(o)) {
      const key = `${g.rate}|${g.inclusive}`;
      const t = groups.get(key) || { rate: g.rate, inclusive: g.inclusive, taxable: 0, tax: 0 };
      t.taxable = round2(t.taxable + g.taxable);
      t.tax = round2(t.tax + g.tax);
      groups.set(key, t);
    }
  }
  return [...groups.values()].sort((a, b) => a.rate - b.rate || a.inclusive - b.inclusive);
}

/** Per-rate tax of an order or bill; older records (one rate, no breakdown) become a single group. */
export function taxGroups(doc) {
  if (doc.taxBreakdown?.length) return doc.taxBreakdown;
  return Number(doc.tax) > 0 ? [{ rate: Number(doc.taxRate), inclusive: !!doc.taxInclusive, taxable: Number(doc.taxableAmount), tax: Number(doc.tax) }] : [];
}

/** The bill for a single order. Created once the order is delivered. */
export async function getOrCreateIndividualBill(orderId, user) {
  const billId = await sequelize.transaction(async (transaction) => {
    const order = await Order.findByPk(orderId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!order) throw new HttpError(404, 'Order not found');

    const link = await BillOrder.findOne({
      where: { orderId },
      include: [{ model: Bill, where: { type: 'INDIVIDUAL' }, attributes: ['id'] }],
      transaction,
    });
    if (link) return link.billId;

    if (order.status === 'CANCELLED') throw new HttpError(409, 'This order was cancelled, so there is no bill');
    if (order.status !== 'DELIVERED') throw new HttpError(409, 'The bill will be ready once your order is delivered');

    const settings = await getSettings();
    const bill = await Bill.create(
      {
        type: 'INDIVIDUAL',
        tableId: order.tableId,
        subtotal: order.subtotal,
        discount: order.discount,
        tax: order.tax,
        total: order.total,
        taxRate: order.taxRate,
        taxInclusive: order.taxInclusive,
        taxableAmount: order.taxableAmount,
        roundOff: order.roundOff,
        taxBreakdown: order.taxBreakdown,
        paymentStatus: order.paymentStatus === 'PAID' ? 'PAID' : 'PENDING',
        createdBy: user?.id ?? null,
        issuedAt: new Date(),
      },
      { transaction },
    );
    await numberBill(bill, settings, transaction);
    await BillOrder.create({ billId: bill.id, orderId: order.id }, { transaction });
    return bill.id;
  });
  return finishBill(billId);
}

/** One bill for every delivered, unpaid order at a table. */
export async function createTableBill(tableId, user) {
  const billId = await sequelize.transaction(async (transaction) => {
    const table = await CafeTable.findByPk(tableId, { transaction });
    if (!table) throw new HttpError(404, 'Table not found');

    const orders = await Order.findAll({
      where: { tableId, status: 'DELIVERED', paymentStatus: 'PENDING' },
      order: [['id', 'ASC']],
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
    if (!orders.length) throw new HttpError(409, `Table ${table.tableNumber} has no delivered, unpaid orders to bill`);

    // An older unpaid table bill is now out of date - replace it.
    const stale = await Bill.findAll({
      where: { tableId, type: 'TABLE', paymentStatus: 'PENDING' },
      attributes: ['id'],
      transaction,
    });
    if (stale.length) {
      const staleIds = stale.map((b) => b.id);
      await BillOrder.destroy({ where: { billId: staleIds }, transaction });
      await Bill.destroy({ where: { id: staleIds }, transaction });
    }

    const sum = (k) => round2(orders.reduce((s, o) => s + Number(o[k]), 0));
    const settings = await getSettings();
    // rate and inclusive/exclusive come from the orders themselves (they keep the rules they were placed under)
    const taxed = orders.find((o) => Number(o.taxRate) > 0) || orders[0];
    const bill = await Bill.create(
      {
        type: 'TABLE',
        tableId,
        subtotal: sum('subtotal'),
        discount: sum('discount'),
        tax: sum('tax'),
        total: sum('total'),
        taxRate: taxed.taxRate,
        taxInclusive: taxed.taxInclusive,
        taxableAmount: sum('taxableAmount'),
        roundOff: sum('roundOff'),
        taxBreakdown: mergeBreakdowns(orders),
        createdBy: user?.id ?? null,
        issuedAt: new Date(),
      },
      { transaction },
    );
    await numberBill(bill, settings, transaction);
    await BillOrder.bulkCreate(orders.map((o) => ({ billId: bill.id, orderId: o.id })), { transaction });
    return bill.id;
  });
  return finishBill(billId);
}

/**
 * Record a payment against a bill.
 * Staff: user = the staff member. Gateway: user = null, options.gateway = 'RAZORPAY'.
 */
export async function markBillPaid(billId, body, user, { gateway = null } = {}) {
  const method = oneOf(body?.paymentMethod, 'Payment method', PAYMENT_METHODS, { required: true });
  const transactionId = str(body?.transactionId, 'Transaction ID', { max: 100 }) || null;
  // Cash: optional amount handed over, to work out and record the change
  const cashReceived = method === 'CASH' && body?.cashReceived !== undefined && body?.cashReceived !== null && body?.cashReceived !== ''
    ? num(body.cashReceived, 'Cash received', { min: 0, max: 1000000 })
    : null;
  let orderIds = [];

  await sequelize.transaction(async (transaction) => {
    const bill = await Bill.findByPk(billId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!bill) throw new HttpError(404, 'Bill not found');
    if (bill.paymentStatus === 'PAID') throw new HttpError(409, 'This bill is already paid');

    orderIds = (await BillOrder.findAll({ where: { billId }, transaction })).map((l) => l.orderId);
    const orders = await Order.findAll({ where: { id: orderIds }, transaction, lock: transaction.LOCK.UPDATE });
    if (orders.some((o) => o.paymentStatus === 'PAID')) {
      throw new HttpError(409, 'Some orders on this bill were already paid on another bill. Create a fresh bill.');
    }
    if (orders.some((o) => o.status === 'CANCELLED')) {
      throw new HttpError(409, 'This bill contains a cancelled order. Create a fresh bill.');
    }

    if (cashReceived !== null && cashReceived < bill.total) {
      throw new HttpError(400, `Cash received is less than the bill - ${round2(bill.total - cashReceived)} short`);
    }

    const now = new Date();
    await Payment.create(
      {
        billId,
        paymentMethod: method,
        transactionId,
        amount: bill.total,
        cashReceived,
        changeGiven: cashReceived === null ? null : round2(cashReceived - bill.total),
        status: 'PAID',
        paidAt: now,
        receivedBy: user?.id ?? null,
        gateway,
      },
      { transaction },
    );
    await bill.update({ paymentStatus: 'PAID', paymentMethod: method, paidAt: now }, { transaction });
    await Order.update({ paymentStatus: 'PAID' }, { where: { id: orderIds }, transaction });

    // Keep other bills that share these orders consistent.
    const otherLinks = await BillOrder.findAll({
      where: { orderId: orderIds, billId: { [Op.ne]: billId } },
      transaction,
    });
    for (const otherId of new Set(otherLinks.map((l) => l.billId))) {
      const other = await Bill.findByPk(otherId, { transaction });
      if (!other || other.paymentStatus !== 'PENDING') continue;
      const ids = (await BillOrder.findAll({ where: { billId: otherId }, transaction })).map((l) => l.orderId);
      const stillUnpaid = await Order.count({ where: { id: ids, paymentStatus: { [Op.ne]: 'PAID' } }, transaction });
      if (stillUnpaid === 0) {
        await other.update({ paymentStatus: 'PAID', paymentMethod: method, paidAt: now }, { transaction });
      } else {
        // a combined bill that is now partly paid is out of date
        await BillOrder.destroy({ where: { billId: otherId }, transaction });
        await other.destroy({ transaction });
      }
    }
  });

  for (const id of orderIds) emitOrderUpdated(serializeOrder(await loadOrder(id)));
  return finishBill(billId, gateway ? { paidOnline: true } : {});
}

// ------------------------------------------------------- UPI scan & pay ----

/**
 * Standard UPI payment link + QR for the bill's exact amount. Any UPI app
 * (GPay, PhonePe, Paytm, BHIM…) can scan it. The amount comes from the
 * database, never from the browser.
 */
export async function upiPaymentFor(bill) {
  const settings = await getSettings();
  if (!settings.upiId || !settings.paymentMethods.includes('UPI')) {
    throw new HttpError(409, 'UPI payment is not set up. Ask the admin to add a UPI ID in Settings.');
  }
  if (settings.currency !== 'INR') throw new HttpError(409, 'UPI payments are only possible in INR');
  if (bill.paymentStatus === 'PAID') throw new HttpError(409, 'This bill is already paid');

  return buildUpiPayment({
    upiId: settings.upiId,
    payeeName: settings.upiPayeeName || settings.cafeName,
    amount: bill.total,
    note: `Bill ${bill.billNumber} ${settings.cafeName}`,
    billNumber: bill.billNumber,
  });
}

/**
 * UPI links for one payment.
 *   url   - standard upi:// link (Android opens a "pay with" app chooser; also the QR)
 *   apps  - direct links for iPhone, where upi:// is not handled: GPay, PhonePe, Paytm
 * Only standard fields (pa, pn, am, cu, tn) are used: merchant-only fields
 * such as `tr`/`mc` make GPay and PhonePe reject payments to normal UPI IDs.
 */
export async function buildUpiPayment({ upiId, payeeName, amount, note, billNumber }) {
  const query = new URLSearchParams({
    pa: upiId,
    pn: payeeName.slice(0, 50),
    am: Number(amount).toFixed(2),
    cu: 'INR',
    tn: note.replace(/[^\w .-]/g, '').slice(0, 50),
  })
    .toString()
    .replace(/\+/g, '%20');
  const url = `upi://pay?${query}`;
  return {
    url,
    apps: {
      gpay: `tez://upi/pay?${query}`,
      phonepe: `phonepe://pay?${query}`,
      paytm: `paytmmp://pay?${query}`,
    },
    qrDataUrl: await QRCode.toDataURL(url, { width: 560, margin: 2, errorCorrectionLevel: 'M' }),
    amount: Number(amount),
    upiId,
    payeeName,
    billNumber,
  };
}

/** Customer reports a UPI payment. The bill stays PENDING until staff confirm. */
export async function claimUpiPayment(billId, sessionId, body) {
  const ref = str(body?.transactionId, 'UPI transaction ID', {
    required: true,
    min: 6,
    max: 40,
    pattern: /^[A-Za-z0-9-]+$/,
    patternMessage: 'Enter the UPI transaction / UTR number from your payment app (letters and numbers only)',
  });
  const bill = await loadBill(billId);
  if (!bill || !customerOwnsBill(bill, sessionId)) throw new HttpError(404, 'Bill not found');
  if (bill.paymentStatus === 'PAID') throw new HttpError(409, 'This bill is already paid');
  await bill.update({ upiClaimRef: ref, upiClaimedAt: new Date() });
  return finishBill(bill.id);
}

// -------------------------------------------------------------- PDF bill ----
/** Heading GST law asks for: registered = Tax Invoice, composition scheme = Bill of Supply. */
export const gstTitle = (settings) => ({ REGULAR: 'TAX INVOICE', COMPOSITION: 'BILL OF SUPPLY' })[settings.gstMode] || '';

const currencyLabel = (code) => ({ INR: 'Rs.', USD: '$', EUR: 'EUR', GBP: 'GBP' })[code] || code;

export async function writeBillPdf(bill, res) {
  const settings = await getSettings();
  const cur = (v) => `${currencyLabel(settings.currency)} ${Number(v).toFixed(2)}`;
  const doc = new PDFDocument({ size: 'A5', margin: 36, info: { Title: `Bill ${bill.billNumber}` } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${bill.billNumber}.pdf"`);
  doc.pipe(res);

  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const rule = () => {
    doc.moveDown(0.4);
    doc.moveTo(left, doc.y).lineTo(left + width, doc.y).dash(2, { space: 2 }).strokeColor('#999').stroke().undash();
    doc.moveDown(0.5);
  };
  const row = (l, r, { bold = false, size = 10 } = {}) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
    const y = doc.y;
    doc.text(l, left, y, { width: width - 95 });
    const after = doc.y;
    doc.text(r, left, y, { width, align: 'right' });
    doc.y = Math.max(after, doc.y);
    doc.x = left;
  };

  doc.font('Helvetica-Bold').fontSize(16).text(settings.cafeName, { align: 'center' });
  doc.font('Helvetica').fontSize(8.5).fillColor('#555');
  if (settings.address) doc.text(settings.address, { align: 'center' });
  if (settings.phone) doc.text(`Phone: ${settings.phone}`, { align: 'center' });
  doc.fillColor('#000');
  if (settings.gstin) doc.font('Helvetica-Bold').fontSize(9).text(`GSTIN: ${settings.gstin}`, { align: 'center' });
  const title = gstTitle(settings);
  if (title) doc.moveDown(0.3).font('Helvetica-Bold').fontSize(10).text(title, { align: 'center' });
  doc.moveDown(0.6);
  doc.font('Helvetica-Bold').fontSize(11).text(`TABLE ${bill.table?.tableNumber ?? ''}`, { align: 'center' });
  doc.font('Helvetica').fontSize(9).text(`Bill #${bill.billNumber}`, { align: 'center' });
  doc.text(new Date(bill.issuedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }), { align: 'center' });
  rule();

  const typeLabel = (o) => (o.orderType === 'PARCEL' ? 'PARCEL' : 'Dine-in');
  if (bill.orders.length === 1) {
    doc.font('Helvetica-Bold').fontSize(9).text(typeLabel(bill.orders[0]), { align: 'center' });
    doc.moveDown(0.3);
  }
  // Item | Qty | Rate | Amount columns, like a printed shop bill
  const colX = [left, left + width * 0.5, left + width * 0.62, left + width * 0.8];
  const colW = [width * 0.48, width * 0.12, width * 0.18, width * 0.2];
  const cols = (vals, { bold = false, size = 9.5, color = '#000' } = {}) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(color);
    const y = doc.y;
    let bottom = y;
    vals.forEach((v, i) => {
      doc.text(String(v), colX[i], y, { width: colW[i], align: i === 0 ? 'left' : 'right' });
      bottom = Math.max(bottom, doc.y);
    });
    doc.y = bottom + 2;
    doc.x = left;
    doc.fillColor('#000');
  };
  cols(['Item', 'Qty', 'Rate', 'Amount'], { bold: true, size: 8.5, color: '#555' });
  for (const order of bill.orders) {
    if (bill.orders.length > 1) {
      doc.moveDown(0.2).font('Helvetica-Bold').fontSize(8.5).fillColor('#555').text(`Order ${order.orderNumber} (${typeLabel(order)})`);
      doc.fillColor('#000').moveDown(0.1);
    }
    for (const item of order.items) {
      // measured lines: qty "500 ml", rate "60.00/L"; typed final price: no rate
      const measured = item.weightGrams ? fmtAmount(item.weightGrams, item.measureUnit || 'G') : null;
      const qty = item.weightLabel || measured || String(item.quantity);
      const rate = item.weightLabel || item.manualPrice
        ? ''
        : measured
          ? `${Number(item.unitPrice).toFixed(2)}/${PRICE_UNITS[item.priceUnit || 'KG'].label}`
          : Number(item.unitPrice).toFixed(2);
      cols([item.productName, qty, rate, Number(item.totalPrice).toFixed(2)]);
    }
  }
  rule();
  row('Subtotal', cur(bill.subtotal));
  if (bill.discount) row('Discount', `- ${cur(bill.discount)}`);
  const groups = taxGroups(bill);
  const gst = settings.gstMode === 'REGULAR' && groups.length > 0;
  // tax added on top of the prices (café food when menu prices exclude tax)
  for (const g of groups.filter((x) => !x.inclusive)) {
    if (gst) {
      const { cgst, sgst } = splitGst(g.tax);
      row(`CGST @ ${g.rate / 2}%`, cur(cgst));
      row(`SGST @ ${g.rate / 2}%`, cur(sgst));
    } else row(`${settings.taxLabel || 'Tax'}${g.rate ? ` (${g.rate}%)` : ''}`, cur(g.tax));
  }
  if (Number(bill.roundOff)) row('Round off', `${bill.roundOff > 0 ? '+' : '-'} ${cur(Math.abs(bill.roundOff))}`);
  rule();
  row('TOTAL', cur(bill.total), { bold: true, size: 13 });
  rule();
  row('Payment status', bill.paymentStatus + (bill.paymentMethod ? ` (${bill.paymentMethod})` : ''), { bold: true });
  const included = round2(groups.filter((x) => x.inclusive).reduce((t, x) => t + x.tax, 0));
  if (included) {
    doc.moveDown(0.6).font('Helvetica-Oblique').fontSize(8.5).fillColor('#444')
      .text(`Prices include ${gst ? 'GST' : settings.taxLabel || 'tax'} of ${cur(included)}`, { align: 'center' }).fillColor('#000');
  }
  if (gst) {
    // GST summary, one row per rate, like a printed tax invoice: Tax % | Taxable | CGST | SGST
    const cols4 = [0, 0.22, 0.5, 0.76].map((f) => left + f * width);
    const line = (vals, bold) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5);
      const y = doc.y;
      vals.forEach((v, i) => doc.text(v, cols4[i], y, { width: width * 0.24, lineBreak: false }));
      doc.y = y + 12;
      doc.x = left;
    };
    doc.moveDown(0.8);
    line(['Tax %', 'Taxable', 'CGST', 'SGST'], true);
    for (const g of groups) {
      const { cgst, sgst } = splitGst(g.tax);
      line([`${g.rate}%`, g.taxable.toFixed(2), cgst.toFixed(2), sgst.toFixed(2)]);
    }
    if (groups.length > 1) {
      const sum = (k) => groups.reduce((t, g) => t + (k === 'taxable' ? g.taxable : splitGst(g.tax)[k]), 0).toFixed(2);
      line(['Total', sum('taxable'), sum('cgst'), sum('sgst')], true);
    }
  }
  if (settings.gstMode === 'COMPOSITION') {
    doc.moveDown(0.6).font('Helvetica').fontSize(8).fillColor('#444')
      .text('Composition taxable person, not eligible to collect tax on supplies', { align: 'center' }).fillColor('#000');
  }
  doc.moveDown(1.2);
  // Season greeting (emoji stripped - PDF fonts can't draw them)
  const season = publicSeason(await activeSeason());
  const greeting = season?.greeting.replace(/[^\x20-\x7E]/g, '').trim();
  if (greeting) doc.font('Helvetica-Bold').fontSize(11).text(greeting, { align: 'center' });
  doc.font('Helvetica').fontSize(10).text('Thank you! Visit again.', { align: 'center' });
  // Café's own footer lines (rupee sign and emoji can't be drawn by the PDF font)
  const footer = (settings.billFooter || '').replace('₹', 'Rs.').replace(/[^\x20-\x7E\n]/g, '').trim();
  if (footer) doc.moveDown(0.4).font('Helvetica').fontSize(8.5).fillColor('#444').text(footer, { align: 'center' }).fillColor('#000');
  doc.end();
}
