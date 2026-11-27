import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarHeart, ReceiptText } from 'lucide-react';
import ImageInput from '../../components/ImageInput.jsx';
import { ErrorBox, Field, Modal, PageLoader, Toggle } from '../../components/ui.jsx';
import { UpiQr } from '../../components/UpiPay.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api, errorMessage } from '../../services/api.js';
import { PageHeader } from './AdminLayout.jsx';

const METHODS = ['CASH', 'UPI', 'CARD', 'ONLINE'];

const GST_OPTIONS = [
  { value: 'NONE', label: 'Not registered', hint: 'Plain bill, no GSTIN.' },
  { value: 'REGULAR', label: 'Regular GST', hint: 'Tax Invoice with CGST + SGST.' },
  { value: 'COMPOSITION', label: 'Composition scheme', hint: 'Bill of Supply, no tax charged.' },
];

/** Tax inside a tax-inclusive price, e.g. 5% inside ₹100 = ₹4.76. */
const inclusiveTax = (price, pct) => Math.round(((price * Number(pct || 0)) / (100 + Number(pct || 0))) * 100) / 100;

/** Current Indian financial year as 'YY-YY' (April - March). */
function financialYear(d = new Date()) {
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  const start = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
  return `${String(start % 100).padStart(2, '0')}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export default function Settings() {
  const toast = useToast();
  const { refresh, money } = useSettings();
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .get('/settings')
      .then(({ data }) => setForm(data.settings))
      .catch((err) => setError(errorMessage(err)));
  }, []);

  const [testQr, setTestQr] = useState(null);
  const [rzp, setRzp] = useState(null);
  useEffect(() => {
    api
      .get('/settings/razorpay')
      .then(({ data }) => setRzp(data.razorpay))
      .catch(() => setRzp({ configured: false }));
  }, []);
  const testUpi = async () => {
    try {
      const { data } = await api.get('/settings/upi-test', {
        params: { upiId: form.upiId, name: form.upiPayeeName || undefined },
      });
      setTestQr(data.upi);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? e.target.value : e }));
  const toggleMethod = (m) =>
    setForm((f) => ({
      ...f,
      paymentMethods: f.paymentMethods.includes(m) ? f.paymentMethods.filter((x) => x !== m) : [...f.paymentMethods, m],
    }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { id, createdAt, updatedAt, ...body } = form;
      const { data } = await api.put('/settings', {
        ...body,
        currency: body.currency.toUpperCase(),
      });
      setForm(data.settings);
      await refresh();
      toast.success('Settings saved');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (error) return <ErrorBox message={error} />;
  if (!form) return <PageLoader />;

  return (
    <form onSubmit={save} className="max-w-3xl space-y-4">
      <PageHeader title="Settings" subtitle="Café details shown on the menu and bills, plus tax and numbering.">
        <button className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      </PageHeader>

      <section className="card grid gap-4 p-5 sm:grid-cols-2">
        <h2 className="font-semibold sm:col-span-2">Café</h2>
        <Field label="Café name">
          <input className="input" value={form.cafeName} onChange={set('cafeName')} required maxLength={100} />
        </Field>
        <Field label="Phone">
          <input className="input" value={form.phone || ''} onChange={set('phone')} maxLength={20} />
        </Field>
        <Field label="Email">
          <input className="input" type="email" value={form.email || ''} onChange={set('email')} maxLength={150} />
        </Field>
        <Field label="Opening hours">
          <input className="input" value={form.openingHours || ''} onChange={set('openingHours')} maxLength={255} placeholder="e.g. 8 AM - 10 PM" />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Address">
            <textarea className="input resize-none" rows={2} value={form.address || ''} onChange={set('address')} maxLength={500} />
          </Field>
        </div>
        <ImageInput label="Logo" value={form.logo} onChange={set('logo')} />
        <Field label="Brand colour" hint="Used for buttons and highlights across the app.">
          <span className="flex items-center gap-2">
            <input
              type="color"
              className="h-11 w-14 cursor-pointer rounded-lg border border-stone-300"
              value={form.brandColor}
              onChange={set('brandColor')}
            />
            <input className="input" value={form.brandColor} onChange={set('brandColor')} pattern="#[0-9a-fA-F]{6}" />
          </span>
        </Field>
      </section>

      <section className="card grid gap-4 p-5 sm:grid-cols-2">
        <h2 className="flex items-center gap-2 font-semibold sm:col-span-2">
          <ReceiptText className="size-5 text-brand-strong" /> GST
        </h2>
        <div className="sm:col-span-2">
          <span className="label">GST registration</span>
          <div className="grid gap-2 sm:grid-cols-3">
            {GST_OPTIONS.map((o) => (
              <button
                type="button"
                key={o.value}
                onClick={() => set('gstMode')(o.value)}
                className={`rounded-xl border p-3 text-left transition ${
                  form.gstMode === o.value ? 'border-brand bg-brand/5 ring-2 ring-brand/30' : 'border-stone-200 hover:border-stone-300'
                }`}
              >
                <span className="block text-sm font-semibold">{o.label}</span>
                <span className="text-xs text-stone-500">{o.hint}</span>
              </button>
            ))}
          </div>
        </div>
        {form.gstMode !== 'NONE' && (
          <Field label="GSTIN" hint="15 characters, printed at the top of every bill.">
            <input
              className="input uppercase"
              value={form.gstin || ''}
              onChange={(e) => set('gstin')(e.target.value.toUpperCase().replace(/\s/g, ''))}
              maxLength={15}
              placeholder="32ABCDE1234F1Z5"
              required={form.gstMode === 'REGULAR'}
              pattern="[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]"
              title="15 characters, like 32ABCDE1234F1Z5"
            />
          </Field>
        )}
        {form.gstMode === 'COMPOSITION' ? (
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 sm:col-span-2">
            Composition scheme: bills are titled <strong>Bill of Supply</strong> and no tax is charged to customers. The tax settings below are
            ignored while this is selected.
          </p>
        ) : (
          form.taxEnabled && (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-stone-50 p-3 sm:col-span-2">
              <span>
                <span className="block text-sm font-semibold">Menu prices include tax</span>
                <span className="text-xs text-stone-500">
                  {form.pricesIncludeTax
                    ? `A ${money(100)} item costs the customer ${money(100)} - ${money(inclusiveTax(100, form.taxPercent))} of it is tax.`
                    : `A ${money(100)} item costs the customer ${money(100 + Number(form.taxPercent || 0))} - tax is added on top.`}{' '}
                  Most Indian cafés include it.
                </span>
              </span>
              <Toggle checked={!!form.pricesIncludeTax} onChange={set('pricesIncludeTax')} label="Menu prices include tax" />
            </div>
          )
        )}
        {form.gstMode !== 'NONE' && (
          <Field label="SAC code for food & drinks" hint="996331 = restaurant service. Shown in the GST report's HSN/SAC summary.">
            <input className="input w-40" inputMode="numeric" value={form.sacCode || ''} onChange={(e) => set('sacCode')(e.target.value.replace(/\D/g, '').slice(0, 8))} />
          </Field>
        )}
        {form.gstMode === 'REGULAR' && (
          <p className="text-xs text-stone-500 sm:col-span-2">
            Bills are titled <strong>Tax Invoice</strong> and split the tax into CGST + SGST (half each). Restaurants and cafés usually charge 5%
            (2.5% + 2.5%) - set it under Money.
          </p>
        )}
      </section>

      <section className="card grid gap-4 p-5 sm:grid-cols-3">
        <h2 className="font-semibold sm:col-span-3">Money</h2>
        <Field label="Currency" hint="3-letter code, e.g. INR">
          <input className="input uppercase" value={form.currency} onChange={set('currency')} maxLength={3} required />
        </Field>
        <Field label="Discount %" hint="Applied to every new order. 0 = none.">
          <input
            className="input"
            type="number"
            min="0"
            max="100"
            step="0.01"
            value={form.discountPercent}
            onChange={set('discountPercent')}
            required
          />
        </Field>
        <div />
        <div className="flex items-center justify-between gap-3 rounded-xl bg-stone-50 p-3 sm:col-span-3">
          <span>
            <span className="block text-sm font-semibold">Charge tax</span>
            <span className="text-xs text-stone-500">
              {form.gstMode === 'COMPOSITION'
                ? 'Not used on the composition scheme - no tax is charged.'
                : form.taxEnabled
                  ? form.pricesIncludeTax
                    ? `${form.taxLabel || 'Tax'} of ${form.taxPercent}% is included in the menu prices.`
                    : `${form.taxLabel || 'Tax'} of ${form.taxPercent}% is added to every new order.`
                  : 'No tax is added. Bills show no tax line.'}{' '}
              Changes apply to new orders only.
            </span>
          </span>
          <Toggle checked={form.taxEnabled} onChange={set('taxEnabled')} label="Charge tax" />
        </div>
        {form.taxEnabled && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-stone-50 p-3 sm:col-span-3">
            <span>
              <span className="block text-sm font-semibold">Also charge tax on counter items</span>
              <span className="text-xs text-stone-500">
                Counter-only products (e.g. packets) and custom typed-in items. Usually off - packet MRP already includes tax.
              </span>
            </span>
            <Toggle checked={!!form.counterTaxEnabled} onChange={set('counterTaxEnabled')} label="Tax on counter items" />
          </div>
        )}
        {form.taxEnabled && (
          <>
            <Field label="Tax name" hint="Shown on bills, e.g. GST">
              <input className="input" value={form.taxLabel} onChange={set('taxLabel')} maxLength={20} required />
            </Field>
            <Field label="Tax %">
              <input className="input" type="number" min="0" max="100" step="0.01" value={form.taxPercent} onChange={set('taxPercent')} required />
            </Field>
          </>
        )}
        <div className="sm:col-span-3">
          <span className="label">Payment methods</span>
          <div className="flex flex-wrap gap-2">
            {METHODS.map((m) => (
              <label key={m} className={`btn btn-sm cursor-pointer ${form.paymentMethods.includes(m) ? 'btn-primary' : 'btn-secondary'}`}>
                <input type="checkbox" className="hidden" checked={form.paymentMethods.includes(m)} onChange={() => toggleMethod(m)} />
                {m}
              </label>
            ))}
          </div>
          <p className="mt-1 text-xs text-stone-500">“Online” = pay on the customer's phone through Razorpay, confirmed automatically.</p>
        </div>
        <div className="rounded-xl border border-stone-200 p-3 text-sm sm:col-span-3">
          <p className="font-semibold">Razorpay online payments</p>
          {!rzp ? (
            <p className="text-xs text-stone-500">Checking…</p>
          ) : !rzp.configured ? (
            <p className="text-xs text-stone-500">Not set up. Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to server/.env and restart the server.</p>
          ) : (
            <ul className="mt-1 space-y-0.5 text-xs">
              <li>
                Keys:{' '}
                {rzp.keysWork ? (
                  <span className="font-semibold text-emerald-700">working ✓</span>
                ) : (
                  <span className="font-semibold text-red-600">not working - {rzp.error}</span>
                )}
              </li>
              <li>
                Mode:{' '}
                {rzp.testMode ? (
                  <span className="chip bg-violet-100 text-violet-800">TEST - no real money</span>
                ) : (
                  <span className="chip bg-emerald-100 text-emerald-800">LIVE - real payments</span>
                )}
              </li>
              <li>
                Shown to customers:{' '}
                {form.paymentMethods.includes('ONLINE') ? (
                  <span className="font-semibold text-emerald-700">yes</span>
                ) : (
                  <span className="font-semibold text-amber-700">no - switch on ONLINE above and save</span>
                )}
              </li>
              <li className="text-stone-500">
                Auto-confirm: on the customer's phone after paying
                {rzp.webhook ? ', plus Razorpay webhook' : ' (add a webhook when the app is online on a real domain)'}.
              </li>
            </ul>
          )}
        </div>
      </section>

      <section className="card grid gap-4 p-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <h2 className="font-semibold">UPI scan & pay</h2>
          <p className="text-sm text-stone-500">
            Customers see a QR code and a “Pay with UPI app” button on their bill with the exact amount filled in. Staff can also show the QR on the
            counter screen. Needs UPI switched on above and currency INR.
          </p>
        </div>
        <Field label="Café UPI ID" hint="The UPI ID your bank / GPay / PhonePe business account receives money on.">
          <input className="input" value={form.upiId || ''} onChange={set('upiId')} placeholder="e.g. teatechcafe@okaxis" maxLength={100} />
        </Field>
        <Field label="Name shown to the payer" hint="Usually your café or account holder name.">
          <input className="input" value={form.upiPayeeName || ''} onChange={set('upiPayeeName')} placeholder={form.cafeName} maxLength={100} />
        </Field>
        {form.upiId && !form.paymentMethods.includes('UPI') && (
          <p className="text-sm text-amber-700 sm:col-span-2">Switch on UPI under Payment methods to use scan & pay.</p>
        )}
        <div className="space-y-2 rounded-xl bg-sky-50 p-3 text-sm text-sky-900 sm:col-span-2">
          <p className="font-semibold">Before going live</p>
          <ul className="list-disc space-y-1 pl-5 text-xs">
            <li>
              Use a <strong>business / merchant UPI ID</strong> (Google Pay for Business, PhonePe Business, Paytm for Business or your bank's merchant
              QR). Payment apps often block or limit payments with a pre-filled amount to personal UPI IDs.
            </li>
            <li>Tap “Test with ₹1”, scan the QR with your own phone and pay ₹1. If it reaches your account, you are ready.</li>
            <li>Money goes straight to your account. Staff confirm each payment in the app after seeing it arrive.</li>
          </ul>
          <button type="button" className="btn btn-secondary btn-sm" onClick={testUpi} disabled={!form.upiId}>
            Test with ₹1
          </button>
        </div>
      </section>
      <Modal open={!!testQr} onClose={() => setTestQr(null)} title="Test UPI payment (₹1)">
        {testQr && (
          <div className="space-y-3">
            <UpiQr upi={testQr} caption="Scan with your phone and pay ₹1" />
            <p className="text-center text-xs text-stone-500">
              On a phone? Open:{' '}
              <a className="font-semibold text-brand-strong" href={testQr.apps.gpay}>
                GPay
              </a>{' '}
              ·{' '}
              <a className="font-semibold text-brand-strong" href={testQr.apps.phonepe}>
                PhonePe
              </a>{' '}
              ·{' '}
              <a className="font-semibold text-brand-strong" href={testQr.apps.paytm}>
                Paytm
              </a>{' '}
              ·{' '}
              <a className="font-semibold text-brand-strong" href={testQr.url}>
                Other UPI app
              </a>
            </p>
            <p className="rounded-xl bg-stone-50 p-3 text-xs text-stone-600">
              If your app says the payment is declined or “risky”, the UPI ID is probably a personal one - switch to a business UPI ID.
            </p>
          </div>
        )}
      </Modal>

      <section className="card grid gap-4 p-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <h2 className="font-semibold">Bill printer & counter screen</h2>
          <p className="text-sm text-stone-500">
            “Print bill” prints to any printer installed in Windows (thermal receipt printers included). Choose your paper roll width.
          </p>
        </div>
        <Field label="Receipt paper width">
          <div className="grid grid-cols-2 gap-2">
            {[
              ['80', '80 mm (standard)'],
              ['58', '58 mm (small)'],
            ].map(([v, label]) => (
              <button
                key={v}
                type="button"
                onClick={() => setForm((f) => ({ ...f, receiptWidth: v }))}
                className={`rounded-xl border-2 py-2 text-sm font-semibold ${form.receiptWidth === v ? 'border-brand bg-brand/5 text-brand-strong' : 'border-stone-200 text-stone-500'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </Field>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-stone-50 p-3">
          <span>
            <span className="block text-sm font-semibold">Print “Scan to pay” QR on unpaid bills</span>
            <span className="text-xs text-stone-500">Customers scan the printed bill and pay; it’s marked paid automatically.</span>
          </span>
          <Toggle checked={!!form.printPayQr} onChange={set('printPayQr')} label="Print pay QR" />
        </div>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-stone-50 p-3 sm:col-span-2">
          <span>
            <span className="block text-sm font-semibold">Round off bill totals</span>
            <span className="text-xs text-stone-500">
              Totals go to the nearest whole rupee (₹220.50 → ₹221, ₹91.35 → ₹91) with a “Round off” line on the bill. Easier for cash. New
              orders only.
            </span>
          </span>
          <Toggle checked={!!form.roundOff} onChange={set('roundOff')} label="Round off bill totals" />
        </div>
        <div className="sm:col-span-2">
          <Field label="Bill footer" hint="Printed at the bottom of every bill. Up to 300 characters; each line prints on its own line.">
            <textarea
              className="input resize-none"
              rows={3}
              maxLength={300}
              value={form.billFooter || ''}
              onChange={set('billFooter')}
              placeholder={'Items once sold cannot be taken back\nAll prices are inclusive of taxes'}
            />
          </Field>
        </div>
        <p className="text-xs text-stone-500 sm:col-span-2">
          <strong>Counter screen:</strong> on a phone or tablet at the counter, log in as counter staff and open{' '}
          <a href="/display" target="_blank" rel="noreferrer" className="font-semibold text-brand-strong">
            {window.location.origin}/display
          </a>
          . Then use “Show on customer screen” on any bill.
        </p>
      </section>

      <section className="card flex flex-wrap items-center justify-between gap-3 p-5">
        <span>
          <span className="flex items-center gap-2 font-semibold">
            <CalendarHeart className="size-5 text-brand-strong" /> Festival seasons
          </span>
          <span className="text-sm text-stone-500">Christmas, Onam, Diwali… set dates, colours and greeting cards in Seasons.</span>
        </span>
        <Link to="/admin/seasons" className="btn btn-secondary btn-sm">
          Open Seasons
        </Link>
      </section>

      <section className="card grid gap-4 p-5 sm:grid-cols-2">
        <h2 className="font-semibold sm:col-span-2">Numbering</h2>
        <Field label="Order prefix" hint={`Next orders look like ${form.orderPrefix}1042`}>
          <input className="input" value={form.orderPrefix} onChange={set('orderPrefix')} maxLength={10} required />
        </Field>
        <Field
          label="Invoice prefix"
          hint={form.fyInvoiceNumbers ? `Bills look like ${form.invoicePrefix}/${financialYear()}/0001` : `Bills look like ${form.invoicePrefix}10042`}
        >
          <input className="input" value={form.invoicePrefix} onChange={set('invoicePrefix')} maxLength={form.fyInvoiceNumbers ? 5 : 10} required />
        </Field>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-stone-50 p-3 sm:col-span-2">
          <span>
            <span className="block text-sm font-semibold">Year-wise invoice numbers</span>
            <span className="text-xs text-stone-500">
              {form.invoicePrefix}/{financialYear()}/0001, {form.invoicePrefix}/{financialYear()}/0002 … starting again at 0001 every 1 April, as GST
              expects. Bills already made keep their numbers.
            </span>
          </span>
          <Toggle checked={!!form.fyInvoiceNumbers} onChange={set('fyInvoiceNumbers')} label="Year-wise invoice numbers" />
        </div>
      </section>
    </form>
  );
}
