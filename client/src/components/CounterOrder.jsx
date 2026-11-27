import { useEffect, useMemo, useState } from 'react';
import { ChefHat, Minus, Package, Plus, ReceiptText, Scale, Search, ShoppingBag, StickyNote, Trash2, Utensils, X } from 'lucide-react';
import BillModal from './BillModal.jsx';
import WeightPicker from './WeightPicker.jsx';
import { formatWeight, isWeight, measureOf, minAmount, PRICE_UNITS, priceUnitOf, unitLabel, weightPrice } from '../utils/format.js';
import { EmptyState, FoodMark, Modal, PageLoader, ProductImage } from './ui.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api, errorMessage } from '../services/api.js';
import { estimateTotals, inclusiveNote, rowValue, taxRows } from '../utils/tax.js';

/**
 * Staff "New order" (POS) screen - for customers who don't scan the QR code.
 * Tap items, pick table or Counter, then Send to kitchen or Bill now.
 */
export default function CounterOrder({ onDone, inAdmin = false }) {
  // Sticky offsets differ: the waiter screen has a tall header, admin has none on desktop.
  const stickySearch = inAdmin ? 'top-[72px] lg:top-0' : 'top-[118px] lg:top-[150px]';
  const stickyAside = inAdmin ? 'top-4 h-[calc(100dvh-2rem)]' : 'top-[150px] h-[calc(100dvh-170px)]';
  const barBottom = inAdmin ? 'bottom-4' : 'bottom-16';
  const { settings, money } = useSettings();
  const toast = useToast();
  const [menu, setMenu] = useState(null);
  const [tables, setTables] = useState([]);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [lines, setLines] = useState([]); // {productId, name, price, qty, notes, foodType}
  const [tableId, setTableId] = useState('COUNTER');
  const [orderType, setOrderType] = useState('PARCEL');
  const [note, setNote] = useState('');
  const [noteFor, setNoteFor] = useState(null);
  const [busy, setBusy] = useState(false);
  const [billId, setBillId] = useState(null);
  const [cartOpen, setCartOpen] = useState(false);

  const { user } = useAuth();
  const canCustom = ['ADMIN', 'COUNTER'].includes(user?.role);
  const [customOpen, setCustomOpen] = useState(false);
  // unit: PIECE, WEIGHT (g/kg) or VOLUME (ml/L); measured items = amount + price to charge
  const [custom, setCustom] = useState({ name: '', weight: '', price: '' });

  useEffect(() => {
    Promise.all([api.get('/menu/staff'), api.get('/tables')])
      .then(([m, t]) => {
        setMenu(m.data);
        setTables(t.data.tables.filter((x) => x.tableNumber !== 'Counter' && x.status !== 'INACTIVE'));
      })
      .catch((err) => toast.error(errorMessage(err)));
  }, [toast]);

  // Walk-in at the counter is usually takeaway; a table is usually dine-in.
  const pickTable = (id) => {
    setTableId(id);
    setOrderType(id === 'COUNTER' ? 'PARCEL' : 'DINE_IN');
  };

  // Stock used by this order so far: pieces, or grams for weight items.
  const qtyOf = (id) => lines.filter((l) => l.productId === id).reduce((s, l) => s + (l.grams || l.qty), 0);
  const stockOk = (p, extra = 1, exceptKey = null) => {
    if (!p?.trackStock) return true;
    const used = lines.filter((l) => l.productId === p.id && l.key !== exceptKey).reduce((s, l) => s + (l.grams || l.qty), 0);
    if (used + extra <= p.stockQty) return true;
    toast.error(`Only ${isWeight(p) ? formatWeight(p.stockQty, measureOf(p)) : p.stockQty} ${p.name} left in stock`);
    return false;
  };
  const productOf = (id) => menu?.products.find((p) => p.id === id);
  // `grams` = amount in g (weight) or ml (volume); priceUnit = KG / G / L / ML
  // manualTotal = staff weighed it and typed the price to charge
  const ltotal = (l) => (l.manualTotal != null ? l.manualTotal : l.grams ? weightPrice(l.price, l.grams, l.priceUnit || 'KG') : l.price * l.qty);

  // Weight items: pick the weight first (also used to change a line's weight).
  // { product, grams, lineKey, price: '₹ to charge' (text), edited: staff changed the price }
  const [weigh, setWeigh] = useState(null);
  const ratePrice = (p, g) => (Number(p.price) > 0 && g > 0 ? String(weightPrice(p.price, g, priceUnitOf(p))) : '');
  const openWeigh = (p, grams = 250, lineKey = null, line = null) =>
    setWeigh({
      product: p,
      grams,
      lineKey,
      price: line?.manualTotal != null ? String(line.manualTotal) : ratePrice(p, grams),
      edited: line?.manualTotal != null,
    });
  const confirmWeight = () => {
    const { product: p, grams, lineKey, price, edited } = weigh;
    const pu = priceUnitOf(p);
    if (!(grams >= minAmount(pu))) return toast.error(`Minimum ${formatWeight(minAmount(pu), measureOf(p))}`);
    if (!stockOk(p, grams, lineKey)) return;
    // Typed price is used when staff changed it, or when the item has no rate set.
    const manual = canCustom && (edited || !(Number(p.price) > 0));
    if (manual && !(Number(price) > 0)) return toast.error('Enter the price to charge');
    if (!manual && !(Number(p.price) > 0)) return toast.error('This item has no price - ask counter staff to enter it');
    const manualTotal = manual ? Math.round(Number(price) * 100) / 100 : null;
    setLines((ls) =>
      lineKey
        ? ls.map((l) => (l.key === lineKey ? { ...l, grams, manualTotal } : l))
        : [
            ...ls,
            { key: `${p.id}-${Date.now()}`, productId: p.id, name: p.name, price: Number(p.price), qty: 1, grams, manualTotal, measure: measureOf(p), priceUnit: pu, notes: '', foodType: p.foodType, counter: p.channel === 'COUNTER', ownRate: p.gstRate ?? null },
          ],
    );
    setWeigh(null);
  };

  const add = (p) => {
    if (isWeight(p)) return openWeigh(p);
    if (!stockOk(p)) return;
    setLines((ls) => {
      const i = ls.findIndex((l) => l.productId === p.id && !l.notes);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, qty: Math.min(999, l.qty + 1) } : l));
      return [
        ...ls,
        { key: `${p.id}-${Date.now()}`, productId: p.id, name: p.name, price: Number(p.price), qty: 1, notes: '', foodType: p.foodType, counter: p.channel === 'COUNTER', ownRate: p.gstRate ?? null },
      ];
    });
  };
  const setQty = (key, qty) => {
    const line = lines.find((l) => l.key === key);
    if (line?.productId && qty > line.qty && !stockOk(productOf(line.productId), qty - line.qty)) return;
    setLines((ls) => (qty <= 0 ? ls.filter((l) => l.key !== key) : ls.map((l) => (l.key === key ? { ...l, qty: Math.min(999, qty) } : l))));
  };

  // Simple custom item: name, weight typed as text, price to charge.
  const addCustom = (e) => {
    e.preventDefault();
    const price = Math.round(Number(custom.price) * 100) / 100;
    if (!custom.name.trim() || !(price > 0)) return toast.error('Enter an item name and a price');
    setLines((ls) => [
      ...ls,
      {
        key: `c-${Date.now()}`,
        custom: true,
        simple: true,
        name: custom.name.trim(),
        weight: (custom.weight || '').trim(),
        price,
        qty: 1,
        manualTotal: price,
        notes: '',
      },
    ]);
    setCustom({ name: '', weight: '', price: '' });
    setCustomOpen(false);
  };

  const products = useMemo(() => {
    if (!menu) return [];
    const s = q.trim().toLowerCase();
    return menu.products.filter(
      (p) => (cat === 'all' || (cat === 'counter' ? p.channel === 'COUNTER' : p.categoryId === cat)) && (!s || p.name.toLowerCase().includes(s)),
    );
  }, [menu, q, cat]);

  // Estimate - the server recalculates from database prices.
  // Counter-only and custom items are taxed only if "tax on counter items" is on.
  const counterTax = !!menu?.counterTaxEnabled;
  const subtotal = lines.reduce((s, l) => s + ltotal(l), 0);
  const est = estimateTotals(
    subtotal,
    lines.map((l) => ({ amount: ltotal(l), taxable: !(l.custom || l.counter) || counterTax, ownRate: l.ownRate ?? null })),
    settings,
  );
  const { discount, total } = est;
  const hasCustom = lines.some((l) => l.custom);
  const count = lines.reduce((s, l) => s + l.qty, 0); // weight lines count as 1

  const submit = async (mode) => {
    setBusy(true);
    try {
      const { data } = await api.post('/orders/staff', {
        mode,
        tableId,
        orderType,
        note: note || undefined,
        items: lines.map((l) =>
          l.custom
            ? l.simple
              ? { custom: true, simple: true, name: l.name, weight: l.weight || undefined, price: l.price, specialInstructions: l.notes || undefined }
              : { custom: true, name: l.name, price: l.price, quantity: l.qty, ...(l.grams && { amount: l.grams, priceUnit: l.priceUnit, total: l.manualTotal ?? undefined }), specialInstructions: l.notes || undefined }
            : { productId: l.productId, quantity: l.qty, ...(l.grams && { amount: l.grams }), ...(l.manualTotal != null && { total: l.manualTotal }), specialInstructions: l.notes || undefined },
        ),
      });
      setLines([]);
      setNote('');
      setCartOpen(false);
      // refresh stock counts
      api.get('/menu/staff').then(({ data: m }) => setMenu(m)).catch(() => {});
      if (mode === 'BILL_NOW') {
        toast.success(`${data.order.orderNumber} billed - take payment`);
        setBillId(data.bill.id);
      } else {
        toast.success(`${data.order.orderNumber} sent to the kitchen`);
        onDone?.(data.order);
      }
    } catch (err) {
      toast.error(errorMessage(err));
      api.get('/menu/staff').then(({ data: m }) => setMenu(m)).catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  if (!menu) return <PageLoader label="Loading menu…" />;
  const catName = (id) => menu.categories.find((c) => c.id === id)?.name;
  const noteLine = lines.find((l) => l.key === noteFor);

  const cart = (
    <div className="flex h-full flex-col">
      <div className="space-y-3 border-b border-stone-100 p-4">
        <div>
          <span className="label">Who is it for?</span>
          <select className="input" value={tableId} onChange={(e) => pickTable(e.target.value === 'COUNTER' ? 'COUNTER' : Number(e.target.value))}>
            <option value="COUNTER">Counter / walk-in customer</option>
            {tables.map((t) => (
              <option key={t.id} value={t.id}>
                Table {t.tableNumber}
                {t.activeOrders ? ` (${t.activeOrders} active)` : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {[
            ['DINE_IN', Utensils, 'Dine-in'],
            ['PARCEL', Package, 'Parcel'],
          ].map(([v, Icon, label]) => (
            <button
              key={v}
              onClick={() => setOrderType(v)}
              className={`flex items-center justify-center gap-2 rounded-xl border-2 py-2 text-sm font-semibold ${
                orderType === v ? (v === 'PARCEL' ? 'border-orange-500 bg-orange-50 text-orange-800' : 'border-brand bg-brand/5 text-brand-strong') : 'border-stone-200 text-stone-500'
              }`}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
        <input className="input" placeholder="Customer name / note (optional)" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} />
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {!lines.length ? (
          <p className="py-10 text-center text-sm text-stone-400">Tap items on the menu to add them</p>
        ) : (
          <ul className="space-y-3">
            {lines.map((l) => (
              <li key={l.key} className="text-sm">
                <div className="flex items-start gap-2">
                  <FoodMark type={l.foodType} size="size-3.5" />
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold">{l.name}</span>
                    {l.custom && <span className="ml-1.5 chip bg-sky-100 px-1.5 text-[10px] text-sky-800">Custom</span>}
                    <span className="block text-xs text-stone-500">
                      {l.simple ? l.weight || 'custom item' : l.manualTotal != null ? 'price entered' : l.grams ? `${money(l.price)} per ${unitLabel(l.priceUnit)}` : `${money(l.price)} each`}
                    </span>
                    {l.notes && <span className="mt-0.5 block rounded bg-amber-50 px-1.5 text-xs text-amber-800">📝 {l.notes}</span>}
                  </span>
                  <span className="font-semibold tabular-nums">{money(ltotal(l))}</span>
                </div>
                <div className="mt-1.5 flex items-center gap-2 pl-5">
                  {l.simple ? null : l.grams ? (
                    <button
                      className="flex items-center gap-1 rounded-lg border border-stone-200 px-2 py-1 text-sm font-bold hover:bg-stone-50"
                      onClick={() =>
                        l.custom
                          ? toast.info('Remove and add the custom item again to change its weight')
                          : openWeigh(productOf(l.productId), l.grams, l.key, l)
                      }
                      title="Change weight"
                    >
                      <Scale className="size-3.5 text-stone-400" /> {formatWeight(l.grams, l.measure || 'G')}
                    </button>
                  ) : (
                    <div className="inline-flex items-center rounded-lg border border-stone-200">
                      <button className="p-1.5 hover:bg-stone-100" onClick={() => setQty(l.key, l.qty - 1)} aria-label="Less">
                        <Minus className="size-3.5" />
                      </button>
                      <span className="w-7 text-center font-bold tabular-nums">{l.qty}</span>
                      <button className="p-1.5 hover:bg-stone-100" onClick={() => setQty(l.key, l.qty + 1)} aria-label="More">
                        <Plus className="size-3.5" />
                      </button>
                    </div>
                  )}
                  <button className="flex items-center gap-1 text-xs text-stone-500 hover:text-stone-800" onClick={() => setNoteFor(l.key)}>
                    <StickyNote className="size-3.5" /> {l.notes ? 'Edit note' : 'Add note'}
                  </button>
                  <button className="ml-auto p-1 text-stone-400 hover:text-red-600" onClick={() => setQty(l.key, 0)} aria-label={`Remove ${l.name}`}>
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3 border-t border-stone-100 p-4">
        <div className="space-y-0.5 text-sm">
          <div className="flex justify-between text-stone-500">
            <span>Subtotal ({count} items)</span>
            <span>{money(subtotal)}</span>
          </div>
          {discount > 0 && (
            <div className="flex justify-between text-stone-500">
              <span>Discount</span>
              <span>− {money(discount)}</span>
            </div>
          )}
          {taxRows(est, settings).map(([l, v]) => (
            <div key={l} className="flex justify-between text-stone-500">
              <span>{l}</span>
              <span>{rowValue([l, v], money)}</span>
            </div>
          ))}
          <div className="flex justify-between pt-1 text-lg font-bold">
            <span>Total</span>
            <span>{money(total)}</span>
          </div>
          {inclusiveNote(est, settings, money) && <p className="text-right text-xs text-stone-400">{inclusiveNote(est, settings, money)}</p>}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            className="btn bg-violet-600 py-3 text-white hover:bg-violet-700"
            disabled={busy || !lines.length || hasCustom}
            title={hasCustom ? 'Custom items are sold over the counter - use Bill now' : undefined}
            onClick={() => submit('KITCHEN')}
          >
            <ChefHat className="size-4" /> Send to kitchen
          </button>
          <button className="btn btn-primary py-3" disabled={busy || !lines.length} onClick={() => submit('BILL_NOW')}>
            <ReceiptText className="size-4" /> Bill now
          </button>
        </div>
        <p className="text-center text-[11px] text-stone-400">
          {hasCustom ? 'Custom items can only be billed now (not sent to the kitchen).' : '“Bill now” = handed over right away (e.g. tea, packets).'}
        </p>
      </div>
    </div>
  );

  return (
    <div className="lg:grid lg:grid-cols-[1fr_380px] lg:gap-4">
      {/* Menu */}
      <div className="min-w-0 px-4 pb-28 lg:px-0 lg:pb-0">
        <div className={`sticky z-10 -mx-4 space-y-2 bg-stone-50/95 px-4 pt-1 pb-2 backdrop-blur lg:mx-0 lg:px-0 ${stickySearch}`}>
          <label className="relative block">
            <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400" />
            <input className="input pl-9" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
            {q && (
              <button onClick={() => setQ('')} className="absolute top-1/2 right-3 -translate-y-1/2 text-stone-400" aria-label="Clear">
                <X className="size-4" />
              </button>
            )}
          </label>
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
            {canCustom && (
              <button
                onClick={() => setCustomOpen(true)}
                className="flex shrink-0 items-center gap-1 rounded-full bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Plus className="size-3.5" /> Custom item
              </button>
            )}
            {[
              { id: 'all', name: 'All' },
              ...(menu.products.some((p) => p.channel === 'COUNTER') ? [{ id: 'counter', name: '🛍️ Counter items' }] : []),
              ...menu.categories,
            ].map((c) => (
              <button
                key={c.id}
                onClick={() => setCat(c.id)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${cat === c.id ? 'bg-stone-900 text-white' : 'bg-white text-stone-700 ring-1 ring-stone-200'}`}
              >
                {c.name}
              </button>
            ))}
          </div>
        </div>
        {!products.length ? (
          <EmptyState icon={Search} title="No items">
            Nothing matches “{q}”.
          </EmptyState>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 pt-1 sm:grid-cols-3 xl:grid-cols-4">
            {products.map((p) => {
              const n = qtyOf(p.id);
              return (
                <button
                  key={p.id}
                  disabled={!p.isAvailable}
                  onClick={() => add(p)}
                  className={`relative overflow-hidden rounded-2xl bg-white text-left shadow-sm ring-1 transition active:scale-[0.97] disabled:opacity-50 ${
                    n ? 'ring-2 ring-brand' : 'ring-stone-200 hover:ring-stone-300'
                  }`}
                >
                  <ProductImage src={p.image} name={p.name} category={catName(p.categoryId)} className={`h-20 w-full text-4xl ${p.isAvailable ? '' : 'grayscale'}`} />
                  {n > 0 && (
                    <span className="absolute top-2 right-2 flex h-7 min-w-7 items-center justify-center rounded-full bg-brand px-1.5 text-sm font-bold text-brand-ink shadow">
                      {isWeight(p) ? formatWeight(n, measureOf(p)) : n}
                    </span>
                  )}
                  <div className="p-2.5">
                    <p className="flex items-start gap-1 text-sm leading-tight font-semibold">
                      <FoodMark type={p.foodType} size="size-3.5" />
                      <span className="line-clamp-2">{p.name}</span>
                    </p>
                    <p className="mt-1 flex items-center justify-between gap-1 text-sm font-bold">
                      <span>
                        {p.isAvailable ? money(p.price) : 'Sold out'}
                        {p.isAvailable && isWeight(p) && <span className="text-xs font-normal text-stone-500">/{unitLabel(priceUnitOf(p))}</span>}
                      </span>
                      {p.trackStock && p.isAvailable && (
                        <span
                          className={`text-[10px] font-semibold ${p.stockQty - n <= (p.lowStockAt ?? 5) ? 'text-amber-700' : 'text-stone-400'}`}
                        >
                          {isWeight(p) ? formatWeight(Math.max(0, p.stockQty - n), measureOf(p)) : p.stockQty - n} left
                        </span>
                      )}
                    </p>
                    {p.channel === 'COUNTER' && <span className="mt-0.5 inline-block text-[10px] font-semibold text-sky-700">Counter only</span>}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Cart: side panel on desktop */}
      <aside className={`card sticky hidden overflow-hidden lg:block ${stickyAside}`}>{cart}</aside>

      {/* Cart: bottom bar + sheet on phone */}
      {lines.length > 0 && (
        <div className={`fixed inset-x-0 z-30 px-4 lg:hidden ${barBottom}`}>
          <button onClick={() => setCartOpen(true)} className="btn btn-primary btn-lg w-full justify-between shadow-xl">
            <span className="flex items-center gap-2">
              <ShoppingBag className="size-5" /> {count} items
            </span>
            <span>Review · {money(total)}</span>
          </button>
        </div>
      )}
      <Modal open={cartOpen} onClose={() => setCartOpen(false)} title="New order">
        <div className="-m-5">{cart}</div>
      </Modal>

      <Modal
        open={!!noteLine}
        onClose={() => setNoteFor(null)}
        title={noteLine ? `Note for ${noteLine.name}` : ''}
        footer={
          <button className="btn btn-primary" onClick={() => setNoteFor(null)}>
            Done
          </button>
        }
      >
        {noteLine && (
          <textarea
            className="input resize-none"
            rows={3}
            autoFocus
            maxLength={200}
            placeholder="e.g. less sugar, no onion, extra hot"
            value={noteLine.notes}
            onChange={(e) => setLines((ls) => ls.map((l) => (l.key === noteLine.key ? { ...l, notes: e.target.value } : l)))}
          />
        )}
      </Modal>

      <Modal
        open={customOpen}
        onClose={() => setCustomOpen(false)}
        title="Custom item"
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setCustomOpen(false)}>
              Cancel
            </button>
            <button className="btn btn-primary" form="custom-item">
              Add to order
            </button>
          </>
        }
      >
        <form id="custom-item" onSubmit={addCustom} className="space-y-3">
          <label className="block">
            <span className="label">Item name</span>
            <input className="input" value={custom.name} maxLength={120} autoFocus required placeholder="e.g. Mixture" onChange={(e) => setCustom((c) => ({ ...c, name: e.target.value }))} />
          </label>
          <label className="block">
            <span className="label">Weight</span>
            <input className="input" value={custom.weight} maxLength={30} placeholder="e.g. 250 g" onChange={(e) => setCustom((c) => ({ ...c, weight: e.target.value }))} />
          </label>
          <label className="block">
            <span className="label">Price (₹)</span>
            <input className="input" type="number" min="0.01" step="0.01" required inputMode="decimal" placeholder="e.g. 100" value={custom.price} onChange={(e) => setCustom((c) => ({ ...c, price: e.target.value }))} />
          </label>
          <button type="submit" hidden />
        </form>
      </Modal>

      {/* Weight items: choose how much */}
      <Modal
        open={!!weigh}
        onClose={() => setWeigh(null)}
        title={weigh ? `${weigh.product?.name}${Number(weigh.product?.price) > 0 ? ` · ${money(weigh.product.price)}/${unitLabel(priceUnitOf(weigh.product))}` : ''}` : ''}
        footer={
          weigh && (
            <>
              <button className="btn btn-secondary" onClick={() => setWeigh(null)}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={confirmWeight} disabled={!(weigh.grams >= minAmount(priceUnitOf(weigh.product)))}>
                {weigh.lineKey ? 'Update' : 'Add'}{' '}
                {weigh.grams >= minAmount(priceUnitOf(weigh.product))
                  ? `${formatWeight(weigh.grams, measureOf(weigh.product))}${Number(weigh.price) > 0 ? ` · ${money(Number(weigh.price))}` : ''}`
                  : ''}
              </button>
            </>
          )
        }
      >
        {weigh && (
          <>
          <WeightPicker
            price={canCustom ? 0 : Number(weigh.product.price)}
            priceUnit={priceUnitOf(weigh.product)}
            amount={weigh.grams}
            onChange={(g) => setWeigh((w) => ({ ...w, grams: g, price: w.edited ? w.price : ratePrice(w.product, g) }))}
            maxGrams={
              weigh.product.trackStock
                ? weigh.product.stockQty - lines.filter((l) => l.productId === weigh.product.id && l.key !== weigh.lineKey).reduce((s, l) => s + (l.grams || 0), 0)
                : undefined
            }
          />
            {canCustom ? (
              <label className="mt-4 block">
                <span className="label">Price to charge (₹)</span>
                <input
                  className="input text-lg font-semibold"
                  type="number"
                  min="0.01"
                  step="0.01"
                  inputMode="decimal"
                  placeholder="e.g. 100"
                  value={weigh.price}
                  onChange={(e) => setWeigh((w) => ({ ...w, price: e.target.value, edited: true }))}
                />
                <span className="mt-1 block text-xs text-stone-500">
                  {Number(weigh.product.price) > 0 ? 'Filled in from the rate - type over it to charge a different price.' : 'This item has no rate - type what to charge.'}
                </span>
              </label>
            ) : null}
          </>
        )}
      </Modal>

      {billId && <BillModal billId={billId} onClose={() => setBillId(null)} />}
    </div>
  );
}
