import { useState } from 'react';
import { CreditCard, FlaskConical, ShieldCheck } from 'lucide-react';
import { useSettings } from '../context/SettingsContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api, errorMessage } from '../services/api.js';

let scriptPromise = null;
/** Razorpay's official Checkout script, loaded only when someone pays. */
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  scriptPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.async = true;
    s.onload = resolve;
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error('Could not load the payment window. Check your internet connection.'));
    };
    document.body.appendChild(s);
  });
  return scriptPromise;
}

/**
 * "Pay online" with Razorpay. The bill becomes PAID automatically once
 * Razorpay confirms - nobody has to check anything.
 */
export default function RazorpayPay({ bill, onPaid, compact = false }) {
  const { settings, money } = useSettings();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const sync = async () => {
    try {
      const { data } = await api.post(`/bills/${bill.id}/razorpay/sync`);
      if (data.changed) {
        onPaid(data.bill);
        toast.success('Payment received - thank you!');
      }
    } catch {
      /* nothing to do - the bill stays unpaid */
    }
  };

  const pay = async () => {
    setBusy(true);
    try {
      await loadCheckout();
      const { data } = await api.post(`/bills/${bill.id}/razorpay/order`);
      const c = data.checkout;
      const rzp = new window.Razorpay({
        key: c.keyId,
        order_id: c.orderId,
        amount: c.amount,
        currency: c.currency,
        name: c.name,
        description: c.description,
        theme: { color: settings.brandColor },
        notes: { bill: bill.billNumber },
        handler: async (resp) => {
          setBusy(true);
          try {
            const { data: verified } = await api.post(`/bills/${bill.id}/razorpay/verify`, resp);
            onPaid(verified.bill);
            toast.success('Payment successful - thank you!', 5000);
          } catch (err) {
            toast.error(errorMessage(err, 'We could not confirm the payment yet. Checking again…'));
            setTimeout(sync, 3000);
          } finally {
            setBusy(false);
          }
        },
        modal: {
          // Closed the window: the payment may still have gone through (e.g. UPI app), so check.
          ondismiss: () => {
            setBusy(false);
            sync();
          },
        },
      });
      rzp.on('payment.failed', (r) => {
        toast.error(r?.error?.description || 'Payment failed. No money was taken - please try again.');
      });
      rzp.open();
    } catch (err) {
      toast.error(errorMessage(err, err.message));
      setBusy(false);
    }
  };

  if (bill.paymentStatus === 'PAID') return null;

  return (
    <section className={`${compact ? '' : 'mx-auto mt-4 max-w-md rounded-3xl bg-white p-5 shadow-sm ring-1 ring-stone-200'} print:hidden`}>
      {!compact && <h2 className="font-display text-lg font-bold">Pay online</h2>}
      {settings.onlinePayTestMode && (
        <p className="mt-2 flex items-start gap-1.5 rounded-xl bg-violet-50 p-2.5 text-xs text-violet-800">
          <FlaskConical className="mt-0.5 size-3.5 shrink-0" />
          <span>
            <strong>Test mode</strong> - no real money moves. Use UPI ID <code className="font-mono">success@razorpay</code> or card{' '}
            <code className="font-mono">4111 1111 1111 1111</code> (any future date, any CVV).
          </span>
        </p>
      )}
      <button onClick={pay} disabled={busy} className="btn btn-primary btn-lg mt-3 w-full">
        <CreditCard className="size-5" />
        {busy ? 'Opening secure payment…' : `Pay ${money(bill.total)} online`}
      </button>
      <p className="mt-2 flex items-center justify-center gap-1 text-center text-xs text-stone-500">
        <ShieldCheck className="size-3.5 text-emerald-600" /> UPI, cards, netbanking & wallets · secured by Razorpay
      </p>
    </section>
  );
}
