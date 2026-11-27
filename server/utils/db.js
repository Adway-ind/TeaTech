import { fn, col } from 'sequelize';

/** { [groupValue]: count } for Model rows grouped by one attribute. */
export async function countBy(Model, attribute, where = {}) {
  const rows = await Model.findAll({
    where,
    attributes: [attribute, [fn('COUNT', col('id')), 'count']],
    group: [attribute],
    raw: true,
  });
  return Object.fromEntries(rows.map((r) => [r[attribute], Number(r.count)]));
}
