import { useEffect, useState } from 'react';
import { Droplet, Scale } from 'lucide-react';
import { useSettings } from '../context/SettingsContext.jsx';
import { formatWeight, minAmount, PRICE_UNITS, weightPrice } from '../utils/format.js';

/**
 * Choose an amount for an item sold by weight (g / kg) or volume (ml / L):
 * quick buttons, or type any amount in the small or big unit.
 * `amount` / onChange(amount) are in grams or ml (0 while the typed value is invalid).
 * `priceUnit` = what the price is per: KG, G, L or ML.
 */
export default function WeightPicker({ price, pricePerKg, priceUnit = 'KG', grams, amount: amountProp, onChange, maxGrams, maxAmount: maxProp }) {
  const { money } = useSettings();
  const p = price ?? pricePerKg; // older callers pass pricePerKg
  // No rate (e.g. staff type the final price themselves): just pick the amount.
  const showPrice = Number(p) > 0;
  const amount = amountProp ?? grams ?? 0;
  const max = maxProp ?? maxGrams;
  const { measure, label: per } = PRICE_UNITS[priceUnit];
  const [small, big] = measure === 'ML' ? ['ml', 'L'] : ['g', 'kg'];
  const presets = PRICE_UNITS[priceUnit].base === 1 ? [50, 100, 250, 500] : [100, 250, 500, 1000];
  const min = minAmount(priceUnit);
  const Icon = measure === 'ML' ? Droplet : Scale;

  const [unit, setUnit] = useState(amount >= 1000 ? big : small);
  const [text, setText] = useState(amount ? String(unit === big ? amount / 1000 : amount) : '');

  // keep the box in step when a preset is tapped
  useEffect(() => {
    if (!amount) return;
    const shown = unit === big ? amount / 1000 : amount;
    if (Number(text) !== shown) setText(String(shown));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount]);

  const fromText = (t, u) => {
    const n = Number(t);
    if (!(n > 0)) return 0;
    return Math.round(u === big ? n * 1000 : n);
  };
  const typed = (t) => {
    setText(t);
    onChange(fromText(t, unit));
  };
  const switchUnit = (u) => {
    if (u === unit) return;
    const a = fromText(text, unit);
    setUnit(u);
    setText(a ? String(u === big ? a / 1000 : a) : '');
    onChange(a);
  };

  const tooMuch = max !== undefined && amount > max;
  const tooLittle = amount > 0 && amount < min;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-4 gap-2">
        {presets.map((a) => (
          <button
            key={a}
            type="button"
            disabled={max !== undefined && a > max}
            onClick={() => {
              setUnit(a >= 1000 ? big : small);
              setText(String(a >= 1000 ? a / 1000 : a));
              onChange(a);
            }}
            className={`rounded-xl border-2 py-2 text-sm font-semibold transition disabled:opacity-30 ${
              amount === a ? 'border-brand bg-brand/10 text-brand-strong' : 'border-stone-200 bg-white text-stone-700'
            }`}
          >
            {formatWeight(a, measure)}
            {showPrice && <span className="block text-[10px] font-normal text-stone-500">{money(weightPrice(p, a, priceUnit))}</span>}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <Icon className="size-4 shrink-0 text-stone-400" />
        <input
          className="input"
          type="number"
          inputMode="decimal"
          min="0"
          step={unit === big ? '0.001' : '1'}
          placeholder={unit === big ? 'e.g. 0.75' : 'e.g. 350'}
          value={text}
          onChange={(e) => typed(e.target.value)}
          aria-label={`Amount in ${unit}`}
        />
        <div className="inline-flex shrink-0 rounded-xl bg-stone-100 p-1">
          {[small, big].map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => switchUnit(u)}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${unit === u ? 'bg-white shadow-sm' : 'text-stone-500'}`}
            >
              {u}
            </button>
          ))}
        </div>
      </div>
      <p className={`text-sm ${tooMuch || tooLittle ? 'text-red-600' : 'text-stone-500'}`}>
        {tooLittle
          ? `Minimum ${formatWeight(min, measure)}`
          : tooMuch
            ? `Only ${formatWeight(max, measure)} left`
            : !showPrice
              ? amount
                ? formatWeight(amount, measure)
                : `Enter the ${measure === 'ML' ? 'quantity' : 'weight'}`
              : amount
                ? `${formatWeight(amount, measure)} × ${money(p)}/${per} = ${money(weightPrice(p, amount, priceUnit))}`
                : `Price ${money(p)} per ${per}`}
      </p>
    </div>
  );
}
