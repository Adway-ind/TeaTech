import { Op } from 'sequelize';
import {
  sequelize,
  Product,
  Purchase,
  PurchaseItem,
  PurchasePayment,
  PURCHASE_KINDS,
  Supplier,
  SUPPLIER_PAY_METHODS,
  User,
} from '../models/index.js';
import { HttpError, round2 } from '../utils/http.js';
import { GSTIN_PATTERN } from '../utils/gst.js';
import { idParam, int, num, oneOf, str } from '../utils/validate.js';
import { getSettings } from './settingsService.js';

export const GST_RATES = [0, 0.25, 3, 5, 12, 18, 28, 40];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const dateField = (v, field, { required = false } = {}) => {
  if (v === undefined || v === null || v === '') {
    if (required) throw new HttpError(400, `${field} is required`);
    return null;
  }
  if (!ISO_DATE.test(String(v))) throw new HttpError(400, `${field} must be a date like 2026-11-25`);
  return String(v);
};

export const purchaseInclude = [
  { model: PurchaseItem, as: 'items', include: [{ model: Product, as: 'product', attributes: ['id', 'name', 'sellBy', 'trackStock', 'stockQty'] }] },
  { model: PurchasePayment, as: 'payments', include: [{ model: User, as: 'creator', attributes: ['id', 'name'] }] },
  { model: Supplier, as: 'supplier', attributes: ['id', 'name', 'gstin', 'phone'] },
  { model: User, as: 'creator', attributes: ['id', 'name'] },
];

export const loadPurchase = (id, transaction) =>
  Purchase.findByPk(id, {
    include: purchaseInclude,
    order: [
      [{ model: PurchaseItem, as: 'items' }, 'id', 'ASC'],
      [{ model: PurchasePayment, as: 'payments' }, 'id', 'ASC'],
    ],
    transaction,
  });

// ------------------------------------------------------------- suppliers ----
export function supplierFields(b, partial) {
  const gstin = str(typeof b.gstin === 'string' ? b.gstin.toUpperCase().replace(/\s/g, '') : b.gstin, 'GSTIN', {
    max: 15,
    pattern: GSTIN_PATTERN,
    patternMessage: 'GSTIN must be 15 characters, like 32ABCDE1234F1Z5 (leave empty for an unregistered supplier)',
  });
  const out = {
    name: str(b.name, 'Supplier name', { required: !partial, max: 120 }),
    phone: str(b.phone, 'Phone', { max: 20 }),
    gstin,
    address: str(b.address, 'Address', { max: 500 }),
    notes: str(b.notes, 'Notes', { max: 255 }),
    status: oneOf(b.status, 'Status', ['ACTIVE', 'INACTIVE']),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

/** Suppliers with what the café still owes each of them. */
export async function listSuppliers() {
  const suppliers = await Supplier.findAll({ order: [['name', 'ASC']] });
  const dues = await Purchase.findAll({
    attributes: ['supplierId', [sequelize.fn('SUM', sequelize.literal('total - paid_amount')), 'due'], [sequelize.fn('COUNT', sequelize.col('id')), 'bills']],
    group: ['supplierId'],
    raw: true,
  });
  const byId = new Map(dues.map((d) => [d.supplierId, d]));
  return suppliers.map((s) => ({ ...s.toJSON(), due: round2(Number(byId.get(s.id)?.due || 0)), purchases: Number(byId.get(s.id)?.bills || 0) }));
}

// ------------------------------------------------------------- the maths ----
/**
 * Work out each line and the bill totals the way a supplier's tax invoice does:
 * taxable value + GST per line; CGST + SGST (same state) or IGST (other state).
 */
export function computePurchase(lines, { interState, pricesIncludeTax, roundOff = 0 }) {
  const items = lines.map((l) => {
    const amount = Number(l.quantity) * Number(l.rate);
    const r = Number(l.gstRate) || 0;
    const taxableValue = round2(pricesIncludeTax ? amount / (1 + r / 100) : amount);
    const taxAmount = round2(pricesIncludeTax ? amount - taxableValue : (taxableValue * r) / 100);
    return { ...l, gstRate: r, taxableValue, taxAmount, total: round2(taxableValue + taxAmount) };
  });
  const taxable = round2(items.reduce((s, i) => s + i.taxableValue, 0));
  const tax = round2(items.reduce((s, i) => s + i.taxAmount, 0));
  // CGST and SGST are equal halves of each line's tax
  const cgst = interState ? 0 : round2(items.reduce((s, i) => s + round2(i.taxAmount / 2), 0));
  const sgst = interState ? 0 : round2(tax - cgst);
  const igst = interState ? tax : 0;
  return { items, taxable, cgst, sgst, igst, roundOff: round2(roundOff), total: round2(taxable + tax + Number(roundOff || 0)) };
}

/** State code from a GSTIN (first two digits), e.g. 32 = Kerala. */
const stateOf = (gstin) => (gstin ? gstin.slice(0, 2) : null);

async function readPurchase(body) {
  const settings = await getSettings();
  const supplierId = body.supplierId === null || body.supplierId === '' || body.supplierId === undefined ? null : idParam(body.supplierId);
  const supplier = supplierId ? await Supplier.findByPk(supplierId) : null;
  if (supplierId && !supplier) throw new HttpError(400, 'Choose a valid supplier');
  const supplierName = supplier ? supplier.name : str(body.supplierName, 'Supplier name', { required: true, max: 120 });
  // one-off shop: its GSTIN may be typed on the bill itself (supermarket / wholesale receipts)
  const supplierGstin = supplier
    ? supplier.gstin
    : str(typeof body.supplierGstin === 'string' ? body.supplierGstin.toUpperCase().replace(/\s/g, '') : body.supplierGstin, 'Shop GSTIN', {
        max: 15,
        pattern: GSTIN_PATTERN,
        patternMessage: 'Shop GSTIN must be 15 characters, like 32ABCDE1234F1Z5 (leave empty if the bill has none)',
      }) || null;

  const invoiceDate = dateField(body.invoiceDate, 'Invoice date', { required: true });
  const invoiceNumber = str(body.invoiceNumber, 'Supplier invoice number', { max: 40 });
  // Other state if the two GSTINs start with different state codes; staff can override.
  const autoInter = !!(supplierGstin && settings.gstin && stateOf(supplierGstin) !== stateOf(settings.gstin));
  const interState = body.interState === undefined || body.interState === null ? autoInter : !!body.interState;
  const pricesIncludeTax = !!body.pricesIncludeTax;
  const roundOff = num(body.roundOff, 'Round off', { min: -100, max: 100 }) ?? 0;

  if (!Array.isArray(body.items) || !body.items.length) throw new HttpError(400, 'Add at least one item');
  if (body.items.length > 200) throw new HttpError(400, 'Too many lines on one purchase');
  const productIds = body.items.map((l) => l.productId).filter(Boolean).map(Number);
  const products = new Map((await Product.findAll({ where: { id: productIds } })).map((p) => [p.id, p]));

  const lines = body.items.map((l, i) => {
    const row = `Line ${i + 1}`;
    const kind = oneOf(l.kind, `${row} type`, PURCHASE_KINDS, { required: true });
    const productId = l.productId ? int(l.productId, `${row} product`, { min: 1 }) : null;
    const product = productId ? products.get(productId) : null;
    if (productId && !product) throw new HttpError(400, `${row}: that product no longer exists`);
    if (kind === 'STOCK' && !product) throw new HttpError(400, `${row}: choose which product this stock is for`);
    const quantity = num(l.quantity, `${row} quantity`, { required: true, min: 0.001, max: 1000000 });
    const rate = num(l.rate, `${row} rate`, { required: true, min: 0, max: 10000000 });
    // An unregistered supplier can't charge GST.
    const gstRate = supplierGstin ? Number(oneOf(String(l.gstRate ?? 0), `${row} GST %`, GST_RATES.map(String)) ?? 0) : 0;
    const unit = product ? stockUnit(product) : str(l.unit, `${row} unit`, { max: 12 }) || 'pcs';
    return {
      kind,
      productId,
      name: product ? product.name : str(l.name, `${row} item name`, { required: true, max: 120 }),
      hsn: str(l.hsn, `${row} HSN`, { max: 10, pattern: /^[0-9]{4,8}$/, patternMessage: `${row}: HSN code is 4 to 8 digits` }) || product?.hsn || null,
      quantity,
      unit,
      rate,
      gstRate,
    };
  });
  const totals = computePurchase(lines, { interState, pricesIncludeTax, roundOff });
  return {
    head: {
      supplierId,
      supplierName,
      supplierGstin,
      invoiceNumber,
      invoiceDate,
      interState,
      pricesIncludeTax,
      notes: str(body.notes, 'Notes', { max: 500 }),
      taxable: totals.taxable,
      cgst: totals.cgst,
      sgst: totals.sgst,
      igst: totals.igst,
      roundOff: totals.roundOff,
      total: totals.total,
    },
    items: totals.items,
    products,
  };
}

/** Unit a product's stock is bought in: pieces, kg (weight) or L (volume). */
const stockUnit = (p) => (p.sellBy === 'WEIGHT' ? 'kg' : p.sellBy === 'VOLUME' ? 'L' : 'pcs');

/** Add a stock line to its product (kg / L are kept in g / ml). Returns what was added. */
async function addStock(item, product, transaction) {
  if (item.kind !== 'STOCK' || !product?.trackStock) return 0;
  const add = Math.round(item.quantity * (product.sellBy === 'PIECE' ? 1 : 1000));
  if (add > 0) await Product.increment({ stockQty: add }, { where: { id: product.id }, transaction });
  return add;
}

/** Take back the stock a purchase added (never below zero - some of it may already be sold). */
async function removeStock(purchaseId, transaction) {
  const items = await PurchaseItem.findAll({ where: { purchaseId, stockAdded: { [Op.gt]: 0 } }, transaction });
  for (const it of items) {
    await Product.update(
      { stockQty: sequelize.literal(`GREATEST(stock_qty - ${Number(it.stockAdded)}, 0)`) },
      { where: { id: it.productId }, transaction },
    );
  }
}

function paymentState(total, paid) {
  if (paid <= 0) return 'UNPAID';
  return paid + 0.004 >= total ? 'PAID' : 'PARTIAL';
}

function readPayment(b, user, due) {
  const amount = num(b.amount, 'Amount paid', { required: true, min: 0.01, max: 10000000 });
  if (amount > round2(due) + 0.004) throw new HttpError(400, `That is more than the ${round2(due)} still due`);
  return {
    amount: round2(amount),
    method: oneOf(b.method, 'Paid by', SUPPLIER_PAY_METHODS) || 'CASH',
    paidOn: dateField(b.paidOn, 'Payment date') || new Date().toISOString().slice(0, 10),
    reference: str(b.reference, 'Reference', { max: 100 }),
    createdBy: user?.id ?? null,
  };
}

// --------------------------------------------------------------- actions ----
export async function createPurchase(body, user) {
  const { head, items, products } = await readPurchase(body || {});
  const id = await sequelize.transaction(async (transaction) => {
    const purchase = await Purchase.create({ ...head, createdBy: user?.id ?? null }, { transaction });
    for (const it of items) {
      const stockAdded = await addStock(it, products.get(it.productId), transaction);
      await PurchaseItem.create({ ...it, purchaseId: purchase.id, stockAdded }, { transaction });
    }
    // "Paid now" on the form = first payment
    const paidNow = Number(body?.paidNow || 0);
    if (paidNow > 0) {
      const p = readPayment({ amount: paidNow, method: body.paidMethod, paidOn: body.paidOn || head.invoiceDate, reference: body.paidReference }, user, head.total);
      await PurchasePayment.create({ ...p, purchaseId: purchase.id }, { transaction });
      await purchase.update({ paidAmount: p.amount, paymentStatus: paymentState(head.total, p.amount) }, { transaction });
    }
    return purchase.id;
  });
  return loadPurchase(id);
}

export async function updatePurchase(id, body, user) {
  const { head, items, products } = await readPurchase(body || {});
  await sequelize.transaction(async (transaction) => {
    const purchase = await Purchase.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!purchase) throw new HttpError(404, 'Purchase not found');
    // undo the old lines' stock, then apply the new lines
    await removeStock(id, transaction);
    await PurchaseItem.destroy({ where: { purchaseId: id }, transaction });
    for (const it of items) {
      const stockAdded = await addStock(it, products.get(it.productId), transaction);
      await PurchaseItem.create({ ...it, purchaseId: id, stockAdded }, { transaction });
    }
    if (Number(purchase.paidAmount) > head.total + 0.004) {
      throw new HttpError(400, `Already paid ${purchase.paidAmount} - the bill total can't be less than that`);
    }
    await purchase.update({ ...head, paymentStatus: paymentState(head.total, Number(purchase.paidAmount)) }, { transaction });
  });
  return loadPurchase(id);
}

export async function deletePurchase(id) {
  await sequelize.transaction(async (transaction) => {
    const purchase = await Purchase.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!purchase) throw new HttpError(404, 'Purchase not found');
    await removeStock(id, transaction);
    await PurchasePayment.destroy({ where: { purchaseId: id }, transaction });
    await PurchaseItem.destroy({ where: { purchaseId: id }, transaction });
    await purchase.destroy({ transaction });
  });
}

export async function addPurchasePayment(id, body, user) {
  await sequelize.transaction(async (transaction) => {
    const purchase = await Purchase.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!purchase) throw new HttpError(404, 'Purchase not found');
    const due = Number(purchase.total) - Number(purchase.paidAmount);
    if (due <= 0.004) throw new HttpError(409, 'This purchase is already fully paid');
    const p = readPayment(body || {}, user, due);
    await PurchasePayment.create({ ...p, purchaseId: id }, { transaction });
    const paid = round2(Number(purchase.paidAmount) + p.amount);
    await purchase.update({ paidAmount: paid, paymentStatus: paymentState(Number(purchase.total), paid) }, { transaction });
  });
  return loadPurchase(id);
}

export async function deletePurchasePayment(id, paymentId) {
  await sequelize.transaction(async (transaction) => {
    const purchase = await Purchase.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!purchase) throw new HttpError(404, 'Purchase not found');
    const pay = await PurchasePayment.findOne({ where: { id: paymentId, purchaseId: id }, transaction });
    if (!pay) throw new HttpError(404, 'Payment not found');
    await pay.destroy({ transaction });
    const paid = round2(Math.max(0, Number(purchase.paidAmount) - Number(pay.amount)));
    await purchase.update({ paidAmount: paid, paymentStatus: paymentState(Number(purchase.total), paid) }, { transaction });
  });
  return loadPurchase(id);
}

/** ?from&to (invoice dates) &supplierId &status=UNPAID|PARTIAL|PAID|DUE &q */
export async function listPurchases(query) {
  const where = {};
  const from = dateField(query.from, 'From date');
  const to = dateField(query.to, 'To date');
  if (from || to) where.invoiceDate = { ...(from && { [Op.gte]: from }), ...(to && { [Op.lte]: to }) };
  if (query.supplierId) where.supplierId = idParam(query.supplierId);
  if (query.status === 'DUE') where.paymentStatus = { [Op.ne]: 'PAID' };
  else if (query.status) where.paymentStatus = oneOf(query.status, 'Status', ['UNPAID', 'PARTIAL', 'PAID']);
  if (query.q) {
    const like = `%${String(query.q).slice(0, 60)}%`;
    where[Op.or] = [{ supplierName: { [Op.like]: like } }, { invoiceNumber: { [Op.like]: like } }];
  }
  const rows = await Purchase.findAll({
    where,
    include: [{ model: PurchaseItem, as: 'items', attributes: ['id', 'kind'] }],
    order: [['invoiceDate', 'DESC'], ['id', 'DESC']],
    limit: 500,
  });
  return rows.map((p) => {
    const j = p.toJSON();
    return { ...j, itemCount: j.items.length, items: undefined, due: round2(j.total - j.paidAmount) };
  });
}
