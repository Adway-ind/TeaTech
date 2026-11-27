import { QueryTypes } from 'sequelize';
import { CafeTable, Category, Product, sequelize } from '../models/index.js';
import { getSettings } from '../services/settingsService.js';
import { seasonForRequest } from '../services/seasonService.js';
import { HttpError } from '../utils/http.js';
import { str } from '../utils/validate.js';

/** Public menu: active categories and their active products (sold-out ones included, flagged). */
export async function menu(req, res) {
  // Season specials: only while their season runs (or an admin preview link asks for it).
  const season = await seasonForRequest(req.query.festival);
  const categories = await Category.findAll({
    where: { status: 'ACTIVE' },
    attributes: ['id', 'name', 'description', 'image'],
    order: [['sortOrder', 'ASC'], ['name', 'ASC']],
  });
  const products = (
    await Product.findAll({
      // Counter-only items (e.g. packets) are not on the customer menu.
      where: { status: 'ACTIVE', channel: 'ALL', categoryId: categories.map((c) => c.id) },
      attributes: ['id', 'categoryId', 'name', 'description', 'image', 'price', 'isAvailable', 'isSpecial', 'seasonId', 'seasonOnly', 'foodType', 'gstRate', 'sellBy', 'priceUnit', 'trackStock', 'stockQty'],
      order: [['sortOrder', 'ASC'], ['name', 'ASC']],
    })
  )
    // Weighed items with no rate need a price typed at the counter - not orderable by QR.
    .filter((p) => p.sellBy === 'PIECE' || Number(p.price) > 0)
    .filter((p) => !(p.seasonId && p.seasonOnly && p.seasonId !== season?.id))
    .map((p) => {
      const { trackStock, stockQty, seasonOnly, seasonId, ...rest } = p.toJSON();
      return { ...rest, seasonSpecial: !!season && seasonId === season.id, isAvailable: rest.isAvailable && (!trackStock || stockQty > 0) };
    });

  // "Bestseller" = the most ordered items over the last 30 days (needs real sales).
  const top = await sequelize.query(
    `SELECT oi.product_id AS id, SUM(oi.quantity) AS qty
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE o.status <> 'CANCELLED' AND o.created_at >= :since AND oi.product_id IS NOT NULL
      GROUP BY oi.product_id HAVING qty >= 3 ORDER BY qty DESC LIMIT 4`,
    { replacements: { since: new Date(Date.now() - 30 * 864e5) }, type: QueryTypes.SELECT },
  );
  const best = new Set(top.map((t) => t.id));

  res.set('Cache-Control', 'no-store');
  res.json({ categories, products: products.map((p) => ({ ...p, isBestseller: best.has(p.id) })) });
}

/** Staff "New order" menu: everything active, incl. counter-only items, with stock left. */
export async function staffMenu(req, res) {
  const categories = await Category.findAll({
    where: { status: 'ACTIVE' },
    attributes: ['id', 'name'],
    order: [['sortOrder', 'ASC'], ['name', 'ASC']],
  });
  const products = await Product.findAll({
    where: { status: 'ACTIVE', categoryId: categories.map((c) => c.id) },
    attributes: ['id', 'categoryId', 'name', 'image', 'price', 'isAvailable', 'foodType', 'gstRate', 'sellBy', 'priceUnit', 'channel', 'trackStock', 'stockQty', 'lowStockAt'],
    order: [['sortOrder', 'ASC'], ['name', 'ASC']],
  });
  const settings = await getSettings();
  res.set('Cache-Control', 'no-store');
  res.json({
    categories,
    products: products.map((p) => {
      const j = p.toJSON();
      return { ...j, isAvailable: j.isAvailable && (!j.trackStock || j.stockQty > 0) };
    }),
    counterTaxEnabled: settings.counterTaxEnabled,
  });
}

/** What a scanned QR code resolves to. Only the token is in the QR. */
export async function tableByToken(req, res) {
  const token = str(req.params.token, 'Table', { required: true, max: 64 });
  const table = await CafeTable.findOne({ where: { qrToken: token }, attributes: ['id', 'tableNumber', 'status'] });
  if (!table) throw new HttpError(404, 'This QR code is no longer valid. Please ask a staff member for help.');
  res.json({ table });
}
