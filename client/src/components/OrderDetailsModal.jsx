import { useCallback, useEffect, useRef, useState } from 'react';
import { ReceiptText, UserRound, XCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import BillModal from './BillModal.jsx';
import { Modal, OrderTypeBadge, PageLoader, StatusBadge } from './ui.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api, errorMessage } from '../services/api.js';
import { useSocketEvent } from '../services/socket.js';
import { formatDateTime, formatTime, STATUS_LABEL, qtyLabel } from '../utils/format.js';
import { cancelledByCustomer, nextAction, STAFF_CANCEL_REASONS } from '../utils/orders.js';
import { inclusiveNote, rowValue, taxRows } from '../utils/tax.js';

/** Full order view for waiters and admins, with status actions and billing. */
export default function OrderDetailsModal({ orderId, onClose }) {
  const { money, settings } = useSettings();
  const toast = useToast();
  const [order, setOrder] = useState(null);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [billId, setBillId] = useState(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/orders/${orderId}`);
      setOrder(data.order);
    } catch (err) {
      toast.error(errorMessage(err));
      closeRef.current();
    }
  }, [orderId, toast]);

  useEffect(() => {
    load();
  }, [load]);
  useSocketEvent('order:updated', (o) => o.id === orderId && setOrder(o));

  const setStatus = async (status, note) => {
    setBusy(true);
    try {
      const { data } = await api.patch(`/orders/${orderId}/status`, { status, note });
      setOrder(data.order);
      setCancelling(false);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const bill = async (body) => {
    setBusy(true);
    try {
      const { data } = await api.post('/bills', body);
      setBillId(data.bill.id);
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const { user: me } = useAuth();
  const [staff, setStaff] = useState([]);
  useEffect(() => {
    if (me?.role === 'ADMIN') api.get('/staff/active').then(({ data }) => setStaff(data.staff)).catch(() => {});
  }, [me?.role]);

  const assign = async (userId) => {
    setBusy(true);
    try {
      const { data } = await api.patch(`/orders/${orderId}/assign`, { userId });
      setOrder(data.order);
      toast.success(userId ? 'Order assigned' : 'Order released - any waiter can take it', 2500);
    } catch (err) {
      toast.error(errorMessage(err));
      load();
    } finally {
      setBusy(false);
    }
  };

  const owner = order?.acceptedByUser;
  const handOverable = order && ['ACCEPTED', 'PREPARING', 'READY'].includes(order.status);
  const lockedForMe = owner && owner.id !== me?.id && me?.role !== 'ADMIN';
  const next = order && !lockedForMe && nextAction(order);
  const canCancel = order && !lockedForMe && !['DELIVERED', 'CANCELLED'].includes(order.status) && order.paymentStatus !== 'PAID';

  return (
    <>
      <Modal
        open={!billId}
        onClose={onClose}
        wide
        title={order ? `Order ${order.orderNumber}` : 'Order'}
        footer={
          order && (
            <>
              {canCancel && !cancelling && (
                <button className="btn btn-ghost text-red-600" onClick={() => setCancelling(true)} disabled={busy}>
                  <XCircle className="size-4" /> Cancel order
                </button>
              )}
              {order.status === 'DELIVERED' && (
                <>
                  <button className="btn btn-secondary" disabled={busy} onClick={() => bill({ tableId: order.table.id })}>
                    Table bill
                  </button>
                  <button className="btn btn-secondary" disabled={busy} onClick={() => bill({ orderId: order.id })}>
                    <ReceiptText className="size-4" /> Order bill
                  </button>
                </>
              )}
              {next && (
                <button className="btn btn-primary" disabled={busy} onClick={() => setStatus(next.status)}>
                  {next.label}
                </button>
              )}
            </>
          )
        }
      >
        {!order ? (
          <PageLoader />
        ) : (
          <div className="grid gap-6 md:grid-cols-[1fr_220px]">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-xl bg-brand px-3 py-1 text-lg font-bold text-brand-ink">Table {order.table?.tableNumber}</span>
                <OrderTypeBadge type={order.orderType} strong />
                {order.source === 'STAFF' && <span className="chip bg-stone-200 text-stone-700">Entered by staff</span>}
                <StatusBadge status={order.status} />
                <StatusBadge status={order.paymentStatus} label={order.paymentStatus === 'PAID' ? 'Paid' : 'Unpaid'} />
                <span className="text-sm text-stone-500">{formatDateTime(order.createdAt)}</span>
              </div>

              {order.status !== 'PLACED' && order.status !== 'CANCELLED' && (
                <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-stone-50 p-3 text-sm">
                  <UserRound className="size-4 text-stone-500" />
                  <span className="flex-1">
                    {owner ? (
                      <>
                        Waiter: <strong>{owner.id === me?.id ? 'You' : owner.name}</strong>
                      </>
                    ) : (
                      <strong className="text-red-600">No waiter assigned</strong>
                    )}
                  </span>
                  {handOverable && me?.role === 'ADMIN' && (
                    <select
                      className="input w-auto py-1.5"
                      value={owner?.id || ''}
                      disabled={busy}
                      onChange={(e) => assign(e.target.value ? Number(e.target.value) : null)}
                      aria-label="Assign to waiter"
                    >
                      <option value="">Nobody (any waiter can take it)</option>
                      {staff.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                          {s.role === 'ADMIN' ? ' (admin)' : ''}
                        </option>
                      ))}
                    </select>
                  )}
                  {handOverable && me?.role !== 'ADMIN' && owner?.id === me?.id && (
                    <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => assign(null)}>
                      Hand back (going on break)
                    </button>
                  )}
                  {handOverable && me?.role !== 'ADMIN' && !owner && (
                    <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => assign(me.id)}>
                      Take this order
                    </button>
                  )}
                  {lockedForMe && <span className="w-full text-xs text-stone-500">Only {owner.name} or an admin can update this order.</span>}
                </div>
              )}

              {order.status === 'CANCELLED' && (
                <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">
                  <strong>{cancelledByCustomer(order) ? 'Cancelled by the customer.' : 'Cancelled by staff.'}</strong>{' '}
                  {order.cancelReason && !order.cancelReason.startsWith('Cancelled by customer') ? order.cancelReason : order.cancelReason?.replace(/^Cancelled by customer:?\s*/, '')}
                </p>
              )}

              {cancelling && (
                <div className="space-y-2 rounded-2xl border border-red-200 bg-red-50 p-3">
                  <p className="text-sm font-semibold text-red-800">Why is this order being cancelled?</p>
                  <div className="flex flex-wrap gap-1.5">
                    {STAFF_CANCEL_REASONS.map((r) => (
                      <button key={r} type="button" onClick={() => setReason(r)} className={`btn btn-sm ${reason === r ? 'btn-danger' : 'btn-secondary'}`}>
                        {r}
                      </button>
                    ))}
                  </div>
                  <input
                    className="input"
                    placeholder="Reason (shown to the customer)"
                    value={reason}
                    maxLength={255}
                    onChange={(e) => setReason(e.target.value)}
                    autoFocus
                  />
                  <div className="flex justify-end gap-2">
                    <button className="btn btn-ghost btn-sm" onClick={() => setCancelling(false)}>
                      Keep order
                    </button>
                    <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => setStatus('CANCELLED', reason)}>
                      Cancel order
                    </button>
                  </div>
                </div>
              )}

              <ul className="divide-y divide-stone-100 rounded-2xl border border-stone-200">
                {order.items.map((it) => (
                  <li key={it.id} className="flex justify-between gap-3 px-4 py-2.5 text-sm">
                    <span>
                      <span className="font-bold">{qtyLabel(it)}</span> {it.productName}
                      {it.isCustom && <span className="ml-1.5 chip bg-sky-100 px-1.5 text-[10px] text-sky-800">Custom item</span>}
                      {it.manualPrice && <span className="ml-1.5 chip bg-sky-100 px-1.5 text-[10px] text-sky-800">Price entered</span>}
                      {it.specialInstructions && (
                        <span className="mt-0.5 block rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800">
                          Note: {it.specialInstructions}
                        </span>
                      )}
                    </span>
                    <span className="tabular-nums text-stone-600">{money(it.totalPrice)}</span>
                  </li>
                ))}
              </ul>
              <div className="space-y-1 text-sm">
                <div className="flex justify-between text-stone-500">
                  <span>Subtotal</span>
                  <span>{money(order.subtotal)}</span>
                </div>
                {order.discount > 0 && (
                  <div className="flex justify-between text-stone-500">
                    <span>Discount</span>
                    <span>− {money(order.discount)}</span>
                  </div>
                )}
                {taxRows(order, settings).map(([l, v]) => (
                  <div key={l} className="flex justify-between text-stone-500">
                    <span>{l}</span>
                    <span>{rowValue([l, v], money)}</span>
                  </div>
                ))}
                <div className="flex justify-between text-base font-bold">
                  <span>Total</span>
                  <span>{money(order.total)}</span>
                </div>
                {inclusiveNote(order, settings, money) && <p className="text-right text-xs text-stone-400">{inclusiveNote(order, settings, money)}</p>}
              </div>

              {order.status === 'DELIVERED' && order.paymentStatus !== 'PAID' && (
                <p className="rounded-2xl bg-sky-50 p-3 text-sm text-sky-900">
                  💡 Ask the customer to tap <strong>Pay now</strong> on their phone (the order page they used). It opens their UPI app with the
                  amount filled in.
                </p>
              )}
              {order.bills?.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {order.bills.map((b) => (
                    <button key={b.id} className="btn btn-secondary btn-sm" onClick={() => setBillId(b.id)}>
                      <ReceiptText className="size-3.5" /> {b.billNumber} ({b.type === 'TABLE' ? 'table' : 'order'}) · {b.paymentStatus.toLowerCase()}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <p className="label">Timeline</p>
              <ol className="space-y-3 border-l-2 border-stone-200 pl-4">
                {order.history.map((h) => (
                  <li key={h.id} className="relative text-sm">
                    <span className="absolute top-1.5 -left-[21px] size-2.5 rounded-full bg-brand" />
                    <p className="font-semibold">
                      {formatTime(h.createdAt)} · {STATUS_LABEL[h.status]}
                    </p>
                    {h.changer ? (
                      <p className="text-xs text-stone-500">by {h.changer.name}</p>
                    ) : (
                      h.status !== 'PLACED' && <p className="text-xs text-stone-500">by the customer</p>
                    )}
                    {h.note && <p className="text-xs text-stone-500 italic">“{h.note}”</p>}
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </Modal>
      {billId && (
        <BillModal
          billId={billId}
          onClose={() => setBillId(null)}
          onChanged={load}
        />
      )}
    </>
  );
}
