import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, MonitorSmartphone, Printer } from 'lucide-react';
import { printReceipt, receiptHtml } from '../utils/receipt.js';
import BillCard from './BillCard.jsx';
import { Field, Modal, PageLoader } from './ui.jsx';
import { useSettings } from '../context/SettingsContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api, downloadFile, errorMessage } from '../services/api.js';
import { useSocketEvent } from '../services/socket.js';
import { UpiQr, useUpi } from './UpiPay.jsx';
import { formatDateTime } from '../utils/format.js';

/** Note values a customer is likely to hand over for this total: next ₹10 / ₹50 / ₹100 and bigger notes. */
function noteSuggestions(total) {
  const up = (step) => Math.ceil(total / step) * step;
  const picks = [up(10), up(50), up(100), up(500), up(2000)].filter((v) => v > total);
  return [...new Set(picks)].slice(0, 4);
}

/** Cash taken: type or tap the amount handed over, see the change to give back. */
function CashChange({ total, value, onChange, money }) {
  const received = value === '' ? null : Number(value);
  const diff = received === null ? null : Math.round((received - total) * 100) / 100;
  return (
    <div className="space-y-2 rounded-xl bg-white p-3 ring-1 ring-stone-200">
      <label className="block text-sm font-semibold" htmlFor="cash-received">
        Cash received <span className="font-normal text-stone-400">(optional - shows the change)</span>
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => onChange(String(total))} className={`btn btn-sm ${received === total ? 'btn-primary' : 'btn-secondary'}`}>
          Exact
        </button>
        {noteSuggestions(total).map((v) => (
          <button key={v} type="button" onClick={() => onChange(String(v))} className={`btn btn-sm ${received === v ? 'btn-primary' : 'btn-secondary'}`}>
            {money(v)}
          </button>
        ))}
      </div>
      <input
        id="cash-received"
        className="input text-lg font-semibold tabular-nums"
        type="number"
        inputMode="decimal"
        min="0"
        step="0.01"
        placeholder={`e.g. ${noteSuggestions(total)[0] ?? total}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {diff !== null &&
        (diff >= 0 ? (
          <p className="flex items-baseline justify-between rounded-xl bg-emerald-50 px-3 py-2 text-emerald-800" role="status">
            <span className="text-sm font-semibold">Change to give back</span>
            <span className="text-2xl font-bold tabular-nums">{money(diff)}</span>
          </p>
        ) : (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700" role="alert">
            {money(-diff)} short - collect {money(total)} in total
          </p>
        ))}
    </div>
  );
}

/** Staff view of a bill: print / PDF / record payment. */
export default function BillModal({ billId, onClose, onChanged }) {
  const { settings, money } = useSettings();
  const toast = useToast();
  const [bill, setBill] = useState(null);
  const [method, setMethod] = useState('');
  const [txn, setTxn] = useState('');
  const [cash, setCash] = useState(''); // cash handed over, for the change
  const [saving, setSaving] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/bills/${billId}`);
      setBill(data.bill);
    } catch (err) {
      toast.error(errorMessage(err));
      closeRef.current();
    }
  }, [billId, toast]);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => setMethod(settings.paymentMethods[0] || 'CASH'), [settings.paymentMethods]);
  // Customer said they paid by UPI: preselect UPI and their reference for checking.
  useEffect(() => {
    if (bill?.upiClaimRef && bill.paymentStatus !== 'PAID') {
      setMethod('UPI');
      setTxn(bill.upiClaimRef);
    }
  }, [bill?.upiClaimRef, bill?.paymentStatus]);
  useSocketEvent('bill:updated', (b) => b.id === billId && load());
  const showUpiQr = settings.upiEnabled && method === 'UPI' && bill?.paymentStatus !== 'PAID' && !bill?.upiClaimRef;
  const { upi, error: upiError } = useUpi(billId, showUpiQr);

  const [checking, setChecking] = useState(false);
  const checkOnline = async () => {
    setChecking(true);
    try {
      const { data } = await api.post(`/bills/${billId}/razorpay/sync`);
      setBill(data.bill);
      if (data.changed) {
        toast.success('Online payment found - bill marked paid');
        onChanged?.();
      } else toast.info('No completed online payment yet');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setChecking(false);
    }
  };

  const pay = async () => {
    setSaving(true);
    try {
      const cashIn = method === 'CASH' && cash !== '' ? Number(cash) : undefined;
      const { data } = await api.post(`/bills/${billId}/pay`, { paymentMethod: method, transactionId: txn || undefined, cashReceived: cashIn });
      setBill(data.bill);
      toast.success(
        cashIn !== undefined && cashIn > data.bill.total
          ? `Paid. Give back ${money(cashIn - data.bill.total)} change`
          : `Payment of ${money(data.bill.total)} recorded`,
      );
      onChanged?.();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  // Pay QR (Razorpay link = confirmed automatically, else café UPI QR)
  const getPayQr = async () => {
    const { data } = await api.post(`/bills/${billId}/pay-qr`);
    return data.qr;
  };

  /** Thermal bill printer receipt (58/80 mm), with "Scan to pay" QR if unpaid. */
  const [printing, setPrinting] = useState(false);
  const print = async () => {
    setPrinting(true);
    let qr = null;
    if (bill.paymentStatus !== 'PAID' && settings.printPayQr) {
      try {
        qr = await getPayQr();
      } catch (err) {
        toast.info(`Printing without a pay QR: ${errorMessage(err)}`, 5000);
      }
    }
    setPrinting(false);
    if (!printReceipt(receiptHtml(bill, settings, money, qr))) toast.error('Allow pop-ups to print the bill.');
  };

  /** Send this bill's pay QR to the phone/tablet at the counter. */
  const [showing, setShowing] = useState(false);
  const showOnDisplay = async () => {
    setShowing(true);
    try {
      await api.post('/display/show', { billId });
      toast.success('Shown on the customer screen - waiting for payment', 4000);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setShowing(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={bill ? `Bill ${bill.billNumber}` : 'Bill'}
      footer={
        bill && (
          <>
            <button className="btn btn-secondary" onClick={() => downloadFile(`/bills/${billId}/pdf`, `${bill.billNumber}.pdf`).catch((e) => toast.error(errorMessage(e)))}>
              <Download className="size-4" /> PDF
            </button>
            <button className="btn btn-secondary" onClick={print} disabled={printing}>
              <Printer className="size-4" /> {printing ? 'Preparing…' : 'Print bill'}
            </button>
            {bill.paymentStatus !== 'PAID' && (
              <button className="btn btn-primary" onClick={showOnDisplay} disabled={showing}>
                <MonitorSmartphone className="size-4" /> {showing ? 'Sending…' : 'Show on customer screen'}
              </button>
            )}
          </>
        )
      }
    >
      {!bill ? (
        <PageLoader />
      ) : (
        <div className="space-y-4">
          <div id="bill-print-area">
            <BillCard bill={bill} />
          </div>
          {bill.paymentStatus === 'PAID' ? (
            <div className="rounded-2xl bg-emerald-50 p-4 text-sm text-emerald-800">
              {bill.payments.map((p) => (
                <p key={p.id}>
                  Paid {money(p.amount)} by {p.paymentMethod}
                  {p.transactionId && ` (ref ${p.transactionId})`}
                  {p.cashReceived != null && ` · received ${money(p.cashReceived)}, change ${money(p.changeGiven || 0)}`} · {formatDateTime(p.paidAt)}
                  {p.gateway === 'RAZORPAY' ? (
                    <span className="ml-1 chip bg-emerald-600 text-white">Online · confirmed by Razorpay</span>
                  ) : (
                    p.receiver && ` · received by ${p.receiver.name}`
                  )}
                </p>
              ))}
              {!bill.payments.length && <p>Paid on another bill that covered the same orders.</p>}
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl bg-stone-50 p-4">
              <p className="font-semibold">Record payment · {money(bill.total)}</p>
              {bill.gatewayLinkId && (
                <p className="rounded-xl bg-sky-50 p-3 text-xs text-sky-900">
                  A pay QR was shown or printed for this bill. When the customer scans and pays, it is marked <strong>PAID automatically</strong>{' '}
                  - no need to press anything.
                </p>
              )}
              {(bill.gatewayOrderId || bill.gatewayLinkId) && (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-white p-3 text-sm">
                  <span className="text-stone-600">Customer started an online payment.</span>
                  <button className="btn btn-secondary btn-sm" onClick={checkOnline} disabled={checking}>
                    {checking ? 'Checking…' : 'Check with Razorpay'}
                  </button>
                </div>
              )}
              {bill.upiClaimRef && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                  <p className="font-semibold">Customer says they paid by UPI</p>
                  <p>
                    Reference <span className="font-mono font-semibold">{bill.upiClaimRef}</span> · {formatDateTime(bill.upiClaimedAt)}
                  </p>
                  <p className="mt-1 text-xs">
                    Check that {money(bill.total)} with this reference arrived in your UPI / bank app, then mark as paid.
                  </p>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {settings.paymentMethods.map((m) => (
                  <button
                    key={m}
                    onClick={() => setMethod(m)}
                    className={`btn btn-sm ${method === m ? 'btn-primary' : 'btn-secondary'}`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              {showUpiQr && (
                <div className="rounded-xl bg-white p-4">
                  {upi ? <UpiQr upi={upi} caption="Show this to the customer to scan & pay" /> : upiError ? <p className="text-sm text-red-600">{upiError}</p> : <PageLoader />}
                </div>
              )}
              {method === 'UPI' && !settings.upiEnabled && (
                <p className="text-xs text-stone-500">Tip: add your café UPI ID in Admin → Settings to show a scan & pay QR here.</p>
              )}
              {method !== 'CASH' && (
                <Field label="Transaction / reference ID (optional)">
                  <input className="input" value={txn} maxLength={100} onChange={(e) => setTxn(e.target.value)} />
                </Field>
              )}
              {method === 'CASH' && <CashChange total={bill.total} value={cash} onChange={setCash} money={money} />}
              <button className="btn btn-primary w-full" onClick={pay} disabled={saving || !method || (method === 'CASH' && cash !== '' && Number(cash) < bill.total)}>
                {saving ? 'Saving…' : bill.upiClaimRef && method === 'UPI' ? 'Money received - mark as paid' : `Mark as paid (${method})`}
              </button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
