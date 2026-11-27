import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BadgeIndianRupee,
  BellOff,
  BellRing,
  ChefHat,
  ClipboardList,
  History as HistoryIcon,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  MonitorSmartphone,
  PackageX,
  PlusCircle,
  ReceiptText,
  Search,
  Timer,
  UserRound,
  Wifi,
  WifiOff,
} from 'lucide-react';
import AttendanceBar from '../../components/AttendanceBar.jsx';
import BillModal from '../../components/BillModal.jsx';
import CounterOrder from '../../components/CounterOrder.jsx';
import OrderDetailsModal from '../../components/OrderDetailsModal.jsx';
import { EmptyState, ErrorBox, FoodMark, Modal, OrderTypeBadge, PageLoader, ProductImage, StatusBadge, Toggle } from '../../components/ui.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api, errorMessage } from '../../services/api.js';
import { useSocketConnected, useSocketEvent } from '../../services/socket.js';
import { formatTime, isoDate, itemCount, minutesSince, qtyLabel, itemsSummary } from '../../utils/format.js';
import { ACTIVE_STATUSES, cancelledByCustomer, nextAction, playNewOrderSound, playPaidSound, unlockAudio } from '../../utils/orders.js';
import { readJson, writeJson } from '../../utils/session.js';

const COLUMNS = [
  { status: 'PLACED', title: 'New', short: 'New', dot: 'bg-amber-400', accent: 'border-t-amber-400' },
  { status: 'ACCEPTED', title: 'Accepted', short: 'Accepted', dot: 'bg-sky-400', accent: 'border-t-sky-400' },
  { status: 'PREPARING', title: 'Preparing', short: 'Cooking', dot: 'bg-violet-400', accent: 'border-t-violet-400' },
  { status: 'READY', title: 'Ready to serve', short: 'Ready', dot: 'bg-emerald-500', accent: 'border-t-emerald-500' },
  { status: 'DELIVERED', title: 'Served today', short: 'Served', dot: 'bg-stone-400', accent: 'border-t-stone-300' },
];
// Minutes in a status before a card turns amber, then red (x2).
const ATTENTION_MINUTES = { PLACED: 2, ACCEPTED: 8, PREPARING: 15, READY: 3 };
// Each step has its own colour so the right button is easy to hit in a rush.
const ACTION_STYLE = {
  ACCEPTED: 'bg-amber-500 hover:bg-amber-600 text-white',
  PREPARING: 'bg-violet-600 hover:bg-violet-700 text-white',
  READY: 'bg-emerald-600 hover:bg-emerald-700 text-white',
  DELIVERED: 'bg-stone-900 hover:bg-stone-800 text-white',
};

// ------------------------------------------------------------ live data ----

/** All active orders + today's served ones, kept live over the socket. */
function useLiveOrders() {
  const { user: me } = useAuth();
  const { money } = useSettings();
  const toast = useToast();
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState(null);
  const [claims, setClaims] = useState([]);
  const [sound, setSoundState] = useState(() => readJson('teatech.sound', true));
  const ordersRef = useRef(null);
  ordersRef.current = orders;
  const soundRef = useRef(sound);
  soundRef.current = sound;

  const setSound = (v) => {
    setSoundState(v);
    writeJson('teatech.sound', v);
    if (v) {
      unlockAudio();
      playNewOrderSound();
    }
  };
  const ding = () => soundRef.current && playNewOrderSound();

  const load = useCallback(async () => {
    try {
      const [active, delivered] = await Promise.all([
        api.get('/orders', { params: { status: ACTIVE_STATUSES.join(','), limit: 300 } }),
        api.get('/orders', { params: { status: 'DELIVERED', from: isoDate(), to: isoDate(), limit: 60 } }),
      ]);
      const map = new Map();
      [...active.data.orders, ...delivered.data.orders].forEach((o) => map.set(o.id, o));
      setOrders(map);
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Could not load orders.'));
    }
  }, []);

  const loadClaims = useCallback(async () => {
    try {
      const { data } = await api.get('/bills', { params: { paymentStatus: 'PENDING' } });
      setClaims(data.bills.filter((b) => b.upiClaimRef));
    } catch {
      /* optional */
    }
  }, []);

  useEffect(() => {
    load();
    loadClaims();
  }, [load, loadClaims]);

  const upsert = useCallback(
    (o) =>
      setOrders((prev) => {
        const next = new Map(prev);
        if (o.status === 'CANCELLED') next.delete(o.id);
        else next.set(o.id, o);
        return next;
      }),
    [],
  );

  useSocketEvent('connect', () => {
    load();
    loadClaims();
  });
  useSocketEvent('order:new', (o) => {
    upsert(o);
    if (o.byStaff) {
      // Entered by staff: no ding for the person who entered it.
      if (o.createdBy !== me.id) toast.info(`${o.history?.[0]?.note || 'Staff order'} - ${o.orderNumber}, table ${o.table?.tableNumber}`, 5000);
      return;
    }
    ding();
    const kind = o.orderType === 'PARCEL' ? 'PARCEL order' : 'order';
    toast.show(
      o.isRepeat ? `Table ${o.table?.tableNumber} added another ${kind} (${o.orderNumber})` : `New ${kind} - Table ${o.table?.tableNumber} (${o.orderNumber})`,
      'info',
      6000,
    );
  });
  useSocketEvent('order:updated', (o) => {
    const before = ordersRef.current?.get(o.id);
    upsert(o);
    if (before && before.status !== 'CANCELLED' && cancelledByCustomer(o)) {
      ding();
      toast.error(`Table ${o.table?.tableNumber} cancelled ${o.orderNumber} - don't prepare it`, 8000);
    }
    if (o.acceptedByUser?.id === me.id && before && before.acceptedByUser?.id !== me.id && before.status === o.status) {
      ding();
      toast.info(`Order ${o.orderNumber} (table ${o.table?.tableNumber}) is now yours`, 7000);
    }
  });
  useSocketEvent('bill:updated', (b) => {
    loadClaims();
    if (b.paidOnline && b.paymentStatus === 'PAID') {
      // Customer paid by themselves (QR / online): soundbox-style chime + "Received ₹X"
      if (soundRef.current) playPaidSound(b.total);
      toast.success(`Table ${b.tableNumber} paid ${money(b.total)} online ✓ - no need to check`, 7000);
    }
    if (b.upiClaimRef && b.paymentStatus === 'PENDING') {
      ding();
      toast.show(`Table ${b.tableNumber} says they paid ${money(b.total)} by UPI. Please check and confirm.`, 'info', 10000);
    }
  });

  return { orders, error, load, upsert, claims, loadClaims, sound, setSound };
}

/** Re-render every 20s so timers stay current. */
function useTick(ms = 20000) {
  const [, setN] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

// ----------------------------------------------------------- order card ----

function WaitTimer({ order }) {
  const since = order.history?.at(-1)?.createdAt || order.createdAt;
  const mins = minutesSince(since);
  const limit = ATTENTION_MINUTES[order.status];
  if (!limit) return <span className="text-xs text-stone-400">{formatTime(order.deliveredAt || since)}</span>;
  const tone = mins >= limit * 2 ? 'bg-red-100 text-red-700' : mins >= limit ? 'bg-amber-100 text-amber-800' : 'bg-emerald-50 text-emerald-700';
  return (
    <span className={`chip tabular-nums ${tone}`} title={`In this step for ${mins} min`}>
      {mins >= limit * 2 ? <AlertTriangle className="size-3" /> : <Timer className="size-3" />}
      {mins < 1 ? 'now' : `${mins}m`}
    </span>
  );
}

function OrderCard({ order, onAction, onOpen, onTake, busy, me }) {
  const { money } = useSettings();
  const next = nextAction(order);
  const parcel = order.orderType === 'PARCEL';
  const owner = order.acceptedByUser;
  const mine = owner?.id === me.id;
  const locked = owner && !mine && me.role !== 'ADMIN';
  const unowned = !owner && !['PLACED', 'DELIVERED', 'CANCELLED'].includes(order.status);
  const isNew = order.status === 'PLACED';

  return (
    <article
      className={`animate-pop-in overflow-hidden rounded-2xl bg-white shadow-sm ring-1 transition ${
        isNew ? 'ring-2 ring-amber-300' : 'ring-stone-200'
      } ${locked ? 'opacity-55' : ''}`}
    >
      <button onClick={onOpen} className="block w-full p-3.5 text-left">
        <div className="flex items-start gap-3">
          <span
            className={`flex size-12 shrink-0 flex-col items-center justify-center rounded-xl leading-none font-bold ${
              parcel ? 'bg-orange-500 text-white' : 'bg-stone-900 text-white'
            }`}
          >
            <span className="text-[9px] font-semibold tracking-wider opacity-70">{parcel ? 'PARCEL' : 'TABLE'}</span>
            <span className="text-lg">{order.table?.tableNumber}</span>
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <span className="text-sm font-semibold whitespace-nowrap">{order.orderNumber}</span>
              <WaitTimer order={order} />
            </div>
            <p className="mt-0.5 text-xs text-stone-500">
              {itemCount(order)} item{itemCount(order) > 1 ? 's' : ''} · {money(order.total)}
              {order.source === 'STAFF' && <span className="ml-1.5 chip bg-stone-100 px-1.5 text-[10px] text-stone-600">Staff entered</span>}
            </p>
            {owner ? (
              <p className={`mt-1 flex items-center gap-1 text-xs font-semibold ${mine ? 'text-brand-strong' : 'text-stone-500'}`}>
                <UserRound className="size-3" /> {mine ? 'You' : owner.name}
              </p>
            ) : (
              unowned && <p className="mt-1 text-xs font-semibold text-red-600">No waiter - take it</p>
            )}
          </div>
        </div>

        <ul className="mt-3 space-y-1.5">
          {order.items.map((it) => (
            <li key={it.id} className="flex gap-2 text-sm">
              <span className="flex h-5 min-w-6 items-center justify-center rounded-md bg-stone-100 px-1 text-xs font-bold">{qtyLabel(it)}</span>
              <span className="min-w-0 flex-1">
                {it.productName}
                {it.specialInstructions && (
                  <span className="mt-0.5 block rounded-md bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800">📝 {it.specialInstructions}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </button>

      <div className="px-3.5 pb-3.5">
        {order.status === 'DELIVERED' ? (
          <div className="flex items-center justify-between border-t border-stone-100 pt-2.5 text-xs">
            <span className="text-stone-500">Served {formatTime(order.deliveredAt || order.updatedAt)}</span>
            <StatusBadge status={order.paymentStatus} label={order.paymentStatus === 'PAID' ? 'Paid' : 'Not paid yet'} />
          </div>
        ) : locked ? (
          <p className="rounded-xl bg-stone-100 py-2.5 text-center text-xs font-semibold text-stone-500">{owner.name} is handling this</p>
        ) : unowned && me.role !== 'ADMIN' ? (
          <button onClick={() => onTake(order)} disabled={busy} className="btn btn-secondary w-full py-3 text-base">
            Take this order
          </button>
        ) : (
          next && (
            <button onClick={() => onAction(order, next.status)} disabled={busy} className={`btn w-full py-3 text-base shadow-sm ${ACTION_STYLE[next.status]}`}>
              {busy ? 'Saving…' : next.label}
            </button>
          )
        )}
      </div>
    </article>
  );
}

// ---------------------------------------------------------------- board ----

function Board({ live, openOrder }) {
  const { user: me } = useAuth();
  const { money } = useSettings();
  const toast = useToast();
  const { orders, error, load, upsert, claims, loadClaims } = live;
  const [view, setViewState] = useState(() => readJson('teatech.boardView', me.role === 'WAITER' ? 'mine' : 'all'));
  const [mobileCol, setMobileCol] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [billId, setBillId] = useState(null);
  useTick();

  const setView = (v) => {
    setViewState(v);
    writeJson('teatech.boardView', v);
  };

  const run = async (order, request, success) => {
    setBusyId(order.id);
    try {
      const { data } = await request();
      upsert(data.order);
      if (success) toast.success(success, 2000);
    } catch (err) {
      toast.error(errorMessage(err));
      load();
    } finally {
      setBusyId(null);
    }
  };
  const act = (order, status) =>
    run(order, () => api.patch(`/orders/${order.id}/status`, { status }), status === 'ACCEPTED' ? `${order.orderNumber} is yours` : null);
  const take = (order) => run(order, () => api.patch(`/orders/${order.id}/assign`, { userId: me.id }), `${order.orderNumber} is yours`);

  const byStatus = useMemo(() => {
    const visible = (o) =>
      view === 'all' || o.status === 'PLACED' || o.acceptedByUser?.id === me.id || (!o.acceptedByUser && o.status !== 'DELIVERED');
    const groups = Object.fromEntries(COLUMNS.map((c) => [c.status, []]));
    for (const o of orders?.values() || []) if (visible(o)) groups[o.status]?.push(o);
    for (const [status, list] of Object.entries(groups)) {
      list.sort((a, b) => (status === 'DELIVERED' ? new Date(b.deliveredAt) - new Date(a.deliveredAt) : new Date(a.createdAt) - new Date(b.createdAt)));
    }
    groups.DELIVERED = groups.DELIVERED.slice(0, 20);
    return groups;
  }, [orders, view, me.id]);

  if (error && !orders) return <ErrorBox message={error} onRetry={load} />;
  if (!orders) return <PageLoader label="Loading orders…" />;

  // Phone: one status at a time - default to the first one with work in it.
  const firstBusy = COLUMNS.find((c) => c.status !== 'DELIVERED' && byStatus[c.status].length)?.status || 'PLACED';
  const shownCol = mobileCol || firstBusy;

  const column = (col, compact) => (
    <section key={col.status} className={`rounded-2xl ${compact ? '' : `border-t-4 bg-stone-100/70 p-2.5 ${col.accent}`}`}>
      {!compact && (
        <h2 className="mb-2.5 flex items-center justify-between px-1 text-xs font-bold tracking-wider text-stone-600 uppercase">
          {col.title}
          <span className="rounded-full bg-white px-2 py-0.5 text-xs text-stone-800 shadow-sm">{byStatus[col.status].length}</span>
        </h2>
      )}
      <div className="space-y-2.5">
        {byStatus[col.status].map((o) => (
          <OrderCard key={o.id} order={o} me={me} busy={busyId === o.id} onAction={act} onTake={take} onOpen={() => openOrder(o.id)} />
        ))}
        {!byStatus[col.status].length && (
          <div className="rounded-xl border-2 border-dashed border-stone-200 py-10 text-center text-xs text-stone-400">
            {col.status === 'PLACED' ? 'No new orders - you will hear a ding' : 'Nothing here'}
          </div>
        )}
      </div>
    </section>
  );

  return (
    <div className="pb-24 lg:pb-6">
      {claims.length > 0 && (
        <div className="mx-4 mb-3 rounded-2xl border border-amber-300 bg-amber-50 p-3">
          <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-amber-900">
            <BadgeIndianRupee className="size-4" /> UPI payments to confirm
          </p>
          <div className="flex flex-wrap gap-2">
            {claims.map((b) => (
              <button key={b.id} onClick={() => setBillId(b.id)} className="btn btn-sm border border-amber-300 bg-white text-amber-900">
                Table {b.table?.tableNumber} · {money(b.total)} · ref {b.upiClaimRef}
              </button>
            ))}
          </div>
        </div>
      )}
      {billId && <BillModal billId={billId} onClose={() => setBillId(null)} onChanged={loadClaims} />}

      <div className="flex items-center gap-2 px-4 pb-3">
        <div className="inline-flex rounded-xl bg-stone-200/70 p-1" role="tablist" aria-label="Which orders to show">
          {[
            ['mine', 'My orders'],
            ['all', 'All orders'],
          ].map(([v, label]) => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${view === v ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Phone / tablet: status chips + one list */}
      <div className="lg:hidden">
        <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pb-3">
          {COLUMNS.map((c) => {
            const n = byStatus[c.status].length;
            const on = shownCol === c.status;
            return (
              <button
                key={c.status}
                onClick={() => setMobileCol(c.status)}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition ${
                  on ? 'bg-stone-900 text-white shadow' : 'bg-white text-stone-700 ring-1 ring-stone-200'
                }`}
              >
                <span className={`size-2 rounded-full ${c.dot} ${c.status === 'PLACED' && n ? 'animate-pulse' : ''}`} />
                {c.short}
                <span className={`rounded-full px-1.5 text-xs ${on ? 'bg-white/20' : 'bg-stone-100'}`}>{n}</span>
              </button>
            );
          })}
        </div>
        <div className="mx-auto max-w-xl px-4">{column(COLUMNS.find((c) => c.status === shownCol), true)}</div>
      </div>

      {/* Desktop: all columns */}
      <div className="hidden gap-3 overflow-x-auto px-4 pb-2 lg:grid lg:grid-cols-[repeat(5,minmax(250px,1fr))]">{COLUMNS.map((c) => column(c, false))}</div>
    </div>
  );
}

// --------------------------------------------------------------- tables ----

const TABLE_STATE = {
  NEW: ['New order', 'bg-amber-400 text-amber-950', 1],
  READY: ['Serve now', 'bg-emerald-500 text-white', 2],
  COOKING: ['In progress', 'bg-violet-500 text-white', 3],
  UNPAID: ['Waiting to pay', 'bg-sky-500 text-white', 4],
  FREE: ['Free', 'bg-white text-stone-700 ring-1 ring-stone-200', 5],
  OFF: ['Closed', 'bg-stone-200 text-stone-500', 6],
};

function Tables({ live, openOrder }) {
  const { money } = useSettings();
  const toast = useToast();
  const { user: me } = useAuth();
  const [tables, setTables] = useState(null);
  const [selected, setSelected] = useState(null);
  const [billId, setBillId] = useState(null);
  const [unpaid, setUnpaid] = useState([]);

  const loadTables = useCallback(async () => {
    try {
      const [t, u] = await Promise.all([api.get('/tables'), api.get('/orders', { params: { status: 'DELIVERED', paymentStatus: 'PENDING', limit: 300 } })]);
      setTables(t.data.tables);
      setUnpaid(u.data.orders);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }, [toast]);
  useEffect(() => {
    loadTables();
  }, [loadTables, live.orders]);
  useSocketEvent('bill:updated', loadTables);

  const info = useMemo(() => {
    const byTable = new Map();
    const add = (o) => {
      const t = byTable.get(o.table.id) || { active: [], unpaid: [] };
      if (ACTIVE_STATUSES.includes(o.status)) t.active.push(o);
      byTable.set(o.table.id, t);
    };
    for (const o of live.orders?.values() || []) add(o);
    for (const o of unpaid) {
      const t = byTable.get(o.table.id) || { active: [], unpaid: [] };
      t.unpaid.push(o);
      byTable.set(o.table.id, t);
    }
    return byTable;
  }, [live.orders, unpaid]);

  if (!tables) return <PageLoader label="Loading tables…" />;

  const stateOf = (t) => {
    const i = info.get(t.id);
    if (t.status !== 'ACTIVE' && !i?.active.length) return 'OFF';
    if (i?.active.some((o) => o.status === 'PLACED')) return 'NEW';
    if (i?.active.some((o) => o.status === 'READY')) return 'READY';
    if (i?.active.length) return 'COOKING';
    if (i?.unpaid.length) return 'UNPAID';
    return 'FREE';
  };
  const sel = selected && tables.find((t) => t.id === selected);
  const selInfo = sel && (info.get(sel.id) || { active: [], unpaid: [] });

  const billTable = async () => {
    try {
      const { data } = await api.post('/bills', { tableId: sel.id });
      setSelected(null);
      setBillId(data.bill.id);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="px-4 pb-24 lg:pb-6">
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-600">
        {Object.entries(TABLE_STATE)
          .filter(([k]) => k !== 'OFF')
          .map(([k, [label, cls]]) => (
            <span key={k} className="flex items-center gap-1.5">
              <span className={`size-3 rounded ${cls.split(' ')[0]} ${k === 'FREE' ? 'ring-1 ring-stone-300' : ''}`} /> {label}
            </span>
          ))}
      </div>
      <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
        {tables.map((t) => {
          const state = stateOf(t);
          const [label, cls] = TABLE_STATE[state];
          const i = info.get(t.id);
          const mine = i?.active.some((o) => o.acceptedByUser?.id === me.id);
          return (
            <button
              key={t.id}
              onClick={() => setSelected(t.id)}
              className={`relative flex aspect-square flex-col items-center justify-center rounded-2xl p-2 shadow-sm transition active:scale-95 ${cls} ${
                state === 'NEW' ? 'animate-pulse' : ''
              }`}
            >
              {mine && <UserRound className="absolute top-2 right-2 size-3.5 opacity-80" aria-label="Your table" />}
              <span className="text-[10px] font-semibold tracking-wider uppercase opacity-70">Table</span>
              <span className="text-2xl leading-tight font-bold">{t.tableNumber}</span>
              <span className="mt-0.5 text-[11px] font-semibold">{label}</span>
              {i?.unpaid.length > 0 && state !== 'UNPAID' && <span className="mt-0.5 text-[10px] opacity-80">+ bill due</span>}
            </button>
          );
        })}
      </div>

      <Modal open={!!sel} onClose={() => setSelected(null)} title={sel ? `Table ${sel.tableNumber}` : ''}>
        {sel && (
          <div className="space-y-4">
            {!selInfo.active.length && !selInfo.unpaid.length && <p className="text-sm text-stone-500">No open orders. The table is free.</p>}
            {[...selInfo.active, ...selInfo.unpaid].map((o) => (
              <button
                key={o.id}
                onClick={() => {
                  setSelected(null);
                  openOrder(o.id);
                }}
                className="flex w-full items-center gap-3 rounded-xl bg-stone-50 p-3 text-left hover:bg-stone-100"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 font-semibold">
                    {o.orderNumber} {o.orderType === 'PARCEL' && <OrderTypeBadge type="PARCEL" />}
                  </span>
                  <span className="block truncate text-xs text-stone-500">{itemsSummary(o.items)}</span>
                </span>
                <span className="text-right text-sm">
                  <span className="block font-semibold">{money(o.total)}</span>
                  <StatusBadge status={o.status} />
                </span>
              </button>
            ))}
            {selInfo.unpaid.length > 0 && (
              <button className="btn btn-primary w-full" onClick={billTable}>
                <ReceiptText className="size-4" /> Bill table · {money(selInfo.unpaid.reduce((s, o) => s + o.total, 0))}
              </button>
            )}
          </div>
        )}
      </Modal>
      {billId && <BillModal billId={billId} onClose={() => setBillId(null)} onChanged={loadTables} />}
    </div>
  );
}

// -------------------------------------------------------------- history ----

function History({ openOrder }) {
  const { money } = useSettings();
  const [date, setDate] = useState(isoDate());
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [orderType, setOrderType] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/orders', {
        params: { from: date, to: date, status: status || undefined, orderType: orderType || undefined, q: q || undefined, limit: 300 },
      });
      setData(res.data);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [date, status, orderType, q]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);
  useSocketEvent('order:updated', () => load());

  const total = data?.orders.filter((o) => o.status !== 'CANCELLED').reduce((s, o) => s + o.total, 0) || 0;

  return (
    <div className="mx-auto max-w-4xl space-y-3 px-4 pb-24 lg:pb-8">
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <input type="date" className="input sm:w-auto" value={date} max={isoDate()} onChange={(e) => setDate(e.target.value)} />
        <select className="input sm:w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {['PLACED', 'ACCEPTED', 'PREPARING', 'READY', 'DELIVERED', 'CANCELLED'].map((s) => (
            <option key={s} value={s}>
              {s.charAt(0) + s.slice(1).toLowerCase()}
            </option>
          ))}
        </select>
        <select className="input sm:w-auto" value={orderType} onChange={(e) => setOrderType(e.target.value)}>
          <option value="">Dine-in & parcel</option>
          <option value="DINE_IN">Dine-in only</option>
          <option value="PARCEL">Parcel only</option>
        </select>
        <label className="relative sm:min-w-40 sm:flex-1">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400" />
          <input className="input pl-9" placeholder="Order no." value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      {data && (
        <p className="text-xs text-stone-500">
          {data.orders.length} orders · {money(total)}
        </p>
      )}
      {error && <ErrorBox message={error} onRetry={load} />}
      {!data ? (
        <PageLoader />
      ) : !data.orders.length ? (
        <EmptyState icon={HistoryIcon} title="No orders">
          No orders match these filters.
        </EmptyState>
      ) : (
        <div className="card divide-y divide-stone-100 overflow-hidden">
          {data.orders.map((o) => (
            <button key={o.id} onClick={() => openOrder(o.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-stone-50">
              <span
                className={`flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-bold ${
                  o.orderType === 'PARCEL' ? 'bg-orange-100 text-orange-800' : 'bg-stone-100'
                }`}
              >
                {o.table?.tableNumber}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 font-semibold">
                  {o.orderNumber} <span className="font-normal text-stone-500">· {formatTime(o.createdAt)}</span>
                </span>
                {o.status === 'CANCELLED' && o.cancelReason && <span className="block truncate text-xs text-red-600">{o.cancelReason}</span>}
                <span className="block truncate text-xs text-stone-500">{itemsSummary(o.items)}</span>
              </span>
              <span className="text-right">
                <span className="block font-semibold">{money(o.total)}</span>
                <StatusBadge status={o.status} />
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- stock ----

function Stock() {
  const toast = useToast();
  const { money } = useSettings();
  const [products, setProducts] = useState(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    api
      .get('/products')
      .then(({ data }) => setProducts(data.products))
      .catch((err) => toast.error(errorMessage(err)));
  }, [toast]);

  const toggle = async (p, isAvailable) => {
    setProducts((list) => list.map((x) => (x.id === p.id ? { ...x, isAvailable } : x)));
    try {
      await api.patch(`/products/${p.id}/availability`, { isAvailable });
      toast.success(`${p.name} is now ${isAvailable ? 'available' : 'sold out'}`, 2000);
    } catch (err) {
      setProducts((list) => list.map((x) => (x.id === p.id ? { ...x, isAvailable: !isAvailable } : x)));
      toast.error(errorMessage(err));
    }
  };

  if (!products) return <PageLoader />;
  const shown = products
    .filter((p) => p.status === 'ACTIVE' && p.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(a.isAvailable) - Number(b.isAvailable)); // sold out first
  const soldOut = products.filter((p) => p.status === 'ACTIVE' && !p.isAvailable).length;

  return (
    <div className="mx-auto max-w-2xl space-y-3 px-4 pb-24 lg:pb-8">
      <div className="rounded-2xl bg-white p-4 ring-1 ring-stone-200">
        <p className="font-semibold">{soldOut ? `${soldOut} item${soldOut > 1 ? 's' : ''} sold out` : 'Everything is available ✓'}</p>
        <p className="text-sm text-stone-500">Switch an item off when it runs out - customers see “Sold out” straight away.</p>
      </div>
      <label className="relative block">
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400" />
        <input className="input pl-9" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="card divide-y divide-stone-100 overflow-hidden">
        {shown.map((p) => (
          <div key={p.id} className={`flex items-center gap-3 px-4 py-3 ${p.isAvailable ? '' : 'bg-stone-50'}`}>
            <ProductImage src={p.image} name={p.name} category={p.category?.name} className={`size-10 shrink-0 rounded-xl text-xl ${p.isAvailable ? '' : 'grayscale'}`} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 font-semibold">
                <FoodMark type={p.foodType} size="size-3.5" />
                {p.name}
              </span>
              <span className="text-xs text-stone-500">
                {p.category?.name} · {money(p.price)}
              </span>
            </span>
            <span className={`text-xs font-semibold ${p.isAvailable ? 'text-emerald-700' : 'text-red-600'}`}>{p.isAvailable ? 'Available' : 'Sold out'}</span>
            <Toggle checked={p.isAvailable} label={`${p.name} available`} onChange={(v) => toggle(p, v)} />
          </div>
        ))}
      </div>
    </div>
  );
}

// ----------------------------------------------------------------- page ----

const TABS = [
  ['board', 'Orders', ClipboardList],
  ['tables', 'Tables', LayoutGrid],
  ['new', 'New order', PlusCircle],
  ['bills', 'Bills', ReceiptText, ['ADMIN', 'COUNTER']],
  ['history', 'History', HistoryIcon],
  ['stock', 'Sold out', PackageX],
];

/** Counter / cashier: unpaid bills to collect, and today's paid ones. */
function Bills() {
  const { money } = useSettings();
  const [bills, setBills] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [show, setShow] = useState('PENDING');

  const load = useCallback(async () => {
    try {
      const params = show === 'PENDING' ? { paymentStatus: 'PENDING' } : { paymentStatus: 'PAID', from: isoDate(), to: isoDate() };
      const { data } = await api.get('/bills', { params });
      setBills(data.bills);
    } catch {
      setBills([]);
    }
  }, [show]);
  useEffect(() => {
    load();
  }, [load]);
  useSocketEvent('bill:updated', load);

  const total = (bills || []).reduce((s, b) => s + b.total, 0);
  return (
    <div className="mx-auto max-w-3xl space-y-3 px-4 pb-24 lg:pb-8">
      <div className="flex items-center gap-2">
        <div className="inline-flex rounded-xl bg-stone-200/70 p-1">
          {[
            ['PENDING', 'To collect'],
            ['PAID', 'Paid today'],
          ].map(([v, label]) => (
            <button
              key={v}
              onClick={() => setShow(v)}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${show === v ? 'bg-white shadow-sm' : 'text-stone-600'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {bills && (
          <span className="ml-auto text-sm text-stone-500">
            {bills.length} bills · <strong className="text-stone-900">{money(total)}</strong>
          </span>
        )}
      </div>
      {!bills ? (
        <PageLoader />
      ) : !bills.length ? (
        <EmptyState icon={ReceiptText} title={show === 'PENDING' ? 'Nothing to collect' : 'No payments yet today'}>
          {show === 'PENDING' ? 'All bills are paid ✓' : 'Paid bills will show here.'}
        </EmptyState>
      ) : (
        <div className="card divide-y divide-stone-100 overflow-hidden">
          {bills.map((b) => (
            <button key={b.id} onClick={() => setOpenId(b.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-stone-50">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-xs font-bold">
                {b.table?.tableNumber === 'Counter' ? '🛍️' : `T${b.table?.tableNumber}`}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 font-semibold">
                  {b.billNumber}
                  {b.type === 'TABLE' && <span className="chip bg-brand/10 text-brand-strong">Table</span>}
                  {b.upiClaimRef && b.paymentStatus === 'PENDING' && <span className="chip bg-amber-200 text-amber-900">UPI to confirm</span>}
                </span>
                <span className="block truncate text-xs text-stone-500">
                  {formatTime(b.issuedAt)} · {b.orders.map((o) => o.orderNumber).join(', ')}
                  {b.paymentMethod && ` · ${b.paymentMethod}`}
                </span>
              </span>
              <span className="font-bold">{money(b.total)}</span>
            </button>
          ))}
        </div>
      )}
      {openId && <BillModal billId={openId} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  );
}

export default function WaiterDashboard() {
  const { user, logout } = useAuth();
  const { settings } = useSettings();
  const connected = useSocketConnected();
  // Counter staff start on New order; tabs a role can't use are hidden.
  const tabs = TABS.filter(([, , , roles]) => !roles || roles.includes(user.role));
  const [tab, setTabState] = useState(() => {
    const saved = readJson('teatech.waiterTab', null);
    return tabs.some(([k]) => k === saved) ? saved : user.role === 'COUNTER' ? 'new' : 'board';
  });
  const [openId, setOpenId] = useState(null);
  const live = useLiveOrders();
  useTick(30000);

  const setTab = (t) => {
    setTabState(t);
    writeJson('teatech.waiterTab', t);
    window.scrollTo({ top: 0 });
  };

  const all = [...(live.orders?.values() || [])];
  const stats = {
    newOrders: all.filter((o) => o.status === 'PLACED').length,
    mine: all.filter((o) => o.acceptedByUser?.id === user.id && ACTIVE_STATUSES.includes(o.status)).length,
    ready: all.filter((o) => o.status === 'READY' && (o.acceptedByUser?.id === user.id || user.role === 'ADMIN' || !o.acceptedByUser)).length,
    claims: live.claims.length,
  };
  const badge = { board: stats.newOrders, tables: stats.ready, bills: stats.claims };

  return (
    <div className="min-h-dvh bg-stone-50" onClick={unlockAudio}>
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/95 backdrop-blur">
        <div className="flex items-center gap-3 px-4 py-2.5">
          <span className="flex size-10 items-center justify-center rounded-xl bg-brand text-lg text-brand-ink">
            <ChefHat className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate leading-tight font-bold">{settings.cafeName}</h1>
            <p className="flex items-center gap-1.5 truncate text-xs text-stone-500">
              <span className={`size-1.5 rounded-full ${connected ? 'bg-emerald-500' : 'animate-pulse bg-red-500'}`} />
              {connected ? 'Live' : 'Reconnecting…'} · {user.name}
            </p>
          </div>
          <button
            onClick={() => live.setSound(!live.sound)}
            className={`rounded-xl p-2.5 ${live.sound ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-400'}`}
            title={live.sound ? 'New-order sound on' : 'New-order sound off'}
            aria-label={live.sound ? 'Turn new-order sound off' : 'Turn new-order sound on'}
          >
            {live.sound ? <BellRing className="size-4.5" /> : <BellOff className="size-4.5" />}
          </button>
          {!connected && <WifiOff className="size-4.5 text-red-500" aria-label="Offline" />}
          {connected && <Wifi className="hidden size-4.5 text-emerald-600 sm:block" aria-label="Online" />}
          {user.role === 'ADMIN' && (
            <Link to="/admin" className="btn btn-ghost btn-sm" title="Admin">
              <LayoutDashboard className="size-4" />
              <span className="hidden sm:inline">Admin</span>
            </Link>
          )}
          {['ADMIN', 'COUNTER'].includes(user.role) && (
            <a href="/display" target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm" title="Open the customer display (for the counter phone/tablet)">
              <MonitorSmartphone className="size-4" />
              <span className="hidden sm:inline">Customer display</span>
            </a>
          )}
          <button onClick={logout} className="btn btn-ghost btn-sm" title="Log out">
            <LogOut className="size-4" />
            <span className="hidden sm:inline">Log out</span>
          </button>
        </div>

        {/* Check in / out (waiter and counter staff) */}
        {['WAITER', 'COUNTER'].includes(user.role) && <AttendanceBar />}

        {/* At-a-glance counts */}
        <div className="no-scrollbar flex gap-2 overflow-x-auto px-4 pb-2.5">
          {[
            ['New orders', stats.newOrders, stats.newOrders ? 'bg-amber-400 text-amber-950' : 'bg-stone-100 text-stone-500', () => setTab('board')],
            ['My orders', stats.mine, 'bg-stone-100 text-stone-700', () => setTab('board')],
            ['Ready to serve', stats.ready, stats.ready ? 'bg-emerald-500 text-white' : 'bg-stone-100 text-stone-500', () => setTab('board')],
            ['UPI to confirm', stats.claims, stats.claims ? 'bg-sky-500 text-white' : 'bg-stone-100 text-stone-500', () => setTab('board')],
          ].map(([label, n, cls, go]) => (
            <button key={label} onClick={go} className={`flex shrink-0 items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold ${cls}`}>
              <span className="text-base leading-none font-bold tabular-nums">{n}</span> {label}
            </button>
          ))}
        </div>

        {/* Desktop tabs */}
        <nav className="hidden gap-1 px-4 lg:flex">
          {tabs.map(([key, label, Icon]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-semibold ${tab === key ? 'border-brand text-brand-strong' : 'border-transparent text-stone-500'}`}
            >
              <Icon className="size-4" /> {label}
              {badge[key] > 0 && <span className="rounded-full bg-red-500 px-1.5 text-[11px] leading-4 text-white">{badge[key]}</span>}
            </button>
          ))}
        </nav>
      </header>

      <main className="pt-3">
        {tab === 'board' && <Board live={live} openOrder={setOpenId} />}
        {tab === 'tables' && <Tables live={live} openOrder={setOpenId} />}
        {tab === 'new' && (
          <div className="lg:px-4">
            <CounterOrder onDone={() => setTab('board')} />
          </div>
        )}
        {tab === 'bills' && <Bills />}
        {tab === 'history' && <History openOrder={setOpenId} />}
        {tab === 'stock' && <Stock />}
      </main>

      {/* Phone: bottom navigation, easy to reach with a thumb */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
        style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
      >
        {tabs.map(([key, label, Icon]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`relative flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-semibold ${tab === key ? 'text-brand-strong' : 'text-stone-500'}`}
          >
            {tab === key && <span className="absolute top-0 h-0.5 w-10 rounded-full bg-brand" />}
            <Icon className="size-5" />
            {label}
            {badge[key] > 0 && (
              <span className="absolute top-1.5 left-1/2 ml-2 min-w-4 rounded-full bg-red-500 px-1 text-[10px] leading-4 text-white">{badge[key]}</span>
            )}
          </button>
        ))}
      </nav>

      {openId && <OrderDetailsModal orderId={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}
