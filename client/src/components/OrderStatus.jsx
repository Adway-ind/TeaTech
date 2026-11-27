import { Check, ChefHat, CircleCheckBig, ClipboardCheck, ReceiptText, XCircle } from 'lucide-react';
import { formatTime } from '../utils/format.js';

const BASE_STEPS = [
  { status: 'PLACED', label: 'Order placed', icon: ReceiptText },
  { status: 'ACCEPTED', label: 'Order accepted', icon: ClipboardCheck },
  { status: 'PREPARING', label: 'Preparing', icon: ChefHat },
  { status: 'READY', label: 'Ready', icon: CircleCheckBig },
  { status: 'DELIVERED', label: 'Delivered', icon: Check },
];

/** Vertical live tracker: done ✓, current ●, upcoming ○. */
export default function OrderStatus({ order }) {
  if (order.status === 'CANCELLED') {
    return (
      <div className="flex items-start gap-3 rounded-2xl bg-red-50 p-4 text-red-700">
        <XCircle className="mt-0.5 size-5 shrink-0" />
        <div>
          <p className="font-semibold">This order was cancelled</p>
          <p className="text-sm">{order.cancelReason || 'Please ask a staff member if you have any questions.'}</p>
          <p className="mt-1 text-xs text-red-600/80">You will not be charged for a cancelled order.</p>
        </div>
      </div>
    );
  }

  const parcel = order.orderType === 'PARCEL';
  const STEPS = BASE_STEPS.map((s) =>
    parcel && s.status === 'READY' ? { ...s, label: 'Packed - ready to collect' } : parcel && s.status === 'DELIVERED' ? { ...s, label: 'Handed over' } : s,
  );
  const currentIndex = STEPS.findIndex((s) => s.status === order.status);
  const timeOf = (status) => order.history?.find((h) => h.status === status)?.createdAt;

  return (
    <ol className="relative">
      {STEPS.map((step, i) => {
        const done = i < currentIndex || (i === currentIndex && step.status === 'DELIVERED');
        const current = i === currentIndex && !done;
        const Icon = step.icon;
        const at = timeOf(step.status);
        return (
          <li key={step.status} className="relative flex gap-4 pb-6 last:pb-0">
            {i < STEPS.length - 1 && (
              <span className={`absolute top-10 left-5 h-[calc(100%-2.5rem)] w-0.5 -translate-x-1/2 ${i < currentIndex ? 'bg-brand' : 'bg-stone-200'}`} />
            )}
            <span
              className={`relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full border-2 transition ${
                done ? 'border-brand bg-brand text-brand-ink' : current ? 'border-brand bg-white text-brand-strong' : 'border-stone-200 bg-white text-stone-300'
              }`}
            >
              {done ? <Check className="size-5" /> : <Icon className="size-5" />}
              {current && <span className="absolute inset-0 animate-ping rounded-full border-2 border-brand/40" />}
            </span>
            <div className="pt-2">
              <p className={`font-semibold ${done || current ? 'text-stone-900' : 'text-stone-400'}`}>{step.label}</p>
              {at && <p className="text-xs text-stone-500">{formatTime(at)}</p>}
              {current && <p className="text-xs font-medium text-brand-strong">In progress…</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
