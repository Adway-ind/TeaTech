import { Fragment } from 'react';
import { useSettings } from '../context/SettingsContext.jsx';
import { formatDateTime, formatWeight, unitLabel } from '../utils/format.js';
import { COMPOSITION_NOTE, gstSummary, gstTitle, inclusiveNote, itemColumns, rowValue, taxRows } from '../utils/tax.js';
import { StatusBadge } from './ui.jsx';
import { assetUrl } from '../services/config.js';

/** Receipt-style bill, also used for printing. */
export default function BillCard({ bill }) {
  const { settings, money } = useSettings();
  const multi = bill.orders.length > 1;
  const gst = gstSummary(bill, settings);

  const Row = ({ label, value, strong }) => (
    <div className={`flex justify-between gap-4 ${strong ? 'text-lg font-bold text-stone-900' : 'text-sm text-stone-600'}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );

  return (
    <article className="mx-auto w-full max-w-md rounded-3xl bg-white p-6 shadow-sm ring-1 ring-stone-200 print:max-w-none print:shadow-none print:ring-0">
      <header className="text-center">
        {settings.logo && <img src={assetUrl(settings.logo)} alt="" className="mx-auto mb-2 size-14 rounded-xl object-cover" />}
        <h2 className="font-display text-2xl font-bold">{settings.cafeName}</h2>
        {settings.address && <p className="text-xs text-stone-500">{settings.address}</p>}
        {settings.phone && <p className="text-xs text-stone-500">Phone: {settings.phone}</p>}
        {settings.gstin && <p className="mt-1 text-xs font-semibold text-stone-700">GSTIN: {settings.gstin}</p>}
        {gstTitle(settings) && <p className="mt-2 text-xs font-bold tracking-[0.2em] text-stone-800">{gstTitle(settings)}</p>}
        <div className="mt-4 space-y-0.5">
          <p className="text-sm font-bold tracking-widest">TABLE {bill.table?.tableNumber}</p>
          <p className="text-sm text-stone-600">Bill #{bill.billNumber}</p>
          <p className="text-xs text-stone-500">{formatDateTime(bill.issuedAt)}</p>
          {bill.type === 'TABLE' && <p className="text-xs font-semibold text-brand-strong">Combined table bill</p>}
          {!multi && bill.orders[0] && (
            <p className="text-xs font-bold tracking-widest text-stone-700">{bill.orders[0].orderType === 'PARCEL' ? 'PARCEL' : 'DINE-IN'}</p>
          )}
        </div>
      </header>

      <div className="my-4 border-t border-dashed border-stone-300" />

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-dashed border-stone-300 text-xs text-stone-500">
            <th className="pb-1.5 text-left font-medium">Item</th>
            <th className="pb-1.5 pl-2 text-right font-medium">Qty</th>
            <th className="pb-1.5 pl-2 text-right font-medium">Rate</th>
            <th className="pb-1.5 pl-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {bill.orders.map((o) => (
            <Fragment key={o.id}>
              {multi && (
                <tr>
                  <td colSpan={4} className="pt-2.5 text-xs font-semibold text-stone-500">
                    Order {o.orderNumber} · {o.orderType === 'PARCEL' ? 'Parcel' : 'Dine-in'}
                  </td>
                </tr>
              )}
              {o.items.map((it) => {
                const c = itemColumns(it, { formatWeight, unitLabel });
                return (
                  <tr key={it.id} className="align-top">
                    <td className="pt-1.5">{it.productName}</td>
                    <td className="whitespace-nowrap pl-2 pt-1.5 text-right text-stone-600">{c.qty}</td>
                    <td className="whitespace-nowrap pl-2 pt-1.5 text-right text-stone-600">{c.rate}</td>
                    <td className="whitespace-nowrap pl-2 pt-1.5 text-right">{c.amount}</td>
                  </tr>
                );
              })}
            </Fragment>
          ))}
        </tbody>
      </table>

      <div className="my-4 border-t border-dashed border-stone-300" />
      <div className="space-y-1">
        <Row label="Subtotal" value={money(bill.subtotal)} />
        {bill.discount > 0 && <Row label="Discount" value={`− ${money(bill.discount)}`} />}
        {taxRows(bill, settings).map(([l, v]) => (
          <Row key={l} label={l} value={rowValue([l, v], money)} />
        ))}
      </div>
      <div className="my-3 border-t border-dashed border-stone-300" />
      <Row label="TOTAL" value={money(bill.total)} strong />
      {inclusiveNote(bill, settings, money) && <p className="mt-1 text-right text-xs text-stone-500">{inclusiveNote(bill, settings, money)}</p>}
      {gst && (
        <table className="mt-3 w-full text-xs text-stone-600">
          <thead>
            <tr className="text-stone-400">
              <th className="text-left font-medium">Tax %</th>
              <th className="text-right font-medium">Taxable</th>
              <th className="text-right font-medium">CGST</th>
              <th className="text-right font-medium">SGST</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {gst.map((g) => (
              <tr key={g.rate} className={g.total ? 'font-semibold text-stone-700' : ''}>
                <td>{g.rate}</td>
                <td className="text-right">{money(g.taxable)}</td>
                <td className="text-right">{money(g.cgst)}</td>
                <td className="text-right">{money(g.sgst)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {settings.gstMode === 'COMPOSITION' && <p className="mt-3 text-center text-xs text-stone-500">{COMPOSITION_NOTE}</p>}
      <div className="my-3 border-t border-dashed border-stone-300" />

      <div className="flex items-center justify-between text-sm">
        <span className="text-stone-600">Payment status</span>
        <span className="flex items-center gap-2">
          {bill.paymentMethod && <span className="text-xs text-stone-500">{bill.paymentMethod}</span>}
          <StatusBadge status={bill.paymentStatus} />
        </span>
      </div>
      <p className="mt-6 text-center font-display text-stone-500">Thank you! Visit again.</p>
      {settings.billFooter && <p className="mt-1 whitespace-pre-line text-center text-xs text-stone-500">{settings.billFooter}</p>}
    </article>
  );
}
