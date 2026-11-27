import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { env } from '../config/env.js';
import { CafeTable, Order, ACTIVE_ORDER_STATUSES, TABLE_STATUSES } from '../models/index.js';
import { countBy } from '../utils/db.js';
import { compact, HttpError } from '../utils/http.js';
import { idParam, int, oneOf, str } from '../utils/validate.js';

const newToken = () => crypto.randomBytes(12).toString('base64url');
const byNumber = (a, b) => a.tableNumber.localeCompare(b.tableNumber, undefined, { numeric: true });

const fields = (b, partial) =>
  compact({
    tableNumber: str(b.tableNumber, 'Table number', {
      required: !partial,
      max: 20,
      pattern: /^[\w -]+$/,
      patternMessage: 'Table number may only use letters, numbers, spaces and dashes',
    }),
    capacity: int(b.capacity, 'Capacity', { min: 1, max: 50 }) ?? undefined,
    status: oneOf(b.status, 'Status', TABLE_STATUSES),
  });

function appUrl(req) {
  if (env.publicAppUrl) return env.publicAppUrl;
  const origin = req.headers.origin || (req.headers.referer ? new URL(req.headers.referer).origin : null);
  return origin || env.clientUrls[0];
}

async function qrFor(req, table) {
  const url = `${appUrl(req)}/table/${table.qrToken}`;
  const dataUrl = await QRCode.toDataURL(url, { width: 640, margin: 2, errorCorrectionLevel: 'M' });
  return { tableId: table.id, tableNumber: table.tableNumber, url, dataUrl };
}

export async function list(req, res) {
  const tables = (await CafeTable.findAll()).sort(byNumber);
  const a = await countBy(Order, 'tableId', { status: ACTIVE_ORDER_STATUSES });
  const u = await countBy(Order, 'tableId', { status: 'DELIVERED', paymentStatus: 'PENDING' });
  res.json({
    tables: tables.map((t) => ({ ...t.toJSON(), activeOrders: a[t.id] || 0, unpaidOrders: u[t.id] || 0 })),
  });
}

export async function create(req, res) {
  const table = await CafeTable.create({ ...fields(req.body || {}, false), qrToken: newToken() });
  res.status(201).json({ table });
}

export async function update(req, res) {
  const table = await CafeTable.findByPk(idParam(req.params.id));
  if (!table) throw new HttpError(404, 'Table not found');
  await table.update(fields(req.body || {}, true));
  res.json({ table });
}

export async function remove(req, res) {
  const table = await CafeTable.findByPk(idParam(req.params.id));
  if (!table) throw new HttpError(404, 'Table not found');
  const orders = await Order.count({ where: { tableId: table.id } });
  if (orders) throw new HttpError(409, 'This table has order history. Set it to Inactive instead of deleting it.');
  await table.destroy();
  res.status(204).end();
}

export async function qr(req, res) {
  const table = await CafeTable.findByPk(idParam(req.params.id));
  if (!table) throw new HttpError(404, 'Table not found');
  res.json(await qrFor(req, table));
}

export async function qrAll(req, res) {
  const tables = (await CafeTable.findAll({ where: { status: ['ACTIVE', 'CLEANING'] } })).sort(byNumber);
  res.json({ codes: await Promise.all(tables.map((t) => qrFor(req, t))) });
}

/** New token: the old printed QR stops working immediately. */
export async function regenerateQr(req, res) {
  const table = await CafeTable.findByPk(idParam(req.params.id));
  if (!table) throw new HttpError(404, 'Table not found');
  await table.update({ qrToken: newToken() });
  res.json(await qrFor(req, table));
}
