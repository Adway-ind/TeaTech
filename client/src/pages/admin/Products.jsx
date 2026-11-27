import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarHeart, Pencil, Plus, Search, Star, Trash2 } from 'lucide-react';
import ImageInput from '../../components/ImageInput.jsx';
import { EmptyState, ErrorBox, Field, FoodMark, Modal, PageLoader, ProductImage, Toggle } from '../../components/ui.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api, errorMessage } from '../../services/api.js';
import { formatWeight, measureOf, priceUnitOf, unitLabel } from '../../utils/format.js';
import { PageHeader } from './AdminLayout.jsx';
import { SeasonIcon } from '../../components/Festival.jsx';

/** GST choices for a product. '' = the café's restaurant rate; others are for packaged goods sold at MRP. */
const GST_CHOICES = [
  ['', 'Café rate'],
  [0, '0%'],
  [5, '5%'],
  [18, '18%'],
  [40, '40%'],
];

const EMPTY = {
  name: '',
  categoryId: '',
  price: '',
  description: '',
  image: null,
  status: 'ACTIVE',
  isAvailable: true,
  isSpecial: false,
  seasonId: '',
  seasonOnly: true,
  sortOrder: 0,
  foodType: '',
  channel: 'ALL',
  gstRate: '',
  hsn: '',
  sellBy: 'PIECE',
  priceUnit: null,
  trackStock: false,
  stockQty: 0,
  lowStockAt: 5,
};
const FOOD_TYPES = [
  ['VEG', 'Veg'],
  ['NON_VEG', 'Non-veg'],
  ['EGG', 'Egg'],
];

/** Tap to set veg / non-veg / egg right in the product list. */
function FoodTypePicker({ value, onChange }) {
  return (
    <div className="inline-flex rounded-lg bg-stone-100 p-0.5" role="radiogroup" aria-label="Veg or non-veg">
      {FOOD_TYPES.map(([v, label]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          title={label}
          onClick={() => onChange(value === v ? null : v)}
          className={`flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-semibold ${value === v ? 'bg-white shadow-sm' : 'opacity-40 hover:opacity-80'}`}
        >
          <FoodMark type={v} size="size-3.5" />
          <span className="hidden xl:inline">{label}</span>
        </button>
      ))}
    </div>
  );
}

/** Add new stock (delivery arrived) or set the exact count (after counting). */
function StockModal({ product, onClose, onSaved }) {
  const toast = useToast();
  const [add, setAdd] = useState('');
  const [setTo, setSetTo] = useState('');
  const [saving, setSaving] = useState(false);
  // Weight / volume items: staff type kg or L, the server stores g or ml.
  const w = product.sellBy !== 'PIECE';
  const big = product.sellBy === 'VOLUME' ? 'L' : 'kg';
  const toUnits = (v) => Math.round(Number(v) * (w ? 1000 : 1));
  const show = (n) => (w ? formatWeight(n, measureOf(product)) : n);

  const save = async (body, msg) => {
    setSaving(true);
    try {
      const { data } = await api.patch(`/products/${product.id}/stock`, body);
      toast.success(msg(show(data.product.stockQty)));
      onSaved(data.product);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Stock · ${product.name}`}>
      <div className="space-y-4">
        <p className="text-sm text-stone-600">
          {product.trackStock ? (
            <>
              Now in stock: <strong>{show(product.stockQty)}</strong>. Sales count down automatically; cancelled orders put stock back.
            </>
          ) : (
            'Stock is not counted for this item yet. Adding stock switches counting on.'
          )}
        </p>
        <div className="flex items-end gap-2">
          <Field label={w ? `New stock arrived (${big})` : 'New stock arrived (add)'}>
            <input
              className="input"
              type="number"
              min="0"
              step={w ? '0.001' : '1'}
              value={add}
              onChange={(e) => setAdd(e.target.value)}
              placeholder={w ? 'e.g. 5' : 'e.g. 24'}
              autoFocus
            />
          </Field>
          <button
            className="btn btn-primary"
            disabled={saving || !(Number(add) > 0)}
            onClick={() => save({ add: toUnits(add) }, (n) => `Added ${w ? `${add} ${big}` : add} - now ${n} in stock`)}
          >
            Add
          </button>
        </div>
        <div className="flex items-end gap-2">
          <Field label={w ? `Measured - set exact stock (${big})` : 'Counted - set exact stock'}>
            <input
              className="input"
              type="number"
              min="0"
              step={w ? '0.001' : '1'}
              value={setTo}
              onChange={(e) => setSetTo(e.target.value)}
              placeholder={w ? 'e.g. 12.5' : 'e.g. 50'}
            />
          </Field>
          <button
            className="btn btn-secondary"
            disabled={saving || setTo === '' || Number(setTo) < 0}
            onClick={() => save({ set: toUnits(setTo) }, (n) => `Stock set to ${n}`)}
          >
            Set
          </button>
        </div>
      </div>
    </Modal>
  );
}

function ProductForm({ product, categories, seasons, onClose, onSaved }) {
  const toast = useToast();
  // Weight items keep stock in grams; the form shows kg.
  const [form, setForm] = useState(() => {
    if (!product) return { ...EMPTY, categoryId: categories[0]?.id || '' };
    const w = product.sellBy !== 'PIECE';
    return {
      ...EMPTY,
      ...product,
      description: product.description || '',
      foodType: product.foodType || '',
      gstRate: product.gstRate ?? '',
      hsn: product.hsn || '',
      stockQty: w ? product.stockQty / 1000 : product.stockQty,
      lowStockAt: w ? product.lowStockAt / 1000 : product.lowStockAt,
    };
  });
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? e.target.value : e }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    const body = {
      name: form.name,
      categoryId: Number(form.categoryId),
      price: form.price,
      description: form.description,
      image: form.image,
      status: form.status,
      isAvailable: form.isAvailable,
      isSpecial: !!form.isSpecial,
      seasonId: form.seasonId ? Number(form.seasonId) : null,
      seasonOnly: form.seasonOnly !== false,
      sortOrder: Number(form.sortOrder) || 0,
      foodType: form.foodType || null,
      channel: form.channel,
      gstRate: form.gstRate === '' || form.gstRate === null ? null : Number(form.gstRate),
      hsn: form.hsn || null,
      sellBy: form.sellBy,
      priceUnit: form.sellBy === 'PIECE' ? null : priceUnitOf(form),
      trackStock: form.trackStock,
      ...(form.trackStock && {
        stockQty: Math.round((Number(form.stockQty) || 0) * (form.sellBy !== 'PIECE' ? 1000 : 1)),
        lowStockAt: Math.round((Number(form.lowStockAt) || 0) * (form.sellBy !== 'PIECE' ? 1000 : 1)),
      }),
    };
    try {
      if (product) await api.put(`/products/${product.id}`, body);
      else await api.post('/products', body);
      toast.success(product ? 'Product updated' : 'Product added');
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={product ? `Edit ${product.name}` : 'Add product'}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" form="product-form" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <form id="product-form" onSubmit={save} className="space-y-4">
        <Field label="Name">
          <input className="input" value={form.name} onChange={set('name')} required maxLength={120} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <select className="input" value={form.categoryId} onChange={set('categoryId')} required>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={form.sellBy !== 'PIECE' ? `Price per ${unitLabel(priceUnitOf(form))}` : 'Price'}>
            <input className="input" type="number" min="0" step="0.01" value={form.price} onChange={set('price')} required />
          </Field>
        </div>
        <Field
          label="Sold by"
          hint={
            form.sellBy !== 'PIECE'
              ? `Customers / staff choose the amount (e.g. ${form.sellBy === 'VOLUME' ? '250 ml' : '250 g'}); price is per ${unitLabel(priceUnitOf(form))}.`
              : undefined
          }
        >
          <div className="grid grid-cols-3 gap-2">
            {[
              ['PIECE', 'Piece / plate / cup'],
              ['WEIGHT', 'Weight (g / kg)'],
              ['VOLUME', 'Volume (ml / L)'],
            ].map(([v, label]) => (
              <button
                key={v}
                type="button"
                onClick={() =>
                  setForm((f) => ({
                    ...f,
                    sellBy: v,
                    priceUnit: v === 'WEIGHT' ? 'KG' : v === 'VOLUME' ? 'L' : null,
                  }))
                }
                className={`rounded-xl border-2 py-2 text-sm font-semibold ${form.sellBy === v ? 'border-brand bg-brand/5 text-brand-strong' : 'border-stone-200 text-stone-500'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </Field>
        {form.sellBy !== 'PIECE' && (
          <Field label="Price is per">
            <div className="grid grid-cols-2 gap-2">
              {(form.sellBy === 'VOLUME'
                ? [
                    ['L', 'per litre (₹/L)'],
                    ['ML', 'per ml (₹/ml)'],
                  ]
                : [
                    ['KG', 'per kg (₹/kg)'],
                    ['G', 'per gram (₹/g)'],
                  ]
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, priceUnit: v }))}
                  className={`rounded-xl border-2 py-2 text-sm font-semibold ${priceUnitOf(form) === v ? 'border-brand bg-brand/5 text-brand-strong' : 'border-stone-200 text-stone-500'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </Field>
        )}
        <Field label="Veg / non-veg" hint="Shows the green or red mark on the menu. Customers can filter “Veg only”.">
          <FoodTypePicker value={form.foodType || null} onChange={(v) => setForm((f) => ({ ...f, foodType: v || '' }))} />
        </Field>
        <Field label="Description">
          <textarea className="input resize-none" rows={3} value={form.description} onChange={set('description')} maxLength={500} />
        </Field>
        <ImageInput value={form.image} onChange={set('image')} label="Photo" />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Show on menu">
            <select className="input" value={form.status} onChange={set('status')}>
              <option value="ACTIVE">Enabled</option>
              <option value="INACTIVE">Disabled (hidden)</option>
            </select>
          </Field>
          <Field label="Sort order" hint="Lower numbers show first">
            <input className="input" type="number" min="0" value={form.sortOrder} onChange={set('sortOrder')} />
          </Field>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-stone-50 p-3">
          <span>
            <span className="block text-sm font-semibold">Counter only</span>
            <span className="text-xs text-stone-500">Hide from the customer QR menu - sold by staff at the counter (e.g. packets).</span>
          </span>
          <Toggle
            checked={form.channel === 'COUNTER'}
            onChange={(v) => setForm((f) => ({ ...f, channel: v ? 'COUNTER' : 'ALL' }))}
            label="Counter only"
          />
        </div>
        <div className="space-y-2 rounded-xl bg-stone-50 p-3">
          <span className="block text-sm font-semibold">GST rate</span>
          <div className="flex flex-wrap gap-2">
            {GST_CHOICES.map(([v, label]) => (
              <button
                key={label}
                type="button"
                onClick={() => setForm((f) => ({ ...f, gstRate: v }))}
                className={`rounded-xl border-2 px-3 py-1.5 text-sm font-semibold ${String(form.gstRate ?? '') === String(v) ? 'border-brand bg-brand/5 text-brand-strong' : 'border-stone-200 bg-white text-stone-500'}`}
              >
                {label}
              </button>
            ))}
            <input
              className="input w-24 py-1.5"
              type="number"
              min="0"
              max="40"
              step="0.01"
              placeholder="Other %"
              value={GST_CHOICES.some(([v]) => String(v) === String(form.gstRate ?? '')) ? '' : form.gstRate}
              onChange={(e) => setForm((f) => ({ ...f, gstRate: e.target.value }))}
              aria-label="Other GST rate"
            />
          </div>
          <span className="block text-xs text-stone-500">
            {form.gstRate === '' || form.gstRate === null
              ? 'Food and drinks you make: the café rate from Settings (restaurant GST, usually 5%).'
              : `Bought-in packaged item: the price is its MRP and already includes ${form.gstRate}% GST - nothing is added on top.`}
          </span>
          {form.gstRate !== '' && form.gstRate !== null && (
            <Field label="HSN code" hint="From the supplier's bill (4-8 digits). Used in the GST report.">
              <input className="input w-40" inputMode="numeric" value={form.hsn} onChange={(e) => setForm((f) => ({ ...f, hsn: e.target.value.replace(/\D/g, '').slice(0, 8) }))} placeholder="e.g. 2201" />
            </Field>
          )}
        </div>
        <div className="space-y-3 rounded-xl bg-stone-50 p-3">
          <div className="flex items-center justify-between gap-3">
            <span>
              <span className="block text-sm font-semibold">Track stock</span>
              <span className="text-xs text-stone-500">Count down with every sale; shows “Sold out” at 0.</span>
            </span>
            <Toggle checked={form.trackStock} onChange={set('trackStock')} label="Track stock" />
          </div>
          {form.trackStock && (
            <div className="grid grid-cols-2 gap-3">
              <Field label={form.sellBy !== 'PIECE' ? `In stock now (${form.sellBy === 'VOLUME' ? 'L' : 'kg'})` : 'In stock now'}>
                <input
                  className="input"
                  type="number"
                  min="0"
                  step={form.sellBy !== 'PIECE' ? '0.001' : '1'}
                  value={form.stockQty}
                  onChange={set('stockQty')}
                />
              </Field>
              <Field label={form.sellBy !== 'PIECE' ? `Warn at or below (${form.sellBy === 'VOLUME' ? 'L' : 'kg'})` : 'Warn when at or below'}>
                <input
                  className="input"
                  type="number"
                  min="0"
                  step={form.sellBy !== 'PIECE' ? '0.001' : '1'}
                  value={form.lowStockAt}
                  onChange={set('lowStockAt')}
                />
              </Field>
            </div>
          )}
        </div>
        <div className="flex items-center justify-between rounded-xl bg-stone-50 p-3">
          <span>
            <span className="block text-sm font-semibold">Available today</span>
            <span className="text-xs text-stone-500">Turn off when out of stock - shows as “Sold out”.</span>
          </span>
          <Toggle checked={form.isAvailable} onChange={set('isAvailable')} label="Available" />
        </div>
        {form.channel !== 'COUNTER' && (
          <div className="flex items-center justify-between rounded-xl bg-amber-50 p-3">
            <span>
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                <Star className="size-4 fill-amber-400 text-amber-500" /> Today’s special
              </span>
              <span className="text-xs text-stone-500">Shows in the big “Today’s specials” slider at the top of the customer menu.</span>
            </span>
            <Toggle checked={!!form.isSpecial} onChange={set('isSpecial')} label="Today's special" />
          </div>
        )}
        {form.channel !== 'COUNTER' && (
          <div className="space-y-2 rounded-xl bg-rose-50 p-3">
            <label className="block">
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                <CalendarHeart className="size-4 text-rose-600" /> Season special
              </span>
              <span className="text-xs text-stone-500">Gets a festive spot on the menu while that season runs (Admin → Seasons).</span>
              <select className="input mt-2" value={form.seasonId ?? ''} onChange={set('seasonId')}>
                <option value="">Not a season special</option>
                {seasons.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            {!!form.seasonId && (
              <div className="flex items-center justify-between gap-3 border-t border-red-100 pt-2">
                <span>
                  <span className="block text-sm font-semibold">Sell only during the season</span>
                  <span className="text-xs text-stone-500">
                    {form.seasonOnly !== false
                      ? 'Hidden from the customer menu outside the season dates (e.g. plum cake). Counter staff can still sell it.'
                      : 'Stays on the normal menu all year; it just gets the festive spot during the season.'}
                  </span>
                </span>
                <Toggle checked={form.seasonOnly !== false} onChange={set('seasonOnly')} label="Only during the season" />
              </div>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}

export default function Products() {
  const { money } = useSettings();
  const toast = useToast();
  const [products, setProducts] = useState(null);
  const [categories, setCategories] = useState([]);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [seasons, setSeasons] = useState([]);
  const seasonById = useMemo(() => new Map(seasons.map((s) => [s.id, s])), [seasons]);
  const [editing, setEditing] = useState(null); // product | 'new'
  const [deleting, setDeleting] = useState(null);

  const load = useCallback(async () => {
    try {
      const [p, c, s] = await Promise.all([api.get('/products'), api.get('/categories'), api.get('/seasons')]);
      setProducts(p.data.products);
      setCategories(c.data.categories);
      setSeasons(s.data.seasons);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const patch = async (p, body) => {
    setProducts((list) => list.map((x) => (x.id === p.id ? { ...x, ...body } : x)));
    try {
      await api.put(`/products/${p.id}`, body);
    } catch (err) {
      toast.error(errorMessage(err));
      load();
    }
  };

  const remove = async () => {
    try {
      await api.delete(`/products/${deleting.id}`);
      toast.success(`${deleting.name} deleted`);
      setDeleting(null);
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const [stocking, setStocking] = useState(null);

  const shown = useMemo(
    () => (products || []).filter((p) => (!categoryId || p.categoryId === Number(categoryId)) && p.name.toLowerCase().includes(q.toLowerCase())),
    [products, categoryId, q],
  );

  if (error && !products) return <ErrorBox message={error} onRetry={load} />;
  if (!products) return <PageLoader />;

  return (
    <div>
      <PageHeader
        title="Products"
        subtitle={`${products.length} products · ${products.filter((p) => p.isSpecial && p.channel !== 'COUNTER').length} today’s specials ★ · ${
          products.filter((p) => p.seasonId && p.channel !== 'COUNTER').length
        } season specials · ${products.filter((p) => p.channel === 'COUNTER').length} counter only · ${
          products.filter((p) => !p.isAvailable || (p.trackStock && p.stockQty <= 0)).length
        } sold out · ${products.filter((p) => p.trackStock && p.stockQty > 0 && p.stockQty <= p.lowStockAt).length} low stock`}
      >
        <button
          className="btn btn-primary"
          onClick={() => setEditing('new')}
          disabled={!categories.length}
          title={!categories.length ? 'Add a category first' : undefined}
        >
          <Plus className="size-4" /> Add product
        </button>
      </PageHeader>

      <div className="mb-4 flex flex-wrap gap-2">
        <label className="relative min-w-48 flex-1">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400" />
          <input className="input pl-9" placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <select className="input w-auto" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {!shown.length ? (
        <EmptyState title={categories.length ? 'No products' : 'Add a category first'}>
          {categories.length ? 'Add your first product to start building the menu.' : 'Products belong to a category such as Tea or Snacks.'}
        </EmptyState>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[1040px] text-sm">
            <thead className="bg-stone-50 text-left text-xs tracking-wide text-stone-500 uppercase">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Veg / non-veg</th>
                <th className="px-4 py-3 text-right">Price</th>
                <th className="px-4 py-3">Sold on</th>
                <th className="px-4 py-3">Stock</th>
                <th className="px-4 py-3 text-center">On menu</th>
                <th className="px-4 py-3 text-center">Available</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {shown.map((p) => (
                <tr key={p.id} className={p.status === 'INACTIVE' ? 'opacity-60' : ''}>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-3">
                      <ProductImage src={p.image} name={p.name} category={p.category?.name} className="size-10 shrink-0 rounded-xl text-xl" />
                      <span>
                        <span className="flex items-center gap-1.5 font-semibold">
                          <FoodMark type={p.foodType} size="size-3.5" />
                          {p.name}
                          {!p.isAvailable && <span className="chip bg-stone-800 px-1.5 text-[10px] text-white">Sold out</span>}
                          {p.channel !== 'COUNTER' && (
                            <button
                              onClick={() => patch(p, { isSpecial: !p.isSpecial })}
                              title={p.isSpecial ? "Remove from Today's specials" : "Add to Today's specials"}
                              aria-label={p.isSpecial ? `Remove ${p.name} from today's specials` : `Add ${p.name} to today's specials`}
                              aria-pressed={!!p.isSpecial}
                              className={`rounded-full p-0.5 transition ${p.isSpecial ? 'text-amber-500' : 'text-stone-300 hover:text-amber-400'}`}
                            >
                              <Star className={`size-4 ${p.isSpecial ? 'fill-amber-400' : ''}`} />
                            </button>
                          )}
                          {p.gstRate !== null && p.gstRate !== undefined && (
                            <span className="chip bg-sky-50 px-1.5 text-[10px] text-sky-700 ring-1 ring-sky-100" title="Own GST rate - price is MRP including tax">
                              GST {p.gstRate}%
                            </span>
                          )}
                          {p.seasonId && p.channel !== 'COUNTER' && seasonById.get(p.seasonId) && (
                            <span
                              className="chip gap-1 bg-rose-50 px-1.5 text-[10px] text-rose-700 ring-1 ring-rose-100"
                              title={p.seasonOnly ? 'Season special - only on the customer menu during the season' : 'Season special'}
                            >
                              <SeasonIcon name={seasonById.get(p.seasonId).icon} className="size-3" />
                              {seasonById.get(p.seasonId).name}
                              {p.seasonOnly ? ' only' : ''}
                            </span>
                          )}
                        </span>
                        <span className="line-clamp-1 text-xs text-stone-500">{p.description}</span>
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-stone-600">{p.category?.name}</td>
                  <td className="px-4 py-2.5">
                    <FoodTypePicker value={p.foodType} onChange={(v) => patch(p, { foodType: v })} />
                  </td>
                  <td className="px-4 py-2.5 text-right font-semibold whitespace-nowrap">
                    {money(p.price)}
                    {p.sellBy !== 'PIECE' && <span className="text-xs font-normal text-stone-500">/{unitLabel(priceUnitOf(p))}</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    <select
                      className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs"
                      value={p.channel}
                      onChange={(e) => patch(p, { channel: e.target.value })}
                      aria-label="Where it is sold"
                    >
                      <option value="ALL">Menu + counter</option>
                      <option value="COUNTER">Counter only</option>
                    </select>
                  </td>
                  <td className="px-4 py-2.5">
                    {p.trackStock ? (
                      <button onClick={() => setStocking(p)} className="flex items-center gap-1.5 text-left" title="Add or set stock">
                        <span
                          className={`chip tabular-nums ${
                            p.stockQty <= 0
                              ? 'bg-red-100 text-red-700'
                              : p.stockQty <= p.lowStockAt
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {p.sellBy !== 'PIECE' ? formatWeight(p.stockQty, measureOf(p)) : p.stockQty} left
                        </span>
                        <Plus className="size-3.5 text-stone-400" />
                      </button>
                    ) : (
                      <button onClick={() => setStocking(p)} className="text-xs text-stone-400 hover:text-stone-700">
                        Not counted
                      </button>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <Toggle checked={p.status === 'ACTIVE'} label="Show on menu" onChange={(v) => patch(p, { status: v ? 'ACTIVE' : 'INACTIVE' })} />
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <Toggle checked={p.isAvailable} label="Available" onChange={(v) => patch(p, { isAvailable: v })} />
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <button className="btn btn-ghost btn-sm" onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}>
                      <Pencil className="size-4" />
                    </button>
                    <button className="btn btn-ghost btn-sm text-red-600" onClick={() => setDeleting(p)} aria-label={`Delete ${p.name}`}>
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <ProductForm
          product={editing === 'new' ? null : editing}
          categories={categories}
          seasons={seasons}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
      {stocking && (
        <StockModal
          product={stocking}
          onClose={() => setStocking(null)}
          onSaved={(p) => {
            setProducts((list) => list.map((x) => (x.id === p.id ? p : x)));
            setStocking(null);
          }}
        />
      )}
      <Modal
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete product?"
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setDeleting(null)}>
              Keep it
            </button>
            <button className="btn btn-danger" onClick={remove}>
              Delete
            </button>
          </>
        }
      >
        <p className="text-sm text-stone-600">
          <strong>{deleting?.name}</strong> will be removed from the menu permanently. Past orders and bills keep their copy of the name and price. To
          hide it only for a while, switch off “On menu” instead.
        </p>
      </Modal>
    </div>
  );
}
