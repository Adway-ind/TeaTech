import { useEffect } from 'react';
import { Coffee, Loader2, Minus, Package, Plus, Utensils, X } from 'lucide-react';
import { STATUS_LABEL } from '../utils/format.js';
import { assetUrl } from '../services/config.js';

export function Spinner({ className = 'size-5' }) {
  return <Loader2 className={`animate-spin text-stone-400 ${className}`} />;
}

export function PageLoader({ label = 'Loading…' }) {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-sm text-stone-500">
      <Spinner className="size-7" />
      {label}
    </div>
  );
}

export function EmptyState({ icon: Icon = Coffee, title, children, action }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-brand/10 text-brand-strong">
        <Icon className="size-7" />
      </div>
      <h3 className="font-display text-lg font-semibold text-stone-900">{title}</h3>
      {children && <p className="mt-1 max-w-sm text-sm text-stone-500">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorBox({ message, onRetry }) {
  return (
    <div className="mx-auto my-10 max-w-md rounded-2xl border border-red-200 bg-red-50 p-5 text-center text-sm text-red-700">
      <p>{message}</p>
      {onRetry && (
        <button onClick={onRetry} className="btn btn-secondary btn-sm mt-3">
          Try again
        </button>
      )}
    </div>
  );
}

const STATUS_STYLE = {
  PLACED: 'bg-amber-100 text-amber-800',
  ACCEPTED: 'bg-sky-100 text-sky-800',
  PREPARING: 'bg-violet-100 text-violet-800',
  READY: 'bg-emerald-100 text-emerald-800',
  DELIVERED: 'bg-stone-200 text-stone-700',
  CANCELLED: 'bg-red-100 text-red-700',
  PENDING: 'bg-amber-100 text-amber-800',
  PAID: 'bg-emerald-100 text-emerald-800',
  FAILED: 'bg-red-100 text-red-700',
  REFUNDED: 'bg-stone-200 text-stone-700',
  ACTIVE: 'bg-emerald-100 text-emerald-800',
  INACTIVE: 'bg-stone-200 text-stone-600',
  CLEANING: 'bg-sky-100 text-sky-800',
};

export function StatusBadge({ status, label }) {
  return (
    <span className={`chip ${STATUS_STYLE[status] || 'bg-stone-100 text-stone-700'}`}>
      {label || STATUS_LABEL[status] || status.charAt(0) + status.slice(1).toLowerCase()}
    </span>
  );
}

/** Indian menu food mark: green dot = veg, red triangle = non-veg, amber = egg. */
export function FoodMark({ type, size = 'size-4' }) {
  if (!type) return null;
  const color = type === 'VEG' ? 'border-veg text-veg' : type === 'EGG' ? 'border-egg text-egg' : 'border-nonveg text-nonveg';
  const label = type === 'VEG' ? 'Vegetarian' : type === 'EGG' ? 'Contains egg' : 'Non-vegetarian';
  return (
    <span role="img" aria-label={label} title={label} className={`inline-flex ${size} shrink-0 items-center justify-center rounded-[3px] border-[1.5px] bg-white ${color}`}>
      {type === 'NON_VEG' ? (
        <svg viewBox="0 0 10 10" className="size-[55%]" aria-hidden>
          <path d="M5 1 9.5 9h-9z" fill="currentColor" />
        </svg>
      ) : (
        <span className="size-[50%] rounded-full bg-current" />
      )}
    </span>
  );
}

/** Food icon for a category, used when an item has no photo. */
const CATEGORY_EMOJI = [
  [/tea|chai/i, '🍵'],
  [/coffee|espresso|latte/i, '☕'],
  [/juice|shake|smoothie/i, '🧃'],
  [/cold|drink|soda|beverage|mojito/i, '🥤'],
  [/sandwich|wrap|roll/i, '🥪'],
  [/burger/i, '🍔'],
  [/pizza/i, '🍕'],
  [/dessert|cake|sweet|brownie|ice/i, '🍰'],
  [/snack|fries|starter/i, '🍟'],
  [/meal|rice|biryani|thali/i, '🍛'],
  [/noodle|pasta/i, '🍝'],
  [/breakfast|egg/i, '🍳'],
];
export const emojiFor = (...names) => {
  for (const n of names) for (const [re, e] of CATEGORY_EMOJI) if (n && re.test(n)) return e;
  return '🍽️';
};

/** Dine-in vs parcel. `strong` makes parcel stand out on the waiter board. */
export function OrderTypeBadge({ type, strong = false }) {
  if (type === 'PARCEL') {
    return (
      <span className={`chip ${strong ? 'bg-orange-500 text-white' : 'bg-orange-100 text-orange-800'}`}>
        <Package className="size-3" /> Parcel
      </span>
    );
  }
  return (
    <span className="chip bg-teal-50 text-teal-800">
      <Utensils className="size-3" /> Dine-in
    </span>
  );
}

export function QuantityStepper({ value, onChange, min = 0, max = 50, size = 'md' }) {
  const s = size === 'sm' ? 'size-7' : 'size-10';
  return (
    <div className="inline-flex items-center rounded-full border border-stone-200 bg-white">
      <button
        type="button"
        aria-label="Decrease"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        className={`${s} flex items-center justify-center rounded-full text-stone-700 hover:bg-stone-100 disabled:opacity-30`}
      >
        <Minus className="size-4" />
      </button>
      <span className={`min-w-7 text-center font-semibold tabular-nums ${size === 'sm' ? 'text-sm' : 'text-base'}`}>{value}</span>
      <button
        type="button"
        aria-label="Increase"
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        className={`${s} flex items-center justify-center rounded-full text-brand-strong hover:bg-brand/10 disabled:opacity-30`}
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}

/** Product photo, or a warm placeholder with the first letter. */
/** Product photo, or a warm placeholder with a food icon for its category. */
export function ProductImage({ src, name, category, className = '' }) {
  if (src) return <img src={assetUrl(src)} alt={name} loading="lazy" className={`object-cover ${className}`} />;
  return (
    <div className={`flex items-center justify-center bg-gradient-to-br from-amber-50 via-orange-50 to-stone-100 ${className}`} aria-hidden>
      <span className="drop-shadow-sm">{emojiFor(name, category)}</span>
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, wide = false }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-stone-900/50 sm:items-center sm:p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        onMouseDown={(e) => e.stopPropagation()}
        className={`animate-pop-in flex max-h-[92vh] w-full flex-col rounded-t-3xl bg-white shadow-xl sm:rounded-3xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}
      >
        <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4">
          <h2 className="font-display text-lg font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded-full p-1.5 text-stone-500 hover:bg-stone-100" aria-label="Close">
            <X className="size-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-stone-100 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  );
}

export function Toggle({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition disabled:opacity-50 ${checked ? 'bg-emerald-500' : 'bg-stone-300'}`}
    >
      <span className={`inline-block size-5 rounded-full bg-white shadow transition ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
    </button>
  );
}
