import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { ClipboardList, QrCode } from 'lucide-react';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../services/api.js';
import { useSocketEvent } from '../../services/socket.js';
import { customerStatusMessage } from '../../utils/format.js';
import { getTable } from '../../utils/session.js';
import { playPaidSound } from '../../utils/orders.js';
import { FestivalLights, FestivalTheme } from '../../components/Festival.jsx';
import { assetUrl } from '../../services/config.js';

const ACTIVE = ['PLACED', 'ACCEPTED', 'PREPARING', 'READY'];

/**
 * Shell for every customer page: café header, this device's orders, and
 * live status notifications wherever the customer is in the app.
 */
export default function CustomerLayout() {
  const { settings } = useSettings();
  const toast = useToast();
  const location = useLocation();
  const table = getTable();
  const [orders, setOrders] = useState([]);
  const statusRef = useRef({});

  const loadOrders = useCallback(async () => {
    try {
      const { data } = await api.get('/orders/mine');
      setOrders(data.orders);
      data.orders.forEach((o) => (statusRef.current[o.id] = `${o.status}|${o.paymentStatus}`));
    } catch {
      /* not critical for the menu */
    }
  }, []);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  useSocketEvent('connect', loadOrders);
  useSocketEvent('order:updated', (order) => {
    const before = statusRef.current[order.id];
    statusRef.current[order.id] = `${order.status}|${order.paymentStatus}`;
    setOrders((prev) => (prev.some((o) => o.id === order.id) ? prev.map((o) => (o.id === order.id ? order : o)) : [order, ...prev]));
    if (!before) return;
    const [oldStatus, oldPayment] = before.split('|');
    const selfCancel = order.status === 'CANCELLED' && order.cancelReason?.startsWith('Cancelled by customer');
    if (oldStatus !== order.status && !selfCancel) {
      toast.show(`${order.orderNumber}: ${customerStatusMessage(order)}`, order.status === 'CANCELLED' ? 'error' : 'success', 5000);
      navigator.vibrate?.(150);
    } else if (oldPayment !== 'PAID' && order.paymentStatus === 'PAID') {
      playPaidSound(order.total, { speak: false });
      toast.success(`Payment received for ${order.orderNumber}. Thank you!`);
    }
  });
  useSocketEvent('bill:updated', (bill) => {
    if (bill.paymentStatus === 'PENDING') toast.info(`Your bill ${bill.billNumber} is ready`);
  });

  const activeCount = orders.filter((o) => ACTIVE.includes(o.status)).length;
  const onOrdersPage = location.pathname === '/orders';

  return (
    <div className="mx-auto min-h-dvh max-w-xl bg-cream pb-28 shadow-sm">
      <FestivalTheme />
      <header className="sticky top-0 z-30 border-b border-stone-200/70 bg-cream/90 px-4 py-3 backdrop-blur print:hidden">
        <div className="flex items-center gap-3">
          <Link to="/menu" className="flex min-w-0 flex-1 items-center gap-3">
            {settings.logo ? (
              <img src={assetUrl(settings.logo)} alt="" className="size-10 rounded-xl object-cover" />
            ) : (
              <span className="flex size-10 items-center justify-center rounded-xl bg-brand text-lg text-brand-ink">☕</span>
            )}
            <span className="min-w-0">
              <span className="block truncate font-display text-lg leading-tight font-bold">{settings.cafeName}</span>
              {table ? (
                <span className="text-xs font-semibold tracking-widest text-brand-strong">TABLE {table.tableNumber}</span>
              ) : (
                <span className="flex items-center gap-1 text-xs text-stone-500">
                  <QrCode className="size-3" /> Scan your table QR
                </span>
              )}
            </span>
          </Link>
          {!onOrdersPage && orders.length > 0 && (
            <Link to="/orders" className="relative flex items-center gap-1.5 rounded-full bg-white px-3 py-2 text-sm font-semibold shadow-sm ring-1 ring-stone-200">
              <ClipboardList className="size-4 text-brand-strong" />
              My orders
              {activeCount > 0 && (
                <span className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-brand text-[11px] text-brand-ink">
                  {activeCount}
                </span>
              )}
            </Link>
          )}
        </div>
        {/* garland hangs just below the header, so the header height doesn't change */}
        <div className="absolute inset-x-0 top-full -mt-px">
          <FestivalLights />
        </div>
      </header>
      <Outlet context={{ orders, reloadOrders: loadOrders }} />
    </div>
  );
}
