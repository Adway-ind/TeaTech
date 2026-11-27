import { isoDate } from '../../../utils/format.js';

const day = 864e5;
const now = () => new Date();
/** Indian financial year start (1 April) for a date. */
const fyStart = (d = now()) => new Date(d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1, 3, 1);

export const PERIODS = [
  ['Today', () => [isoDate(), isoDate()]],
  ['Last 7 days', () => [isoDate(Date.now() - 6 * day), isoDate()]],
  ['This month', () => [isoDate(new Date(now().getFullYear(), now().getMonth(), 1)), isoDate()]],
  ['Last month', () => [isoDate(new Date(now().getFullYear(), now().getMonth() - 1, 1)), isoDate(new Date(now().getFullYear(), now().getMonth(), 0))]],
  ['This financial year', () => [isoDate(fyStart()), isoDate()]],
];

/** Preset buttons + from / to dates. */
export function PeriodPicker({ value, onChange, presets = PERIODS, children }) {
  return (
    <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
      <div className="flex flex-wrap gap-1.5">
        {presets.map(([label, fn]) => (
          <button
            key={label}
            onClick={() => {
              const [from, to] = fn();
              onChange({ from, to, preset: label });
            }}
            className={`btn btn-sm ${value.preset === label ? 'btn-primary' : 'btn-secondary'}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="ml-auto flex flex-wrap items-end gap-2">
        <label>
          <span className="label">From</span>
          <input type="date" className="input" value={value.from} max={value.to} onChange={(e) => onChange({ ...value, from: e.target.value, preset: null })} />
        </label>
        <label>
          <span className="label">To</span>
          <input type="date" className="input" value={value.to} min={value.from} onChange={(e) => onChange({ ...value, to: e.target.value, preset: null })} />
        </label>
        {children}
      </div>
    </div>
  );
}

/** Simple report table: first column left, the rest right-aligned numbers. `foot` = a bold total row. */
export function ReportTable({ head, rows, foot, empty = 'Nothing in this period' }) {
  if (!rows.length) return <p className="py-6 text-center text-sm text-stone-400">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs tracking-wide text-stone-500 uppercase">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`pb-2 whitespace-nowrap ${i ? 'pl-3 text-right' : ''}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-stone-100">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={`py-2 ${j ? 'pl-3 text-right whitespace-nowrap tabular-nums' : 'font-medium'}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {foot && (
          <tfoot className="border-t-2 border-stone-200 font-bold">
            <tr>
              {foot.map((c, j) => (
                <td key={j} className={`pt-2 ${j ? 'pl-3 text-right whitespace-nowrap tabular-nums' : ''}`}>
                  {c}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

export function Section({ title, hint, children, action }) {
  return (
    <section className="card p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-semibold">{title}</h2>
          {hint && <p className="text-xs text-stone-500">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export const r2 = (v) => Math.round(Number(v || 0) * 100) / 100;
export const fixed = (v) => r2(v).toFixed(2);
