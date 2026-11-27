import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Pencil, Plus, Trash2, Truck, Wallet } from 'lucide-react';
import { EmptyState, ErrorBox, Field, Modal, PageLoader, Toggle } from '../../components/ui.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api, errorMessage } from '../../services/api.js';
import { downloadCsv } from '../../utils/csv.js';
import { formatDate, isoDate } from '../../utils/format.js';
import { PageHeader, StatTile } from './AdminLayout.jsx';

const GST_RATES = [0, 5, 12, 18, 28, 40, 3, 0.25];
const KINDS = [
  ['STOCK', 'Stock for resale', 'Packaged items you sell (water, chips…). Adds to the product’s stock.'],
  ['RAW', 'Ingredients & supplies', 'Milk, sugar, vegetables, cups, packing…'],
  ['EXPENSE', 'Expense', 'Gas, repairs, cleaning, services…'],
];
const KIND_LABEL = Object.fromEntries(KINDS.map(([k, l]) => [k, l]));
const PAY_METHODS = ['CASH', 'UPI', 'BANK', 'CARD', 'CHEQUE'];
const STATUS_STYLE = { PAID: 'bg-emerald-50 text-emerald-700', PARTIAL: 'bg-amber-50 text-amber-700', UNPAID: 'bg-red-50 text-red-700' };
const r2 = (v) => Math.round(Number(v) * 100) / 100;
const monthStart = () => isoDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
const stateOf = (gstin) => (gstin ? gstin.slice(0, 2) : null);
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const stockUnit = (p) => (p?.sellBy === 'WEIGHT' ? 'kg' : p?.sellBy === 'VOLUME' ? 'L' : 'pcs');

/** Same maths as the server (taxable value + GST per line). */
function computeLines(lines, { interState, pricesIncludeTax, roundOff }) {
  const items = lines.map((l) => {
    const amount = (Number(l.quantity) || 0) * (Number(l.rate) || 0);
    const r = Number(l.gstRate) || 0;
    const taxable = r2(pricesIncludeTax ? amount / (1 + r / 100) : amount);
    const tax = r2(pricesIncludeTax ? amount - taxable : (taxable * r) / 100);
    return { taxable, tax, total: r2(taxable + tax) };
  });
  const taxable = r2(items.reduce((s, i) => s + i.taxable, 0));
  const tax = r2(items.reduce((s, i) => s + i.tax, 0));
  const cgst = interState ? 0 : r2(items.reduce((s, i) => s + r2(i.tax / 2), 0));
  return { items, taxable, tax, cgst, sgst: interState ? 0 : r2(tax - cgst), igst: interState ? tax : 0, total: r2(taxable + tax + (Number(roundOff) || 0)) };
}

export default function Purchases() {
  const [tab, setTab] = useState('purchases');
  return (
    <div>
      <PageHeader title="Purchases" subtitle="What you buy from suppliers - stock, ingredients and expenses - with the GST you paid.">
        <div className="inline-flex rounded-xl bg-stone-200/70 p-1">
          {[
            ['purchases', 'Purchases'],
            ['suppliers', 'Suppliers'],
          ].map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`rounded-lg px-4 py-1.5 text-sm font-semibold ${tab === k ? 'bg-white shadow-sm' : 'text-stone-500'}`}>
              {l}
            </button>
          ))}
        </div>
      </PageHeader>
      {tab === 'purchases' ? <PurchaseList /> : <SupplierList />}
    </div>
  );
}

// ---------------------------------------------------------------- list ----
function PurchaseList() {
  const { money } = useSettings();
  const [filters, setFilters] = useState({ from: monthStart(), to: isoDate(), supplierId: '', status: '' });
  const [rows, setRows] = useState(null);
  const [suppliers, setSuppliers] = useState([]);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null); // null | 'new' | id

  const load = useCallback(async () => {
    try {
      const [{ data }, { data: s }] = await Promise.all([
        api.get('/purchases', { params: Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) }),
        api.get('/suppliers'),
      ]);
      setRows(data.purchases);
      setSuppliers(s.suppliers);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [filters]);
  useEffect(() => {
    load();
  }, [load]);

  const sum = (k) => r2((rows || []).reduce((s, p) => s + Number(p[k] || 0), 0));
  const exportCsv = () =>
    downloadCsv(
      `purchases-${filters.from}-to-${filters.to}.csv`,
      ['Invoice date', 'Supplier', 'Supplier GSTIN', 'Invoice no.', 'Taxable value', 'CGST', 'SGST', 'IGST', 'Round off', 'Total', 'Paid', 'Due', 'Status'],
      rows.map((p) => [p.invoiceDate, p.supplierName, p.supplierGstin || '', p.invoiceNumber || '', p.taxable, p.cgst, p.sgst, p.igst, p.roundOff, p.total, p.paidAmount, p.due, p.paymentStatus]),
    );

  if (error) return <ErrorBox message={error} onRetry={load} />;
  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <Field label="From">
          <input type="date" className="input" value={filters.from} onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))} />
        </Field>
        <Field label="To">
          <input type="date" className="input" value={filters.to} onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))} />
        </Field>
        <Field label="Supplier">
          <select className="input" value={filters.supplierId} onChange={(e) => setFilters((f) => ({ ...f, supplierId: e.target.value }))}>
            <option value="">All suppliers</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Payment">
          <select className="input" value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
            <option value="">All</option>
            <option value="DUE">Still to pay</option>
            <option value="PAID">Paid</option>
          </select>
        </Field>
        <div className="ml-auto flex gap-2">
          <button className="btn btn-secondary" onClick={exportCsv} disabled={!rows?.length}>
            <Download className="size-4" /> CSV
          </button>
          <button className="btn btn-primary" onClick={() => setEditing('new')}>
            <Plus className="size-4" /> New purchase
          </button>
        </div>
      </div>

      {!rows ? (
        <PageLoader />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Purchases" value={money(sum('total'))} hint={`${rows.length} bills`} />
            <StatTile label="Taxable value" value={money(sum('taxable'))} />
            <StatTile label="GST paid" value={money(r2(sum('cgst') + sum('sgst') + sum('igst')))} hint="CGST + SGST + IGST" />
            <StatTile label="Still to pay" value={money(sum('due'))} hint="to suppliers" />
          </div>
          {!rows.length ? (
            <EmptyState icon={Truck} title="No purchases in this period" action={<button className="btn btn-primary" onClick={() => setEditing('new')}>Add the first purchase</button>}>
              Enter each supplier bill: what you bought, the GST on it and how much you paid.
            </EmptyState>
          ) : (
            <div className="card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-stone-100 text-left text-xs tracking-wide text-stone-500 uppercase">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3">Invoice</th>
                    <th className="px-4 py-3 text-right">Taxable</th>
                    <th className="px-4 py-3 text-right">GST</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3 text-right">Due</th>
                    <th className="px-4 py-3">Payment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {rows.map((p) => (
                    <tr key={p.id} onClick={() => setEditing(p.id)} className="cursor-pointer hover:bg-stone-50">
                      <td className="px-4 py-2.5 whitespace-nowrap">{formatDate(p.invoiceDate)}</td>
                      <td className="px-4 py-2.5">
                        <span className="font-semibold">{p.supplierName}</span>
                        {!p.supplierGstin && <span className="ml-1.5 chip bg-stone-100 px-1.5 text-[10px] text-stone-500">No GSTIN</span>}
                        {p.interState && <span className="ml-1.5 chip bg-sky-50 px-1.5 text-[10px] text-sky-700">IGST</span>}
                      </td>
                      <td className="px-4 py-2.5 text-stone-600">{p.invoiceNumber || '—'}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{money(p.taxable)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{money(r2(p.cgst + p.sgst + p.igst))}</td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{money(p.total)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{p.due > 0 ? money(p.due) : '—'}</td>
                      <td className="px-4 py-2.5">
                        <span className={`chip px-2 text-xs ${STATUS_STYLE[p.paymentStatus]}`}>{p.paymentStatus === 'PARTIAL' ? 'Part paid' : p.paymentStatus === 'PAID' ? 'Paid' : 'Unpaid'}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {editing && (
        <PurchaseForm
          id={editing === 'new' ? null : editing}
          suppliers={suppliers}
          onSuppliersChanged={load}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- form ----
const emptyLine = () => ({ key: Math.random().toString(36).slice(2), kind: 'RAW', productId: '', name: '', quantity: 1, unit: 'pcs', rate: '', gstRate: 0, hsn: '' });

function PurchaseForm({ id, suppliers, onSuppliersChanged, onClose, onSaved }) {
  const { settings, money } = useSettings();
  const toast = useToast();
  const [products, setProducts] = useState([]);
  const [loaded, setLoaded] = useState(!id);
  const [saving, setSaving] = useState(false);
  const [purchase, setPurchase] = useState(null);
  const [addingSupplier, setAddingSupplier] = useState(false);
  const [form, setForm] = useState({
    supplierId: '',
    supplierName: '',
    supplierGstin: '',
    invoiceNumber: '',
    invoiceDate: isoDate(),
    interState: false,
    interManual: false,
    pricesIncludeTax: false,
    roundOff: 0,
    notes: '',
    lines: [emptyLine()],
    paidNow: '',
    paidMethod: 'CASH',
  });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? e.target.value : e }));

  useEffect(() => {
    api.get('/products').then(({ data }) => setProducts(data.products)).catch(() => {});
  }, []);
  useEffect(() => {
    if (!id) return;
    api
      .get(`/purchases/${id}`)
      .then(({ data }) => {
        const p = data.purchase;
        setPurchase(p);
        setForm((f) => ({
          ...f,
          supplierId: p.supplierId || '',
          supplierName: p.supplierId ? '' : p.supplierName,
          supplierGstin: p.supplierId ? '' : p.supplierGstin || '',
          invoiceNumber: p.invoiceNumber || '',
          invoiceDate: p.invoiceDate,
          interState: p.interState,
          interManual: true,
          pricesIncludeTax: p.pricesIncludeTax,
          roundOff: p.roundOff,
          notes: p.notes || '',
          lines: p.items.map((i) => ({ key: String(i.id), kind: i.kind, productId: i.productId || '', name: i.name, quantity: i.quantity, unit: i.unit, rate: i.rate, gstRate: i.gstRate, hsn: i.hsn || '' })),
        }));
        setLoaded(true);
      })
      .catch((err) => {
        toast.error(errorMessage(err));
        onClose();
      });
  }, [id, toast, onClose]);

  const supplier = suppliers.find((s) => String(s.id) === String(form.supplierId));
  // a saved supplier's GSTIN, or the one typed for a one-off shop
  const sellerGstin = form.supplierId ? supplier?.gstin : GSTIN_RE.test(form.supplierGstin) ? form.supplierGstin : null;
  const gstAllowed = !!sellerGstin;
  // Other state if the seller's GSTIN starts with a different state code than the café's
  const autoInter = !!(sellerGstin && settings.gstin && stateOf(sellerGstin) !== stateOf(settings.gstin));
  const interState = form.interManual ? form.interState : autoInter;
  const lines = gstAllowed ? form.lines : form.lines.map((l) => ({ ...l, gstRate: 0 }));
  const calc = useMemo(() => computeLines(lines, { interState, pricesIncludeTax: form.pricesIncludeTax, roundOff: form.roundOff }), [lines, interState, form.pricesIncludeTax, form.roundOff]);
  const stockProducts = products.filter((p) => p.status !== 'INACTIVE');

  const setLine = (key, patch) => setForm((f) => ({ ...f, lines: f.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  const pickProduct = (key, productId) => {
    const p = products.find((x) => String(x.id) === String(productId));
    setLine(key, { productId, name: p?.name || '', unit: stockUnit(p), gstRate: p?.gstRate ?? 0, hsn: p?.hsn || '' });
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body = {
        supplierId: form.supplierId || null,
        supplierName: form.supplierId ? undefined : form.supplierName,
        supplierGstin: form.supplierId ? undefined : form.supplierGstin || null,
        invoiceNumber: form.invoiceNumber,
        invoiceDate: form.invoiceDate,
        interState,
        pricesIncludeTax: form.pricesIncludeTax,
        roundOff: Number(form.roundOff) || 0,
        notes: form.notes,
        items: lines.map((l) => ({
          kind: l.kind,
          productId: l.kind === 'STOCK' ? Number(l.productId) || null : null,
          name: l.name,
          quantity: Number(l.quantity),
          unit: l.unit,
          rate: Number(l.rate),
          gstRate: Number(l.gstRate) || 0,
          hsn: l.hsn || undefined,
        })),
        ...(!id && Number(form.paidNow) > 0 && { paidNow: Number(form.paidNow), paidMethod: form.paidMethod, paidOn: form.invoiceDate }),
      };
      if (id) await api.put(`/purchases/${id}`, body);
      else await api.post('/purchases', body);
      toast.success(id ? 'Purchase updated' : 'Purchase saved');
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!window.confirm('Delete this purchase? Any stock it added is taken back.')) return;
    try {
      await api.delete(`/purchases/${id}`);
      toast.success('Purchase deleted');
      onSaved();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={id ? 'Purchase bill' : 'New purchase'}
      footer={
        <div className="flex w-full items-center gap-2">
          {id && (
            <button type="button" className="btn btn-secondary text-red-600" onClick={remove}>
              <Trash2 className="size-4" /> Delete
            </button>
          )}
          <span className="ml-auto text-sm text-stone-500">
            Total <strong className="text-lg text-stone-900 tabular-nums">{money(calc.total)}</strong>
          </span>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="purchase-form" className="btn btn-primary" disabled={saving || !loaded}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      }
    >
      {!loaded ? (
        <PageLoader />
      ) : (
        <form id="purchase-form" onSubmit={save} className="space-y-4">
          {/* supplier & invoice */}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Supplier">
              <div className="flex gap-2">
                <select
                  className="input"
                  value={form.supplierId}
                  onChange={(e) => setForm((f) => ({ ...f, supplierId: e.target.value, interManual: false }))}
                >
                  <option value="">Local shop / one-off (type the name)</option>
                  {suppliers
                    .filter((s) => s.status !== 'INACTIVE' || String(s.id) === String(form.supplierId))
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                        {s.gstin ? '' : ' (no GSTIN)'}
                      </option>
                    ))}
                </select>
                <button type="button" className="btn btn-secondary shrink-0" onClick={() => setAddingSupplier(true)} title="Add a supplier">
                  <Plus className="size-4" />
                </button>
              </div>
            </Field>
            {!form.supplierId ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Shop / supplier name">
                  <input className="input" value={form.supplierName} onChange={set('supplierName')} maxLength={120} required placeholder="e.g. Kattappana market" />
                </Field>
                <Field label="Shop GSTIN (optional)">
                  <input
                    className="input font-mono uppercase"
                    value={form.supplierGstin}
                    onChange={(e) => setForm((f) => ({ ...f, supplierGstin: e.target.value.toUpperCase().replace(/\s/g, ''), interManual: false }))}
                    maxLength={15}
                    pattern="[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]"
                    title="15 characters, like 32ABCDE1234F1Z5"
                    placeholder="If printed on the bill"
                  />
                </Field>
              </div>
            ) : (
              <div className="text-sm text-stone-600 sm:pt-7">
                {supplier?.gstin ? (
                  <>
                    GSTIN <span className="font-mono font-semibold">{supplier.gstin}</span>
                  </>
                ) : (
                  <span className="text-amber-700">Unregistered supplier - no GST on this bill.</span>
                )}
              </div>
            )}
            <Field label="Supplier invoice no.">
              <input className="input" value={form.invoiceNumber} onChange={set('invoiceNumber')} maxLength={40} placeholder="As printed on their bill" />
            </Field>
            <Field label="Invoice date">
              <input type="date" className="input" value={form.invoiceDate} onChange={set('invoiceDate')} required max={isoDate()} />
            </Field>
          </div>

          {gstAllowed && (
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-3 rounded-xl bg-stone-50 p-3">
                <span>
                  <span className="block text-sm font-semibold">Supplier in another state</span>
                  <span className="text-xs text-stone-500">
                    {interState ? 'IGST' : 'CGST + SGST'}
                    {!form.interManual && settings.gstin ? ' - worked out from the GSTINs' : ''}
                  </span>
                </span>
                <Toggle checked={interState} onChange={(v) => setForm((f) => ({ ...f, interState: v, interManual: true }))} label="Supplier in another state" />
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl bg-stone-50 p-3">
                <span>
                  <span className="block text-sm font-semibold">Rates include GST</span>
                  <span className="text-xs text-stone-500">On for MRP / shop receipts; off when the bill shows GST separately.</span>
                </span>
                <Toggle checked={form.pricesIncludeTax} onChange={set('pricesIncludeTax')} label="Rates include GST" />
              </div>
            </div>
          )}

          {/* lines */}
          <div className="space-y-2">
            <span className="label">Items on the bill</span>
            {form.lines.map((l, i) => {
              const c = calc.items[i];
              return (
                <div key={l.key} className="grid grid-cols-2 items-end gap-2 rounded-xl border border-stone-200 p-3 sm:grid-cols-12">
                  <select
                    className="input col-span-2 sm:col-span-4"
                    value={l.kind}
                    onChange={(e) => setLine(l.key, { kind: e.target.value, ...(e.target.value !== 'STOCK' && { productId: '' }) })}
                    aria-label={`Line ${i + 1} type`}
                    title={KINDS.find(([k]) => k === l.kind)?.[2]}
                  >
                    {KINDS.map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                  {l.kind === 'STOCK' ? (
                    <select className="input col-span-2 sm:col-span-8" value={l.productId} onChange={(e) => pickProduct(l.key, e.target.value)} required aria-label={`Line ${i + 1} product`}>
                      <option value="">Choose the product…</option>
                      {stockProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {p.trackStock ? '' : ' (stock not tracked)'}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className="input col-span-2 sm:col-span-8"
                      value={l.name}
                      onChange={(e) => setLine(l.key, { name: e.target.value })}
                      placeholder={l.kind === 'EXPENSE' ? 'e.g. Gas cylinder' : 'e.g. Milk'}
                      maxLength={120}
                      required
                      aria-label={`Line ${i + 1} item`}
                    />
                  )}
                  <label className="sm:col-span-4">
                    <span className="mb-1 block text-[11px] font-semibold text-stone-500">Quantity</span>
                    <span className="flex gap-1">
                    <input className="input min-w-0" type="number" min="0.001" step="0.001" value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} required aria-label={`Line ${i + 1} quantity`} />
                    <input
                      className="input w-16 px-2"
                      value={l.unit}
                      onChange={(e) => setLine(l.key, { unit: e.target.value })}
                      disabled={l.kind === 'STOCK'}
                      maxLength={12}
                      aria-label={`Line ${i + 1} unit`}
                    />
                    </span>
                  </label>
                  <label className="sm:col-span-3">
                    <span className="mb-1 block text-[11px] font-semibold text-stone-500">Rate {form.pricesIncludeTax && gstAllowed ? '(incl. GST)' : ''}</span>
                    <input className="input" type="number" min="0" step="0.01" value={l.rate} onChange={(e) => setLine(l.key, { rate: e.target.value })} placeholder="0.00" required aria-label={`Line ${i + 1} rate`} />
                  </label>
                  <label className="sm:col-span-2">
                    <span className="mb-1 block text-[11px] font-semibold text-stone-500">GST</span>
                  <select className="input" value={gstAllowed ? l.gstRate : 0} onChange={(e) => setLine(l.key, { gstRate: e.target.value })} disabled={!gstAllowed} aria-label={`Line ${i + 1} GST %`}>
                    {GST_RATES.map((r) => (
                      <option key={r} value={r}>
                        {r}%
                      </option>
                    ))}
                  </select>
                  </label>
                  <div className="col-span-2 flex h-11 items-center justify-end gap-2 sm:col-span-3">
                    <span className="text-sm font-semibold tabular-nums" title={`Taxable ${c?.taxable} + GST ${c?.tax}`}>
                      {money(c?.total || 0)}
                    </span>
                    <button
                      type="button"
                      className="rounded-lg p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                      onClick={() => setForm((f) => ({ ...f, lines: f.lines.filter((x) => x.key !== l.key) }))}
                      disabled={form.lines.length === 1}
                      aria-label={`Remove line ${i + 1}`}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
              );
            })}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setForm((f) => ({ ...f, lines: [...f.lines, { ...emptyLine(), kind: f.lines[f.lines.length - 1]?.kind || 'RAW' }] }))}>
              <Plus className="size-4" /> Add item
            </button>
            {!gstAllowed && (
              <p className="text-xs text-stone-500">
                GST is 0% because this seller has no GSTIN - an unregistered seller can’t charge GST.{' '}
                {form.supplierId ? 'Add their GSTIN under Suppliers if they have one.' : 'If the bill shows a GSTIN, type it in “Shop GSTIN”.'}
              </p>
            )}
          </div>

          {/* totals */}
          <div className="ml-auto max-w-sm space-y-1 rounded-xl bg-stone-50 p-4 text-sm">
            <Line label="Taxable value" value={money(calc.taxable)} />
            {interState ? (
              <Line label="IGST" value={money(calc.igst)} />
            ) : (
              <>
                <Line label="CGST" value={money(calc.cgst)} />
                <Line label="SGST" value={money(calc.sgst)} />
              </>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="text-stone-600">Round off</span>
              <input className="input w-24 py-1 text-right" type="number" step="0.01" min="-100" max="100" value={form.roundOff} onChange={set('roundOff')} aria-label="Round off" />
            </div>
            <div className="flex justify-between border-t border-dashed border-stone-300 pt-2 text-base font-bold">
              <span>Bill total</span>
              <span className="tabular-nums">{money(calc.total)}</span>
            </div>
            <p className="text-xs text-stone-500">Type the supplier’s round off so this matches their bill.</p>
          </div>

          {!id && (
            <div className="grid gap-3 rounded-xl bg-stone-50 p-3 sm:grid-cols-3">
              <Field label="Paid now" hint="Leave empty if bought on credit.">
                <div className="flex gap-2">
                  <input className="input" type="number" min="0" step="0.01" value={form.paidNow} onChange={set('paidNow')} placeholder="0" />
                  <button type="button" className="btn btn-secondary btn-sm shrink-0" onClick={() => setForm((f) => ({ ...f, paidNow: String(calc.total) }))}>
                    Full
                  </button>
                </div>
              </Field>
              <Field label="Paid by">
                <select className="input" value={form.paidMethod} onChange={set('paidMethod')}>
                  {PAY_METHODS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </Field>
              <Field label="Notes">
                <input className="input" value={form.notes} onChange={set('notes')} maxLength={500} />
              </Field>
            </div>
          )}
          {id && purchase && <PaymentsPanel purchase={purchase} onChanged={setPurchase} />}
        </form>
      )}
      {addingSupplier && (
        <SupplierModal
          onClose={() => setAddingSupplier(false)}
          onSaved={(s) => {
            setAddingSupplier(false);
            onSuppliersChanged();
            setForm((f) => ({ ...f, supplierId: String(s.id), interManual: false }));
          }}
        />
      )}
    </Modal>
  );
}

const Line = ({ label, value }) => (
  <div className="flex justify-between gap-3">
    <span className="text-stone-600">{label}</span>
    <span className="tabular-nums">{value}</span>
  </div>
);

function PaymentsPanel({ purchase, onChanged }) {
  const { money } = useSettings();
  const toast = useToast();
  const due = r2(purchase.total - purchase.paidAmount);
  const [pay, setPay] = useState({ amount: '', method: 'CASH', paidOn: isoDate(), reference: '' });
  const [busy, setBusy] = useState(false);

  const add = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/purchases/${purchase.id}/payments`, { ...pay, amount: Number(pay.amount) });
      onChanged(data.purchase);
      setPay((p) => ({ ...p, amount: '', reference: '' }));
      toast.success('Payment recorded');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (pid) => {
    if (!window.confirm('Remove this payment?')) return;
    try {
      const { data } = await api.delete(`/purchases/${purchase.id}/payments/${pid}`);
      onChanged(data.purchase);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="space-y-3 rounded-xl bg-stone-50 p-4">
      <p className="flex items-center gap-2 font-semibold">
        <Wallet className="size-4" /> Payments to the supplier
        <span className="ml-auto text-sm font-normal text-stone-500">
          Paid {money(purchase.paidAmount)} of {money(purchase.total)}
          {due > 0 && (
            <>
              {' '}
              · <strong className="text-red-600">{money(due)} due</strong>
            </>
          )}
        </span>
      </p>
      {purchase.payments.length > 0 && (
        <ul className="divide-y divide-stone-200 text-sm">
          {purchase.payments.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-1.5">
              <span>
                {formatDate(p.paidOn)} · {p.method}
                {p.reference && <span className="text-stone-500"> · ref {p.reference}</span>}
              </span>
              <span className="flex items-center gap-2 tabular-nums">
                {money(p.amount)}
                <button type="button" onClick={() => remove(p.id)} className="rounded p-1 text-stone-400 hover:text-red-600" aria-label="Remove payment">
                  <Trash2 className="size-3.5" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {due > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <input className="input" type="number" min="0.01" step="0.01" max={due} placeholder={`Amount (max ${due})`} value={pay.amount} onChange={(e) => setPay((p) => ({ ...p, amount: e.target.value }))} aria-label="Payment amount" />
          <select className="input" value={pay.method} onChange={(e) => setPay((p) => ({ ...p, method: e.target.value }))} aria-label="Paid by">
            {PAY_METHODS.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          <input className="input" type="date" value={pay.paidOn} max={isoDate()} onChange={(e) => setPay((p) => ({ ...p, paidOn: e.target.value }))} aria-label="Payment date" />
          <input className="input" placeholder="Reference" value={pay.reference} maxLength={100} onChange={(e) => setPay((p) => ({ ...p, reference: e.target.value }))} aria-label="Reference" />
          <button type="button" className="btn btn-primary" onClick={add} disabled={busy || !(Number(pay.amount) > 0)}>
            Add payment
          </button>
        </div>
      )}
    </div>
  );
}

// ----------------------------------------------------------- suppliers ----
function SupplierList() {
  const { money } = useSettings();
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/suppliers');
      setRows(data.suppliers);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const remove = async (s) => {
    if (!window.confirm(`Remove ${s.name}?`)) return;
    try {
      const { data } = await api.delete(`/suppliers/${s.id}`);
      toast.success(data?.hidden ? `${s.name} has purchases, so it was hidden instead` : 'Supplier removed');
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  if (error) return <ErrorBox message={error} onRetry={load} />;
  if (!rows) return <PageLoader />;
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button className="btn btn-primary" onClick={() => setEditing('new')}>
          <Plus className="size-4" /> Add supplier
        </button>
      </div>
      {!rows.length ? (
        <EmptyState icon={Truck} title="No suppliers yet">
          Add your distributors and wholesalers with their GSTIN, so GST on purchases is worked out for you.
        </EmptyState>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-stone-100 text-left text-xs tracking-wide text-stone-500 uppercase">
              <tr>
                <th className="px-4 py-3">Supplier</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">GSTIN</th>
                <th className="px-4 py-3 text-right">Bills</th>
                <th className="px-4 py-3 text-right">To pay</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {rows.map((s) => (
                <tr key={s.id} className={s.status === 'INACTIVE' ? 'opacity-50' : ''}>
                  <td className="px-4 py-2.5 font-semibold">
                    {s.name}
                    {s.status === 'INACTIVE' && <span className="ml-1.5 text-xs font-normal">(hidden)</span>}
                  </td>
                  <td className="px-4 py-2.5 text-stone-600">{s.phone || '—'}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">{s.gstin || <span className="font-sans text-stone-400">Unregistered</span>}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{s.purchases}</td>
                  <td className={`px-4 py-2.5 text-right font-semibold tabular-nums ${s.due > 0 ? 'text-red-600' : 'text-stone-400'}`}>{s.due > 0 ? money(s.due) : '—'}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <button className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100" onClick={() => setEditing(s)} aria-label={`Edit ${s.name}`}>
                      <Pencil className="size-4" />
                    </button>
                    <button className="rounded-lg p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600" onClick={() => remove(s)} aria-label={`Remove ${s.name}`}>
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
        <SupplierModal
          supplier={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function SupplierModal({ supplier, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: supplier?.name || '', phone: supplier?.phone || '', gstin: supplier?.gstin || '', address: supplier?.address || '', status: supplier?.status || 'ACTIVE' });
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const save = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setSaving(true);
    try {
      const { data } = supplier ? await api.put(`/suppliers/${supplier.id}`, form) : await api.post('/suppliers', form);
      toast.success(supplier ? 'Supplier updated' : 'Supplier added');
      onSaved(data.supplier);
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
      title={supplier ? 'Edit supplier' : 'Add supplier'}
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="supplier-form" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <form id="supplier-form" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field label="Name">
            <input className="input" value={form.name} onChange={set('name')} required maxLength={120} placeholder="e.g. Kerala Beverages Distributors" />
          </Field>
        </div>
        <Field label="Phone">
          <input className="input" value={form.phone} onChange={set('phone')} maxLength={20} />
        </Field>
        <Field label="GSTIN" hint="Leave empty for an unregistered supplier.">
          <input
            className="input font-mono uppercase"
            value={form.gstin}
            onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value.toUpperCase().replace(/\s/g, '') }))}
            maxLength={15}
            pattern="[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]"
            title="15 characters, like 32ABCDE1234F1Z5"
          />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Address">
            <textarea className="input resize-none" rows={2} value={form.address} onChange={set('address')} maxLength={500} />
          </Field>
        </div>
        {supplier && (
          <Field label="Status">
            <select className="input" value={form.status} onChange={set('status')}>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Hidden</option>
            </select>
          </Field>
        )}
      </form>
    </Modal>
  );
}

export { KIND_LABEL };
