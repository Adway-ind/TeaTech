import { useCallback, useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import OrderDetailsModal from '../../components/OrderDetailsModal.jsx';
import { EmptyState, ErrorBox, OrderTypeBadge, PageLoader, StatusBadge } from '../../components/ui.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { api, errorMessage } from '../../services/api.js';
import { useSocketEvent } from '../../services/socket.js';
import { formatDateTime, isoDate, itemCount, itemsSummary } from '../../utils/format.js';
import { PageHeader } from './AdminLayout.jsx';

const STATUSES = ['PLACED', 'ACCEPTED', 'PREPARING', 'READY', 'DELIVERED', 'CANCELLED'];
const PAGE = 50;

export default function AdminOrders() {
  const { money } = useSettings();
  const [tables, setTables] = useState([]);
  const [filters, setFilters] = useState({ from: isoDate(), to: isoDate(), status: '', orderType: '', tableId: '', paymentStatus: '', q: '' });
  const [page, setPage] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [openId, setOpenId] = useState(null);

  useEffect(() => {
    api.get('/tables').then(({ data }) => setTables(data.tables)).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    try {
      const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
      const res = await api.get('/orders', { params: { ...params, limit: PAGE, offset: page * PAGE } });
      setData(res.data);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [filters, page]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);
  useSocketEvent('order:new', load);
  useSocketEvent('order:updated', load);

  const set = (k) => (e) => {
    setPage(0);
    setFilters((f) => ({ ...f, [k]: e.target.value }));
  };

  return (
    <div>
      <PageHeader title="Orders" subtitle={data ? `${data.total} order${data.total === 1 ? '' : 's'} match` : undefined} />
      <div className="mb-3 flex flex-wrap gap-1.5">
        {[
          ['', 'All orders'],
          ['active', 'In progress'],
          ['DELIVERED', 'Delivered'],
          ['CANCELLED', 'Cancelled'],
        ].map(([value, label]) => {
          const status = value === 'active' ? 'PLACED,ACCEPTED,PREPARING,READY' : value;
          return (
            <button
              key={label}
              onClick={() => {
                setPage(0);
                setFilters((f) => ({ ...f, status }));
              }}
              className={`btn btn-sm ${filters.status === status ? 'btn-primary' : 'btn-secondary'}`}
            >
              {label}
            </button>
          );
        })}
      </div>
      <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-7">
        <label>
          <span className="label">Type</span>
          <select className="input" value={filters.orderType} onChange={set('orderType')}>
            <option value="">All</option>
            <option value="DINE_IN">Dine-in</option>
            <option value="PARCEL">Parcel</option>
          </select>
        </label>
        <label>
          <span className="label">From</span>
          <input type="date" className="input" value={filters.from} onChange={set('from')} />
        </label>
        <label>
          <span className="label">To</span>
          <input type="date" className="input" value={filters.to} onChange={set('to')} />
        </label>
        <label>
          <span className="label">Status</span>
          <select className="input" value={filters.status} onChange={set('status')}>
            <option value="">All</option>
            {filters.status.includes(',') && <option value={filters.status}>In progress</option>}
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.charAt(0) + s.slice(1).toLowerCase()}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">Table</span>
          <select className="input" value={filters.tableId} onChange={set('tableId')}>
            <option value="">All</option>
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                Table {t.tableNumber}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">Payment</span>
          <select className="input" value={filters.paymentStatus} onChange={set('paymentStatus')}>
            <option value="">All</option>
            <option value="PENDING">Unpaid</option>
            <option value="PAID">Paid</option>
          </select>
        </label>
        <label>
          <span className="label">Search</span>
          <span className="relative block">
            <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400" />
            <input className="input pl-9" placeholder="Order no." value={filters.q} onChange={set('q')} />
          </span>
        </label>
      </div>

      {error && <ErrorBox message={error} onRetry={load} />}
      {!data ? (
        <PageLoader />
      ) : !data.orders.length ? (
        <EmptyState title="No orders found">Try a different date range or filter.</EmptyState>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-stone-50 text-left text-xs tracking-wide text-stone-500 uppercase">
              <tr>
                <th className="px-4 py-3">Order</th>
                <th className="px-4 py-3">Table</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Placed</th>
                <th className="px-4 py-3">Items</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Payment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {data.orders.map((o) => (
                <tr key={o.id} onClick={() => setOpenId(o.id)} className="cursor-pointer hover:bg-stone-50">
                  <td className="px-4 py-3 font-semibold">{o.orderNumber}</td>
                  <td className="px-4 py-3">{o.table?.tableNumber}</td>
                  <td className="px-4 py-3">
                    <OrderTypeBadge type={o.orderType} />
                    {o.source === 'STAFF' && <span className="mt-0.5 block text-[11px] text-stone-500">staff entered</span>}
                  </td>
                  <td className="px-4 py-3 text-stone-500">{formatDateTime(o.createdAt)}</td>
                  <td className="max-w-xs truncate px-4 py-3 text-stone-600" title={itemsSummary(o.items)}>
                    {itemCount(o)} · {o.items.map((i) => i.productName).join(', ')}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold">{money(o.total)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={o.status} />
                    {o.status === 'CANCELLED' && o.cancelReason && (
                      <span className="mt-0.5 block max-w-40 truncate text-xs text-red-600" title={o.cancelReason}>
                        {o.cancelReason}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={o.paymentStatus} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.total > PAGE && (
            <div className="flex items-center justify-between border-t border-stone-100 px-4 py-3 text-sm">
              <span className="text-stone-500">
                {page * PAGE + 1}-{Math.min(data.total, (page + 1) * PAGE)} of {data.total}
              </span>
              <div className="flex gap-2">
                <button className="btn btn-secondary btn-sm" disabled={!page} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </button>
                <button className="btn btn-secondary btn-sm" disabled={(page + 1) * PAGE >= data.total} onClick={() => setPage((p) => p + 1)}>
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {openId && <OrderDetailsModal orderId={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}
