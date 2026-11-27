import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { PartyPopper, Plus, ReceiptText, Wallet, XCircle } from 'lucide-react';
import OrderStatus from '../../components/OrderStatus.jsx';
import { ErrorBox, Modal, OrderTypeBadge, PageLoader, StatusBadge } from '../../components/ui.jsx';
import { CUSTOMER_CANCEL_REASONS } from '../../utils/orders.js';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api, errorMessage } from '../../services/api.js';
import { useSocketEvent } from '../../services/socket.js';
import { customerStatusMessage, formatDateTime, qtyLabel } from '../../utils/format.js';
import { inclusiveNote, rowValue, taxRows } from '../../utils/tax.js';

export default function OrderTracking() {
  const { orderId } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const { money, settings } = useSettings();
  const toast = useToast();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);
  const [opening, setOpening] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const cancelOrder = async () => {
    setCancelling(true);
    try {
      const { data } = await api.post(`/orders/${orderId}/cancel`, { reason: reason || undefined });
      setOrder(data.order);
      setCancelOpen(false);
      toast.success('Your order was cancelled');
    } catch (err) {
      toast.error(errorMessage(err));
      setCancelOpen(false);
      load();
    } finally {
      setCancelling(false);
    }
  };

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/orders/${orderId}`);
      setOrder(data.order);
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Could not load this order.'));
    }
  }, [orderId]);

  useEffect(() => {
    load();
  }, [load]);

  // Live updates without refreshing; reload after reconnecting in case we missed one.
  useSocketEvent('order:updated', (o) => o.id === Number(orderId) && setOrder(o));
  useSocketEvent('connect', load);

  const openBill = async () => {
    const existing = order.bills?.find((b) => b.type === 'INDIVIDUAL');
    if (existing) return navigate(`/bill/${existing.id}`);
    setOpening(true);
    try {
      const { data } = await api.post(`/orders/${order.id}/bill`);
      navigate(`/bill/${data.bill.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setOpening(false);
    }
  };

  if (error && !order) return <ErrorBox message={error} onRetry={load} />;
  if (!order) return <PageLoader label="Loading your order…" />;

  const tableBill = order.bills?.find((b) => b.type === 'TABLE');

  return (
    <div className="space-y-4 px-4 pt-4">
      {state?.justPlaced && order.status === 'PLACED' && (
        <div className="animate-pop-in flex items-center gap-3 rounded-2xl bg-emerald-600 p-4 text-white">
          <PartyPopper className="size-6 shrink-0" />
          <div>
            <p className="font-semibold">Order placed!</p>
            <p className="text-sm text-emerald-50">The waiter has been notified. This page updates by itself.</p>
          </div>
        </div>
      )}

      <section className="card p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-widest text-stone-500 uppercase">Order</p>
            <h1 className="font-display text-2xl font-bold">{order.orderNumber}</h1>
            <p className="text-sm text-stone-500">
              Table {order.table?.tableNumber} · {formatDateTime(order.createdAt)}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <StatusBadge status={order.status} />
            <OrderTypeBadge type={order.orderType} />
          </div>
        </div>
        <p className="mt-3 rounded-xl bg-stone-50 p-3 text-sm font-medium text-stone-700">{customerStatusMessage(order)}</p>
        <div className="mt-5">
          <OrderStatus order={order} />
        </div>
      </section>

      <section className="card p-5">
        <h2 className="mb-3 font-semibold">Items</h2>
        <ul className="space-y-2">
          {order.items.map((it) => (
            <li key={it.id} className="flex justify-between gap-3 text-sm">
              <span>
                <span className="font-semibold">{qtyLabel(it)}</span> {it.productName}
                {it.specialInstructions && <span className="block text-xs text-amber-700 italic">“{it.specialInstructions}”</span>}
              </span>
              <span className="tabular-nums">{money(it.totalPrice)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 space-y-1 border-t border-dashed border-stone-200 pt-3 text-sm">
          <div className="flex justify-between text-stone-500">
            <span>Subtotal</span>
            <span>{money(order.subtotal)}</span>
          </div>
          {order.discount > 0 && (
            <div className="flex justify-between text-emerald-700">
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
          <div className="flex justify-between pt-1 text-base font-bold">
            <span>Total</span>
            <span>{money(order.total)}</span>
          </div>
          {inclusiveNote(order, settings, money) && <p className="text-right text-xs text-stone-400">{inclusiveNote(order, settings, money)}</p>}
          <div className="flex items-center justify-between pt-1">
            <span className="text-stone-500">Payment</span>
            {order.status === 'CANCELLED' && order.paymentStatus !== 'PAID' ? (
              <span className="text-xs font-semibold text-stone-500">Not charged</span>
            ) : (
              <StatusBadge status={order.paymentStatus} />
            )}
          </div>
        </div>
      </section>

      <div className="grid gap-3 pb-4">
        {order.status === 'DELIVERED' &&
          (order.paymentStatus === 'PAID' ? (
            <button onClick={openBill} disabled={opening} className="btn btn-secondary btn-lg">
              <ReceiptText className="size-5" />
              {opening ? 'Opening bill…' : 'View my bill (paid)'}
            </button>
          ) : (
            <button onClick={openBill} disabled={opening} className="btn btn-primary btn-lg animate-pop-in">
              <Wallet className="size-5" />
              {opening ? 'Opening bill…' : `Pay now · ${money(order.total)}`}
            </button>
          ))}
        {tableBill && (
          <Link to={`/bill/${tableBill.id}`} className="btn btn-secondary btn-lg">
            <ReceiptText className="size-5" /> View combined table bill
          </Link>
        )}
        <Link to="/menu" className="btn btn-secondary btn-lg">
          <Plus className="size-5" /> Order more
        </Link>
        {order.status === 'PLACED' && (
          <button onClick={() => setCancelOpen(true)} className="btn btn-ghost btn-lg text-red-600">
            <XCircle className="size-5" /> Cancel order
          </button>
        )}
      </div>

      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel this order?"
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setCancelOpen(false)}>
              Keep my order
            </button>
            <button className="btn btn-danger" onClick={cancelOrder} disabled={cancelling}>
              {cancelling ? 'Cancelling…' : 'Yes, cancel'}
            </button>
          </>
        }
      >
        <p className="text-sm text-stone-600">
          You can cancel until the café accepts your order. Choose a reason (optional):
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {CUSTOMER_CANCEL_REASONS.map((r) => (
            <button key={r} onClick={() => setReason(reason === r ? '' : r)} className={`btn btn-sm ${reason === r ? 'btn-primary' : 'btn-secondary'}`}>
              {r}
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
}
