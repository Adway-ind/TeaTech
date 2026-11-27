import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import BillModal from '../../components/BillModal.jsx';
import { EmptyState, ErrorBox, Field, Modal, PageLoader, StatusBadge } from '../../components/ui.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api, errorMessage } from '../../services/api.js';
import { useSocketEvent } from '../../services/socket.js';
import { formatDateTime, isoDate } from '../../utils/format.js';
import { PageHeader } from './AdminLayout.jsx';

export default function Bills() {
  const { money } = useSettings();
  const toast = useToast();
  const [filters, setFilters] = useState({ from: isoDate(new Date(Date.now() - 6 * 864e5)), to: isoDate(), paymentStatus: '', type: '' });
  const [bills, setBills] = useState(null);
  const [error, setError] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [creating, setCreating] = useState(false);
  const [tables, setTables] = useState([]);
  const [tableId, setTableId] = useState('');

  const load = useCallback(async () => {
    try {
      const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
      const { data } = await api.get('/bills', { params });
      setBills(data.bills);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);
  useSocketEvent('bill:updated', load);

  const openCreate = async () => {
    setCreating(true);
    try {
      const { data } = await api.get('/tables');
      const withUnpaid = data.tables.filter((t) => t.unpaidOrders > 0);
      setTables(withUnpaid);
      setTableId(withUnpaid[0]?.id || '');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const createTableBill = async () => {
    try {
      const { data } = await api.post('/bills', { tableId: Number(tableId) });
      setCreating(false);
      setOpenId(data.bill.id);
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));
  const totals = (bills || []).reduce(
    (t, b) => ({ all: t.all + b.total, paid: t.paid + (b.paymentStatus === 'PAID' ? b.total : 0) }),
    { all: 0, paid: 0 },
  );

  return (
    <div>
      <PageHeader title="Bills" subtitle={bills ? `${bills.length} bills · ${money(totals.paid)} paid of ${money(totals.all)}` : undefined}>
        <button className="btn btn-primary" onClick={openCreate}>
          <Plus className="size-4" /> Combined table bill
        </button>
      </PageHeader>
      <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-4">
        <label>
          <span className="label">From</span>
          <input type="date" className="input" value={filters.from} onChange={set('from')} />
        </label>
        <label>
          <span className="label">To</span>
          <input type="date" className="input" value={filters.to} onChange={set('to')} />
        </label>
        <label>
          <span className="label">Payment</span>
          <select className="input" value={filters.paymentStatus} onChange={set('paymentStatus')}>
            <option value="">All</option>
            <option value="PENDING">Pending</option>
            <option value="PAID">Paid</option>
          </select>
        </label>
        <label>
          <span className="label">Type</span>
          <select className="input" value={filters.type} onChange={set('type')}>
            <option value="">All</option>
            <option value="INDIVIDUAL">Single order</option>
            <option value="TABLE">Combined table</option>
          </select>
        </label>
      </div>

      {error && <ErrorBox message={error} onRetry={load} />}
      {!bills ? (
        <PageLoader />
      ) : !bills.length ? (
        <EmptyState title="No bills in this period">Bills are created when a customer opens their bill after delivery, or when staff bill a table.</EmptyState>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-stone-50 text-left text-xs tracking-wide text-stone-500 uppercase">
              <tr>
                <th className="px-4 py-3">Bill</th>
                <th className="px-4 py-3">Table</th>
                <th className="px-4 py-3">Orders</th>
                <th className="px-4 py-3">Issued</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Payment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {bills.map((b) => (
                <tr key={b.id} onClick={() => setOpenId(b.id)} className="cursor-pointer hover:bg-stone-50">
                  <td className="px-4 py-3 font-semibold">
                    {b.billNumber}
                    {b.type === 'TABLE' && <span className="ml-2 chip bg-brand/10 text-brand-strong">Table</span>}
                  </td>
                  <td className="px-4 py-3">{b.table?.tableNumber}</td>
                  <td className="px-4 py-3 text-stone-600">{b.orders.map((o) => o.orderNumber).join(', ')}</td>
                  <td className="px-4 py-3 text-stone-500">{formatDateTime(b.issuedAt)}</td>
                  <td className="px-4 py-3 text-right font-semibold">{money(b.total)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={b.paymentStatus} />
                    {b.paymentMethod && <span className="ml-1 text-xs text-stone-500">{b.paymentMethod}</span>}
                    {b.paymentStatus === 'PENDING' && b.upiClaimRef && <span className="ml-1 chip bg-amber-200 text-amber-900">UPI to confirm</span>}
                    {b.payments?.some((p) => p.gateway === 'RAZORPAY') && <span className="ml-1 chip bg-emerald-600 text-white">Online ✓</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="Combined table bill"
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setCreating(false)}>
              Cancel
            </button>
            <button className="btn btn-primary" disabled={!tableId} onClick={createTableBill}>
              Create bill
            </button>
          </>
        }
      >
        {tables.length ? (
          <Field label="Table" hint="Combines every delivered, unpaid order at the table into one bill.">
            <select className="input" value={tableId} onChange={(e) => setTableId(e.target.value)}>
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  Table {t.tableNumber} - {t.unpaidOrders} unpaid order{t.unpaidOrders > 1 ? 's' : ''}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <p className="text-sm text-stone-500">No table has delivered orders waiting for payment.</p>
        )}
      </Modal>
      {openId && <BillModal billId={openId} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  );
}
