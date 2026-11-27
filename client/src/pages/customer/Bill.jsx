import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Download, Printer, Share2 } from 'lucide-react';
import BillCard from '../../components/BillCard.jsx';
import RazorpayPay from '../../components/RazorpayPay.jsx';
import UpiPayPanel from '../../components/UpiPay.jsx';
import { ErrorBox, PageLoader } from '../../components/ui.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api, downloadFile, errorMessage } from '../../services/api.js';
import { useSocketEvent } from '../../services/socket.js';
import { qtyLabel } from '../../utils/format.js';

export default function Bill() {
  const { billId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { settings, money } = useSettings();
  const [bill, setBill] = useState(null);
  const [error, setError] = useState(null);
  const [downloading, setDownloading] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/bills/${billId}`);
      setBill(data.bill);
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Could not load this bill.'));
    }
  }, [billId]);

  useEffect(() => {
    load();
  }, [load]);

  // Came back from a UPI app / closed the payment window: ask Razorpay if it went through.
  const needsSync = bill && bill.paymentStatus !== 'PAID' && bill.gatewayOrderId;
  useEffect(() => {
    if (!needsSync) return;
    api
      .post(`/bills/${billId}/razorpay/sync`)
      .then(({ data }) => data.changed && setBill(data.bill))
      .catch(() => {});
  }, [needsSync, billId]);
  useSocketEvent('bill:updated', (b) => b.id === Number(billId) && load());

  const download = async () => {
    setDownloading(true);
    try {
      await downloadFile(`/bills/${billId}/pdf`, `${bill.billNumber}.pdf`);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not download the bill.'));
    } finally {
      setDownloading(false);
    }
  };

  const share = async () => {
    const text = `${settings.cafeName} - Bill ${bill.billNumber}\nTable ${bill.table?.tableNumber}\nTotal: ${money(bill.total)} (${bill.paymentStatus})\n\n${bill.orders
      .flatMap((o) => o.items.map((i) => `${qtyLabel(i)} ${i.productName} - ${money(i.totalPrice)}`))
      .join('\n')}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `Bill ${bill.billNumber}`, text });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        toast.success('Bill details copied - paste them into any chat app.');
      } else {
        toast.info('Sharing is not supported on this browser. Use Download instead.');
      }
    } catch (err) {
      if (err?.name !== 'AbortError') toast.error('Could not share the bill.');
    }
  };

  if (error && !bill) return <ErrorBox message={error} onRetry={load} />;
  if (!bill) return <PageLoader label="Loading bill…" />;

  return (
    <div className="px-4 pt-4">
      <button onClick={() => navigate(-1)} className="mb-3 flex items-center gap-1 text-sm font-semibold text-stone-600 print:hidden">
        <ArrowLeft className="size-4" /> Back
      </button>
      <BillCard bill={bill} />
      {bill.paymentStatus === 'PAID' ? (
        <p className="mx-auto mt-4 flex max-w-md items-center justify-center gap-2 rounded-2xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800 print:hidden">
          <CheckCircle2 className="size-5" /> Paid{bill.paymentMethod ? ` by ${bill.paymentMethod}` : ''} - thank you!
        </p>
      ) : (
        <>
          {settings.onlinePayEnabled && <RazorpayPay bill={bill} onPaid={setBill} />}
          {settings.upiEnabled &&
            (settings.onlinePayEnabled ? (
              <details className="mx-auto mt-3 max-w-md print:hidden">
                <summary className="cursor-pointer text-center text-sm font-semibold text-stone-500">Or pay directly to our UPI ID</summary>
                <UpiPayPanel bill={bill} onClaimed={setBill} />
              </details>
            ) : (
              <UpiPayPanel bill={bill} onClaimed={setBill} />
            ))}
          <p className="mx-auto mt-4 max-w-md rounded-2xl bg-amber-50 p-3 text-center text-sm text-amber-800 print:hidden">
            {settings.upiEnabled || settings.onlinePayEnabled ? 'Prefer cash? ' : ''}Pay at the counter or tell your waiter how you would like to
            pay.
          </p>
        </>
      )}
      <div className="mx-auto mt-4 grid max-w-md grid-cols-3 gap-2 pb-6 print:hidden">
        <button onClick={download} disabled={downloading} className="btn btn-secondary flex-col gap-1 py-3">
          <Download className="size-5" /> {downloading ? 'Saving…' : 'PDF'}
        </button>
        <button onClick={() => window.print()} className="btn btn-secondary flex-col gap-1 py-3">
          <Printer className="size-5" /> Print
        </button>
        <button onClick={share} className="btn btn-secondary flex-col gap-1 py-3">
          <Share2 className="size-5" /> Share
        </button>
      </div>
    </div>
  );
}
