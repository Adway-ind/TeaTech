import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { ChevronRight, Clock, Flame, Plus, QrCode, Search, ShoppingBag, Wallet, X } from 'lucide-react';
import { emojiFor, EmptyState, ErrorBox, FoodMark, PageLoader, ProductImage, QuantityStepper, StatusBadge, Toggle } from '../../components/ui.jsx';
import { useCart } from '../../context/CartContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useMenu } from '../../hooks/useMenu.js';
import { isWeight, measureOf, priceUnitOf, unitLabel } from '../../utils/format.js';
import { FestivalBanner, SeasonIcon, seasonGradient, useFestival } from '../../components/Festival.jsx';
import { getTable, readJson, writeJson } from '../../utils/session.js';
import { assetUrl } from '../../services/config.js';

const ACTIVE = ['PLACED', 'ACCEPTED', 'PREPARING', 'READY'];
const HEADER_OFFSET = 178; // sticky café header + search + tabs

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/** Add button, or a quantity stepper once the item is in the cart. */
function AddControl({ product, size = 'sm' }) {
  const cart = useCart();
  const navigate = useNavigate();
  const key = cart.lineKey(product.id, '');
  const line = cart.items.find((i) => i.key === key);
  if (!product.isAvailable) return <span className="chip bg-stone-800 text-white">Sold out</span>;
  // Sold by weight: open the item to pick 100 g / 250 g / …
  if (isWeight(product)) {
    const n = cart.quantityOf(product.id);
    return (
      <button
        onClick={() => navigate(`/product/${product.id}`)}
        className="btn btn-sm min-w-20 rounded-full border border-brand/40 bg-white px-4 font-bold text-brand-strong shadow-md hover:bg-brand hover:text-brand-ink"
      >
        {n ? `${n} in cart` : 'ADD'}
      </button>
    );
  }
  if (line) {
    return (
      <div className="rounded-full shadow-md">
        <QuantityStepper size={size} value={line.quantity} onChange={(q) => cart.setQuantity(key, q)} />
      </div>
    );
  }
  return (
    <button
      onClick={() => cart.add(product, 1)}
      className="btn btn-sm min-w-20 rounded-full border border-brand/40 bg-white px-4 font-bold text-brand-strong shadow-md hover:bg-brand hover:text-brand-ink"
    >
      ADD
    </button>
  );
}

function PriceText({ product, className = '' }) {
  const { money } = useSettings();
  return (
    <span className={`font-bold tabular-nums ${className}`}>
      {money(product.price)}
      {isWeight(product) && <span className="text-[0.8em] font-medium opacity-70">/{unitLabel(priceUnitOf(product))}</span>}
    </span>
  );
}

/** Clean list row for the full menu. */
function ProductCard({ product, category }) {
  const cart = useCart();
  const navigate = useNavigate();
  const inCart = cart.quantityOf(product.id);
  const plainInCart = cart.items.some((i) => i.key === cart.lineKey(product.id, ''));
  const soldOut = !product.isAvailable;
  const festival = useFestival();

  return (
    <article
      className={`flex cursor-pointer gap-3.5 rounded-3xl bg-white p-3 shadow-sm ring-1 ring-stone-200/60 transition hover:shadow-md ${soldOut ? 'opacity-60' : ''}`}
      onClick={() => navigate(`/product/${product.id}`)}
    >
      <ProductImage
        src={assetUrl(product.image)}
        name={product.name}
        category={category}
        className={`size-24 shrink-0 rounded-2xl text-4xl ${soldOut ? 'grayscale' : ''}`}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start gap-1.5">
          {product.foodType && (
            <span className="mt-1">
              <FoodMark type={product.foodType} size="size-3.5" />
            </span>
          )}
          <h3 className="line-clamp-2 leading-snug font-semibold text-stone-900">{product.name}</h3>
          {product.seasonSpecial && (
            <SeasonIcon
              name={festival?.icon}
              className="mt-0.5 size-4 shrink-0"
              style={{ color: festival?.color }}
              aria-label={`${festival?.name || 'Season'} special`}
            />
          )}
          {product.isBestseller && <Flame className="mt-0.5 size-4 shrink-0 text-orange-500" aria-label="Bestseller" />}
        </div>
        {product.description && <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-stone-500">{product.description}</p>}
        {isWeight(product) && <p className="mt-0.5 text-[13px] text-stone-500">Choose {measureOf(product) === 'ML' ? 'quantity' : 'weight'}</p>}
        {inCart > 0 && !plainInCart && <p className="mt-0.5 text-xs font-medium text-brand-strong">{inCart} in cart (with notes)</p>}
        <div className="mt-auto flex items-center justify-between gap-2 pt-2">
          <PriceText product={product} className="text-stone-900" />
          <div onClick={(e) => e.stopPropagation()}>
            <AddControl product={product} />
          </div>
        </div>
      </div>
    </article>
  );
}

/** Glass pill on a photo: price on the left, round quick-add on the right. */
function GlassPrice({ product, onPhoto = true, big = false }) {
  return (
    <div
      className={`flex items-center justify-between gap-2 rounded-full p-1 pl-3.5 ring-1 backdrop-blur-xl ${
        onPhoto ? 'bg-white/20 text-white ring-white/30' : 'bg-white/80 text-stone-900 ring-stone-200'
      }`}
      onClick={(e) => e.stopPropagation()}
    >
      <PriceText product={product} className={big ? 'text-lg' : 'text-sm'} />
      {product.isAvailable ? (
        <AddMini product={product} big={big} />
      ) : (
        <span className="rounded-full bg-stone-900/70 px-2.5 py-1.5 text-[11px] font-semibold text-white">Sold out</span>
      )}
    </div>
  );
}

/** Swipeable specials: photo cards with the next one peeking in. */
function SpecialsCarousel({ products, categoryName }) {
  const navigate = useNavigate();
  const scroller = useRef(null);
  const [index, setIndex] = useState(0);
  if (!products.length) return null;

  const onScroll = () => {
    const el = scroller.current;
    if (!el?.firstElementChild) return;
    const step = el.firstElementChild.offsetWidth + 12;
    const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
    setIndex(atEnd ? products.length - 1 : Math.min(products.length - 1, Math.round(el.scrollLeft / step)));
  };
  const goTo = (i) => {
    const el = scroller.current;
    const card = el?.children[i];
    if (card)
      el.scrollTo({
        left: card.offsetLeft - el.offsetLeft - 16,
        behavior: 'smooth',
      });
  };

  return (
    <section className="pt-5">
      <div className="mb-3 flex items-end justify-between px-4">
        <h2 className="font-display text-xl font-bold">Today’s specials</h2>
        <div className="flex gap-1.5 pb-1.5">
          {products.length > 1 &&
            products.map((p, i) => (
              <button
                key={p.id}
                onClick={() => goTo(i)}
                aria-label={`Show ${p.name}`}
                className={`h-1.5 rounded-full transition-all ${i === index ? 'w-5 bg-brand' : 'w-1.5 bg-stone-300'}`}
              />
            ))}
        </div>
      </div>
      <div
        ref={scroller}
        onScroll={onScroll}
        className="no-scrollbar relative flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2"
      >
        {products.map((p) => (
          <article
            key={p.id}
            onClick={() => navigate(`/product/${p.id}`)}
            className="relative isolate flex aspect-[5/4] w-[84%] shrink-0 cursor-pointer snap-start flex-col justify-end overflow-hidden rounded-[2rem] bg-stone-900 p-4 text-white shadow-lg shadow-stone-900/15 sm:aspect-[16/10] sm:w-[78%]"
          >
            {p.image ? (
              <img src={assetUrl(p.image)} alt={p.name} loading="lazy" className="absolute inset-0 -z-10 size-full object-cover" />
            ) : (
              <div
                aria-hidden
                className="absolute inset-0 -z-10 flex items-start justify-end bg-gradient-to-br from-brand to-stone-900 p-5 text-[6rem] leading-none"
              >
                {emojiFor(p.name, categoryName(p))}
              </div>
            )}
            <div className="absolute inset-0 -z-10 bg-gradient-to-b from-black/30 via-transparent via-40% to-black/80" />
            <span className="absolute top-4 left-4 rounded-full bg-white/20 px-3 py-1 text-[11px] font-semibold tracking-widest uppercase ring-1 ring-white/30 backdrop-blur-md">
              {p.isBestseller ? 'Bestseller' : categoryName(p) || 'Special'}
            </span>
            <h3 className="font-display text-3xl leading-none font-black tracking-tight text-balance drop-shadow-md">{p.name}</h3>
            {p.description && <p className="mt-1.5 line-clamp-1 text-sm text-white/80">{p.description}</p>}
            <div className="mt-3 w-fit min-w-40">
              <GlassPrice product={p} big />
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

/** Bestsellers as big cards: name on the photo, glass price pill + quick add. */
/** Festival season specials (admin marks them 🎄 in Products) in a festive strip. */
function SeasonSpecials({ products, categoryName }) {
  const navigate = useNavigate();
  const festival = useFestival();
  if (!festival || !products.length) return null;
  return (
    <section className="mx-4 mt-4 overflow-hidden rounded-[2rem] pt-4 pb-3 text-white shadow-lg" style={seasonGradient(festival)}>
      <div className="flex items-end justify-between px-4">
        <h2 className="flex items-center gap-2 font-display text-xl font-bold">
          <SeasonIcon name={festival.icon} className="size-5" /> {festival.name} specials
        </h2>
        <span className="pb-0.5 text-xs text-white/70">This season only</span>
      </div>
      <div className="no-scrollbar mt-3 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1">
        {products.map((p) => {
          const photo = !!p.image;
          return (
            <article
              key={p.id}
              onClick={() => navigate(`/product/${p.id}`)}
              className={`relative isolate flex aspect-[3/4] w-40 shrink-0 cursor-pointer snap-start flex-col overflow-hidden rounded-[1.5rem] p-2.5 shadow-md ring-1 ring-white/25 ${
                photo ? 'bg-stone-900' : 'bg-white/10'
              } ${p.isAvailable ? '' : 'opacity-70'}`}
            >
              {photo ? (
                <>
                  <img
                    src={assetUrl(p.image)}
                    alt={p.name}
                    loading="lazy"
                    className={`absolute inset-0 -z-10 size-full object-cover ${p.isAvailable ? '' : 'grayscale'}`}
                  />
                  <div className="absolute inset-0 -z-10 bg-gradient-to-b from-transparent via-transparent via-40% to-black/80" />
                </>
              ) : (
                <span className="pointer-events-none absolute inset-x-0 top-[14%] -z-10 text-center text-6xl drop-shadow-md select-none" aria-hidden>
                  {emojiFor(p.name, categoryName(p))}
                </span>
              )}
              <h3 className="mt-auto px-1 font-display text-base leading-tight font-extrabold text-balance drop-shadow">{p.name}</h3>
              <div className="mt-2">
                <GlassPrice product={p} />
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function BestsellerGrid({ products, categoryName }) {
  const navigate = useNavigate();
  if (!products.length) return null;
  return (
    <section className="px-4 pt-5">
      <h2 className="mb-3 flex items-center gap-1.5 font-display text-xl font-bold">
        <Flame className="size-5 text-orange-500" /> Bestsellers
      </h2>
      <div className="grid grid-cols-2 gap-3">
        {products.map((p) => {
          const photo = !!p.image;
          return (
            <article
              key={p.id}
              onClick={() => navigate(`/product/${p.id}`)}
              className={`relative isolate flex aspect-[3/4] cursor-pointer flex-col overflow-hidden rounded-[1.75rem] p-2.5 shadow-md transition hover:shadow-lg ${
                photo ? 'bg-stone-900 text-white' : 'bg-gradient-to-b from-brand/20 to-white text-stone-900 ring-1 ring-stone-200/70'
              } ${p.isAvailable ? '' : 'opacity-70'}`}
            >
              {photo ? (
                <>
                  <img
                    src={assetUrl(p.image)}
                    alt={p.name}
                    loading="lazy"
                    className={`absolute inset-0 -z-10 size-full object-cover ${p.isAvailable ? '' : 'grayscale'}`}
                  />
                  <div className="absolute inset-0 -z-10 bg-gradient-to-b from-transparent via-transparent via-40% to-black/80" />
                </>
              ) : (
                <span className="pointer-events-none absolute inset-x-0 top-[16%] -z-10 text-center text-6xl drop-shadow-md select-none" aria-hidden>
                  {emojiFor(p.name, categoryName(p))}
                </span>
              )}
              {p.foodType && (
                <span className="w-fit rounded-md bg-white/90 p-1 shadow-sm">
                  <FoodMark type={p.foodType} size="size-3" />
                </span>
              )}
              <h3 className={`mt-auto px-1 font-display text-lg leading-tight font-extrabold text-balance ${photo ? 'drop-shadow' : ''}`}>
                {p.name}
              </h3>
              <div className="mt-2">
                <GlassPrice product={p} onPhoto={photo} />
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function AddMini({ product, big = false }) {
  const cart = useCart();
  const navigate = useNavigate();
  const n = isWeight(product) ? cart.quantityOf(product.id) : cart.items.find((i) => i.key === cart.lineKey(product.id, ''))?.quantity;
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        if (isWeight(product)) navigate(`/product/${product.id}`);
        else cart.add(product, 1);
      }}
      className={`flex shrink-0 items-center justify-center rounded-full bg-brand font-bold text-brand-ink shadow-md transition active:scale-90 ${
        big ? 'size-10 text-base' : 'size-8 text-sm'
      }`}
      aria-label={n ? `Add another ${product.name} (${n} in cart)` : `Add ${product.name}`}
    >
      {n ? n : <Plus className={big ? 'size-5' : 'size-4'} strokeWidth={2.75} />}
    </button>
  );
}

export default function TableMenu() {
  const table = getTable();
  const { menu, error, loading, reload } = useMenu();
  const cart = useCart();
  const { settings, money } = useSettings();
  const { orders } = useOutletContext();
  const [query, setQuery] = useState('');
  const [vegOnly, setVegOnlyState] = useState(() => readJson('teatech.vegOnly', false));
  const [active, setActive] = useState(null);
  const [bump, setBump] = useState(false);
  const sectionRefs = useRef({});
  const tabRefs = useRef({});
  const lastCount = useRef(cart.count);

  const setVegOnly = (v) => {
    setVegOnlyState(v);
    writeJson('teatech.vegOnly', v);
  };

  const { syncWithMenu } = cart;
  useEffect(() => {
    if (menu) syncWithMenu(menu.products);
  }, [menu, syncWithMenu]);

  // Little bounce on the cart bar whenever something is added.
  useEffect(() => {
    if (cart.count > lastCount.current) {
      setBump(true);
      const t = setTimeout(() => setBump(false), 350);
      lastCount.current = cart.count;
      return () => clearTimeout(t);
    }
    lastCount.current = cart.count;
  }, [cart.count]);

  const hasVegInfo = menu?.products.some((p) => p.foodType);
  const categoryById = useMemo(() => new Map((menu?.categories || []).map((c) => [c.id, c.name])), [menu]);

  const sections = useMemo(() => {
    if (!menu) return [];
    const q = query.trim().toLowerCase();
    return menu.categories
      .map((c) => ({
        ...c,
        products: menu.products.filter(
          (p) =>
            p.categoryId === c.id &&
            (!vegOnly || p.foodType === 'VEG') &&
            (!q || p.name.toLowerCase().includes(q) || p.description?.toLowerCase().includes(q)),
        ),
      }))
      .filter((c) => c.products.length);
  }, [menu, query, vegOnly]);

  // Bottom edge of the sticky search/tabs bar (measured, so it fits any phone).
  const stickyRef = useRef(null);
  // Where the bar's bottom is once stuck: its sticky top (65px café header) + its height.
  const headerBottom = () => (stickyRef.current ? 65 + stickyRef.current.offsetHeight : HEADER_OFFSET);

  // Highlight the tab of the section currently on screen.
  useEffect(() => {
    if (!sections.length) return;
    const onScroll = () => {
      let current = sections[0].id;
      const line = headerBottom() + 40;
      for (const s of sections) {
        const el = sectionRefs.current[s.id];
        if (el && el.getBoundingClientRect().top <= line) current = s.id;
      }
      setActive(current);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [sections]);

  useEffect(() => {
    tabRefs.current[active]?.scrollIntoView({
      block: 'nearest',
      inline: 'center',
      behavior: 'smooth',
    });
  }, [active]);

  const jumpTo = useCallback((id) => {
    const el = sectionRefs.current[id];
    // +12: section has top padding; land the heading just under the sticky bar
    if (el)
      window.scrollTo({
        top: el.getBoundingClientRect().top + window.scrollY - headerBottom() + 12,
        behavior: 'smooth',
      });
  }, []);

  if (!table) {
    return (
      <EmptyState icon={QrCode} title="Scan the QR code on your table">
        Each table has its own QR code. Scan it with your phone camera to open the menu for your table.
      </EmptyState>
    );
  }
  if (loading && !menu) return <PageLoader label="Loading menu…" />;
  if (error && !menu) return <ErrorBox message={error} onRetry={reload} />;

  const activeOrder = orders.find((o) => ACTIVE.includes(o.status));
  const toPay = orders.filter((o) => o.status === 'DELIVERED' && o.paymentStatus !== 'PAID');
  const toPayTotal = toPay.reduce((s, o) => s + o.total, 0);
  const browsing = !query && !vegOnly;
  const bestsellers = browsing ? menu.products.filter((p) => p.isBestseller) : [];
  // Specials carousel: items with a photo, non-bestsellers first so the two rows differ.
  const withPhoto = menu.products.filter((p) => p.image && p.isAvailable);
  // Admin picks "Today's specials" (★ in Products). None picked: fall back to photo items.
  const picked = menu.products.filter((p) => p.isSpecial && p.isAvailable);
  const specials = !browsing
    ? []
    : picked.length
      ? picked.slice(0, 8)
      : [...withPhoto.filter((p) => !p.isBestseller), ...withPhoto.filter((p) => p.isBestseller)].slice(0, 6);
  const itemTotal = menu.products.filter((p) => p.isAvailable).length;

  return (
    <div>
      {/* Greeting */}
      <section className="px-4 pt-4">
        <p className="text-sm text-stone-500">{greeting()} 👋</p>
        <h1 className="font-display text-2xl leading-tight font-bold">What would you like today?</h1>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          <span className="chip bg-white text-stone-600 ring-1 ring-stone-200">{itemTotal} items available</span>
          {settings.openingHours && (
            <span className="chip bg-white text-stone-600 ring-1 ring-stone-200">
              <Clock className="size-3" /> {settings.openingHours}
            </span>
          )}
        </div>
      </section>
      {browsing && <FestivalBanner className="mx-4 mt-4" />}
      {browsing && <SeasonSpecials products={menu.products.filter((p) => p.seasonSpecial)} categoryName={(p) => categoryById.get(p.categoryId)} />}

      {toPay.length > 0 && (
        <Link
          to={toPay.length === 1 ? `/order/${toPay[0].id}` : '/orders'}
          className="mx-4 mt-3 flex items-center gap-3 rounded-2xl bg-emerald-700 px-4 py-3 text-white shadow-md print:hidden"
        >
          <Wallet className="size-5 shrink-0" />
          <span className="flex-1 text-sm">
            <span className="font-semibold">Your bill is ready</span> - pay {money(toPayTotal)} from your phone
          </span>
          <span className="text-sm font-semibold">Pay</span>
          <ChevronRight className="size-4" />
        </Link>
      )}
      {activeOrder && (
        <Link
          to={`/order/${activeOrder.id}`}
          className="mx-4 mt-3 flex items-center gap-3 rounded-2xl bg-brand px-4 py-3 text-brand-ink shadow-md print:hidden"
        >
          <span className="relative flex size-2.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-current opacity-60" />
            <span className="relative inline-flex size-2.5 rounded-full bg-current" />
          </span>
          <span className="flex-1 text-sm">
            <span className="font-semibold">{activeOrder.orderNumber}</span> is{' '}
            {activeOrder.status === 'PLACED' ? 'waiting to be accepted' : activeOrder.status.toLowerCase()}
          </span>
          <span className="text-sm font-semibold">Track</span>
          <ChevronRight className="size-4" />
        </Link>
      )}

      <SpecialsCarousel products={specials} categoryName={(p) => categoryById.get(p.categoryId)} />

      {/* Sticky search + filters + category tabs */}
      <div
        ref={stickyRef}
        className="sticky top-[65px] z-20 mt-3 space-y-2.5 border-b border-stone-200/70 bg-cream/95 px-4 pt-2 pb-2.5 backdrop-blur"
      >
        <div className="flex gap-2">
          <label className="relative block flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-stone-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search for chai, burger, cake…"
              className="input rounded-2xl border-stone-200 py-3 pl-10"
              type="search"
            />
            {query && (
              <button onClick={() => setQuery('')} className="absolute top-1/2 right-3 -translate-y-1/2 p-1 text-stone-400" aria-label="Clear search">
                <X className="size-4" />
              </button>
            )}
          </label>
          {hasVegInfo && (
            <label className="flex shrink-0 cursor-pointer items-center gap-2 rounded-2xl bg-white px-3 ring-1 ring-stone-200">
              <FoodMark type="VEG" size="size-3.5" />
              <span className="text-xs font-semibold">Veg</span>
              <Toggle checked={vegOnly} onChange={setVegOnly} label="Veg only" />
            </label>
          )}
        </div>
        {sections.length > 1 && (
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
            {sections.map((c) => (
              <button
                key={c.id}
                ref={(el) => (tabRefs.current[c.id] = el)}
                onClick={() => jumpTo(c.id)}
                className={`shrink-0 rounded-full px-4 py-1.5 text-sm font-semibold transition ${
                  active === c.id ? 'bg-brand text-brand-ink shadow' : 'bg-white text-stone-700 ring-1 ring-stone-200'
                }`}
              >
                {c.name}
                <span className="ml-1 opacity-60">{c.products.length}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <BestsellerGrid products={bestsellers} categoryName={(p) => categoryById.get(p.categoryId)} />

      <main className="px-4 pt-2">
        {sections.length === 0 && (
          <EmptyState icon={Search} title={query || vegOnly ? 'No matches' : 'Menu is empty'}>
            {query ? `Nothing on the menu matches “${query}”.` : vegOnly ? 'No vegetarian items right now.' : 'Please check back shortly.'}
          </EmptyState>
        )}
        {sections.map((c) => (
          <section key={c.id} ref={(el) => (sectionRefs.current[c.id] = el)} className="pt-5">
            <h2 className="font-display text-xl font-bold text-stone-900">
              {c.name} <span className="text-base font-normal text-stone-400">({c.products.length})</span>
            </h2>
            {c.description && <p className="text-sm text-stone-500">{c.description}</p>}
            <div className="mt-3 space-y-3">
              {c.products.map((p) => (
                <ProductCard key={p.id} product={p} category={c.name} />
              ))}
            </div>
          </section>
        ))}
        {orders.length > 0 && !activeOrder && (
          <div className="mt-6 flex justify-center">
            <Link to="/orders" className="flex items-center gap-2 text-sm text-stone-500">
              Your earlier orders <StatusBadge status={orders[0].status} />
            </Link>
          </div>
        )}
      </main>

      {cart.count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-xl p-4 print:hidden">
          <Link to="/cart" className={`btn btn-primary btn-lg w-full justify-between shadow-xl transition-transform ${bump ? 'scale-[1.03]' : ''}`}>
            <span className="flex items-center gap-2">
              <span className="relative">
                <ShoppingBag className="size-5" />
                <span className="absolute -top-2 -right-2 flex size-4.5 items-center justify-center rounded-full bg-brand-ink text-[10px] font-bold text-brand">
                  {cart.count}
                </span>
              </span>
              <span className="ml-1">{money(cart.subtotal)}</span>
            </span>
            <span className="flex items-center gap-1">
              View cart
              <ChevronRight className="size-5" />
            </span>
          </Link>
        </div>
      )}
    </div>
  );
}
