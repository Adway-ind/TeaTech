import { Op } from 'sequelize';
import { Order, ORDER_STATUSES, ORDER_TYPES, PAYMENT_STATUSES } from '../models/index.js';
import { getOrCreateIndividualBill, serializeBill } from '../services/billService.js';
import {
  assignOrder,
  cancelByCustomer,
  changeOrderStatus,
  createOrder,
  createStaffOrder,
  loadOrder,
  orderInclude,
  orderSort,
  serializeOrder,
} from '../services/orderService.js';
import { dateRange, HttpError } from '../utils/http.js';
import { idParam, int, oneOf, str } from '../utils/validate.js';
import { readSession } from '../middleware/auth.js';

/** Staff see any order; customers only orders from their own device session. */
async function findAccessibleOrder(req) {
  const order = await loadOrder(idParam(req.params.id));
  const session = readSession(req);
  if (!order || (!req.user && order.customerSessionId !== session)) throw new HttpError(404, 'Order not found');
  return order;
}

export async function create(req, res) {
  const order = await createOrder({
    tableToken: req.body?.tableToken,
    items: req.body?.items,
    orderType: req.body?.orderType,
    sessionId: req.sessionId,
  });
  res.status(201).json({ order: serializeOrder(order, { forCustomer: true }) });
}

/** This device's orders from the last 24 hours. */
/** Counter / waiter-entered order (customer did not scan). Body: { tableId|'COUNTER', orderType, items, mode, note } */
export async function createByStaff(req, res) {
  const order = await createStaffOrder(req.body, req.user);
  let bill = null;
  if (order.status === 'DELIVERED') bill = serializeBill(await getOrCreateIndividualBill(order.id, req.user));
  res.status(201).json({ order: serializeOrder(order), bill });
}

export async function mine(req, res) {
  const orders = await Order.findAll({
    where: { customerSessionId: req.sessionId, createdAt: { [Op.gte]: new Date(Date.now() - 24 * 3600 * 1000) } },
    include: orderInclude,
    order: [['createdAt', 'DESC'], ...orderSort],
  });
  res.json({ orders: orders.map((o) => serializeOrder(o, { forCustomer: true })) });
}

export async function get(req, res) {
  const order = await findAccessibleOrder(req);
  res.json({ order: serializeOrder(order, { forCustomer: !req.user }) });
}

export async function list(req, res) {
  const q = req.query;
  const where = {};
  if (q.status) {
    const statuses = String(q.status).split(',').filter((s) => ORDER_STATUSES.includes(s));
    if (statuses.length) where.status = statuses;
  }
  if (q.paymentStatus) where.paymentStatus = oneOf(q.paymentStatus, 'Payment status', PAYMENT_STATUSES);
  if (q.orderType) where.orderType = oneOf(q.orderType, 'Order type', ORDER_TYPES);
  if (q.tableId) where.tableId = int(q.tableId, 'Table', { min: 1 });
  const { from, to } = dateRange(q);
  if (from || to) where.createdAt = { ...(from && { [Op.gte]: from }), ...(to && { [Op.lt]: to }) };
  const search = str(q.q, 'Search', { max: 30 });
  if (search) where.orderNumber = { [Op.like]: `%${search.replace(/[%_\\]/g, '')}%` };

  const limit = int(q.limit, 'Limit', { min: 1, max: 500 }) || 100;
  const offset = int(q.offset, 'Offset', { min: 0 }) || 0;

  // Page on ids first so LIMIT counts orders, not joined item rows.
  const { rows, count } = await Order.findAndCountAll({
    where,
    attributes: ['id'],
    order: [['createdAt', 'DESC']],
    limit,
    offset,
  });
  const orders = rows.length
    ? await Order.findAll({
        where: { id: rows.map((r) => r.id) },
        include: orderInclude,
        order: [['createdAt', 'DESC'], ...orderSort],
      })
    : [];
  res.json({ orders: orders.map((o) => serializeOrder(o)), total: count });
}

export async function cancel(req, res) {
  const order = await cancelByCustomer(idParam(req.params.id), req.sessionId, req.body?.reason);
  res.json({ order: serializeOrder(order, { forCustomer: true }) });
}

/** Body: { userId } - a staff id, or null to leave the order unassigned. */
export async function assign(req, res) {
  const order = await assignOrder(idParam(req.params.id), req.body?.userId, req.user);
  res.json({ order: serializeOrder(order) });
}

export async function updateStatus(req, res) {
  const order = await changeOrderStatus(idParam(req.params.id), req.body?.status, req.user, req.body?.note);
  res.json({ order: serializeOrder(order) });
}

/** Individual bill for one order (customer "View bill" or staff). */
export async function bill(req, res) {
  const order = await findAccessibleOrder(req);
  const bill = await getOrCreateIndividualBill(order.id, req.user);
  res.json({ bill: serializeBill(bill, { forCustomer: !req.user }) });
}
