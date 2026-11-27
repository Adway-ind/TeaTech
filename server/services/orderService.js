import crypto from 'node:crypto';
import { Op } from 'sequelize';
import {
  sequelize,
  Bill,
  CafeTable,
  Category,
  Order,
  OrderItem,
  OrderStatusHistory,
  ORDER_STATUSES,
  ORDER_TYPES,
  Product,
  User,
} from '../models/index.js';
import { CAN_CUSTOM_PRICE } from '../middleware/auth.js';
import { emitOrderNew, emitOrderUpdated } from '../sockets/orderSocket.js';
import { HttpError, round2 } from '../utils/http.js';
import { taxRateOf } from '../utils/gst.js';
import { fmtAmount, measureOf, measuredTotal, minAmount, PRICE_UNITS, priceUnitOf } from '../utils/units.js';
import { int, num, oneOf, str } from '../utils/validate.js';
import { getSettings } from './settingsService.js';
import { activeSeason } from './seasonService.js';

/** Allowed moves for each status. Cancel is possible until delivery. */
export const NEXT_STATUS = {
  PLACED: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['DELIVERED', 'CANCELLED'],
  DELIVERED: [],
  CANCELLED: [],
};

export const orderInclude = [
  { model: OrderItem, as: 'items' },
  { model: CafeTable, as: 'table', attributes: ['id', 'tableNumber'] },
  {
    model: OrderStatusHistory,
    as: 'history',
    include: [{ model: User, as: 'changer', attributes: ['id', 'name'] }],
  },
  { model: User, as: 'acceptedByUser', attributes: ['id', 'name'] }, // the waiter who owns the order
  {
    model: Bill,
    as: 'bills',
    attributes: ['id', 'billNumber', 'type', 'paymentStatus', 'total'],
    through: { attributes: [] },
  },
];

export const orderSort = [
  [{ model: OrderItem, as: 'items' }, 'id', 'ASC'],
  [{ model: OrderStatusHistory, as: 'history' }, 'id', 'ASC'],
];

export function loadOrder(id) {
  return Order.findByPk(id, { include: orderInclude, order: orderSort });
}

export function serializeOrder(order, { forCustomer = false } = {}) {
  const o = order.toJSON ? order.toJSON() : order;
  if (!forCustomer) return o;
  const { customerSessionId, acceptedByUser, ...rest } = o;
  return {
    ...rest,
    history: (rest.history || []).map(({ id, status, createdAt }) => ({ id, status, createdAt })),
  };
}

/**
 * Server-side money maths. The browser's numbers are never trusted.
 * Discount applies to everything; tax only to the taxable part.
 */
export function computeTotals(subtotalRaw, settings, lines = [{ totalPrice: subtotalRaw, taxable: true }]) {
  const subtotal = round2(subtotalRaw);
  const pct = Number(settings.discountPercent || 0);
  const discount = round2((subtotal * pct) / 100);
  const taxOn = settings.taxEnabled !== false && settings.gstMode !== 'COMPOSITION';
  const cafeRate = taxRateOf(settings);

  // Group the lines by GST rate. Café food uses the café rate (added on top, or included when
  // "menu prices include tax" is on); packaged goods with their own rate are MRP = tax included.
  const groups = new Map();
  for (const line of lines) {
    const r = lineTax(line, settings, taxOn, cafeRate);
    line.taxRate = r.rate;
    line.taxInclusive = r.inclusive;
    if (!(r.rate > 0)) continue;
    const key = `${r.rate}|${r.inclusive}`;
    const g = groups.get(key) || { rate: r.rate, inclusive: r.inclusive, base: 0 };
    g.base += Number(line.totalPrice) * (1 - pct / 100);
    groups.set(key, g);
  }
  const breakdown = [...groups.values()]
    .sort((a, b) => a.rate - b.rate || a.inclusive - b.inclusive)
    .map(({ rate, inclusive, base }) => {
      const tax = round2(inclusive ? (base * rate) / (100 + rate) : (base * rate) / 100);
      return { rate, inclusive, taxable: round2(inclusive ? base - tax : base), tax };
    });
  const tax = round2(breakdown.reduce((s, g) => s + g.tax, 0));
  const addedTax = round2(breakdown.filter((g) => !g.inclusive).reduce((s, g) => s + g.tax, 0));
  const exact = round2(subtotal - discount + addedTax);
  // Optional: round the total to a whole rupee and show the difference as "Round off".
  const total = settings.roundOff ? Math.round(exact) : exact;
  return {
    subtotal,
    discount,
    tax,
    total,
    roundOff: round2(total - exact),
    // one rate on the bill: that rate; several: 0 and the breakdown tells the story
    taxRate: breakdown.length === 1 ? breakdown[0].rate : breakdown.length ? 0 : cafeRate,
    taxInclusive: breakdown.length > 0 && breakdown.every((g) => g.inclusive),
    taxableAmount: round2(breakdown.reduce((s, g) => s + g.taxable, 0)),
    taxBreakdown: breakdown,
  };
}

/** GST for one line: its own rate (packaged goods, MRP includes tax) or the café rate. */
function lineTax(line, settings, taxOn, cafeRate) {
  if (!taxOn) return { rate: 0, inclusive: false };
  if (line.ownRate !== null && line.ownRate !== undefined) return { rate: Number(line.ownRate), inclusive: true };
  if (!line.taxable) return { rate: 0, inclusive: false };
  return { rate: cafeRate, inclusive: cafeRate > 0 && !!settings.pricesIncludeTax };
}

/** 250 -> "250 g", 1500 -> "1.5 kg" (kept for older callers) */
export const fmtWeight = (g) => fmtAmount(g, 'G');

/** Rate per priceUnit implied by a typed total, e.g. ₹100 for 250 g -> ₹400 per kg. */
const effectiveRate = (total, priceUnit, amount) => round2((Number(total) * PRICE_UNITS[priceUnit || 'KG'].base) / amount);

/** Amount (g / ml) sent by the browser - `amount`, or `grams` from older screens. */
const amountOf = (it) => {
  const v = it?.amount ?? it?.grams;
  return v === undefined || v === null || v === '' ? null : int(v, 'Amount', { required: true, min: 1, max: 1000000 });
};

/** Is a product sellable right now (status, category, sold-out switch, stock)? */
export const inStock = (p) => !p.trackStock || p.stockQty > 0;

/**
 * Validate cart lines and price them from the database (never from the
 * browser). Shared by customer QR orders and staff counter orders.
 *   staff        - staff screen: counter-only products allowed
 *   allowCustom  - Admin / Counter role: typed-in name + price lines allowed
 */
async function priceItems(items, { staff = false, allowCustom = false } = {}) {
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'The order is empty');
  if (items.length > 50) throw new HttpError(400, 'Too many different items in one order');

  const custom = [];
  const lines = [];
  for (const it of items) {
    if (it?.custom && it.simple) {
      // Simple form: name + weight typed as text + price to charge
      if (!allowCustom) throw new HttpError(403, 'Only admin or counter staff can add items with a typed price');
      const total = num(it.price, 'Price', { required: true, min: 0.01, max: 10000000 });
      custom.push({
        productName: str(it.name, 'Item name', { required: true, max: 120 }),
        weightLabel: str(it.weight, 'Weight', { max: 30 }) || null,
        unitPrice: total,
        quantity: 1,
        weightGrams: null,
        measureUnit: null,
        priceUnit: null,
        manualTotal: total,
        specialInstructions: str(it.specialInstructions, 'Note', { max: 200 }) || null,
      });
      continue;
    }
    if (it?.custom) {
      if (!allowCustom) throw new HttpError(403, 'Only admin or counter staff can add items with a typed price');
      const amount = amountOf(it);
      // measured custom item: priceUnit says g/kg (KG, G) or ml/L (L, ML); default kg
      const priceUnit = amount ? oneOf(it.priceUnit, 'Price unit', Object.keys(PRICE_UNITS)) || 'KG' : null;
      // "weight + final price": staff typed the total to charge
      const total = amount ? num(it.total, 'Price to charge', { min: 0.01, max: 10000000 }) : undefined;
      custom.push({
        productName: str(it.name, 'Item name', { required: true, max: 120 }),
        unitPrice: total ? null : num(it.price, amount ? `Price per ${PRICE_UNITS[priceUnit].label}` : 'Price', { required: true, min: 0.01, max: 10000000 }),
        manualTotal: total ?? null,
        quantity: amount ? 1 : int(it.quantity, 'Quantity', { required: true, min: 1, max: 999 }),
        weightGrams: amount,
        measureUnit: amount ? PRICE_UNITS[priceUnit].measure : null,
        priceUnit,
        specialInstructions: str(it.specialInstructions, 'Note', { max: 200 }) || null,
      });
    } else {
      const amount = amountOf(it);
      const total = amount ? num(it.total, 'Price to charge', { min: 0.01, max: 10000000 }) : undefined;
      if (total && !allowCustom) throw new HttpError(403, 'Only admin or counter staff can type the price to charge');
      lines.push({
        productId: int(it?.productId, 'Product', { required: true, min: 1 }),
        quantity: amount ? 1 : int(it?.quantity, 'Quantity', { required: true, min: 1, max: staff ? 999 : 50 }),
        amount,
        manualTotal: total ?? null,
        specialInstructions: str(it?.specialInstructions, 'Special instructions', { max: 200 }) || null,
      });
    }
  }

  const ids = [...new Set(lines.map((l) => l.productId))];
  const products = ids.length
    ? await Product.findAll({ where: { id: ids }, include: [{ model: Category, as: 'category', attributes: ['status'] }] })
    : [];
  const byId = new Map(products.map((p) => [p.id, p]));
  // Season-only items can't be ordered by customers outside the festival dates.
  const season = staff ? null : await activeSeason();
  const unavailableIds = ids.filter((pid) => {
    const p = byId.get(pid);
    return (
      !p || p.status !== 'ACTIVE' || !p.isAvailable || p.category?.status !== 'ACTIVE' || !inStock(p) || (!staff && p.channel === 'COUNTER') || (!staff && p.seasonId && p.seasonOnly && p.seasonId !== season?.id)
    );
  });
  if (unavailableIds.length) {
    const names = unavailableIds.map((pid) => byId.get(pid)?.name ?? `Item #${pid}`);
    throw new HttpError(409, `Sorry, not available right now: ${names.join(', ')}`, {
      unavailableProductIds: unavailableIds,
    });
  }

  // Weight / volume items need an amount; piece items must not have one.
  for (const l of lines) {
    const p = byId.get(l.productId);
    const measure = measureOf(p);
    if (measure) {
      const pu = priceUnitOf(p);
      const what = measure === 'ML' ? 'quantity (ml / L)' : 'weight';
      if (!l.amount) throw new HttpError(400, `Choose a ${what} for ${p.name}`);
      if (l.amount < minAmount(pu)) throw new HttpError(400, `Minimum for ${p.name} is ${fmtAmount(minAmount(pu), measure)}`);
      // No rate set: the price must be typed at the counter.
      if (!l.manualTotal && !(Number(p.price) > 0)) {
        throw new HttpError(400, `${p.name} has no fixed price - counter staff must enter the price`);
      }
      l.quantity = 1;
    } else if (l.amount) {
      throw new HttpError(400, `${p.name} is sold per piece, not by weight or volume`);
    }
  }

  // Enough stock for the whole order? (measured items: stock is in g / ml)
  const wanted = new Map();
  for (const l of lines) wanted.set(l.productId, (wanted.get(l.productId) || 0) + (l.amount || l.quantity));
  const stockChanges = [];
  for (const [pid, qty] of wanted) {
    const p = byId.get(pid);
    if (!p.trackStock) continue;
    if (p.stockQty < qty) {
      const left = measureOf(p) ? fmtAmount(p.stockQty, measureOf(p)) : p.stockQty;
      throw new HttpError(409, `Only ${left} left of ${p.name}`, { unavailableProductIds: [pid] });
    }
    stockChanges.push({ productId: pid, qty, name: p.name });
  }

  // 4-9. totals
  const settings = await getSettings();
  const itemRows = [
    ...lines.map((l) => {
      const p = byId.get(l.productId);
      const unitPrice = round2(p.price); // per priceUnit for measured items
      const pu = l.amount ? priceUnitOf(p) : null;
      return {
        productId: p.id,
        productName: p.name,
        hsn: p.hsn || null,
        quantity: l.quantity,
        weightGrams: l.amount || null,
        measureUnit: l.amount ? measureOf(p) : null,
        priceUnit: pu,
        // typed final price: keep the effective rate (per kg / L …) for reference
        unitPrice: l.manualTotal ? effectiveRate(l.manualTotal, pu, l.amount) : unitPrice,
        totalPrice: l.manualTotal
          ? round2(l.manualTotal)
          : l.amount
            ? measuredTotal(unitPrice, pu, l.amount)
            : round2(unitPrice * l.quantity),
        manualPrice: !!l.manualTotal,
        specialInstructions: l.specialInstructions,
        isCustom: false,
        taxable: p.channel === 'COUNTER' ? !!settings.counterTaxEnabled : true,
        ownRate: p.gstRate, // packaged goods: own GST rate, MRP includes it
      };
    }),
    ...custom.map(({ manualTotal, ...c }) => ({
      productId: null,
      ...c,
      // measured + typed total: keep the implied rate; simple form: the price itself
      unitPrice: manualTotal && c.weightGrams ? effectiveRate(manualTotal, c.priceUnit, c.weightGrams) : (c.unitPrice ?? manualTotal),
      totalPrice: manualTotal
        ? round2(manualTotal)
        : c.weightGrams
          ? measuredTotal(c.unitPrice, c.priceUnit, c.weightGrams)
          : round2(c.unitPrice * c.quantity),
      manualPrice: !!manualTotal,
      isCustom: true,
      taxable: !!settings.counterTaxEnabled,
    })),
  ];
  const subtotal = itemRows.reduce((s, r) => s + r.totalPrice, 0);
  // sets taxRate / taxInclusive on every row too (saved with the order items)
  const totals = computeTotals(subtotal, settings, itemRows);
  return { itemRows, totals, settings, stockChanges };
}

/** Take stock for an order (inside its transaction); fails if someone else just bought the last ones. */
async function takeStock(stockChanges, transaction) {
  for (const s of stockChanges) {
    const [n] = await Product.update(
      { stockQty: sequelize.literal(`stock_qty - ${Number(s.qty)}`) },
      { where: { id: s.productId, stockQty: { [Op.gte]: s.qty } }, transaction },
    );
    if (!n) throw new HttpError(409, `${s.name} just sold out. Please refresh.`, { unavailableProductIds: [s.productId] });
  }
}

/** Put stock back when an order is cancelled. */
async function returnStock(orderId, transaction) {
  const items = await OrderItem.findAll({ where: { orderId, isCustom: false }, transaction });
  for (const it of items) {
    if (!it.productId) continue;
    await Product.update(
      { stockQty: sequelize.literal(`stock_qty + ${Number(it.weightGrams || it.quantity)}`) },
      { where: { id: it.productId, trackStock: true }, transaction },
    );
  }
}

export async function createOrder({ tableToken, items, sessionId, orderType }) {
  // 1. validate the request shape
  const token = str(tableToken, 'Table', { required: true, max: 64 });
  const type = oneOf(orderType, 'Order type', ORDER_TYPES) || 'DINE_IN';

  // 2. validate the table
  const table = await CafeTable.findOne({ where: { qrToken: token } });
  if (!table) throw new HttpError(404, 'This table QR code is no longer valid. Please ask a staff member.');
  if (table.status !== 'ACTIVE') {
    throw new HttpError(409, 'This table is not taking orders right now. Please ask a staff member.');
  }

  // 3-9. products, availability and totals from the database
  const { itemRows, totals, settings, stockChanges } = await priceItems(items);

  const previousOrders = await Order.count({
    where: {
      customerSessionId: sessionId,
      tableId: table.id,
      status: { [Op.ne]: 'CANCELLED' },
      createdAt: { [Op.gte]: new Date(Date.now() - 12 * 3600 * 1000) },
    },
  });

  // 10-12. create order, items and first status in one transaction
  const orderId = await sequelize.transaction(async (transaction) => {
    await takeStock(stockChanges, transaction);
    const order = await Order.create(
      { tableId: table.id, customerSessionId: sessionId, orderType: type, status: 'PLACED', ...totals },
      { transaction },
    );
    order.orderNumber = `${settings.orderPrefix}${1000 + order.id}`;
    await order.save({ transaction });
    await OrderItem.bulkCreate(itemRows.map((r) => ({ ...r, orderId: order.id })), { transaction });
    await OrderStatusHistory.create({ orderId: order.id, status: 'PLACED' }, { transaction });
    return order.id;
  });

  // 13. notify waiters
  const full = await loadOrder(orderId);
  emitOrderNew(serializeOrder(full), { isRepeat: previousOrders > 0 });
  return full;
}

export const COUNTER_TABLE = 'Counter';

/** The "Counter / takeaway" table used for walk-in orders (created on first use). */
async function counterTable() {
  const [table] = await CafeTable.findOrCreate({
    where: { tableNumber: COUNTER_TABLE },
    defaults: { tableNumber: COUNTER_TABLE, capacity: 1, status: 'ACTIVE', qrToken: crypto.randomBytes(12).toString('base64url') },
  });
  return table;
}

/**
 * Order entered by staff for a customer who did not scan the QR.
 *   mode 'KITCHEN'  - goes on the board, already accepted by this staff member
 *   mode 'BILL_NOW' - counter sale: marked served and billed straight away
 *                     (payment is then taken in the bill window)
 */
export async function createStaffOrder(body, user) {
  const mode = oneOf(body?.mode, 'Mode', ['KITCHEN', 'BILL_NOW'], { required: true });
  const type = oneOf(body?.orderType, 'Order type', ORDER_TYPES) || 'DINE_IN';
  const note = str(body?.note, 'Note', { max: 120 }) || null;

  let table;
  if (body?.tableId === 'COUNTER' || body?.tableId === undefined || body?.tableId === null) table = await counterTable();
  else {
    table = await CafeTable.findByPk(int(body.tableId, 'Table', { required: true, min: 1 }));
    if (!table) throw new HttpError(404, 'Table not found');
  }

  const { itemRows, totals, settings, stockChanges } = await priceItems(body?.items, {
    staff: true,
    allowCustom: CAN_CUSTOM_PRICE.includes(user.role),
  });
  // Typed-in items have no kitchen recipe - they are sold over the counter only.
  if (mode === 'KITCHEN' && itemRows.some((r) => r.isCustom)) {
    throw new HttpError(400, 'Custom (typed-in) items can only be sold with "Bill now", not sent to the kitchen');
  }
  const entered = `Entered by ${user.name}${table.tableNumber === COUNTER_TABLE ? ' at the counter' : ''}${note ? ` - ${note}` : ''}`;

  const orderId = await sequelize.transaction(async (transaction) => {
    await takeStock(stockChanges, transaction);
    const now = new Date();
    const order = await Order.create(
      {
        tableId: table.id,
        // Staff orders have no customer phone; this id never matches a real session.
        customerSessionId: `staff-${user.id}-${crypto.randomBytes(6).toString('hex')}`,
        orderType: type,
        status: mode === 'BILL_NOW' ? 'DELIVERED' : 'ACCEPTED',
        source: 'STAFF',
        createdBy: user.id,
        acceptedBy: user.id,
        ...(mode === 'BILL_NOW' && { deliveredAt: now, deliveredBy: user.id }),
        ...totals,
      },
      { transaction },
    );
    order.orderNumber = `${settings.orderPrefix}${1000 + order.id}`;
    await order.save({ transaction });
    await OrderItem.bulkCreate(itemRows.map((r) => ({ ...r, orderId: order.id })), { transaction });
    const steps = mode === 'BILL_NOW' ? ['PLACED', 'DELIVERED'] : ['PLACED', 'ACCEPTED'];
    for (const [i, status] of steps.entries()) {
      await OrderStatusHistory.create({ orderId: order.id, status, changedBy: user.id, note: i === 0 ? entered : null }, { transaction });
    }
    return order.id;
  });

  const full = await loadOrder(orderId);
  emitOrderNew(serializeOrder(full), { byStaff: true });
  return full;
}

/**
 * A customer may cancel their own order only until a waiter accepts it.
 * After that the kitchen may have started, so staff must cancel it.
 */
export async function cancelByCustomer(id, sessionId, reason) {
  const cleanReason = str(reason, 'Reason', { max: 200 }) || null;
  await sequelize.transaction(async (transaction) => {
    const order = await Order.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!order || order.customerSessionId !== sessionId) throw new HttpError(404, 'Order not found');
    if (order.status === 'CANCELLED') return;
    if (order.status !== 'PLACED') {
      throw new HttpError(409, 'The café has already accepted this order, so it can no longer be cancelled here. Please ask your waiter.');
    }
    const note = `Cancelled by customer${cleanReason ? `: ${cleanReason}` : ''}`;
    await order.update({ status: 'CANCELLED', cancelReason: note }, { transaction });
    await returnStock(order.id, transaction);
    // changedBy null = the customer made this change
    await OrderStatusHistory.create({ orderId: order.id, status: 'CANCELLED', changedBy: null, note }, { transaction });
  });
  const full = await loadOrder(id);
  emitOrderUpdated(serializeOrder(full));
  return full;
}

export async function changeOrderStatus(id, nextStatus, user, note) {
  if (!ORDER_STATUSES.includes(nextStatus)) throw new HttpError(400, 'Unknown order status');
  const cleanNote = str(note, 'Note', { max: 255 }) || null;

  await sequelize.transaction(async (transaction) => {
    const order = await Order.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!order) throw new HttpError(404, 'Order not found');

    // One order = one waiter. The first waiter to accept owns it; others
    // cannot accept or move it (admins can, and can reassign it).
    const ownerId = order.acceptedBy;
    if (ownerId && ownerId !== user.id && user.role !== 'ADMIN') {
      const owner = await User.findByPk(ownerId, { attributes: ['name'], transaction });
      throw new HttpError(
        409,
        nextStatus === 'ACCEPTED'
          ? `${owner?.name || 'Another waiter'} has already taken order ${order.orderNumber}`
          : `Order ${order.orderNumber} belongs to ${owner?.name || 'another waiter'}. Ask them or an admin to hand it over.`,
      );
    }

    if (order.status === nextStatus) return; // double tap by the same waiter - nothing to do
    if (!NEXT_STATUS[order.status].includes(nextStatus)) {
      throw new HttpError(
        409,
        `Order ${order.orderNumber} is ${order.status.toLowerCase()} and cannot be marked ${nextStatus.toLowerCase()}`,
      );
    }
    if (nextStatus === 'CANCELLED' && order.paymentStatus === 'PAID') {
      throw new HttpError(409, 'A paid order cannot be cancelled');
    }

    const patch = { status: nextStatus };
    // Accepting (or an admin moving an unowned order along) assigns it.
    if (!order.acceptedBy && nextStatus !== 'CANCELLED') patch.acceptedBy = user.id;
    if (nextStatus === 'DELIVERED') {
      patch.deliveredAt = new Date();
      patch.deliveredBy = user.id;
    }
    if (nextStatus === 'CANCELLED') patch.cancelReason = cleanNote;
    await order.update(patch, { transaction });
    if (nextStatus === 'CANCELLED') await returnStock(order.id, transaction);
    await OrderStatusHistory.create(
      { orderId: order.id, status: nextStatus, changedBy: user.id, note: cleanNote },
      { transaction },
    );
  });

  const full = await loadOrder(id);
  emitOrderUpdated(serializeOrder(full));
  return full;
}

/**
 * Change which waiter owns an order.
 *   - admin: assign to any active staff member, or unassign (null)
 *   - waiter: take an unassigned order (userId = self), or release their own (null)
 */
export async function assignOrder(id, userId, user) {
  const targetId = userId === null || userId === undefined || userId === '' ? null : int(userId, 'Waiter', { min: 1 });

  await sequelize.transaction(async (transaction) => {
    const order = await Order.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!order) throw new HttpError(404, 'Order not found');
    if (!['ACCEPTED', 'PREPARING', 'READY'].includes(order.status)) {
      throw new HttpError(409, 'Only accepted orders that are not yet delivered can be handed over');
    }
    // Permission first, so a no-change request can't be used to probe or pass.
    if (user.role !== 'ADMIN') {
      const releasingOwn = targetId === null && order.acceptedBy === user.id;
      const takingFree = targetId === user.id && !order.acceptedBy;
      if (!releasingOwn && !takingFree) {
        throw new HttpError(403, order.acceptedBy ? "Only an admin can move another waiter's order" : 'You can only take an order for yourself');
      }
    }
    if (order.acceptedBy === targetId) return;

    let target = null;
    if (targetId) {
      target = await User.findByPk(targetId, { transaction });
      if (!target || target.status !== 'ACTIVE') throw new HttpError(400, 'Choose an active staff member');
    }

    await order.update({ acceptedBy: targetId }, { transaction });
    const note = target
      ? target.id === user.id
        ? `Taken by ${user.name}`
        : `Assigned to ${target.name} by ${user.name}`
      : `Released by ${user.name} - any waiter can take it`;
    await OrderStatusHistory.create({ orderId: order.id, status: order.status, changedBy: user.id, note }, { transaction });
  });

  const full = await loadOrder(id);
  emitOrderUpdated(serializeOrder(full));
  return full;
}
