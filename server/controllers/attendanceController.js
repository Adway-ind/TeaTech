import { Op } from 'sequelize';
import { ATTENDANCE_STATUSES, Attendance, User, sequelize } from '../models/index.js';
import { compact, HttpError, round2 } from '../utils/http.js';
import { idParam, int, oneOf, str } from '../utils/validate.js';

// A check-in still open after this long is treated as a missed check-out:
// it no longer blocks checking in, counts 0 hours, and waits for an admin to fix it.
const MAX_SHIFT_HOURS = 16;
const HOUR = 3600 * 1000;
const STAFF_ROLES = ['WAITER', 'COUNTER'];
const TZ = 'Asia/Kolkata';
const STAFF_ATTRS = ['id', 'name', 'username', 'role', 'status'];

/** 'YYYY-MM-DD' in India time. */
export function indiaDate(d = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
}

const clock = (d) => new Date(d).toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
/** Date + 'HH:MM' (India time) -> Date. */
const at = (date, hhmm) => new Date(`${date}T${hhmm}:00+05:30`);
const addDays = (date, n) => {
  const d = new Date(`${date}T12:00:00+05:30`);
  d.setUTCDate(d.getUTCDate() + n);
  return indiaDate(d);
};

function dateParam(value, field, { required = false } = {}) {
  const v = str(value, field, { required, max: 10 });
  if (!v) return v;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  const ok = m && indiaDate(new Date(`${v}T12:00:00+05:30`)) === v;
  if (!ok) throw new HttpError(400, `${field} must be a date like 2026-01-31`);
  return v;
}

function timeParam(value, field) {
  return str(value, field, { max: 5, pattern: /^([01]\d|2[0-3]):[0-5]\d$/, patternMessage: `${field} must be a time like 09:30` });
}

function isMissed(row, now = new Date()) {
  if (!row.checkIn || row.checkOut) return false;
  return now - new Date(row.checkIn) > MAX_SHIFT_HOURS * HOUR;
}

function hoursOf(row) {
  if (!row.checkIn || !row.checkOut) return 0;
  return round2(Math.max(0, new Date(row.checkOut) - new Date(row.checkIn)) / HOUR);
}

function serialize(row, now = new Date()) {
  if (!row) return null;
  const json = row.toJSON ? row.toJSON() : row;
  return { ...json, hours: hoursOf(json), missedCheckOut: isMissed(json, now), onDuty: !!json.checkIn && !json.checkOut && !isMissed(json, now) };
}

/** The staff member's shift that is open right now (checked in, not out, not stale). */
async function openShift(staffId, transaction) {
  const since = new Date(Date.now() - MAX_SHIFT_HOURS * HOUR);
  return Attendance.findOne({
    where: { staffId, checkOut: null, checkIn: { [Op.gte]: since } },
    order: [['checkIn', 'DESC']],
    transaction,
  });
}

// ------------------------------------------------------------- staff ------

/** Today's record, the open shift (may have started yesterday) and missed check-outs. */
export async function me(req, res) {
  const now = new Date();
  const today = indiaDate(now);
  const [todayRow, open, missed, recent] = await Promise.all([
    Attendance.findOne({ where: { staffId: req.user.id, date: today } }),
    openShift(req.user.id),
    Attendance.findAll({
      where: {
        staffId: req.user.id,
        checkOut: null,
        checkIn: { [Op.lt]: new Date(now - MAX_SHIFT_HOURS * HOUR), [Op.gte]: new Date(now - 31 * 24 * HOUR) },
      },
      order: [['date', 'DESC']],
    }),
    Attendance.findAll({ where: { staffId: req.user.id }, order: [['date', 'DESC']], limit: 7 }),
  ]);
  res.json({
    today,
    record: serialize(todayRow, now),
    open: serialize(open, now),
    missed: missed.map((r) => serialize(r, now)),
    recent: recent.map((r) => serialize(r, now)),
  });
}

export async function checkIn(req, res) {
  const now = new Date();
  const today = indiaDate(now);
  const note = str(req.body?.note, 'Note', { max: 255 });
  try {
    const record = await sequelize.transaction(async (transaction) => {
      const open = await openShift(req.user.id, transaction);
      if (open) throw new HttpError(409, `You are already checked in since ${clock(open.checkIn)}`);
      const row = await Attendance.findOne({ where: { staffId: req.user.id, date: today }, transaction });
      if (row?.checkIn) {
        throw new HttpError(
          409,
          `You already checked in today at ${clock(row.checkIn)}${row.checkOut ? ` and out at ${clock(row.checkOut)}` : ''}. Ask an admin to change it.`,
        );
      }
      // A day the admin marked in advance (e.g. leave) becomes a working day.
      if (row) return row.update({ checkIn: now, checkOut: null, status: 'PRESENT', ...(note ? { note } : {}) }, { transaction });
      return Attendance.create({ staffId: req.user.id, date: today, checkIn: now, status: 'PRESENT', note }, { transaction });
    });
    res.status(201).json({ record: serialize(record, now) });
  } catch (err) {
    // Two taps at the same moment: the unique (staff, date) index stops the second one.
    if (err?.name === 'SequelizeUniqueConstraintError' || err?.original?.code === 'ER_LOCK_DEADLOCK') {
      throw new HttpError(409, 'You are already checked in');
    }
    throw err;
  }
}

export async function checkOut(req, res) {
  const now = new Date();
  const record = await sequelize.transaction(async (transaction) => {
    const open = await openShift(req.user.id, transaction);
    if (!open) throw new HttpError(409, 'You are not checked in');
    return open.update({ checkOut: now }, { transaction });
  });
  res.json({ record: serialize(record, now) });
}

// ------------------------------------------------------------- admin ------

/** Staff who should appear on an attendance sheet: active waiters/counter + anyone with records. */
async function sheetStaff(staffIdsWithRecords) {
  return User.findAll({
    where: {
      [Op.or]: [{ role: STAFF_ROLES, status: 'ACTIVE' }, ...(staffIdsWithRecords.length ? [{ id: staffIdsWithRecords }] : [])],
    },
    attributes: STAFF_ATTRS,
    order: [['name', 'ASC']],
  });
}

/** Everyone's attendance for one day. */
export async function day(req, res) {
  const date = dateParam(req.query.date, 'Date') || indiaDate();
  const now = new Date();
  const rows = await Attendance.findAll({ where: { date }, include: [{ model: User, as: 'editor', attributes: ['id', 'name'] }] });
  const byStaff = new Map(rows.map((r) => [r.staffId, r]));
  const staff = await sheetStaff([...byStaff.keys()]);
  res.json({
    date,
    today: indiaDate(now),
    rows: staff.map((s) => ({ staff: s, record: serialize(byStaff.get(s.id), now) })),
  });
}

/** Month summary per staff member (and day-by-day records for one person with ?staffId=). */
export async function month(req, res) {
  const m = str(req.query.month, 'Month', { max: 7, pattern: /^\d{4}-(0[1-9]|1[0-2])$/, patternMessage: 'Month must look like 2026-11' }) || indiaDate().slice(0, 7);
  const staffId = int(req.query.staffId, 'Staff', { min: 1 });
  const from = `${m}-01`;
  const [y, mo] = m.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const to = `${m}-${String(daysInMonth).padStart(2, '0')}`;
  const now = new Date();

  const rows = await Attendance.findAll({
    where: { date: { [Op.between]: [from, to] }, ...(staffId ? { staffId } : {}) },
    include: [{ model: User, as: 'editor', attributes: ['id', 'name'] }],
    order: [['date', 'ASC']],
  });
  const staff = staffId
    ? await User.findAll({ where: { id: staffId }, attributes: STAFF_ATTRS })
    : await sheetStaff([...new Set(rows.map((r) => r.staffId))]);
  if (staffId && !staff.length) throw new HttpError(404, 'Staff member not found');

  const summary = staff.map((s) => {
    const mine = rows.filter((r) => r.staffId === s.id).map((r) => serialize(r, now));
    const count = (st) => mine.filter((r) => r.status === st).length;
    return {
      staff: s,
      present: count('PRESENT'),
      halfDays: count('HALF_DAY'),
      absent: count('ABSENT'),
      leave: count('LEAVE'),
      missedCheckOut: mine.filter((r) => r.missedCheckOut).length,
      daysWorked: count('PRESENT') + count('HALF_DAY') * 0.5,
      hours: round2(mine.reduce((sum, r) => sum + r.hours, 0)),
    };
  });

  res.json({
    month: m,
    from,
    to,
    daysInMonth,
    today: indiaDate(now),
    summary,
    records: staffId ? rows.map((r) => serialize(r, now)) : undefined,
  });
}

/** Add or correct one staff member's day (admin). Times are 'HH:MM' India time. */
export async function save(req, res) {
  const b = req.body || {};
  const staffId = idParam(b.staffId);
  const date = dateParam(b.date, 'Date', { required: true });
  const status = oneOf(b.status, 'Status', ATTENDANCE_STATUSES, { required: true });
  const inTime = timeParam(b.checkIn, 'Check-in time');
  const outTime = timeParam(b.checkOut, 'Check-out time');
  const note = str(b.note, 'Note', { max: 255 });

  if (date > indiaDate()) throw new HttpError(400, 'Attendance cannot be set for a future day');
  const staff = await User.findByPk(staffId, { attributes: STAFF_ATTRS });
  if (!staff) throw new HttpError(404, 'Staff member not found');

  let checkIn = null;
  let checkOut = null;
  // Absent / leave days have no working times.
  if (status === 'PRESENT' || status === 'HALF_DAY') {
    if (outTime && !inTime) throw new HttpError(400, 'Enter the check-in time too');
    checkIn = inTime ? at(date, inTime) : null;
    if (outTime) {
      checkOut = at(date, outTime);
      // Closing after midnight: check-out earlier than check-in means the next morning.
      if (checkOut <= checkIn) checkOut = at(addDays(date, 1), outTime);
      if (checkOut - checkIn > MAX_SHIFT_HOURS * HOUR) throw new HttpError(400, 'Check-out must be after check-in');
    }
    if (checkIn && checkIn > new Date()) throw new HttpError(400, 'Check-in time is in the future');
    if (checkOut && checkOut > new Date()) throw new HttpError(400, 'Check-out time is in the future');
  }

  const data = compact({ status, checkIn, checkOut, note, editedBy: req.user.id });
  const [row] = await Attendance.findOrCreate({ where: { staffId, date }, defaults: { staffId, date, ...data } });
  await row.update(data);
  await row.reload({ include: [{ model: User, as: 'editor', attributes: ['id', 'name'] }] });
  res.json({ record: serialize(row) });
}

export async function remove(req, res) {
  const row = await Attendance.findByPk(idParam(req.params.id));
  if (!row) throw new HttpError(404, 'Attendance record not found');
  await row.destroy();
  res.status(204).end();
}
