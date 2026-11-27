import { QueryTypes } from 'sequelize';
import { sequelize, ACTIVE_ORDER_STATUSES } from '../models/index.js';
import { dateRange, HttpError, startOfToday } from '../utils/http.js';
import { oneOf } from '../utils/validate.js';

const q = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
const n = (v) => Number(v || 0);

async function productStats(from, to, limit = 1000) {
  const rows = await q(
    `SELECT oi.product_name AS name, SUM(oi.quantity) AS quantity, SUM(oi.total_price) AS revenue,
            SUM(COALESCE(oi.weight_grams, 0)) AS grams, MAX(oi.measure_unit) AS measure
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.status <> 'CANCELLED' AND o.created_at >= :from AND o.created_at < :to
      GROUP BY oi.product_name ORDER BY revenue DESC, quantity DESC LIMIT ${Number(limit)}`,
    { from, to },
  );
  // grams > 0 = sold by weight/volume (amount in g, or ml when measure = 'ML'); quantity = number of sales
  return rows.map((r) => ({ name: r.name, quantity: n(r.quantity), revenue: n(r.revenue), grams: n(r.grams), measure: r.measure || 'G' }));
}

async function tableStats(from, to, limit = 1000) {
  const rows = await q(
    `SELECT t.id, t.table_number AS tableNumber, COUNT(o.id) AS orders, SUM(o.total) AS revenue
       FROM orders o JOIN cafe_tables t ON t.id = o.table_id
      WHERE o.status <> 'CANCELLED' AND o.created_at >= :from AND o.created_at < :to
      GROUP BY t.id, t.table_number ORDER BY orders DESC LIMIT ${Number(limit)}`,
    { from, to },
  );
  return rows.map((r) => ({ id: r.id, tableNumber: r.tableNumber, orders: n(r.orders), revenue: n(r.revenue) }));
}

async function waiterStats(from, to) {
  const rows = await q(
    `SELECT u.id, u.name, u.role,
            (SELECT COUNT(*) FROM orders o WHERE o.accepted_by = u.id AND o.created_at >= :from AND o.created_at < :to) AS handled,
            (SELECT COUNT(*) FROM orders o WHERE o.delivered_by = u.id AND o.created_at >= :from AND o.created_at < :to) AS delivered,
            (SELECT AVG(TIMESTAMPDIFF(SECOND, o.created_at, o.delivered_at)) FROM orders o
              WHERE o.delivered_by = u.id AND o.created_at >= :from AND o.created_at < :to) AS avgSeconds
       FROM users u`,
    { from, to },
  );
  return rows
    .map((r) => ({
      id: r.id,
      name: r.name,
      role: r.role,
      handled: n(r.handled),
      delivered: n(r.delivered),
      avgDeliveryMinutes: r.avgSeconds === null ? null : Math.round(n(r.avgSeconds) / 6) / 10,
    }))
    .filter((r) => r.role === 'WAITER' || r.handled || r.delivered)
    .sort((a, b) => b.delivered - a.delivered || b.handled - a.handled);
}

/** Dine-in vs parcel: { DINE_IN: {orders, revenue}, PARCEL: {...} } (cancelled excluded). */
async function typeStats(from, to) {
  const rows = await q(
    `SELECT order_type AS type, COUNT(*) AS orders, SUM(total) AS revenue FROM orders
      WHERE status <> 'CANCELLED' AND created_at >= :from AND created_at < :to GROUP BY order_type`,
    { from, to },
  );
  const out = { DINE_IN: { orders: 0, revenue: 0 }, PARCEL: { orders: 0, revenue: 0 } };
  for (const r of rows) out[r.type] = { orders: n(r.orders), revenue: n(r.revenue) };
  return out;
}

/** Cancelled orders split by who cancelled (changed_by NULL = the customer). */
async function cancelStats(from, to) {
  const rows = await q(
    `SELECT o.id, o.order_number AS orderNumber, o.order_type AS orderType, o.total, o.cancel_reason AS reason,
            o.created_at AS createdAt, h.changed_by AS changedBy, u.name AS cancelledBy
       FROM orders o
       JOIN order_status_history h ON h.order_id = o.id AND h.status = 'CANCELLED'
       LEFT JOIN users u ON u.id = h.changed_by
      WHERE o.status = 'CANCELLED' AND o.created_at >= :from AND o.created_at < :to
      ORDER BY o.created_at DESC`,
    { from, to },
  );
  const list = rows.map((r) => ({
    id: r.id,
    orderNumber: r.orderNumber,
    orderType: r.orderType,
    total: n(r.total),
    reason: r.reason,
    createdAt: r.createdAt,
    cancelledBy: r.changedBy === null ? 'Customer' : r.cancelledBy || 'Staff',
  }));
  return {
    byCustomer: list.filter((c) => c.cancelledBy === 'Customer').length,
    byStaff: list.filter((c) => c.cancelledBy !== 'Customer').length,
    lostValue: list.reduce((s, c) => s + c.total, 0),
    list,
  };
}

async function orderCounts(from, to) {
  const rows = await q(
    `SELECT status, COUNT(*) AS count, SUM(total) AS total FROM orders
      WHERE created_at >= :from AND created_at < :to GROUP BY status`,
    { from, to },
  );
  return Object.fromEntries(rows.map((r) => [r.status, { count: n(r.count), total: n(r.total) }]));
}

export async function dashboard(req, res) {
  const from = startOfToday();
  const to = new Date(from.getTime() + 24 * 3600 * 1000);
  const counts = await orderCounts(from, to);
  const sum = (key) => Object.entries(counts).filter(([s]) => s !== 'CANCELLED').reduce((t, [, v]) => t + v[key], 0);

  const [pending] = await q(`SELECT COUNT(*) AS c FROM orders WHERE status IN (:active)`, { active: ACTIVE_ORDER_STATUSES });
  const [collected] = await q(
    `SELECT SUM(amount) AS s FROM payments WHERE status = 'PAID' AND paid_at >= :from AND paid_at < :to`,
    { from, to },
  );
  const hourly = await q(
    `SELECT HOUR(created_at) AS hour, COUNT(*) AS orders, SUM(total) AS revenue FROM orders
      WHERE status <> 'CANCELLED' AND created_at >= :from AND created_at < :to GROUP BY HOUR(created_at)`,
    { from, to },
  );

  // Yesterday up to the same time of day, so the comparison is fair mid-day.
  const yFrom = new Date(from.getTime() - 24 * 3600 * 1000);
  const yTo = new Date(Date.now() - 24 * 3600 * 1000);
  const [yesterday] = await q(
    `SELECT COUNT(*) AS orders, SUM(CASE WHEN status <> 'CANCELLED' THEN total ELSE 0 END) AS sales
       FROM orders WHERE created_at >= :yFrom AND created_at < :yTo`,
    { yFrom, yTo },
  );
  // How today's money came in: cash / card / UPI by staff / online (Razorpay)
  const paymentRows = await q(
    `SELECT payment_method AS method, gateway, COUNT(*) AS count, SUM(amount) AS amount FROM payments
      WHERE status = 'PAID' AND paid_at >= :from AND paid_at < :to GROUP BY payment_method, gateway`,
    { from, to },
  );
  const paymentSplit = {};
  for (const r of paymentRows) {
    const key = r.gateway === 'RAZORPAY' ? 'ONLINE' : r.method;
    paymentSplit[key] = { count: (paymentSplit[key]?.count || 0) + n(r.count), amount: (paymentSplit[key]?.amount || 0) + n(r.amount) };
  }
  const kitchenRows = await q(`SELECT status, COUNT(*) AS c FROM orders WHERE status IN (:active) GROUP BY status`, {
    active: ACTIVE_ORDER_STATUSES,
  });

  res.json({
    yesterday: { orders: n(yesterday?.orders), sales: n(yesterday?.sales) },
    lowStock: await lowStock(),
    customToday: await customItemStats(from, to),
    paymentSplit,
    kitchen: Object.fromEntries(ACTIVE_ORDER_STATUSES.map((s) => [s, n(kitchenRows.find((r) => r.status === s)?.c)])),
    todayOrders: Object.values(counts).reduce((t, v) => t + v.count, 0),
    todaySales: sum('total'),
    todayCollected: n(collected?.s),
    pendingOrders: n(pending?.c),
    completedOrders: counts.DELIVERED?.count || 0,
    cancelledOrders: counts.CANCELLED?.count || 0,
    hourly: hourly.map((h) => ({ hour: n(h.hour), orders: n(h.orders), revenue: n(h.revenue) })),
    orderTypes: await typeStats(from, to),
    popularProducts: await productStats(from, to, 5),
    busyTables: await tableStats(from, to, 5),
    waiters: await waiterStats(from, to),
  });
}

/** Every typed-in (custom price) item in the period, with who entered it. */
async function customItemStats(from, to) {
  const rows = await q(
    `SELECT oi.id, oi.product_name AS name, oi.quantity, oi.weight_grams AS weightGrams, oi.measure_unit AS measureUnit,
            oi.price_unit AS priceUnit, oi.weight_label AS weightLabel, oi.unit_price AS price, oi.total_price AS total, oi.is_custom AS isCustom, oi.manual_price AS manualPrice,
            o.order_number AS orderNumber, o.status, o.created_at AS createdAt, u.name AS staff
       FROM order_items oi JOIN orders o ON o.id = oi.order_id LEFT JOIN users u ON u.id = o.created_by
      WHERE (oi.is_custom = 1 OR oi.manual_price = 1) AND o.created_at >= :from AND o.created_at < :to
      ORDER BY o.created_at DESC`,
    { from, to },
  );
  const list = rows.map((r) => ({ ...r, quantity: n(r.quantity), price: n(r.price), total: n(r.total) }));
  return { count: list.length, total: list.filter((r) => r.status !== 'CANCELLED').reduce((s, r) => s + r.total, 0), list };
}

/** Tracked items at or below their low-stock level. */
async function lowStock() {
  const rows = await q(
    `SELECT id, name, sell_by AS sellBy, stock_qty AS stockQty, low_stock_at AS lowStockAt FROM products
      WHERE track_stock = 1 AND status = 'ACTIVE' AND stock_qty <= low_stock_at ORDER BY stock_qty ASC`,
  );
  return rows.map((r) => ({ ...r, stockQty: n(r.stockQty), lowStockAt: n(r.lowStockAt) }));
}

/** Small live counts for the admin sidebar badges. */
export async function badges(req, res) {
  const [active] = await q(`SELECT COUNT(*) AS c FROM orders WHERE status IN (:active)`, { active: ACTIVE_ORDER_STATUSES });
  const [newOrders] = await q(`SELECT COUNT(*) AS c FROM orders WHERE status = 'PLACED'`);
  const [toConfirm] = await q(`SELECT COUNT(*) AS c FROM bills WHERE payment_status = 'PENDING' AND upi_claim_ref IS NOT NULL`);
  res.json({ activeOrders: n(active?.c), newOrders: n(newOrders?.c), upiToConfirm: n(toConfirm?.c), lowStock: (await lowStock()).length });
}

/** ?from=YYYY-MM-DD&to=YYYY-MM-DD&group=day|week|month */
export async function summary(req, res) {
  const range = dateRange(req.query);
  if (!range.from || !range.to) throw new HttpError(400, 'Choose a from and to date');
  if (range.to - range.from > 400 * 24 * 3600 * 1000) throw new HttpError(400, 'Please choose a range of about a year or less');
  const { from, to } = range;
  const group = oneOf(req.query.group, 'Group', ['day', 'week', 'month']) || 'day';
  const bucket = {
    day: `DATE_FORMAT(created_at, '%Y-%m-%d')`,
    week: `DATE_FORMAT(DATE_SUB(DATE(created_at), INTERVAL WEEKDAY(created_at) DAY), '%Y-%m-%d')`,
    month: `DATE_FORMAT(created_at, '%Y-%m')`,
  }[group];

  const sales = await q(
    `SELECT ${bucket} AS period, COUNT(*) AS orders, SUM(total) AS revenue FROM orders
      WHERE status <> 'CANCELLED' AND created_at >= :from AND created_at < :to
      GROUP BY period ORDER BY period`,
    { from, to },
  );
  const counts = await orderCounts(from, to);
  const products = await productStats(from, to);
  const [collected] = await q(
    `SELECT SUM(amount) AS s FROM payments WHERE status = 'PAID' AND paid_at >= :from AND paid_at < :to`,
    { from, to },
  );

  const totalOrders = Object.values(counts).reduce((t, v) => t + v.count, 0);
  const revenue = Object.entries(counts).filter(([s]) => s !== 'CANCELLED').reduce((t, [, v]) => t + v.total, 0);
  const billable = totalOrders - (counts.CANCELLED?.count || 0);

  res.json({
    totals: {
      orders: totalOrders,
      revenue,
      collected: n(collected?.s),
      averageOrder: billable ? Math.round((revenue / billable) * 100) / 100 : 0,
      completed: counts.DELIVERED?.count || 0,
      cancelled: counts.CANCELLED?.count || 0,
      pending: ACTIVE_ORDER_STATUSES.reduce((t, s) => t + (counts[s]?.count || 0), 0),
    },
    statusCounts: Object.fromEntries(Object.entries(counts).map(([s, v]) => [s, v.count])),
    sales: sales.map((s) => ({ period: s.period, orders: n(s.orders), revenue: n(s.revenue) })),
    orderTypes: await typeStats(from, to),
    cancellations: await cancelStats(from, to),
    customItems: await customItemStats(from, to),
    bestSellers: products.slice(0, 10),
    lowSellers: products.length > 10 ? products.slice(-5).reverse() : [],
    products,
    waiters: await waiterStats(from, to),
    tables: await tableStats(from, to),
  });
}
