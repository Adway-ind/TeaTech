import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Clock, LogIn, LogOut } from 'lucide-react';
import { useToast } from '../context/ToastContext.jsx';
import { api, errorMessage } from '../services/api.js';
import { useSocketEvent } from '../services/socket.js';
import { clockTime, dayLabel, hoursLabel, hoursSince } from '../utils/attendance.js';

/** Waiter / counter: check in and out of today's shift from the dashboard header. */
export default function AttendanceBar() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    try {
      const { data: d } = await api.get('/attendance/me');
      setData(d);
    } catch {
      /* the bar just stays hidden */
    }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(() => setTick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, [load]);
  useSocketEvent('connect', load);

  const act = async (kind) => {
    if (kind === 'out' && !window.confirm('Check out now? You cannot check in again today.')) return;
    setBusy(true);
    try {
      const { data: d } = await api.post(`/attendance/check-${kind}`, {});
      toast.success(kind === 'in' ? `Checked in at ${clockTime(d.record.checkIn)}` : `Checked out at ${clockTime(d.record.checkOut)} · ${hoursLabel(d.record.hours)}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
      load();
    }
  };

  if (!data) return null;
  const { open, record, missed } = data;
  const status = record?.status;

  let text;
  let tone = 'bg-stone-100 text-stone-700';
  let action = null;
  if (open) {
    tone = 'bg-emerald-50 text-emerald-800';
    text = (
      <>
        On duty since <strong>{clockTime(open.checkIn)}</strong> · {hoursLabel(hoursSince(open.checkIn))}
      </>
    );
    action = (
      <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => act('out')}>
        <LogOut className="size-4" /> Check out
      </button>
    );
  } else if (record?.checkIn && record.checkOut) {
    text = (
      <>
        Today: {clockTime(record.checkIn)} – {clockTime(record.checkOut)} · <strong>{hoursLabel(record.hours)}</strong>
      </>
    );
  } else if (record?.checkIn) {
    // Checked in today but over the shift limit: treated as a missed check-out
    tone = 'bg-amber-50 text-amber-900';
    text = <>Checked in at {clockTime(record.checkIn)}, no check-out. Ask an admin to fix it.</>;
  } else {
    tone = 'bg-amber-50 text-amber-900';
    text = status === 'LEAVE' ? 'Marked on leave today' : status === 'ABSENT' ? 'Marked absent today' : 'You have not checked in today';
    action = (
      <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act('in')}>
        <LogIn className="size-4" /> Check in
      </button>
    );
  }

  const missedDays = missed.filter((m) => m.date !== record?.date);
  return (
    <div className="px-4 pb-2.5">
      <div className={`flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs ${tone}`}>
        <Clock className="size-4 shrink-0" />
        <span className="min-w-0 flex-1">{text}</span>
        {action}
      </div>
      {missedDays.length > 0 && (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-amber-800">
          <AlertTriangle className="size-3.5 shrink-0" />
          No check-out on {missedDays.map((m) => dayLabel(m.date, { day: 'numeric', month: 'short' })).join(', ')}. Ask an admin to correct it.
        </p>
      )}
    </div>
  );
}
