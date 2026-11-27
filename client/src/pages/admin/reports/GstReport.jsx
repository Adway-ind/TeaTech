import { useCallback, useEffect, useState } from 'react';
import { Download, Info } from 'lucide-react';
import { ErrorBox, PageLoader } from '../../../components/ui.jsx';
import { useSettings } from '../../../context/SettingsContext.jsx';
import { api, errorMessage } from '../../../services/api.js';
import { downloadCsvSections } from '../../../utils/csv.js';
import { isoDate } from '../../../utils/format.js';
import { StatTile } from '../AdminLayout.jsx';
import { fixed, PERIODS, PeriodPicker, r2, ReportTable, Section } from './shared.jsx';

// GST returns are monthly: offer the last few months first
const monthPreset = (offset) => {
  const d = new Date();
  const start = new Date(d.getFullYear(), d.getMonth() - offset, 1);
  const end = offset === 0 ? new Date() : new Date(d.getFullYear(), d.getMonth() - offset + 1, 0);
  return [start.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }), () => [isoDate(start), isoDate(end)]];
};
const GST_PERIODS = [monthPreset(0), monthPreset(1), monthPreset(2), PERIODS[4]];
const KIND = { STOCK: 'Stock for resale', RAW: 'Ingredients & supplies', EXPENSE: 'Expenses' };

export default function GstReport() {
  const { money } = useSettings();
  const [period, setPeriod] = useState(() => {
    const [label, fn] = GST_PERIODS[0]; // this month (last month is one tap away for filing)
    const [from, to] = fn();
    return { from, to, preset: label };
  });
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(null);
      const { data: d } = await api.get('/reports/gst', { params: { from: period.from, to: period.to } });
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
    const o = data.outward;
    const i = data.inward;
    downloadCsvSections(`gst-${period.from}-to-${period.to}.csv`, [
      ['GST report', ['Field', 'Value'], [['Business', data.settings.cafeName], ['GSTIN', data.settings.gstin || ''], ['Period', `${period.from} to ${period.to}`], ['Registration', data.settings.gstMode]]],
      ['Outward supplies (sales) - rate-wise', ['GST %', 'Taxable value', 'CGST', 'SGST', 'Total tax', 'Orders'], [
        ...o.rows.map((r) => [r.rate, r.taxable, r.cgst, r.sgst, r.tax, r.orders]),
        ['Total', o.taxable, o.cgst, o.sgst, r2(o.cgst + o.sgst), o.orders],
        ['Untaxed / nil sales', o.untaxed, '', '', '', ''],
      ]],
      ['HSN / SAC summary', ['HSN/SAC', 'Description', 'GST %', 'Quantity', 'Taxable value', 'CGST', 'SGST'], data.hsn.map((h) => [h.code, h.description, h.rate, h.quantity, h.taxable, h.cgst, h.sgst])],
      ['Documents issued', ['From', 'To', 'Total', 'Cancelled'], [[data.documents.first || '', data.documents.last || '', data.documents.count, 0]]],
      ['Inward supplies (purchases) - rate-wise', ['GST %', 'Taxable value', 'CGST', 'SGST', 'IGST'], i.rows.map((r) => [r.rate, r.taxable, r.cgst, r.sgst, r.igst])],
      ['Input tax credit', ['Type', 'CGST', 'SGST', 'IGST'], [
        ['Claimable (goods bought for resale)', i.itc.eligible.cgst, i.itc.eligible.sgst, i.itc.eligible.igst],
        ['Not claimable (ingredients, supplies, expenses)', i.itc.blocked.cgst, i.itc.blocked.sgst, i.itc.blocked.igst],
      ]],
      ['Tax payable (estimate)', ['CGST', 'SGST', 'Total', 'Credit carried forward'], [[data.payable.cgst, data.payable.sgst, data.payable.total, data.payable.carryForward]]],
      ...(data.composition ? [['Composition scheme', ['Turnover', 'Rate %', 'CGST', 'SGST', 'Tax payable'], [[data.composition.turnover, data.composition.rate, data.composition.cgst, data.composition.sgst, data.composition.tax]]]] : []),
    ]);
  };

  return (
    <div>
      <PeriodPicker value={period} onChange={setPeriod} presets={GST_PERIODS}>
        <button className="btn btn-secondary" onClick={exportCsv} disabled={!data}>
          <Download className="size-4" /> CSV for accountant
        </button>
      </PeriodPicker>
      {error ? (
        <ErrorBox message={error} onRetry={load} />
      ) : !data ? (
        <PageLoader />
      ) : (
        <div className="space-y-4">
          {data.settings.gstMode === 'NONE' && (
            <p className="flex items-start gap-2 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
              <Info className="mt-0.5 size-4 shrink-0" /> GST registration is set to “Not registered” in Settings. The figures below are for reference only.
            </p>
          )}

          {data.composition ? (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatTile label="Turnover" value={money(data.composition.turnover)} hint="sales in the period" />
              <StatTile label={`Tax @ ${data.composition.rate}%`} value={money(data.composition.tax)} hint="composition scheme (CMP-08)" />
              <StatTile label="CGST" value={money(data.composition.cgst)} />
              <StatTile label="SGST" value={money(data.composition.sgst)} />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatTile label="GST on sales" value={money(r2(data.outward.cgst + data.outward.sgst))} hint={`on ${money(data.outward.taxable)} taxable`} />
              <StatTile label="GST on purchases" value={money(r2(data.inward.rows.reduce((s, x) => s + x.cgst + x.sgst + x.igst, 0)))} hint={`${data.inward.purchases} purchase bills`} />
              <StatTile
                label="Claimable credit"
                value={money(r2(data.inward.itc.eligible.cgst + data.inward.itc.eligible.sgst + data.inward.itc.eligible.igst))}
                hint="goods bought for resale"
              />
              <StatTile label="GST to pay (estimate)" value={money(data.payable.total)} hint={data.payable.carryForward ? `${money(data.payable.carryForward)} credit carried forward` : 'after credit'} />
            </div>
          )}

          <Section title="Sales (outward supplies)" hint="GSTR-1 / 3B: B2C sales, rate-wise. Each served order counted once.">
            <ReportTable
              head={['GST %', 'Taxable value', 'CGST', 'SGST', 'Total tax', 'Orders']}
              rows={data.outward.rows.map((r) => [`${r.rate}%${r.estimatedOrders ? ' *' : ''}`, fixed(r.taxable), fixed(r.cgst), fixed(r.sgst), fixed(r.tax), r.orders])}
              foot={['Total', fixed(data.outward.taxable), fixed(data.outward.cgst), fixed(data.outward.sgst), fixed(data.outward.cgst + data.outward.sgst), data.outward.orders]}
              empty="No taxed sales in this period"
            />
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-xs text-stone-500">
              <span>
                Untaxed / nil sales (e.g. counter items without GST): <strong>{money(data.outward.untaxed)}</strong>
              </span>
              {data.outward.rows.some((r) => r.estimatedOrders) && <span>* includes older orders whose rate was worked out from the order (saved before rates were stored).</span>}
            </div>
          </Section>

          <Section title="HSN / SAC summary" hint={`Café food and drinks are reported under SAC ${data.settings.sacCode} (restaurant service). Set HSN codes on packaged products.`}>
            <ReportTable
              head={['HSN / SAC', 'Description', 'GST %', 'Qty', 'Taxable', 'CGST', 'SGST']}
              rows={data.hsn.map((h) => [h.code, h.description, `${h.rate}%`, h.quantity, fixed(h.taxable), fixed(h.cgst), fixed(h.sgst)])}
              empty="No taxed items in this period"
            />
            {data.hsn.some((h) => h.code === 'Not set') && <p className="mt-2 text-xs text-amber-700">Some packaged products have no HSN code - add it under Products.</p>}
          </Section>

          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Invoices issued" hint="Documents issued (GSTR-1 Table 13).">
              <ReportTable head={['From', 'To', 'Total']} rows={data.documents.count ? [[data.documents.first, data.documents.last, data.documents.count]] : []} empty="No bills in this period" />
            </Section>
            <Section title="Tax payable (estimate)" hint="GST on sales minus claimable credit. Confirm with your accountant before filing.">
              <ReportTable
                head={['', 'CGST', 'SGST']}
                rows={[
                  ['On sales', fixed(data.outward.cgst), fixed(data.outward.sgst)],
                  ['Less: claimable credit (incl. IGST)', fixed(data.outward.cgst - data.payable.cgst), fixed(data.outward.sgst - data.payable.sgst)],
                ]}
                foot={['To pay', fixed(data.payable.cgst), fixed(data.payable.sgst)]}
              />
            </Section>
          </div>

          <Section title="Purchases (inward supplies)" hint="By the supplier’s invoice date, from Purchases.">
            <ReportTable
              head={['GST %', 'Taxable value', 'CGST', 'SGST', 'IGST']}
              rows={data.inward.rows.map((r) => [`${r.rate}%`, fixed(r.taxable), fixed(r.cgst), fixed(r.sgst), fixed(r.igst)])}
              empty="No purchases entered for this period"
            />
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <ReportTable
                head={['Bought as', 'Taxable', 'GST']}
                rows={Object.entries(data.inward.byKind)
                  .filter(([, v]) => v.taxable)
                  .map(([k, v]) => [KIND[k], fixed(v.taxable), fixed(v.tax)])}
                empty="—"
              />
              <ReportTable
                head={['Input tax credit', 'CGST', 'SGST', 'IGST']}
                rows={[
                  ['Claimable - goods for resale', fixed(data.inward.itc.eligible.cgst), fixed(data.inward.itc.eligible.sgst), fixed(data.inward.itc.eligible.igst)],
                  ['Not claimable - café use', fixed(data.inward.itc.blocked.cgst), fixed(data.inward.itc.blocked.sgst), fixed(data.inward.itc.blocked.igst)],
                ]}
              />
            </div>
            <p className="mt-3 flex items-start gap-1.5 text-xs text-stone-500">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              Restaurant service at 5% gets no input tax credit, so GST on ingredients, supplies and expenses is not claimable. GST on packaged goods bought
              to resell at their own rate usually is.
              {data.inward.unregistered > 0 && ` Purchases from unregistered suppliers: ${money(data.inward.unregistered)}.`}
            </p>
          </Section>
        </div>
      )}
    </div>
  );
}
