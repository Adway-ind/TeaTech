import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  CalendarHeart,
  BarChart3,
  ClipboardList,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  MonitorSmartphone,
  PlusCircle,
  QrCode,
  ReceiptText,
  Settings,
  ShoppingBasket,
  Truck,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { api } from '../../services/api.js';
import { useSocketEvent } from '../../services/socket.js';
import { assetUrl } from '../../services/config.js';

// [path, label, icon, exact match, badge key, badge tooltip]
const LINKS = [
  ['/admin', 'Dashboard', LayoutDashboard, true],
  ['/admin/new-order', 'New order', PlusCircle],
  ['/admin/orders', 'Orders', ClipboardList, false, 'activeOrders', 'orders in progress'],
  ['/admin/products', 'Products', ShoppingBasket, false, 'lowStock', 'items low on stock'],
  ['/admin/categories', 'Categories', LayoutGrid],
  ['/admin/seasons', 'Seasons', CalendarHeart],
  ['/admin/tables', 'Tables & QR', QrCode],
  ['/admin/staff', 'Staff', Users],
  ['/admin/bills', 'Bills', ReceiptText, false, 'upiToConfirm', 'UPI payments to confirm'],
  ['/admin/purchases', 'Purchases', Truck],
  ['/admin/reports', 'Reports', BarChart3],
  ['/admin/settings', 'Settings', Settings],
];

/** Live counts for sidebar badges (refreshed on every order / bill event). */
function useBadges() {
  const [badges, setBadges] = useState({});
  const timer = useRef(null);
  const load = useCallback(() => {
    api
      .get('/reports/badges')
      .then(({ data }) => setBadges(data))
      .catch(() => {});
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const soon = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(load, 500);
  };
  useSocketEvent('order:new', soon);
  useSocketEvent('order:updated', soon);
  useSocketEvent('bill:updated', soon);
  useSocketEvent('connect', load);
  return badges;
}

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const { settings } = useSettings();
  const [open, setOpen] = useState(false);
  const badges = useBadges();

  const nav = (
    <nav className="flex flex-1 flex-col gap-1 p-3">
      {LINKS.map(([to, label, Icon, end, badgeKey, badgeTip]) => {
        const count = badgeKey ? badges[badgeKey] : 0;
        const urgent = badgeKey === 'activeOrders' ? badges.newOrders > 0 : count > 0;
        return (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={() => setOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition ${
                isActive ? 'bg-brand text-brand-ink shadow-sm' : 'text-stone-600 hover:bg-stone-100'
              }`
            }
          >
            <Icon className="size-4.5" />
            <span className="flex-1">{label}</span>
            {count > 0 && (
              <span
                title={`${count} ${badgeTip}`}
                className={`min-w-5 rounded-full px-1.5 text-center text-[11px] leading-5 font-bold ${urgent ? 'bg-red-500 text-white' : 'bg-stone-200 text-stone-700'}`}
              >
                {count}
              </span>
            )}
          </NavLink>
        );
      })}
      <div className="my-2 border-t border-stone-200" />
      <a
        href="/display"
        target="_blank"
        rel="noreferrer"
        className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-100"
      >
        <MonitorSmartphone className="size-4.5" /> Customer display ↗
      </a>
      <NavLink to="/waiter" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold text-stone-600 hover:bg-stone-100">
        <UtensilsCrossed className="size-4.5" /> Waiter board
        {badges.newOrders > 0 && (
          <span className="ml-auto flex items-center gap-1 rounded-full bg-amber-100 px-2 text-[11px] leading-5 font-bold text-amber-800">
            <span className="size-1.5 animate-pulse rounded-full bg-amber-500" />
            {badges.newOrders} new
          </span>
        )}
      </NavLink>
      <div className="mt-auto rounded-xl bg-stone-50 p-3 text-sm">
        <p className="font-semibold">{user.name}</p>
        <p className="text-xs text-stone-500">Admin · @{user.username}</p>
        <button onClick={logout} className="btn btn-secondary btn-sm mt-2 w-full">
          <LogOut className="size-3.5" /> Log out
        </button>
      </div>
    </nav>
  );

  const brand = (
    <div className="flex items-center gap-2.5 px-5 py-4">
      {settings.logo ? (
        <img src={assetUrl(settings.logo)} alt="" className="size-9 rounded-xl object-cover" />
      ) : (
        <span className="flex size-9 items-center justify-center rounded-xl bg-brand text-brand-ink">☕</span>
      )}
      <div className="min-w-0">
        <p className="truncate font-display font-bold">{settings.cafeName}</p>
        <p className="text-xs text-stone-500">Admin panel</p>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-stone-50 lg:flex">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-stone-200 bg-white lg:flex">
        {brand}
        {nav}
      </aside>

      <header className="sticky top-0 z-30 flex items-center border-b border-stone-200 bg-white lg:hidden">
        <div className="flex-1">{brand}</div>
        <button onClick={() => setOpen(true)} className="mr-3 rounded-xl p-2 hover:bg-stone-100" aria-label="Open menu">
          <Menu className="size-6" />
        </button>
      </header>
      {open && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 lg:hidden" onClick={() => setOpen(false)}>
          <aside className="flex h-full w-72 flex-col bg-white" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pr-3">
              {brand}
              <button onClick={() => setOpen(false)} className="rounded-xl p-2 hover:bg-stone-100" aria-label="Close menu">
                <X className="size-5" />
              </button>
            </div>
            {nav}
          </aside>
        </div>
      )}

      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
        <Outlet />
      </main>
    </div>
  );
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-display text-2xl font-bold sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-stone-500">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function StatTile({ label, value, hint, icon: Icon }) {
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-stone-500">{label}</p>
        {Icon && <Icon className="size-5 text-brand-strong/70" />}
      </div>
      <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-stone-500">{hint}</p>}
    </div>
  );
}

/** Minimal single-series bar chart (no chart library needed). */
export function BarChart({ data, format = (v) => v, height = 160 }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.length) return <p className="py-10 text-center text-sm text-stone-400">No data for this period</p>;
  return (
    <div className="flex items-end gap-1.5 overflow-x-auto pt-6" style={{ height: height + 40 }}>
      {data.map((d) => (
        <div key={d.label} className="group flex min-w-6 flex-1 flex-col items-center justify-end gap-1">
          <span className="text-[10px] font-semibold text-stone-500 opacity-0 transition group-hover:opacity-100">{format(d.value)}</span>
          <div
            className="w-full max-w-10 rounded-t-md bg-brand/80 transition group-hover:bg-brand"
            style={{ height: Math.max(2, (d.value / max) * height) }}
            title={`${d.label}: ${format(d.value)}`}
          />
          <span className="max-w-full truncate text-[10px] text-stone-500">{d.label}</span>
        </div>
      ))}
    </div>
  );
}
