import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  ChefHat,
  Clock,
  CreditCard,
  Globe,
  IndianRupee,
  Plus,
  Printer,
  ShoppingBag,
  Smartphone,
  UtensilsCrossed,
} from 'lucide-react';
import OrderDetailsModal from '../../components/OrderDetailsModal.jsx';
import { ErrorBox, OrderTypeBadge, PageLoader, StatusBadge } from '../../components/ui.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { api, errorMessage } from '../../services/api.js';
import { useSocketEvent } from '../../services/socket.js';
import { formatTime, formatWeight, itemsSummary } from '../../utils/format.js';
import { BarChart } from './AdminLayout.jsx';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** "+12% vs yesterday" (same time of day). */
function Trend({ now, before }) {
  if (!before && !now) return <span className="text-xs text-stone-400">No sales yet</span>;
  if (!before) return <span className="text-xs text-stone-400">Yesterday: none by now</span>;
  const pct = Math.round(((now - before) / before) * 100);
  const up = pct >= 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${up ? 'text-emerald-700' : 'text-red-600'}`}>
      {up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
      {Math.abs(pct)}% vs yesterday
    </span>
  );
}

function Kpi({ label, value, icon: Icon, children, tone = 'bg-brand/10 text-brand-strong' }) {
  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-medium text-stone-500">{label}</p>
        <span className={`flex size-9 items-center justify-center rounded-xl ${tone}`}>
          <Icon className="size-4.5" />
        </span>
      </div>
      <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums">{value}</p>
      <div className="mt-1 min-h-4">{children}</div>
    </div>
  );
}

const PAY_META = {
  CASH: ['Cash', Banknote, 'bg-emerald-500'],
  UPI: ['UPI (staff confirmed)', Smartphone, 'bg-violet-500'],
  CARD: ['Card', CreditCard, 'bg-sky-500'],
  ONLINE: ['Online (Razorpay)', Globe, 'bg-amber-500'],
};

export default function AdminDashboard() {
  const { money } = useSettings();
  const { user } = useAuth();
  const [stats, setStats] = useState(null);
  const [recent, setRecent] = useState([]);
  const [error, setError] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);
  const timer = useRef(null);

  const load = useCallback(async () => {
    try {
      const [s, r] = await Promise.all([api.get('/reports/dashboard'), api.get('/orders', { params: { limit: 8 } })]);
      setStats(s.data);
      setRecent(r.data.orders);
      setUpdatedAt(new Date());
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const soon = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(load, 800);
  };
  useSocketEvent('order:new', soon);
  useSocketEvent('order:updated', soon);
  useSocketEvent('bill:updated', soon);

  if (error && !stats) return <ErrorBox message={error} onRetry={load} />;
  if (!stats) return <PageLoader />;

  const hours = Array.from({ length: 24 }, (_, h) => h).filter((h) => h >= 7 || stats.hourly.some((x) => x.hour === h));
  const hourly = hours.map((h) => ({ label: `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`, value: stats.hourly.find((x) => x.hour === h)?.orders || 0 }));
  const payTotal = Object.values(stats.paymentSplit).reduce((s, v) => s + v.amount, 0);
  const kitchen = stats.kitchen;
  const inKitchen = Object.values(kitchen).reduce((s, v) => s + v, 0);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-stone-500">
            {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
          <h1 className="font-display text-2xl font-bold sm:text-3xl">
            {greeting()}, {user.name.split(' ')[0]}
          </h1>
          {updatedAt && (
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-stone-400">
              <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" /> Live · updated {formatTime(updatedAt)}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/admin/products" className="btn btn-secondary btn-sm">
            <Plus className="size-4" /> Product
          </Link>
          <Link to="/admin/tables" className="btn btn-secondary btn-sm">
            <Printer className="size-4" /> Table QR codes
          </Link>
          <Link to="/waiter" className="btn btn-primary btn-sm">
            <UtensilsCrossed className="size-4" /> Waiter board
          </Link>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Today's sales" value={money(stats.todaySales)} icon={IndianRupee}>
          <Trend now={stats.todaySales} before={stats.yesterday.sales} />
        </Kpi>
        <Kpi label="Orders" value={stats.todayOrders} icon={ShoppingBag} tone="bg-sky-100 text-sky-700">
          <span className="text-xs text-stone-500">
            {stats.orderTypes.DINE_IN.orders} dine-in · {stats.orderTypes.PARCEL.orders} parcel
            {stats.cancelledOrders > 0 && ` · ${stats.cancelledOrders} cancelled`}
          </span>
        </Kpi>
        <Kpi label="Collected" value={money(stats.todayCollected)} icon={CheckCircle2} tone="bg-emerald-100 text-emerald-700">
          <span className="text-xs text-stone-500">
            {stats.todaySales > stats.todayCollected ? `${money(stats.todaySales - stats.todayCollected)} still unpaid` : 'All sales collected'}
          </span>
        </Kpi>
        <Kpi label="Average order" value={money(stats.todayOrders - stats.cancelledOrders ? stats.todaySales / (stats.todayOrders - stats.cancelledOrders) : 0)} icon={Clock} tone="bg-violet-100 text-violet-700">
          <span className="text-xs text-stone-500">{stats.completedOrders} delivered today</span>
        </Kpi>
      </div>

      {(stats.lowStock.length > 0 || stats.customToday.count > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {stats.lowStock.length > 0 && (
            <section className="card border-l-4 border-l-amber-400 p-5">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="font-semibold">Low stock</h2>
                <Link to="/admin/products" className="text-sm font-semibold text-brand-strong">
                  Add stock →
                </Link>
              </div>
              <div className="flex flex-wrap gap-2">
                {stats.lowStock.map((p) => (
                  <span key={p.id} className={`chip ${p.stockQty <= 0 ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`}>
                    {p.name}: {p.stockQty <= 0 ? 'sold out' : `${p.sellBy !== 'PIECE' ? formatWeight(p.stockQty, p.sellBy === 'VOLUME' ? 'ML' : 'G') : p.stockQty} left`}
                  </span>
                ))}
              </div>
            </section>
          )}
          {stats.customToday.count > 0 && (
            <section className="card border-l-4 border-l-sky-400 p-5">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="font-semibold">Custom-price items today</h2>
                <Link to="/admin/reports" className="text-sm font-semibold text-brand-strong">
                  Details →
                </Link>
              </div>
              <p className="text-sm text-stone-600">
                {stats.customToday.count} item{stats.customToday.count > 1 ? 's' : ''} typed in at the counter · {money(stats.customToday.total)}
              </p>
              <p className="mt-1 truncate text-xs text-stone-400">
                {stats.customToday.list.slice(0, 4).map((c) => `${c.name} ${money(c.price)} (${c.staff || '?'})`).join(' · ')}
              </p>
            </section>
          )}
        </div>
      )}

      {/* Kitchen now + payments */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-semibold">
              <ChefHat className="size-4.5 text-stone-500" /> Right now
            </h2>
            <Link to="/waiter" className="text-sm font-semibold text-brand-strong">
              Open board →
            </Link>
          </div>
          {inKitchen === 0 ? (
            <p className="rounded-xl bg-stone-50 p-4 text-center text-sm text-stone-500">No orders in progress. All caught up ✓</p>
          ) : (
            <div className="grid grid-cols-4 gap-2 text-center">
              {[
                ['PLACED', 'New', 'bg-amber-50 text-amber-800 ring-amber-200'],
                ['ACCEPTED', 'Accepted', 'bg-sky-50 text-sky-800 ring-sky-200'],
                ['PREPARING', 'Preparing', 'bg-violet-50 text-violet-800 ring-violet-200'],
                ['READY', 'Ready', 'bg-emerald-50 text-emerald-800 ring-emerald-200'],
              ].map(([s, label, cls]) => (
                <div key={s} className={`rounded-xl p-3 ring-1 ${cls} ${s === 'PLACED' && kitchen[s] ? 'animate-pulse' : ''}`}>
                  <p className="text-2xl font-bold">{kitchen[s]}</p>
                  <p className="text-xs font-semibold">{label}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card p-5">
          <h2 className="mb-3 font-semibold">How customers paid today</h2>
          {payTotal === 0 ? (
            <p className="rounded-xl bg-stone-50 p-4 text-center text-sm text-stone-500">No payments yet today</p>
          ) : (
            <>
              <div className="mb-3 flex h-3 overflow-hidden rounded-full bg-stone-100">
                {Object.entries(stats.paymentSplit).map(([k, v]) => (
                  <div key={k} className={PAY_META[k]?.[2] || 'bg-stone-400'} style={{ width: `${(v.amount / payTotal) * 100}%` }} title={k} />
                ))}
              </div>
              <ul className="space-y-1.5 text-sm">
                {Object.entries(stats.paymentSplit)
                  .sort((a, b) => b[1].amount - a[1].amount)
                  .map(([k, v]) => {
                    const [label, Icon, dot] = PAY_META[k] || [k, Banknote, 'bg-stone-400'];
                    return (
                      <li key={k} className="flex items-center gap-2">
                        <span className={`size-2.5 rounded-full ${dot}`} />
                        <Icon className="size-4 text-stone-400" />
                        <span className="flex-1">{label}</span>
                        <span className="text-xs text-stone-400">{v.count} bills</span>
                        <span className="w-20 text-right font-semibold tabular-nums">{money(v.amount)}</span>
                      </li>
                    );
                  })}
              </ul>
            </>
          )}
        </section>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <section className="card p-5 xl:col-span-2">
          <h2 className="font-semibold">Orders by hour</h2>
          <BarChart data={hourly} />
        </section>
        <section className="card p-5">
          <h2 className="mb-3 font-semibold">Popular today</h2>
          {stats.popularProducts.length ? (
            <ol className="space-y-2.5">
              {stats.popularProducts.map((p, i) => {
                const max = stats.popularProducts[0].quantity || 1;
                return (
                  <li key={p.name} className="text-sm">
                    <div className="flex items-center gap-3">
                      <span className="flex size-6 items-center justify-center rounded-full bg-brand/10 text-xs font-bold text-brand-strong">{i + 1}</span>
                      <span className="flex-1 truncate">{p.name}</span>
                      <span className="font-semibold">{p.grams ? formatWeight(p.grams, p.measure) : p.quantity}</span>
                    </div>
                    <div className="mt-1 ml-9 h-1.5 rounded-full bg-stone-100">
                      <div className="h-full rounded-full bg-brand/70" style={{ width: `${(p.quantity / max) * 100}%` }} />
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="text-sm text-stone-400">No sales yet today</p>
          )}
        </section>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <section className="card overflow-hidden xl:col-span-2">
          <div className="flex items-center justify-between p-5 pb-3">
            <h2 className="font-semibold">Recent orders</h2>
            <Link to="/admin/orders" className="text-sm font-semibold text-brand-strong">
              View all
            </Link>
          </div>
          <div className="divide-y divide-stone-100">
            {recent.map((o) => (
              <button key={o.id} onClick={() => setOpenId(o.id)} className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm hover:bg-stone-50">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-xs font-bold">T{o.table?.tableNumber}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 font-semibold">
                    {o.orderNumber}
                    {o.orderType === 'PARCEL' && <OrderTypeBadge type="PARCEL" />}
                  </span>
                  <span className="block truncate text-xs text-stone-500">
                    {formatTime(o.createdAt)} · {itemsSummary(o.items)}
                  </span>
                </span>
                <span className="font-semibold">{money(o.total)}</span>
                <StatusBadge status={o.status} />
              </button>
            ))}
            {!recent.length && <p className="px-5 pb-5 text-sm text-stone-400">No orders yet</p>}
          </div>
        </section>
        <div className="space-y-4">
          <section className="card p-5">
            <h2 className="mb-3 font-semibold">Busy tables</h2>
            {stats.busyTables.length ? (
              stats.busyTables.map((t) => (
                <div key={t.id} className="flex justify-between py-1 text-sm">
                  <span>Table {t.tableNumber}</span>
                  <span className="text-stone-500">
                    {t.orders} orders · {money(t.revenue)}
                  </span>
                </div>
              ))
            ) : (
              <p className="text-sm text-stone-400">No orders yet today</p>
            )}
          </section>
          <section className="card p-5">
            <h2 className="mb-3 font-semibold">Waiters today</h2>
            {stats.waiters.length ? (
              stats.waiters.map((w) => (
                <div key={w.id} className="flex items-center justify-between gap-2 py-1 text-sm">
                  <span className="flex items-center gap-2">
                    <span className="flex size-7 items-center justify-center rounded-full bg-stone-100 text-xs font-bold">{w.name.charAt(0)}</span>
                    {w.name}
                  </span>
                  <span className="text-right text-xs text-stone-500">
                    {w.delivered} delivered
                    {w.avgDeliveryMinutes !== null && <span className="block">{w.avgDeliveryMinutes} min avg</span>}
                  </span>
                </div>
              ))
            ) : (
              <p className="text-sm text-stone-400">No waiter activity yet</p>
            )}
          </section>
        </div>
      </div>
      {openId && <OrderDetailsModal orderId={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}
