import { useCallback, useEffect, useState } from 'react';
import { ErrorBox, PageLoader } from '../../components/ui.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { api, errorMessage } from '../../services/api.js';
import { formatWeight, isoDate, STATUS_LABEL } from '../../utils/format.js';
import { BarChart, PageHeader, StatTile } from './AdminLayout.jsx';
import GstReport from './reports/GstReport.jsx';
import SalesReport from './reports/SalesReport.jsx';

const day = 864e5;
const PRESETS = [
  ['Today', () => [isoDate(), isoDate()], 'day'],
  ['Last 7 days', () => [isoDate(Date.now() - 6 * day), isoDate()], 'day'],
  ['Last 30 days', () => [isoDate(Date.now() - 29 * day), isoDate()], 'day'],
  ['This month', () => [isoDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)), isoDate()], 'day'],
  ['Last 12 months', () => [isoDate(new Date(new Date().getFullYear() - 1, new Date().getMonth() + 1, 1)), isoDate()], 'month'],
];

function Table({ head, rows, empty = 'No data for this period' }) {
  if (!rows.length) return <p className="py-6 text-center text-sm text-stone-400">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs tracking-wide text-stone-500 uppercase">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`pb-2 ${i ? 'text-right' : ''}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={`py-2 ${j ? 'text-right tabular-nums' : 'font-medium'}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Overview() {
  const { money } = useSettings();
  const [range, setRange] = useState(() => {
    const [from, to] = PRESETS[1][1]();
    return { from, to, group: 'day' };
  });
  const [preset, setPreset] = useState('Last 7 days');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/reports/summary', { params: range });
      setData(res.data);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [range]);

  useEffect(() => {
    load();
  }, [load]);

  const choose = ([label, fn, group]) => {
    const [from, to] = fn();
    setPreset(label);
    setRange({ from, to, group });
  };

  const fmtPeriod = (p) => {
    if (range.group === 'month') return new Date(`${p}-01`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
    return new Date(p).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  };

  return (
    <div>
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((p) => (
            <button key={p[0]} onClick={() => choose(p)} className={`btn btn-sm ${preset === p[0] ? 'btn-primary' : 'btn-secondary'}`}>
              {p[0]}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-end gap-2">
          <label>
            <span className="label">From</span>
            <input type="date" className="input" value={range.from} max={range.to} onChange={(e) => (setPreset(null), setRange((r) => ({ ...r, from: e.target.value })))} />
          </label>
          <label>
            <span className="label">To</span>
            <input type="date" className="input" value={range.to} min={range.from} onChange={(e) => (setPreset(null), setRange((r) => ({ ...r, to: e.target.value })))} />
          </label>
          <label>
            <span className="label">Group by</span>
            <select className="input" value={range.group} onChange={(e) => setRange((r) => ({ ...r, group: e.target.value }))}>
              <option value="day">Day</option>
              <option value="week">Week</option>
              <option value="month">Month</option>
            </select>
          </label>
        </div>
      </div>

      {error && <ErrorBox message={error} onRetry={load} />}
      {!data ? (
        <PageLoader />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Sales" value={money(data.totals.revenue)} hint={`${money(data.totals.collected)} collected`} />
            <StatTile label="Orders" value={data.totals.orders} hint={`${data.totals.completed} completed · ${data.totals.cancelled} cancelled`} />
            <StatTile label="Average order" value={money(data.totals.averageOrder)} />
            <StatTile label="Pending" value={data.totals.pending} hint="Placed but not delivered yet" />
          </div>

          <section className="card p-5">
            <h2 className="font-semibold">Sales by {range.group}</h2>
            <BarChart data={data.sales.map((s) => ({ label: fmtPeriod(s.period), value: s.revenue }))} format={money} />
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="card p-5">
              <h2 className="mb-3 font-semibold">Dine-in vs parcel</h2>
              {(() => {
                const { DINE_IN: d, PARCEL: p } = data.orderTypes;
                const all = d.orders + p.orders || 1;
                return (
                  <>
                    <div className="mb-4 flex h-3 overflow-hidden rounded-full bg-stone-100">
                      <div className="bg-teal-600" style={{ width: `${(d.orders / all) * 100}%` }} />
                      <div className="bg-orange-500" style={{ width: `${(p.orders / all) * 100}%` }} />
                    </div>
                    <Table
                      head={['Type', 'Orders', 'Share', 'Revenue']}
                      rows={[
                        ['Dine-in', d.orders, `${Math.round((d.orders / all) * 100)}%`, money(d.revenue)],
                        ['Parcel', p.orders, `${Math.round((p.orders / all) * 100)}%`, money(p.revenue)],
                      ]}
                    />
                  </>
                );
              })()}
            </section>
            <section className="card p-5">
              <h2 className="mb-3 font-semibold">Cancelled orders</h2>
              <div className="mb-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-stone-50 p-2">
                  <p className="text-xl font-bold">{data.cancellations.byCustomer}</p>
                  <p className="text-xs text-stone-500">by customer</p>
                </div>
                <div className="rounded-xl bg-stone-50 p-2">
                  <p className="text-xl font-bold">{data.cancellations.byStaff}</p>
                  <p className="text-xs text-stone-500">by staff</p>
                </div>
                <div className="rounded-xl bg-stone-50 p-2">
                  <p className="text-xl font-bold">{money(data.cancellations.lostValue)}</p>
                  <p className="text-xs text-stone-500">value</p>
                </div>
              </div>
              <Table
                head={['Order', 'By', 'Reason']}
                rows={data.cancellations.list.slice(0, 10).map((c) => [c.orderNumber, c.cancelledBy, c.reason?.replace(/^Cancelled by customer:?\s*/, '') || '-'])}
                empty="No cancelled orders in this period"
              />
            </section>
            <section className="card p-5 lg:col-span-2">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-semibold">Typed prices (custom items & weighed items)</h2>
                <span className="text-sm text-stone-500">
                  {data.customItems.count} lines · {money(data.customItems.total)}
                </span>
              </div>
              <Table
                head={['Item', 'Qty', 'Price', 'Total', 'By', 'Order']}
                rows={data.customItems.list.slice(0, 50).map((c) => [
                  `${c.name}${c.isCustom ? '' : ' (menu item, price entered)'}${c.status === 'CANCELLED' ? ' (cancelled)' : ''}`,
                  c.weightLabel || (c.weightGrams ? formatWeight(c.weightGrams, c.measureUnit || 'G') : c.quantity),
                  money(c.price),
                  money(c.total),
                  c.staff || '-',
                  c.orderNumber,
                ])}
                empty="No custom items in this period"
              />
              <p className="mt-2 text-xs text-stone-400">Check these now and then - staff typed the price themselves.</p>
            </section>
            <section className="card p-5">
              <h2 className="mb-3 font-semibold">Best-selling products</h2>
              <Table
                head={['Product', 'Sold', 'Revenue']}
                rows={data.bestSellers.map((p) => [p.name, p.grams ? formatWeight(p.grams, p.measure) : p.quantity, money(p.revenue)])}
              />
            </section>
            <section className="card p-5">
              <h2 className="mb-3 font-semibold">Low-selling products</h2>
              <Table
                head={['Product', 'Sold', 'Revenue']}
                rows={data.lowSellers.map((p) => [p.name, p.grams ? formatWeight(p.grams, p.measure) : p.quantity, money(p.revenue)])}
                empty="Shown once more than 10 products have sold in this period"
              />
            </section>
            <section className="card p-5">
              <h2 className="mb-3 font-semibold">Waiter performance</h2>
              <Table
                head={['Waiter', 'Accepted', 'Delivered', 'Avg. time']}
                rows={data.waiters.map((w) => [w.name, w.handled, w.delivered, w.avgDeliveryMinutes === null ? '-' : `${w.avgDeliveryMinutes} min`])}
              />
              <p className="mt-2 text-xs text-stone-400">Average time = from order placed to delivered.</p>
            </section>
            <section className="card p-5">
              <h2 className="mb-3 font-semibold">Orders by status</h2>
              <Table head={['Status', 'Orders']} rows={Object.entries(data.statusCounts).map(([s, c]) => [STATUS_LABEL[s], c])} />
              <h2 className="mt-6 mb-3 font-semibold">Revenue by product</h2>
              <Table head={['Product', 'Revenue']} rows={[...data.products].sort((a, b) => b.revenue - a.revenue).slice(0, 10).map((p) => [p.name, money(p.revenue)])} />
            </section>
            <section className="card p-5 lg:col-span-2">
              <h2 className="mb-3 font-semibold">Tables</h2>
              <Table head={['Table', 'Orders', 'Revenue']} rows={data.tables.map((t) => [`Table ${t.tableNumber}`, t.orders, money(t.revenue)])} />
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

const TABS = [
  ['overview', 'Overview', 'Orders, best sellers, tables and staff.'],
  ['sales', 'Sales', 'Day-wise sales, payment modes, cash and item-wise sales.'],
  ['gst', 'GST', 'Monthly GST summary for your accountant: sales, purchases and tax payable.'],
];

export default function Reports() {
  const [tab, setTab] = useState(() => {
    try {
      return sessionStorage.getItem('teatech.reportTab') || 'overview';
    } catch {
      return 'overview';
    }
  });
  const pick = (t) => {
    setTab(t);
    try {
      sessionStorage.setItem('teatech.reportTab', t);
    } catch {
      /* private mode */
    }
  };
  return (
    <div>
      <PageHeader title="Reports" subtitle={TABS.find(([k]) => k === tab)?.[2]}>
        <div className="inline-flex rounded-xl bg-stone-200/70 p-1">
          {TABS.map(([k, l]) => (
            <button key={k} onClick={() => pick(k)} className={`rounded-lg px-4 py-1.5 text-sm font-semibold ${tab === k ? 'bg-white shadow-sm' : 'text-stone-500'}`}>
              {l}
            </button>
          ))}
        </div>
      </PageHeader>
      {tab === 'sales' ? <SalesReport /> : tab === 'gst' ? <GstReport /> : <Overview />}
    </div>
  );
}
