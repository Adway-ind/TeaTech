import { Product, SEASON_DECOR, SEASON_ICONS, Season } from '../models/index.js';
import { clearSeasonCache, listSeasons, publicSeason } from '../services/seasonService.js';
import { countBy } from '../utils/db.js';
import { isMmDd } from '../utils/festivals.js';
import { compact, HttpError } from '../utils/http.js';
import { bool, idParam, imageUrl, int, oneOf, str } from '../utils/validate.js';

const color = (v, field) => str(v, field, { required: true, pattern: /^#[0-9a-fA-F]{6}$/, patternMessage: `${field} must look like #c0262d` });
const day = (v, field, required) => {
  if (v === undefined && !required) return undefined;
  if (!isMmDd(v)) throw new HttpError(400, `Choose the ${field}`);
  return v;
};

const fields = (b, partial) =>
  compact({
    name: str(b.name, 'Name', { required: !partial, max: 60 }),
    icon: oneOf(b.icon, 'Icon', SEASON_ICONS),
    enabled: bool(b.enabled, 'On'),
    startDay: day(b.startDay, 'start day', !partial),
    endDay: day(b.endDay, 'last day', !partial),
    greeting: str(b.greeting, 'Greeting', { required: !partial, max: 80 }),
    message: str(b.message, 'Message', { max: 160 }),
    cardImage: imageUrl(b.cardImage, 'Greeting card'),
    color: b.color === undefined ? undefined : color(b.color, 'Main colour'),
    color2: b.color2 === undefined ? undefined : color(b.color2, 'Second colour'),
    decor: oneOf(b.decor, 'Falling effect', SEASON_DECOR),
    sortOrder: int(b.sortOrder, 'Order', { min: 0, max: 9999 }) ?? undefined,
  });

export async function list(req, res) {
  const counts = await countBy(Product, 'seasonId');
  res.json({ seasons: (await listSeasons()).map((s) => ({ ...s, productCount: counts[s.id] || 0 })) });
}

export async function create(req, res) {
  const data = fields(req.body || {}, false);
  if (data.sortOrder === undefined) data.sortOrder = ((await Season.max('sortOrder')) ?? -1) + 1;
  const season = await Season.create(data);
  clearSeasonCache();
  res.status(201).json({ season });
}

export async function update(req, res) {
  const season = await Season.findByPk(idParam(req.params.id));
  if (!season) throw new HttpError(404, 'Season not found');
  await season.update(fields(req.body || {}, true));
  clearSeasonCache();
  res.json({ season });
}

export async function remove(req, res) {
  const season = await Season.findByPk(idParam(req.params.id));
  if (!season) throw new HttpError(404, 'Season not found');
  await Product.update({ seasonId: null }, { where: { seasonId: season.id } }); // items stay, just not seasonal
  await season.destroy();
  clearSeasonCache();
  res.status(204).end();
}

/** Public: one season's look, for the admin "Preview" links. */
export async function preview(req, res) {
  const s = (await listSeasons()).find((x) => x.id === idParam(req.params.id));
  if (!s) throw new HttpError(404, 'Season not found');
  res.json({ season: publicSeason(s) });
}
