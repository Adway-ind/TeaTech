import { useCallback, useEffect, useState } from 'react';
import { Banknote, Download } from 'lucide-react';
import { ErrorBox, PageLoader } from '../../../components/ui.jsx';
import { useSettings } from '../../../context/SettingsContext.jsx';
import { api, errorMessage } from '../../../services/api.js';
import { downloadCsvSections } from '../../../utils/csv.js';
import { formatDate, formatTime, formatWeight } from '../../../utils/format.js';
import { StatTile } from '../AdminLayout.jsx';
import { fixed, PERIODS, PeriodPicker, ReportTable, Section } from './shared.jsx';

const MODE_LABEL = { CASH: 'Cash', UPI: 'UPI (confirmed by staff)', CARD: 'Card', ONLINE: 'Online (Razorpay)' };

export default function SalesReport() {
  const { money } = useSettings();
  const [period, setPeriod] = useState(() => {
    const [from, to] = PERIODS[2][1]();
    return { from, to, preset: PERIODS[2][0] };
  });
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(null);
      const { data: d } = await api.get('/reports/sales', { params: { from: period.from, to: period.to } });
      setData(d);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [period.from, period.to]);
  useEffect(() => {
    load();
  }, [load]);

  const exportCsv = () => {
    const t = data.totals;
    downloadCsvSections(`sales-${period.from}-to-${period.to}.csv`, [
      ['Sales summary', ['Item', 'Amount'], [
        ['Orders', t.orders], ['Menu value (before discount)', t.gross], ['Discount', t.discount], ['Tax included in prices', t.taxIncluded],
        ['Tax added on top', t.taxAdded], ['Round off', t.roundOff], ['Total sales', t.total], ['Sales without tax', t.valueExclTax], ['Not yet paid', t.unpaid],
      ]],
      ['Day-wise sales', ['Date', 'Orders', 'Menu value', 'Discount', 'Tax', 'Round off', 'Total'], data.days.map((d) => [d.day, d.orders, d.gross, d.discount, d.tax, d.roundOff, d.total])],
      ['Payments received', ['Mode', 'Payments', 'Amount'], Object.entries(data.payments.modes).map(([k, v]) => [MODE_LABEL[k] || k, v.count, v.amount])],
      ['Cash payments', ['Time', 'Bill', 'Amount', 'Cash received', 'Change given', 'Staff'], data.payments.cash.list.map((c) => [new Date(c.paidAt).toLocaleString('en-IN'), c.billNumber, c.amount, c.cashReceived ?? '', c.changeGiven ?? '', c.staff || ''])],
      ['Item-wise sales', ['Item', 'Category', 'Quantity', 'Amount'], data.items.map((i) => [i.name, i.category, i.amountSold ? formatWeight(i.amountSold, i.measure || 'G') : i.quantity, i.amount])],
      ['Category-wise sales', ['Category', 'Quantity', 'Amount'], data.categories.map((c) => [c.category, c.quantity, c.amount])],
    ]);
  };

  return (
    <div>
      <PeriodPicker value={period} onChange={setPeriod}>
        <button className="btn btn-secondary" onClick={exportCsv} disabled={!data}>
          <Download className="size-4" /> CSV
        </button>
      </PeriodPicker>
      {error ? (
        <ErrorBox message={error} onRetry={load} />
      ) : !data ? (
        <PageLoader />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Total sales" value={money(data.totals.total)} hint={`${data.totals.orders} orders served`} />
            <StatTile label="Received" value={money(data.payments.collected)} hint="money taken in this period" />
            <StatTile label="Tax" value={money(data.totals.taxIncluded + data.totals.taxAdded)} hint={`sales without tax ${money(data.totals.valueExclTax)}`} />
            <StatTile label="Not yet paid" value={money(data.totals.unpaid)} hint={`${data.totals.unpaidOrders} served orders`} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="How the total is made up">
              <ReportTable
                head={['', 'Amount']}
                rows={[
                  ['Menu value of items sold', money(data.totals.gross)],
                  ...(data.totals.discount ? [['Discount', `− ${money(data.totals.discount)}`]] : []),
                  ...(data.totals.taxAdded ? [['Tax added on top', money(data.totals.taxAdded)]] : []),
                  ...(data.totals.roundOff ? [['Round off', money(data.totals.roundOff)]] : []),
                ]}
                foot={['Total sales', money(data.totals.total)]}
              />
              {data.totals.taxIncluded > 0 && <p className="mt-2 text-xs text-stone-500">Includes {money(data.totals.taxIncluded)} tax already inside menu prices / MRP.</p>}
            </Section>
            <Section title="Payments received" hint="By the date the money was taken.">
              <ReportTable
                head={['Mode', 'Payments', 'Amount']}
                rows={Object.entries(data.payments.modes).map(([k, v]) => [MODE_LABEL[k] || k, v.count, money(v.amount)])}
                foot={['Total', Object.values(data.payments.modes).reduce((s, v) => s + v.count, 0), money(data.payments.collected)]}
                empty="No payments in this period"
              />
            </Section>
          </div>

          <Section title="Day-wise sales">
            <ReportTable
              head={['Date', 'Orders', 'Menu value', 'Discount', 'Tax', 'Round off', 'Total']}
              rows={data.days.map((d) => [formatDate(d.day), d.orders, fixed(d.gross), fixed(d.discount), fixed(d.tax), fixed(d.roundOff), money(d.total)])}
              foot={['Total', data.totals.orders, fixed(data.totals.gross), fixed(data.totals.discount), fixed(data.totals.taxIncluded + data.totals.taxAdded), fixed(data.totals.roundOff), money(data.totals.total)]}
            />
          </Section>

          <Section
            title="Cash"
            hint="Count the drawer against this. Received / change show when staff used the cash helper."
            action={
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                <Banknote className="size-4 text-emerald-600" /> {money(data.payments.cash.total)}
              </span>
            }
          >
            {data.payments.cash.byStaff.length > 1 && (
              <div className="mb-3 flex flex-wrap gap-2">
                {data.payments.cash.byStaff.map((s) => (
                  <span key={s.staff} className="chip bg-stone-100 px-2.5 py-1 text-xs">
                    {s.staff}: <strong className="ml-1">{money(s.amount)}</strong> ({s.count})
                  </span>
                ))}
              </div>
            )}
            <ReportTable
              head={['Time', 'Bill', 'Amount', 'Received', 'Change', 'Staff']}
              rows={data.payments.cash.list.map((c) => [
                `${formatDate(c.paidAt)} ${formatTime(c.paidAt)}`,
                c.billNumber,
                money(c.amount),
                c.cashReceived == null ? '—' : money(c.cashReceived),
                c.changeGiven == null ? '—' : money(c.changeGiven),
                c.staff || '—',
              ])}
              empty="No cash payments in this period"
            />
          </Section>

          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Item-wise sales">
              <ReportTable
                head={['Item', 'Qty', 'Amount']}
                rows={data.items.map((i) => [i.name, i.amountSold ? formatWeight(i.amountSold, i.measure || 'G') : i.quantity, money(i.amount)])}
              />
            </Section>
            <div className="space-y-4">
              <Section title="Category-wise sales">
                <ReportTable head={['Category', 'Qty', 'Amount']} rows={data.categories.map((c) => [c.category, c.quantity, money(c.amount)])} />
              </Section>
              <Section title="Dine-in vs parcel">
                <ReportTable
                  head={['Type', 'Orders', 'Amount']}
                  rows={Object.entries(data.orderTypes).map(([k, v]) => [k === 'PARCEL' ? 'Parcel' : 'Dine-in', v.orders, money(v.total)])}
                />
              </Section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
