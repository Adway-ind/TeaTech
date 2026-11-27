import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Copy, ScanLine, Smartphone } from 'lucide-react';
import { useSettings } from '../context/SettingsContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api, errorMessage } from '../services/api.js';
import { Spinner } from './ui.jsx';

/** Loads the UPI QR / link for a bill. */
export function useUpi(billId, enabled) {
  const [upi, setUpi] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    api
      .get(`/bills/${billId}/upi`)
      .then(({ data }) => alive && setUpi(data.upi))
      .catch((err) => alive && setError(errorMessage(err)));
    return () => {
      alive = false;
    };
  }, [billId, enabled]);
  return { upi, error };
}

const APPS = 'Google Pay · PhonePe · Paytm · BHIM · any UPI app';

const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
const IS_IOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && typeof document !== 'undefined' && 'ontouchend' in document);
const IS_ANDROID = /Android/i.test(ua);
const IS_PHONE = IS_IOS || IS_ANDROID;

/** One button per UPI app. iPhones need these - they don't open plain upi:// links. */
function AppButtons({ upi }) {
  const apps = [
    ['gpay', 'Google Pay', 'bg-white text-stone-900 ring-1 ring-stone-300'],
    ['phonepe', 'PhonePe', 'bg-[#5f259f] text-white'],
    ['paytm', 'Paytm', 'bg-[#00baf2] text-white'],
  ];
  return (
    <div className="grid grid-cols-3 gap-2">
      {apps.map(([key, label, cls]) => (
        <a key={key} href={upi.apps[key]} className={`btn py-3 text-xs font-bold ${cls}`}>
          {label}
        </a>
      ))}
    </div>
  );
}

/** Big scannable QR with the exact amount (used on the staff counter screen too). */
export function UpiQr({ upi, caption = 'Scan with any UPI app to pay' }) {
  const { money } = useSettings();
  return (
    <div className="text-center">
      <p className="flex items-center justify-center gap-1.5 text-sm font-semibold text-stone-700">
        <ScanLine className="size-4 text-brand-strong" /> {caption}
      </p>
      <img src={upi.qrDataUrl} alt={`UPI QR code to pay ${money(upi.amount)}`} className="mx-auto mt-2 size-60 rounded-2xl border border-stone-200 bg-white p-2" />
      <p className="mt-2 text-2xl font-bold">{money(upi.amount)}</p>
      <p className="text-xs text-stone-500">
        to <span className="font-semibold">{upi.payeeName}</span> · {upi.upiId}
      </p>
      <p className="mt-1 text-[11px] text-stone-400">{APPS}</p>
    </div>
  );
}

/** Customer-side "pay online" panel on the bill page. */
export default function UpiPayPanel({ bill, onClaimed }) {
  const toast = useToast();
  const { money } = useSettings();
  const { upi, error } = useUpi(bill.id, bill.paymentStatus !== 'PAID');
  const [ref, setRef] = useState('');
  const [saving, setSaving] = useState(false);
  // On a computer there is no UPI app, so show the QR straight away.
  const [showQr, setShowQr] = useState(!IS_PHONE);

  if (bill.paymentStatus === 'PAID') return null;
  if (error) return <p className="mx-auto mt-4 max-w-md rounded-2xl bg-stone-100 p-3 text-center text-sm text-stone-600">{error}</p>;
  if (!upi) {
    return (
      <div className="mt-4 flex justify-center">
        <Spinner />
      </div>
    );
  }

  const claim = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.post(`/bills/${bill.id}/upi-claim`, { transactionId: ref.trim() });
      onClaimed(data.bill);
      toast.success('Thanks! Staff will confirm your payment shortly.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(upi.upiId);
      toast.success('UPI ID copied');
    } catch {
      toast.info(`UPI ID: ${upi.upiId}`);
    }
  };

  return (
    <section className="mx-auto mt-4 max-w-md rounded-3xl bg-white p-5 shadow-sm ring-1 ring-stone-200 print:hidden">
      <h2 className="font-display text-lg font-bold">Pay online with UPI</h2>

      {bill.upiClaimRef ? (
        <div className="mt-3 flex items-start gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
          <Clock className="mt-0.5 size-5 shrink-0" />
          <div>
            <p className="font-semibold">Payment sent - waiting for the café to confirm</p>
            <p>Reference: {bill.upiClaimRef}</p>
            <p className="mt-1 text-xs">This page turns green as soon as staff confirm they received {money(bill.total)}.</p>
          </div>
        </div>
      ) : (
        <>
          {IS_PHONE && (
            <>
              {IS_ANDROID && (
                <a href={upi.url} className="btn btn-primary btn-lg mt-3 w-full">
                  <Smartphone className="size-5" /> Pay {money(upi.amount)} with UPI app
                </a>
              )}
              <p className={`text-center text-xs text-stone-500 ${IS_ANDROID ? 'mt-3 mb-2' : 'mt-3 mb-2 font-semibold text-stone-700'}`}>
                {IS_ANDROID ? 'Or open a specific app:' : `Pay ${money(upi.amount)} with:`}
              </p>
              <AppButtons upi={upi} />
              <p className="mt-2 text-center text-xs text-stone-500">The amount and café UPI ID are filled in. Just confirm with your UPI PIN.</p>
            </>
          )}

          <div className="mt-4 rounded-2xl bg-stone-50 p-4">
            {showQr ? (
              <UpiQr upi={upi} caption={IS_PHONE ? 'Scan from another phone' : 'Scan with your phone to pay'} />
            ) : (
              <button onClick={() => setShowQr(true)} className="btn btn-secondary w-full">
                <ScanLine className="size-4" /> Show QR code to scan
              </button>
            )}
            <button onClick={copyId} className="mt-2 flex w-full items-center justify-center gap-1.5 text-xs text-stone-500">
              <Copy className="size-3.5" /> Pay manually to {upi.upiId}
            </button>
          </div>

          <form onSubmit={claim} className="mt-4 border-t border-dashed border-stone-200 pt-4">
            <label className="block">
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                <CheckCircle2 className="size-4 text-emerald-600" /> Already paid?
              </span>
              <span className="block text-xs text-stone-500">Enter the UPI transaction ID / UTR shown in your payment app.</span>
              <input
                className="input mt-2"
                value={ref}
                onChange={(e) => setRef(e.target.value.replace(/\s/g, ''))}
                placeholder="e.g. 412345678901"
                inputMode="text"
                maxLength={40}
                required
                minLength={6}
              />
            </label>
            <button className="btn btn-secondary mt-2 w-full" disabled={saving || ref.trim().length < 6}>
              {saving ? 'Sending…' : "I've paid"}
            </button>
          </form>
        </>
      )}
    </section>
  );
}
