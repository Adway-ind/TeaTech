/**
 * Festival themes. Each festival has a yearly date window (MM-DD, India time);
 * while today is inside an enabled window, customer screens, the counter
 * display and receipts use that festival's look and greeting. Outside every
 * window the café's normal theme is used - nothing to switch off by hand.
 */
export const FESTIVAL_KEYS = ['CHRISTMAS', 'NEWYEAR'];

export const FESTIVAL_DEFAULTS = {
  CHRISTMAS: { enabled: true, start: '12-20', end: '12-27', message: '' },
  NEWYEAR: { enabled: true, start: '12-28', end: '01-02', message: '' },
};

const MMDD = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const isMmDd = (v) => typeof v === 'string' && MMDD.test(v);

/** Parse the stored JSON, filling anything missing with defaults. */
export function readFestivals(raw) {
  let saved = {};
  try {
    saved = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw || {};
  } catch {
    saved = {};
  }
  const out = {};
  for (const key of FESTIVAL_KEYS) {
    const s = saved[key] || {};
    const d = FESTIVAL_DEFAULTS[key];
    out[key] = {
      enabled: typeof s.enabled === 'boolean' ? s.enabled : d.enabled,
      start: isMmDd(s.start) ? s.start : d.start,
      end: isMmDd(s.end) ? s.end : d.end,
      message: typeof s.message === 'string' ? s.message.slice(0, 120) : '',
    };
  }
  return out;
}

/** Today's date in India as { mmdd: '12-25', year: 2026 }. */
export function todayInIndia(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  return { mmdd: `${get('month')}-${get('day')}`, year: Number(get('year')) };
}

const inWindow = (mmdd, start, end) => (start <= end ? mmdd >= start && mmdd <= end : mmdd >= start || mmdd <= end); // end < start wraps over 31 Dec

/** The festival running today, or null. */
export function activeFestival(raw, now = new Date()) {
  const festivals = readFestivals(raw);
  const { mmdd, year } = todayInIndia(now);
  for (const key of FESTIVAL_KEYS) {
    const f = festivals[key];
    if (f.enabled && inWindow(mmdd, f.start, f.end)) {
      // "Happy New Year 2027" - in late December that is next year
      const newYear = mmdd >= '07-01' ? year + 1 : year;
      return { key, message: f.message, newYear };
    }
  }
  return null;
}

/** Plain-text greeting for printed bills (no emoji - PDF fonts can't draw them). */
export function festivalGreeting(f) {
  if (!f) return '';
  if (f.message) return f.message;
  return f.key === 'CHRISTMAS' ? 'Merry Christmas & Happy New Year!' : `Happy New Year ${f.newYear}!`;
}
