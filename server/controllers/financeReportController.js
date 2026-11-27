/**
 * Sales report and GST report.
 *
 * Money is counted from DELIVERED orders (each order once - an order can sit on its own bill
 * and on a combined table bill, so adding up bills would count it twice). Bills are used only
 * for the invoice-number series. Purchases are counted by the supplier's invoice date.
 */
import { QueryTypes } from 'sequelize';
import { sequelize } from '../models/index.js';
import { getSettings } from '../services/settingsService.js';
import { dateRange, HttpError, round2 } from '../utils/http.js';

const q = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
const n = (v) => Number(v || 0);
const COMPOSITION_RATE = 5; // composition scheme for restaurants: 5% of turnover (2.5% CGST + 2.5% SGST)

function period(query) {
  const { from, to } = dateRange(query);
  if (!from || !to) throw new HttpError(400, 'Choose a from and to date');
  if (to - from > 400 * 864e5) throw new HttpError(400, 'Please choose a range of about a year or less');
  return { from, to, fromDay: query.from, toDay: query.to };
}

const parseBreakdown = (o) => {
  try {
    const b = o.tax_breakdown ? JSON.parse(o.tax_breakdown) : [];
    if (b.length) return b;
  } catch {
    /* fall through to the single-rate record */
  }
  if (!(n(o.tax) > 0)) return [];
  if (n(o.tax_rate) > 0) return [{ rate: n(o.tax_rate), inclusive: !!o.tax_inclusive, taxable: n(o.taxable_amount), tax: n(o.tax) }];
  // Orders from before tax details were saved: tax was added on top of (subtotal - discount),
  // so the rate can be worked out from the order itself.
  const base = n(o.subtotal) - n(o.discount);
  const rate = base > 0 ? Math.round((n(o.tax) / base) * 200) / 2 : 0; // nearest 0.5%
  return [{ rate, inclusive: false, taxable: round2(base), tax: n(o.tax), estimated: true }];
};

const halves = (tax) => {
  const cgst = round2(tax / 2);
  return { cgst, sgst: round2(tax - cgst) };
};

async function deliveredOrders(from, to) {
  return q(
    `SELECT id, order_number, order_type, subtotal, discount, tax, total, round_off, tax_rate, tax_inclusive, taxable_amount,
            tax_breakdown, payment_status, created_at
       FROM orders WHERE status = 'DELIVERED' AND created_at >= :from AND created_at < :to ORDER BY created_at`,
    { from, to },
  );
}

// ------------------------------------------------------------------ sales ----
export async function sales(req, res) {
  const { from, to } = period(req.query);
  const orders = await deliveredOrders(from, to);

  const totals = { orders: orders.length, gross: 0, discount: 0, taxIncluded: 0, taxAdded: 0, roundOff: 0, total: 0, valueExclTax: 0, unpaid: 0, unpaidOrders: 0 };
  const byDay = new Map();
  const byType = { DINE_IN: { orders: 0, total: 0 }, PARCEL: { orders: 0, total: 0 } };
  for (const o of orders) {
    const groups = parseBreakdown(o);
    const inc = groups.filter((g) => g.inclusive).reduce((s, g) => s + g.tax, 0);
    const add = groups.filter((g) => !g.inclusive).reduce((s, g) => s + g.tax, 0);
    totals.gross += n(o.subtotal);
    totals.discount += n(o.discount);
    totals.taxIncluded += inc;
    totals.taxAdded += add;
    totals.roundOff += n(o.round_off);
    totals.total += n(o.total);
    totals.valueExclTax += n(o.total) - n(o.round_off) - n(o.tax);
    if (o.payment_status !== 'PAID') {
      totals.unpaid += n(o.total);
      totals.unpaidOrders += 1;
    }
    const day = localDay(o.created_at);
    const d = byDay.get(day) || { day, orders: 0, gross: 0, discount: 0, tax: 0, roundOff: 0, total: 0 };
    d.orders += 1;
    d.gross += n(o.subtotal);
    d.discount += n(o.discount);
    d.tax += n(o.tax);
    d.roundOff += n(o.round_off);
    d.total += n(o.total);
    byDay.set(day, d);
    const t = byType[o.order_type] || (byType[o.order_type] = { orders: 0, total: 0 });
    t.orders += 1;
    t.total += n(o.total);
  }
  for (const k of Object.keys(totals)) if (k !== 'orders' && k !== 'unpaidOrders') totals[k] = round2(totals[k]);

  const ids = orders.map((o) => o.id);
  const items = ids.length
    ? await q(
        `SELECT oi.product_name AS name, COALESCE(c.name, IF(oi.is_custom = 1, 'Typed-in items', 'Other')) AS category,
                SUM(oi.quantity) AS quantity, SUM(COALESCE(oi.weight_grams, 0)) AS amountSold, MAX(oi.measure_unit) AS measure,
                SUM(oi.total_price) AS amount
           FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id LEFT JOIN categories c ON c.id = p.category_id
          WHERE oi.order_id IN (:ids) GROUP BY oi.product_name, category ORDER BY amount DESC`,
        { ids },
      )
    : [];
  const categories = new Map();
  for (const it of items) {
    const c = categories.get(it.category) || { category: it.category, quantity: 0, amount: 0 };
    c.quantity += n(it.quantity);
    c.amount += n(it.amount);
    categories.set(it.category, c);
  }

  // Money received in the period, by how it was paid (payments are dated when taken)
  const payRows = await q(
    `SELECT p.payment_method AS method, p.gateway, p.amount, p.cash_received AS cashReceived, p.change_given AS changeGiven, p.paid_at AS paidAt,
            b.bill_number AS billNumber, u.name AS staff
       FROM payments p JOIN bills b ON b.id = p.bill_id LEFT JOIN users u ON u.id = p.received_by
      WHERE p.status = 'PAID' AND p.paid_at >= :from AND p.paid_at < :to ORDER BY p.paid_at`,
    { from, to },
  );
  const modes = {};
  for (const p of payRows) {
    const key = p.gateway === 'RAZORPAY' ? 'ONLINE' : p.method;
    modes[key] = modes[key] || { count: 0, amount: 0 };
    modes[key].count += 1;
    modes[key].amount = round2(modes[key].amount + n(p.amount));
  }
  const cash = payRows.filter((p) => p.method === 'CASH' && p.gateway !== 'RAZORPAY');
  const byStaff = new Map();
  for (const c of cash) {
    const k = c.staff || '—';
    const s = byStaff.get(k) || { staff: k, count: 0, amount: 0 };
    s.count += 1;
    s.amount = round2(s.amount + n(c.amount));
    byStaff.set(k, s);
  }

  res.json({
    totals,
    days: [...byDay.values()].map((d) => ({ ...d, gross: round2(d.gross), discount: round2(d.discount), tax: round2(d.tax), roundOff: round2(d.roundOff), total: round2(d.total) })),
    orderTypes: byType,
    items: items.map((i) => ({ name: i.name, category: i.category, quantity: n(i.quantity), amountSold: n(i.amountSold), measure: i.measure, amount: round2(n(i.amount)) })),
    categories: [...categories.values()].map((c) => ({ ...c, amount: round2(c.amount) })).sort((a, b) => b.amount - a.amount),
    payments: {
      modes,
      collected: round2(payRows.reduce((s, p) => s + n(p.amount), 0)),
      cash: {
        total: round2(cash.reduce((s, c) => s + n(c.amount), 0)),
        changeGiven: round2(cash.reduce((s, c) => s + n(c.changeGiven), 0)),
        byStaff: [...byStaff.values()],
        list: cash.map((c) => ({ paidAt: c.paidAt, billNumber: c.billNumber, amount: n(c.amount), cashReceived: c.cashReceived === null ? null : n(c.cashReceived), changeGiven: c.changeGiven === null ? null : n(c.changeGiven), staff: c.staff })),
      },
    },
  });
}

/** 'YYYY-MM-DD' in the server's local time (India). */
function localDay(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

// -------------------------------------------------------------------- GST ----
export async function gst(req, res) {
  const { from, to, fromDay, toDay } = period(req.query);
  const settings = await getSettings();
  const orders = await deliveredOrders(from, to);

  // --- Outward supplies (sales): rate-wise, from each order's saved breakdown
  const rates = new Map();
  let valueExclTax = 0;
  let turnover = 0;
  for (const o of orders) {
    valueExclTax += n(o.total) - n(o.round_off) - n(o.tax);
    turnover += n(o.total) - n(o.round_off);
    for (const g of parseBreakdown(o)) {
      const r = rates.get(g.rate) || { rate: g.rate, taxable: 0, tax: 0, orders: 0, estimated: 0 };
      r.taxable += n(g.taxable);
      r.tax += n(g.tax);
      r.orders += 1;
      if (g.estimated) r.estimated += 1;
      rates.set(g.rate, r);
    }
  }
  const outward = [...rates.values()]
    .sort((a, b) => a.rate - b.rate)
    .map((r) => ({ rate: r.rate, taxable: round2(r.taxable), tax: round2(r.tax), ...halves(round2(r.tax)), orders: r.orders, estimatedOrders: r.estimated }));
  const taxedValue = round2(outward.reduce((s, r) => s + r.taxable, 0));
  const out = {
    rows: outward,
    taxable: taxedValue,
    cgst: round2(outward.reduce((s, r) => s + r.cgst, 0)),
    sgst: round2(outward.reduce((s, r) => s + r.sgst, 0)),
    untaxed: round2(Math.max(0, valueExclTax - taxedValue)),
    valueExclTax: round2(valueExclTax),
    orders: orders.length,
  };

  // --- HSN / SAC summary, line by line (discount shared across the order's lines)
  const ids = orders.map((o) => o.id);
  const lines = ids.length
    ? await q(
        `SELECT oi.order_id AS orderId, oi.product_name AS name, oi.quantity, oi.weight_grams AS amount, oi.measure_unit AS measure,
                oi.total_price AS total, oi.tax_rate AS rate, oi.tax_inclusive AS inclusive, oi.taxable AS taxableFlag, COALESCE(oi.hsn, p.hsn) AS hsn, p.gst_rate AS ownRate
           FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id IN (:ids)`,
        { ids },
      )
    : [];
  const orderById = new Map(orders.map((o) => [o.id, o]));
  const hsn = new Map();
  for (const l of lines) {
    const o = orderById.get(l.orderId);
    let rate = n(l.rate);
    let inclusive = !!l.inclusive;
    // older orders (no rate saved on the lines): use the order's worked-out rate for its taxed lines
    const legacy = parseBreakdown(o).find((g) => g.estimated);
    if (!(rate > 0) && legacy && l.taxableFlag) {
      rate = legacy.rate;
      inclusive = false;
    }
    if (!(rate > 0)) continue;
    const share = n(o.subtotal) > 0 ? 1 - n(o.discount) / n(o.subtotal) : 1;
    const base = n(l.total) * share;
    const taxable = inclusive ? (base * 100) / (100 + rate) : base;
    const cafeFood = l.ownRate === null;
    const code = l.hsn || (cafeFood ? settings.sacCode || '996331' : 'Not set');
    const key = `${code}|${rate}`;
    const h = hsn.get(key) || { code, rate, description: cafeFood && !l.hsn ? 'Restaurant service (food & drinks)' : l.name, names: new Set(), quantity: 0, taxable: 0 };
    h.names.add(l.name);
    h.quantity += l.amount ? 1 : n(l.quantity);
    h.taxable += taxable;
    hsn.set(key, h);
  }
  const hsnRows = [...hsn.values()]
    .map((h) => {
      const taxable = round2(h.taxable);
      const tax = round2((taxable * h.rate) / 100);
      return {
        code: h.code,
        description: h.names.size > 1 && !h.description.startsWith('Restaurant') ? `${h.description} + ${h.names.size - 1} more` : h.description,
        rate: h.rate,
        quantity: h.quantity,
        taxable,
        tax,
        ...halves(tax),
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code) || a.rate - b.rate);

  // --- Invoices issued (documents) in the period
  const bills = await q(`SELECT id, bill_number AS number FROM bills WHERE issued_at >= :from AND issued_at < :to ORDER BY id`, { from, to });
  const documents = { count: bills.length, first: bills[0]?.number || null, last: bills[bills.length - 1]?.number || null };

  // --- Inward supplies (purchases) by the supplier's invoice date
  const pLines = await q(
    `SELECT pi.kind, pi.gst_rate AS rate, pi.taxable_value AS taxable, pi.tax_amount AS tax, pu.inter_state AS inter,
            pu.supplier_gstin AS gstin, pu.id AS purchaseId
       FROM purchase_items pi JOIN purchases pu ON pu.id = pi.purchase_id
      WHERE pu.invoice_date >= :fromDay AND pu.invoice_date <= :toDay`,
    { fromDay, toDay },
  );
  const inRates = new Map();
  const itc = { eligible: { cgst: 0, sgst: 0, igst: 0 }, blocked: { cgst: 0, sgst: 0, igst: 0 } };
  const byKind = { STOCK: { taxable: 0, tax: 0 }, RAW: { taxable: 0, tax: 0 }, EXPENSE: { taxable: 0, tax: 0 } };
  let unregistered = 0;
  for (const l of pLines) {
    const tax = n(l.tax);
    const split = l.inter ? { cgst: 0, sgst: 0, igst: tax } : { ...halves(tax), igst: 0 };
    const key = `${n(l.rate)}`;
    const r = inRates.get(key) || { rate: n(l.rate), taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    r.taxable += n(l.taxable);
    r.cgst += split.cgst;
    r.sgst += split.sgst;
    r.igst += split.igst;
    inRates.set(key, r);
    byKind[l.kind].taxable += n(l.taxable);
    byKind[l.kind].tax += tax;
    if (!l.gstin) unregistered += n(l.taxable);
    // Restaurant service at 5% gets no input tax credit; goods bought to resell (their own rate) can.
    const bucket = l.kind === 'STOCK' && l.gstin ? itc.eligible : itc.blocked;
    bucket.cgst += split.cgst;
    bucket.sgst += split.sgst;
    bucket.igst += split.igst;
  }
  for (const b of [itc.eligible, itc.blocked]) for (const k of Object.keys(b)) b[k] = round2(b[k]);
  const purchasesCount = new Set(pLines.map((l) => l.purchaseId)).size;
  const inward = {
    rows: [...inRates.values()].sort((a, b) => a.rate - b.rate).map((r) => ({ rate: r.rate, taxable: round2(r.taxable), cgst: round2(r.cgst), sgst: round2(r.sgst), igst: round2(r.igst) })),
    byKind: Object.fromEntries(Object.entries(byKind).map(([k, v]) => [k, { taxable: round2(v.taxable), tax: round2(v.tax) }])),
    unregistered: round2(unregistered),
    purchases: purchasesCount,
    itc,
  };

  // --- What is payable (estimate): output tax less claimable input tax.
  // IGST credit is used first (against CGST, then SGST), then CGST and SGST credit against their own heads.
  let oc = out.cgst;
  let os = out.sgst;
  let ig = itc.eligible.igst;
  const useIg = Math.min(ig, oc);
  oc -= useIg;
  ig -= useIg;
  const useIg2 = Math.min(ig, os);
  os -= useIg2;
  ig -= useIg2;
  const useC = Math.min(itc.eligible.cgst, oc);
  const useS = Math.min(itc.eligible.sgst, os);
  const payable = {
    cgst: round2(oc - useC),
    sgst: round2(os - useS),
    carryForward: round2(ig + (itc.eligible.cgst - useC) + (itc.eligible.sgst - useS)),
  };
  payable.total = round2(payable.cgst + payable.sgst);

  const composition =
    settings.gstMode === 'COMPOSITION'
      ? (() => {
          const t = round2(turnover);
          const tax = round2((t * COMPOSITION_RATE) / 100);
          return { rate: COMPOSITION_RATE, turnover: t, tax, ...halves(tax) };
        })()
      : null;

  res.json({
    settings: { gstMode: settings.gstMode, gstin: settings.gstin, cafeName: settings.cafeName, sacCode: settings.sacCode || '996331' },
    period: { from: fromDay, to: toDay },
    outward: out,
    hsn: hsnRows,
    documents,
    inward,
    payable,
    composition,
  });
}
