import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, Download, Pencil, Trash2 } from 'lucide-react';
import { EmptyState, ErrorBox, Field, Modal, PageLoader } from '../../components/ui.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api, errorMessage } from '../../services/api.js';
import { addDays, addMonths, ATTENDANCE_STATUS, clockTime, dayLabel, hhmm, hoursLabel, hoursSince, indiaToday, monthLabel } from '../../utils/attendance.js';
import { downloadCsv } from '../../utils/csv.js';

const ROLE = { ADMIN: 'Admin', COUNTER: 'Counter', WAITER: 'Waiter' };

function StatusChip({ record }) {
  if (!record) return <span className="chip bg-stone-100 text-stone-500">Not marked</span>;
  const s = ATTENDANCE_STATUS[record.status];
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <span className={`chip ${s.cls}`}>{s.label}</span>
      {record.onDuty && <span className="chip bg-emerald-500 text-white">On duty</span>}
      {record.missedCheckOut && (
        <span className="chip bg-amber-200 text-amber-900" title="Checked in but never checked out">
          <AlertTriangle className="size-3" /> No check-out
        </span>
      )}
    </span>
  );
}

function hoursCell(r) {
  if (!r) return '-';
  if (r.onDuty) return <span className="text-emerald-700">{hoursLabel(hoursSince(r.checkIn))} so far</span>;
  return r.checkOut ? hoursLabel(r.hours) : '-';
}

/** Add or correct one person's day. */
function EditDay({ staff, date, record, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({
    date,
    status: record?.status || 'PRESENT',
    checkIn: hhmm(record?.checkIn),
    checkOut: hhmm(record?.checkOut),
    note: record?.note || '',
  });
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const working = form.status === 'PRESENT' || form.status === 'HALF_DAY';

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put('/attendance', {
        staffId: staff.id,
        date: form.date,
        status: form.status,
        checkIn: working ? form.checkIn : '',
        checkOut: working ? form.checkOut : '',
        note: form.note,
      });
      toast.success(`Attendance saved for ${staff.name}`);
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Clear ${staff.name}'s attendance for ${dayLabel(date)}?`)) return;
    try {
      await api.delete(`/attendance/${record.id}`);
      toast.success('Attendance cleared');
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`${staff.name} · ${dayLabel(form.date)}`}
      footer={
        <>
          {record && (
            <button type="button" className="btn btn-ghost mr-auto text-red-600" onClick={remove}>
              <Trash2 className="size-4" /> Clear day
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" form="attendance-form" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <form id="attendance-form" onSubmit={save} className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <span className="label">Status</span>
          <div className="grid grid-cols-4 gap-2">
            {Object.entries(ATTENDANCE_STATUS).map(([k, s]) => (
              <button
                key={k}
                type="button"
                onClick={() => setForm((f) => ({ ...f, status: k }))}
                className={`rounded-xl border px-2 py-2 text-sm font-semibold ${form.status === k ? `${s.cls} border-transparent ring-2 ring-stone-900/20` : 'border-stone-200 text-stone-600'}`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
        {working ? (
          <>
            <Field label="Check-in">
              <input className="input" type="time" value={form.checkIn} onChange={set('checkIn')} />
            </Field>
            <Field label="Check-out" hint="Earlier than check-in = after midnight">
              <input className="input" type="time" value={form.checkOut} onChange={set('checkOut')} />
            </Field>
          </>
        ) : (
          <p className="col-span-2 text-xs text-stone-500">No working hours are counted for {ATTENDANCE_STATUS[form.status].label.toLowerCase()} days.</p>
        )}
        <div className="col-span-2">
          <Field label="Note">
            <input className="input" value={form.note} onChange={set('note')} maxLength={255} placeholder="e.g. Forgot to check out, corrected" />
          </Field>
        </div>
        {record?.editor && <p className="col-span-2 text-xs text-stone-500">Last changed by {record.editor.name}</p>}
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------- daily ------

function Daily({ date, setDate }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data: d } = await api.get('/attendance/day', { params: { date } });
      setData(d);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [date]);
  useEffect(() => {
    load();
  }, [load]);

  if (error && !data) return <ErrorBox message={error} onRetry={load} />;
  if (!data) return <PageLoader />;

  const recs = data.rows.map((r) => r.record).filter(Boolean);
  const counts = {
    onDuty: recs.filter((r) => r.onDuty).length,
    present: recs.filter((r) => r.status === 'PRESENT' || r.status === 'HALF_DAY').length,
    leave: recs.filter((r) => r.status === 'LEAVE').length,
    absent: recs.filter((r) => r.status === 'ABSENT').length,
    notMarked: data.rows.length - recs.length,
  };

  const exportCsv = () =>
    downloadCsv(
      `attendance-${data.date}.csv`,
      ['Date', 'Name', 'Username', 'Role', 'Status', 'Check-in', 'Check-out', 'Hours', 'Note'],
      data.rows.map(({ staff: s, record: r }) => [
        data.date,
        s.name,
        s.username,
        ROLE[s.role],
        r ? ATTENDANCE_STATUS[r.status].label + (r.missedCheckOut ? ' (no check-out)' : '') : 'Not marked',
        r ? clockTime(r.checkIn) : '',
        r ? clockTime(r.checkOut) : '',
        r ? r.hours : '',
        r?.note || '',
      ]),
    );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn btn-secondary btn-sm" onClick={() => setDate(addDays(data.date, -1))} aria-label="Previous day">
          <ChevronLeft className="size-4" />
        </button>
        <input className="input w-auto" type="date" value={data.date} max={data.today} onChange={(e) => e.target.value && setDate(e.target.value)} />
        <button className="btn btn-secondary btn-sm" disabled={data.date >= data.today} onClick={() => setDate(addDays(data.date, 1))} aria-label="Next day">
          <ChevronRight className="size-4" />
        </button>
        {data.date !== data.today && (
          <button className="btn btn-ghost btn-sm" onClick={() => setDate(data.today)}>
            Today
          </button>
        )}
        <span className="text-sm font-semibold text-stone-600">{dayLabel(data.date, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        <button className="btn btn-secondary btn-sm ml-auto" onClick={exportCsv}>
          <Download className="size-4" /> CSV
        </button>
      </div>

      <div className="flex flex-wrap gap-2 text-xs font-semibold">
        {[
          ['On duty now', counts.onDuty, 'bg-emerald-500 text-white'],
          ['Present', counts.present, 'bg-emerald-100 text-emerald-800'],
          ['Leave', counts.leave, 'bg-violet-100 text-violet-800'],
          ['Absent', counts.absent, 'bg-red-100 text-red-700'],
          ['Not marked', counts.notMarked, 'bg-stone-100 text-stone-600'],
        ].map(([label, n, cls]) => (
          <span key={label} className={`rounded-xl px-3 py-1.5 ${cls}`}>
            <span className="text-base font-bold tabular-nums">{n}</span> {label}
          </span>
        ))}
      </div>

      {!data.rows.length ? (
        <EmptyState icon={CalendarDays} title="No waiter or counter staff yet">
          Add staff in the Team tab.
        </EmptyState>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-stone-50 text-left text-xs tracking-wide text-stone-500 uppercase">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Check-in</th>
                <th className="px-4 py-3">Check-out</th>
                <th className="px-4 py-3">Hours</th>
                <th className="px-4 py-3">Note</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {data.rows.map(({ staff: s, record: r }) => (
                <tr key={s.id}>
                  <td className="px-4 py-3">
                    <span className="font-semibold">{s.name}</span>
                    <span className="block text-xs text-stone-500">
                      {ROLE[s.role]}
                      {s.status === 'INACTIVE' && ' · inactive'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <StatusChip record={r} />
                  </td>
                  <td className="px-4 py-3 tabular-nums">{r?.checkIn ? clockTime(r.checkIn) : '-'}</td>
                  <td className="px-4 py-3 tabular-nums">{r?.checkOut ? clockTime(r.checkOut) : '-'}</td>
                  <td className="px-4 py-3 tabular-nums">{hoursCell(r)}</td>
                  <td className="max-w-[200px] truncate px-4 py-3 text-stone-500" title={r?.note || ''}>
                    {r?.note || ''}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button className="btn btn-ghost btn-sm" onClick={() => setEditing({ staff: s, record: r })} aria-label={`Edit ${s.name}'s attendance`}>
                      <Pencil className="size-4" /> {r ? 'Edit' : 'Mark'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <EditDay
          staff={editing.staff}
          record={editing.record}
          date={data.date}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

// ----------------------------------------------------------- monthly ------

function MonthNav({ month, today, setMonth, children }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className="btn btn-secondary btn-sm" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month">
        <ChevronLeft className="size-4" />
      </button>
      <input className="input w-auto" type="month" value={month} max={today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} />
      <button className="btn btn-secondary btn-sm" disabled={month >= today.slice(0, 7)} onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month">
        <ChevronRight className="size-4" />
      </button>
      <span className="text-sm font-semibold text-stone-600">{monthLabel(month)}</span>
      {children}
    </div>
  );
}

function Monthly({ month, setMonth, openStaff }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data: d } = await api.get('/attendance/month', { params: { month } });
      setData(d);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [month]);
  useEffect(() => {
    load();
  }, [load]);

  if (error && !data) return <ErrorBox message={error} onRetry={load} />;
  if (!data) return <PageLoader />;

  const exportCsv = () =>
    downloadCsv(
      `attendance-${data.month}.csv`,
      ['Month', 'Name', 'Username', 'Role', 'Days worked', 'Present', 'Half days', 'Leave', 'Absent', 'Missed check-out', 'Hours'],
      data.summary.map((r) => [
        data.month,
        r.staff.name,
        r.staff.username,
        ROLE[r.staff.role],
        r.daysWorked,
        r.present,
        r.halfDays,
        r.leave,
        r.absent,
        r.missedCheckOut,
        r.hours,
      ]),
    );

  return (
    <div className="space-y-3">
      <MonthNav month={data.month} today={data.today} setMonth={setMonth}>
        <button className="btn btn-secondary btn-sm ml-auto" onClick={exportCsv}>
          <Download className="size-4" /> CSV
        </button>
      </MonthNav>
      <p className="text-xs text-stone-500">Days worked = present days + half days × ½. Hours count only days with both check-in and check-out.</p>
      {!data.summary.length ? (
        <EmptyState icon={CalendarDays} title="No attendance this month" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-stone-50 text-left text-xs tracking-wide text-stone-500 uppercase">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3 text-right">Days worked</th>
                <th className="px-4 py-3 text-right">Present</th>
                <th className="px-4 py-3 text-right">Half</th>
                <th className="px-4 py-3 text-right">Leave</th>
                <th className="px-4 py-3 text-right">Absent</th>
                <th className="px-4 py-3 text-right">No check-out</th>
                <th className="px-4 py-3 text-right">Hours</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 tabular-nums">
              {data.summary.map((r) => (
                <tr key={r.staff.id} className="cursor-pointer hover:bg-stone-50" onClick={() => openStaff(r.staff)}>
                  <td className="px-4 py-3">
                    <span className="font-semibold">{r.staff.name}</span>
                    <span className="block text-xs text-stone-500">{ROLE[r.staff.role]}</span>
                  </td>
                  <td className="px-4 py-3 text-right font-bold">{r.daysWorked}</td>
                  <td className="px-4 py-3 text-right">{r.present}</td>
                  <td className="px-4 py-3 text-right">{r.halfDays}</td>
                  <td className="px-4 py-3 text-right">{r.leave}</td>
                  <td className="px-4 py-3 text-right">{r.absent}</td>
                  <td className={`px-4 py-3 text-right ${r.missedCheckOut ? 'font-semibold text-amber-700' : ''}`}>{r.missedCheckOut}</td>
                  <td className="px-4 py-3 text-right font-semibold whitespace-nowrap">{hoursLabel(r.hours)}</td>
                  <td className="px-4 py-3 text-right">
                    <span className="btn btn-ghost btn-sm">Days</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** One person's month, day by day, with totals and editing. */
function StaffMonth({ staff, month, setMonth, onBack }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data: d } = await api.get('/attendance/month', { params: { month, staffId: staff.id } });
      setData(d);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [month, staff.id]);
  useEffect(() => {
    load();
  }, [load]);

  if (error && !data) return <ErrorBox message={error} onRetry={load} />;
  if (!data) return <PageLoader />;

  const byDate = new Map(data.records.map((r) => [r.date, r]));
  const last = data.to < data.today ? data.to : data.today;
  const days = [];
  for (let d = data.from; d <= last; d = addDays(d, 1)) days.push(d);
  days.reverse();
  const t = data.summary[0];

  const exportCsv = () =>
    downloadCsv(
      `attendance-${staff.username}-${data.month}.csv`,
      ['Date', 'Day', 'Status', 'Check-in', 'Check-out', 'Hours', 'Note', 'Changed by'],
      [...days].reverse().map((d) => {
        const r = byDate.get(d);
        return [
          d,
          dayLabel(d, { weekday: 'short' }),
          r ? ATTENDANCE_STATUS[r.status].label + (r.missedCheckOut ? ' (no check-out)' : '') : 'Not marked',
          r ? clockTime(r.checkIn) : '',
          r ? clockTime(r.checkOut) : '',
          r ? r.hours : '',
          r?.note || '',
          r?.editor?.name || '',
        ];
      }),
    );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <button className="btn btn-ghost btn-sm" onClick={onBack}>
          <ArrowLeft className="size-4" /> All staff
        </button>
        <h2 className="text-lg font-bold">{staff.name}</h2>
        <span className="text-sm text-stone-500">{ROLE[staff.role]}</span>
      </div>
      <MonthNav month={data.month} today={data.today} setMonth={setMonth}>
        <button className="btn btn-secondary btn-sm ml-auto" onClick={exportCsv}>
          <Download className="size-4" /> CSV
        </button>
      </MonthNav>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
        {[
          ['Days worked', t.daysWorked],
          ['Hours', hoursLabel(t.hours)],
          ['Present', t.present],
          ['Half days', t.halfDays],
          ['Leave', t.leave],
          ['Absent', t.absent],
        ].map(([label, v]) => (
          <div key={label} className="card px-3 py-2">
            <p className="text-xs text-stone-500">{label}</p>
            <p className="text-lg font-bold tabular-nums">{v}</p>
          </div>
        ))}
      </div>
      {t.missedCheckOut > 0 && (
        <p className="flex items-center gap-1.5 text-sm text-amber-800">
          <AlertTriangle className="size-4" /> {t.missedCheckOut} day{t.missedCheckOut > 1 ? 's' : ''} without a check-out - add the time so the hours count.
        </p>
      )}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-stone-50 text-left text-xs tracking-wide text-stone-500 uppercase">
            <tr>
              <th className="px-4 py-3">Day</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">In</th>
              <th className="px-4 py-3">Out</th>
              <th className="px-4 py-3">Hours</th>
              <th className="px-4 py-3">Note</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {days.map((d) => {
              const r = byDate.get(d);
              return (
                <tr key={d} className={r ? '' : 'text-stone-400'}>
                  <td className="px-4 py-2.5 font-semibold whitespace-nowrap text-stone-800">{dayLabel(d)}</td>
                  <td className="px-4 py-2.5">
                    <StatusChip record={r} />
                  </td>
                  <td className="px-4 py-2.5 tabular-nums">{r?.checkIn ? clockTime(r.checkIn) : '-'}</td>
                  <td className="px-4 py-2.5 tabular-nums">{r?.checkOut ? clockTime(r.checkOut) : '-'}</td>
                  <td className="px-4 py-2.5 tabular-nums">{hoursCell(r)}</td>
                  <td className="max-w-[200px] truncate px-4 py-2.5 text-stone-500" title={r?.note || ''}>
                    {r?.note || ''}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button className="btn btn-ghost btn-sm" onClick={() => setEditing({ date: d, record: r })} aria-label={`Edit ${dayLabel(d)}`}>
                      <Pencil className="size-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editing && (
        <EditDay
          staff={staff}
          record={editing.record}
          date={editing.date}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

// -------------------------------------------------------------- page ------

export default function Attendance() {
  const [view, setView] = useState('day');
  const [date, setDate] = useState(indiaToday);
  const [month, setMonth] = useState(() => indiaToday().slice(0, 7));
  const [person, setPerson] = useState(null);

  return (
    <div className="space-y-4">
      <div className="inline-flex rounded-xl bg-stone-200/70 p-1">
        {[
          ['day', 'Daily'],
          ['month', 'Monthly report'],
        ].map(([v, label]) => (
          <button
            key={v}
            onClick={() => {
              setView(v);
              setPerson(null);
            }}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${view === v ? 'bg-white shadow-sm' : 'text-stone-600'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {view === 'day' && <Daily date={date} setDate={setDate} />}
      {view === 'month' && !person && <Monthly month={month} setMonth={setMonth} openStaff={setPerson} />}
      {view === 'month' && person && <StaffMonth staff={person} month={month} setMonth={setMonth} onBack={() => setPerson(null)} />}
    </div>
  );
}
