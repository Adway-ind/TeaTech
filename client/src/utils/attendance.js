// Attendance helpers. Times are shown and typed in India time, the same zone the server uses.
const TZ = 'Asia/Kolkata';

export const ATTENDANCE_STATUS = {
  PRESENT: { label: 'Present', short: 'P', cls: 'bg-emerald-100 text-emerald-800' },
  HALF_DAY: { label: 'Half day', short: 'H', cls: 'bg-sky-100 text-sky-800' },
  LEAVE: { label: 'Leave', short: 'L', cls: 'bg-violet-100 text-violet-800' },
  ABSENT: { label: 'Absent', short: 'A', cls: 'bg-red-100 text-red-700' },
};

/** '9:05 am' */
export const clockTime = (d) => (d ? new Date(d).toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }) : '');

/** '09:05' for <input type="time"> */
export function hhmm(d) {
  if (!d) return '';
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(d))
      .map((x) => [x.type, x.value]),
  );
  return `${p.hour}:${p.minute}`;
}

/** 7.5 -> '7h 30m' */
export function hoursLabel(h) {
  if (!h) return '0h';
  const mins = Math.round(h * 60);
  const hh = Math.floor(mins / 60);
  const mm = mins % 60;
  return mm ? `${hh}h ${mm}m` : `${hh}h`;
}

/** Hours between a date and now (for the running shift). */
export const hoursSince = (d) => Math.max(0, (Date.now() - new Date(d).getTime()) / 3600000);

/** '2026-11-27' -> 'Fri, 27 Nov' */
export const dayLabel = (date, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: TZ, ...opts });

/** '2026-11' -> 'November 2026' */
export const monthLabel = (m) => new Date(`${m}-15T12:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: TZ, month: 'long', year: 'numeric' });

/** Shift a 'YYYY-MM' by n months. */
export function addMonths(m, n) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Shift a 'YYYY-MM-DD' by n days. */
export function addDays(date, n) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Today as 'YYYY-MM-DD' in India time. */
export const indiaToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
