import { Category, Product } from '../models/index.js';
import { compact, HttpError } from '../utils/http.js';
import { PRICE_UNITS, SELL_BY } from '../utils/units.js';
import { bool, idParam, imageUrl, int, num, oneOf, str } from '../utils/validate.js';

async function fields(b, partial) {
  const data = compact({
    categoryId: int(b.categoryId, 'Category', { required: !partial, min: 1 }) ?? undefined,
    name: str(b.name, 'Name', { required: !partial, max: 120 }),
    description: str(b.description, 'Description', { max: 500 }),
    image: imageUrl(b.image),
    price: num(b.price, 'Price', { required: !partial, min: 0, max: 100000 }) ?? undefined,
    status: oneOf(b.status, 'Status', ['ACTIVE', 'INACTIVE']),
    isAvailable: bool(b.isAvailable, 'Available'),
    isSpecial: bool(b.isSpecial, "Today's special"),
    seasonId: b.seasonId === null || b.seasonId === '' ? null : int(b.seasonId, 'Season', { min: 1 }) ?? undefined,
    seasonOnly: bool(b.seasonOnly, 'Only during the festival'),
    sortOrder: int(b.sortOrder, 'Sort order', { min: 0, max: 9999 }) ?? undefined,
    foodType: b.foodType === null || b.foodType === '' ? null : oneOf(b.foodType, 'Veg / non-veg', ['VEG', 'NON_VEG', 'EGG']),
    channel: oneOf(b.channel, 'Where it is sold', ['ALL', 'COUNTER']),
    hsn: str(b.hsn, 'HSN code', { max: 10, pattern: /^[0-9]{4,8}$/, patternMessage: 'HSN code is 4 to 8 digits' }),
    // own GST rate for packaged goods; empty = the café's rate
    gstRate: b.gstRate === null || b.gstRate === '' ? null : num(b.gstRate, 'GST rate', { min: 0, max: 40 }) ?? undefined,
    sellBy: oneOf(b.sellBy, 'Sold by', SELL_BY),
    priceUnit: b.priceUnit === null || b.priceUnit === '' ? null : oneOf(b.priceUnit, 'Price per', Object.keys(PRICE_UNITS)),
    trackStock: bool(b.trackStock, 'Track stock'),
    stockQty: int(b.stockQty, 'Stock', { min: 0, max: 1000000 }) ?? undefined,
    lowStockAt: int(b.lowStockAt, 'Low stock warning', { min: 0, max: 100000 }) ?? undefined,
  });
  if (data.categoryId && !(await Category.findByPk(data.categoryId))) throw new HttpError(400, 'Choose a valid category');
  // Price unit must fit how it's sold: kg/g for weight, L/ml for volume.
  if (data.sellBy === 'PIECE') data.priceUnit = null;
  if (data.sellBy && data.sellBy !== 'PIECE' && data.priceUnit) {
    const want = data.sellBy === 'WEIGHT' ? 'G' : 'ML';
    if (PRICE_UNITS[data.priceUnit].measure !== want) {
      throw new HttpError(400, data.sellBy === 'WEIGHT' ? 'Weight items are priced per kg or per g' : 'Volume items are priced per L or per ml');
    }
  }
  return data;
}

const include = [{ model: Category, as: 'category', attributes: ['id', 'name', 'status'] }];

export async function list(req, res) {
  const where = {};
  if (req.query.categoryId) where.categoryId = int(req.query.categoryId, 'Category', { min: 1 });
  const products = await Product.findAll({ where, include, order: [['sortOrder', 'ASC'], ['name', 'ASC']] });
  res.json({ products });
}

export async function get(req, res) {
  const product = await Product.findByPk(idParam(req.params.id), { include });
  if (!product) throw new HttpError(404, 'Product not found');
  res.json({ product });
}

export async function create(req, res) {
  const product = await Product.create(await fields(req.body || {}, false));
  res.status(201).json({ product: await Product.findByPk(product.id, { include }) });
}

export async function update(req, res) {
  const product = await Product.findByPk(idParam(req.params.id));
  if (!product) throw new HttpError(404, 'Product not found');
  await product.update(await fields(req.body || {}, true));
  res.json({ product: await Product.findByPk(product.id, { include }) });
}

/** Body: { add: 24 } to add new stock, or { set: 50 } after a recount. */
export async function stock(req, res) {
  const product = await Product.findByPk(idParam(req.params.id));
  if (!product) throw new HttpError(404, 'Product not found');
  const add = int(req.body?.add, 'Add', { min: -1000000, max: 1000000 });
  const set = int(req.body?.set, 'Stock', { min: 0, max: 1000000 });
  if (add === undefined && set === undefined) throw new HttpError(400, 'Send "add" or "set"');
  if (set !== undefined && set !== null) await product.update({ stockQty: set, trackStock: true });
  else await product.update({ stockQty: Math.max(0, product.stockQty + add), trackStock: true });
  res.json({ product: await Product.findByPk(product.id, { include }) });
}

export async function remove(req, res) {
  const product = await Product.findByPk(idParam(req.params.id));
  if (!product) throw new HttpError(404, 'Product not found');
  // Past orders keep their own copy of the name and price, so deleting is safe.
  await product.destroy();
  res.status(204).end();
}
