import { Category, Product, sequelize } from '../models/index.js';
import { countBy } from '../utils/db.js';
import { compact, HttpError } from '../utils/http.js';
import { idParam, imageUrl, int, oneOf, str } from '../utils/validate.js';

const fields = (b, partial) =>
  compact({
    name: str(b.name, 'Name', { required: !partial, max: 80 }),
    description: str(b.description, 'Description', { max: 255 }),
    image: imageUrl(b.image),
    sortOrder: int(b.sortOrder, 'Sort order', { min: 0, max: 9999 }) ?? undefined,
    status: oneOf(b.status, 'Status', ['ACTIVE', 'INACTIVE']),
  });

export async function list(req, res) {
  const categories = await Category.findAll({ order: [['sortOrder', 'ASC'], ['name', 'ASC']] });
  const byId = await countBy(Product, 'categoryId');
  res.json({ categories: categories.map((c) => ({ ...c.toJSON(), productCount: byId[c.id] || 0 })) });
}

export async function create(req, res) {
  const data = fields(req.body || {}, false);
  if (data.sortOrder === undefined) data.sortOrder = (await Category.max('sortOrder')) + 1 || 0;
  res.status(201).json({ category: await Category.create(data) });
}

export async function update(req, res) {
  const category = await Category.findByPk(idParam(req.params.id));
  if (!category) throw new HttpError(404, 'Category not found');
  await category.update(fields(req.body || {}, true));
  res.json({ category });
}

export async function remove(req, res) {
  const category = await Category.findByPk(idParam(req.params.id));
  if (!category) throw new HttpError(404, 'Category not found');
  const products = await Product.count({ where: { categoryId: category.id } });
  if (products) {
    throw new HttpError(409, `Move or delete the ${products} product(s) in "${category.name}" first, or disable the category.`);
  }
  await category.destroy();
  res.status(204).end();
}

/** Body: { ids: [3, 1, 2] } - the new display order. */
export async function reorder(req, res) {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || ids.some((id) => !Number.isInteger(id))) throw new HttpError(400, 'ids must be a list of category ids');
  await sequelize.transaction(async (transaction) => {
    for (const [index, id] of ids.entries()) {
      await Category.update({ sortOrder: index }, { where: { id }, transaction });
    }
  });
  res.json({ ok: true });
}
