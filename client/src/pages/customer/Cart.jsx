import { useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { ArrowLeft, Info, Package, ShoppingBag, Trash2, Utensils } from 'lucide-react';
import { EmptyState, ProductImage, QuantityStepper } from '../../components/ui.jsx';
import { lineTotal, useCart } from '../../context/CartContext.jsx';
import { formatWeight, unitLabel } from '../../utils/format.js';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api, errorMessage } from '../../services/api.js';
import { getTable, readJson, writeJson } from '../../utils/session.js';
import { estimateTotals, inclusiveNote, rowValue, taxRows } from '../../utils/tax.js';

/** /cart (also /checkout): review and place the order in one step. */
export default function Cart() {
  const cart = useCart();
  const { settings, money } = useSettings();
  const toast = useToast();
  const navigate = useNavigate();
  const { reloadOrders } = useOutletContext();
  const table = getTable();
  const [placing, setPlacing] = useState(false);
  const [orderType, setOrderTypeState] = useState(() => readJson('teatech.orderType', 'DINE_IN'));
  const setOrderType = (t) => {
    setOrderTypeState(t);
    writeJson('teatech.orderType', t);
  };

  // Estimate only - the server recalculates everything from database prices.
  const est = estimateTotals(cart.subtotal, cart.taxLines, settings);
  const { subtotal, discount, total } = est;

  const placeOrder = async () => {
    if (!table) return toast.error('Please scan the QR code on your table first.');
    setPlacing(true);
    try {
      const { data } = await api.post('/orders', {
        tableToken: table.token,
        orderType,
        items: cart.items.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          ...(i.grams && { grams: i.grams }),
          specialInstructions: i.notes || undefined,
        })),
      });
      cart.clear();
      reloadOrders();
      navigate(`/order/${data.order.id}`, { replace: true, state: { justPlaced: true } });
    } catch (err) {
      const ids = err.response?.data?.details?.unavailableProductIds;
      if (ids?.length) cart.removeProducts(ids);
      toast.error(errorMessage(err, 'Could not place your order.'));
    } finally {
      setPlacing(false);
    }
  };

  if (!cart.items.length) {
    return (
      <EmptyState icon={ShoppingBag} title="Your cart is empty" action={<Link to="/menu" className="btn btn-primary">Browse the menu</Link>}>
        Add something delicious from the menu.
      </EmptyState>
    );
  }

  return (
    <div className="px-4 pt-4">
      <div className="mb-4 flex items-center gap-2">
        <button onClick={() => navigate('/menu')} className="rounded-full p-2 hover:bg-stone-200/60" aria-label="Back to menu">
          <ArrowLeft className="size-5" />
        </button>
        <h1 className="font-display text-2xl font-bold">Your order</h1>
        {table && <span className="ml-auto chip bg-brand/10 text-brand-strong">Table {table.tableNumber}</span>}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2" role="radiogroup" aria-label="How do you want your order?">
        {[
          ['DINE_IN', Utensils, 'Eat here', table ? `Served at table ${table.tableNumber}` : 'Served at your table'],
          ['PARCEL', Package, 'Parcel', 'Packed to take away'],
        ].map(([value, Icon, title, sub]) => (
          <button
            key={value}
            role="radio"
            aria-checked={orderType === value}
            onClick={() => setOrderType(value)}
            className={`flex items-center gap-3 rounded-2xl border-2 p-3 text-left transition ${
              orderType === value ? 'border-brand bg-brand/5' : 'border-stone-200 bg-white'
            }`}
          >
            <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${orderType === value ? 'bg-brand text-brand-ink' : 'bg-stone-100 text-stone-500'}`}>
              <Icon className="size-5" />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold">{title}</span>
              <span className="block text-xs text-stone-500">{sub}</span>
            </span>
          </button>
        ))}
      </div>

      <ul className="space-y-3">
        {cart.items.map((item) => (
          <li key={item.key} className="card flex gap-3 p-3">
            <ProductImage src={item.image} name={item.name} className="size-16 shrink-0 rounded-xl text-xl" />
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold">{item.name}</p>
                <button onClick={() => cart.remove(item.key)} className="p-1 text-stone-400 hover:text-red-600" aria-label={`Remove ${item.name}`}>
                  <Trash2 className="size-4" />
                </button>
              </div>
              {item.notes && <p className="text-xs text-amber-700 italic">“{item.notes}”</p>}
              <div className="mt-2 flex items-center justify-between">
                {item.grams ? (
                  <span className="chip bg-stone-100 text-sm text-stone-700">
                    {item.measure === 'ML' ? '🥛' : '⚖️'} {formatWeight(item.grams, item.measure || 'G')}
                  </span>
                ) : (
                  <QuantityStepper size="sm" value={item.quantity} onChange={(q) => cart.setQuantity(item.key, q)} />
                )}
                <p className="text-sm">
                  <span className="text-stone-500">
                    {item.grams ? `${money(item.price)}/${unitLabel(item.priceUnit)} = ` : `${money(item.price)} × ${item.quantity} = `}
                  </span>
                  <span className="font-bold">{money(lineTotal(item))}</span>
                </p>
              </div>
            </div>
          </li>
        ))}
      </ul>

      <Link to="/menu" className="mt-3 block text-center text-sm font-semibold text-brand-strong">
        + Add more items
      </Link>

      <div className="card mt-5 space-y-2 p-4 text-sm">
        <div className="flex justify-between text-stone-600">
          <span>Subtotal</span>
          <span>{money(subtotal)}</span>
        </div>
        {discount > 0 && (
          <div className="flex justify-between text-emerald-700">
            <span>Discount ({settings.discountPercent}%)</span>
            <span>− {money(discount)}</span>
          </div>
        )}
        {taxRows(est, settings).map(([l, v]) => (
          <div key={l} className="flex justify-between text-stone-600">
            <span>{l}</span>
            <span>{rowValue([l, v], money)}</span>
          </div>
        ))}
        <div className="flex justify-between border-t border-dashed border-stone-200 pt-2 text-lg font-bold">
          <span>Total</span>
          <span>{money(total)}</span>
        </div>
        {inclusiveNote(est, settings, money) && <p className="text-right text-xs text-stone-500">{inclusiveNote(est, settings, money)}</p>}
      </div>
      <p className="mt-3 flex items-start gap-1.5 px-1 text-xs text-stone-500">
        <Info className="mt-0.5 size-3.5 shrink-0" />
        You pay after your food arrives. The final amount is confirmed by the café when you place the order.
      </p>

      <div className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-xl bg-gradient-to-t from-cream via-cream to-transparent p-4 pt-8">
        <button onClick={placeOrder} disabled={placing} className="btn btn-primary btn-lg w-full justify-between shadow-xl">
          <span>{placing ? 'Placing order…' : orderType === 'PARCEL' ? 'Place parcel order' : 'Place order'}</span>
          <span>{money(total)}</span>
        </button>
      </div>
    </div>
  );
}
