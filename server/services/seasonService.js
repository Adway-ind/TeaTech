import { Season, Setting } from '../models/index.js';
import { readFestivals } from '../utils/festivals.js';

/**
 * Festival seasons. A season runs every year between its start and end day
 * (India time); while it runs, customer screens use its colours, greeting
 * card and falling effect, and its season-special items get a festive spot.
 */
let cache = null;

export async function listSeasons() {
  cache ??= (await Season.findAll({ order: [['sortOrder', 'ASC'], ['id', 'ASC']] })).map((s) => s.get({ plain: true }));
  return cache;
}
export const clearSeasonCache = () => {
  cache = null;
};

/** Today's date in India as { mmdd: '12-25', year: 2026 }. */
export function todayInIndia(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  return { mmdd: `${get('month')}-${get('day')}`, year: Number(get('year')) };
}

export const runsOn = (s, mmdd) => (s.startDay <= s.endDay ? mmdd >= s.startDay && mmdd <= s.endDay : mmdd >= s.startDay || mmdd <= s.endDay);

/** Fields the customer screens need. "{year}" in texts becomes the coming year. */
export function publicSeason(s, now = new Date()) {
  if (!s) return null;
  const { mmdd, year } = todayInIndia(now);
  const y = String(mmdd >= '07-01' ? year + 1 : year);
  const fill = (t) => (t ? t.replaceAll('{year}', y) : '');
  return {
    id: s.id,
    name: s.name,
    icon: s.icon,
    greeting: fill(s.greeting),
    message: fill(s.message),
    cardImage: s.cardImage || null,
    color: s.color,
    color2: s.color2,
    decor: s.decor,
  };
}

/** The season running today (first in the list wins if two overlap), or null. */
export async function activeSeason(now = new Date()) {
  const { mmdd } = todayInIndia(now);
  return (await listSeasons()).find((s) => s.enabled && runsOn(s, mmdd)) || null;
}

/** Season to treat as running for this request: an admin preview (?festival=ID) or today's. */
export async function seasonForRequest(previewId) {
  const id = Number(previewId);
  if (id > 0) {
    const s = (await listSeasons()).find((x) => x.id === id);
    if (s) return s;
  }
  return activeSeason();
}

/** First start: turn the earlier built-in Christmas / New Year settings into editable seasons. */
export async function ensureDefaultSeasons() {
  if (await Season.count()) {
    // seasons made before icons existed: Christmas gets the tree instead of the default
    const [n] = await Season.update({ icon: 'TreePine' }, { where: { name: 'Christmas', icon: 'PartyPopper' } });
    if (n) clearSeasonCache();
    return;
  }
  const row = await Setting.findByPk(1);
  const old = readFestivals(row?.festivals);
  await Season.bulkCreate([
    {
      id: 1, // fixed ids: if two copies of the server start together, the second insert is ignored
      name: 'Christmas',
      icon: 'TreePine',
      enabled: old.CHRISTMAS.enabled,
      startDay: old.CHRISTMAS.start,
      endDay: old.CHRISTMAS.end,
      greeting: 'Merry Christmas!',
      message: old.CHRISTMAS.message || 'Warm wishes and warm cups from all of us ✨',
      color: '#c0262d',
      color2: '#14532d',
      decor: 'SNOW',
      sortOrder: 0,
    },
    {
      id: 2,
      name: 'New Year',
      icon: 'PartyPopper',
      enabled: old.NEWYEAR.enabled,
      startDay: old.NEWYEAR.start,
      endDay: old.NEWYEAR.end,
      greeting: 'Happy New Year {year}!',
      message: old.NEWYEAR.message || 'Cheers to a new year of good food 🥂',
      color: '#1e2a5a',
      color2: '#6d28d9',
      decor: 'CONFETTI',
      sortOrder: 1,
    },
  ], { ignoreDuplicates: true });
  clearSeasonCache();
}
