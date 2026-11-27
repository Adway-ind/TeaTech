import { Link, useOutletContext } from 'react-router-dom';
import { ChevronRight, ClipboardList } from 'lucide-react';
import { EmptyState, OrderTypeBadge, StatusBadge } from '../../components/ui.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { formatTime, itemCount } from '../../utils/format.js';

/** This device's orders during the visit (last 24 hours). */
export default function MyOrders() {
  const { orders } = useOutletContext();
  const { money } = useSettings();

  if (!orders.length) {
    return (
      <EmptyState icon={ClipboardList} title="No orders yet" action={<Link to="/menu" className="btn btn-primary">Browse the menu</Link>}>
        Orders you place from this phone will show up here.
      </EmptyState>
    );
  }

  const open = orders.filter((o) => o.status !== 'CANCELLED');
  const total = open.reduce((s, o) => s + o.total, 0);
  const unpaid = open.filter((o) => o.paymentStatus !== 'PAID').reduce((s, o) => s + o.total, 0);

  return (
    <div className="space-y-3 px-4 pt-4">
      <h1 className="font-display text-2xl font-bold">My orders</h1>
      {orders.map((o) => (
        <Link key={o.id} to={`/order/${o.id}`} className="card flex items-center gap-3 p-4 transition hover:shadow-md">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <p className="font-semibold">{o.orderNumber}</p>
              <StatusBadge status={o.status} />
              <OrderTypeBadge type={o.orderType} />
            </div>
            <p className="mt-0.5 truncate text-sm text-stone-500">
              Table {o.table?.tableNumber} · {formatTime(o.createdAt)} · {itemCount(o)} item{itemCount(o) > 1 ? 's' : ''}
            </p>
            <p className="truncate text-xs text-stone-400">{o.items.map((i) => i.productName).join(', ')}</p>
          </div>
          <div className="text-right">
            <p className="font-bold">{money(o.total)}</p>
            {o.status === 'DELIVERED' && o.paymentStatus !== 'PAID' ? (
              <span className="chip mt-0.5 bg-emerald-600 text-white">Pay now</span>
            ) : (
              <p className={`text-xs font-semibold ${o.paymentStatus === 'PAID' ? 'text-emerald-600' : 'text-stone-400'}`}>
                {o.paymentStatus === 'PAID' ? 'Paid' : o.status === 'CANCELLED' ? 'Not charged' : 'Unpaid'}
              </p>
            )}
          </div>
          <ChevronRight className="size-4 text-stone-400" />
        </Link>
      ))}
      <div className="card flex justify-between p-4 text-sm">
        <span className="text-stone-600">Total of your orders</span>
        <span className="text-right">
          <span className="block font-bold">{money(total)}</span>
          {unpaid > 0 && unpaid !== total && <span className="text-xs text-stone-500">{money(unpaid)} still to pay</span>}
        </span>
      </div>
      <Link to="/menu" className="btn btn-secondary btn-lg w-full">
        Order more
      </Link>
    </div>
  );
}
