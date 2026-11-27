import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Flame, ShoppingBag } from 'lucide-react';
import { emojiFor, EmptyState, ErrorBox, FoodMark, PageLoader, QuantityStepper } from '../../components/ui.jsx';
import { useCart } from '../../context/CartContext.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import WeightPicker from '../../components/WeightPicker.jsx';
import { useMenu } from '../../hooks/useMenu.js';
import { formatWeight, isWeight, measureOf, minAmount, priceUnitOf, unitLabel, weightPrice } from '../../utils/format.js';
import { assetUrl } from '../../services/config.js';

/** First sentence of the description, used as the short subtitle on the photo. */
function subtitleOf(product, category) {
  const first = product.description?.split(/(?<=[.!?])\s/)[0]?.trim();
  if (first && first.length <= 70) return first;
  return category?.name || '';
}

/** Round frosted button floating over the photo. */
function FloatButton({ onDark, className = '', children, ...props }) {
  return (
    <button
      {...props}
      className={`flex size-11 items-center justify-center rounded-full shadow-lg ring-1 backdrop-blur-md transition active:scale-95 ${
        onDark ? 'bg-white/20 text-white ring-white/35 hover:bg-white/30' : 'bg-white/70 text-stone-800 ring-white/80 hover:bg-white/90'
      } ${className}`}
    >
      {children}
    </button>
  );
}

export default function ProductDetails() {
  const { productId } = useParams();
  const navigate = useNavigate();
  const { menu, error, loading, reload } = useMenu();
  const cart = useCart();
  const toast = useToast();
  const { money } = useSettings();
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [grams, setGrams] = useState(250);
  // The glass "Add" pill lives on the photo; once it scrolls away a bottom bar takes over.
  const pillRef = useRef(null);
  const [pillVisible, setPillVisible] = useState(true);

  const ready = !!menu;
  useEffect(() => {
    const el = pillRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setPillVisible(e.isIntersecting), { rootMargin: '-65px 0px 0px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [ready, productId]);

  if (loading && !menu) return <PageLoader />;
  if (error && !menu) return <ErrorBox message={error} onRetry={reload} />;

  const product = menu.products.find((p) => p.id === Number(productId));
  if (!product) {
    return (
      <EmptyState title="Item not found" action={<button className="btn btn-primary" onClick={() => navigate('/menu')}>Back to menu</button>}>
        This item is no longer on the menu.
      </EmptyState>
    );
  }
  const category = menu.categories.find((c) => c.id === product.categoryId);

  // Weight (g/kg) or volume (ml/L) items: `grams` holds the amount in g or ml.
  const byWeight = isWeight(product);
  const pu = priceUnitOf(product);
  const measure = measureOf(product);
  const weightOk = byWeight && grams >= minAmount(pu) && grams <= 100000;
  const price = byWeight ? weightPrice(product.price, grams || 0, pu) : product.price * quantity;
  const soldOut = !product.isAvailable;
  const photo = !!product.image;
  const subtitle = subtitleOf(product, category);
  const addLabel = byWeight && weightOk ? `Add ${formatWeight(grams, measure)}` : quantity > 1 && !byWeight ? `Add ${quantity}` : 'Add';

  const addToCart = () => {
    if (byWeight) {
      if (!weightOk) return toast.error(`Choose at least ${formatWeight(minAmount(pu), measure)}`);
      cart.add(product, 1, notes, grams);
      toast.success(`${formatWeight(grams, measure)} ${product.name} added to cart`, 2000);
    } else {
      cart.add(product, quantity, notes);
      toast.success(`${quantity} × ${product.name} added to cart`, 2000);
    }
    navigate(-1);
  };

  return (
    <div className="pb-6">
      {/* Photo hero: name, subtitle and a glass price pill sit on the image */}
      <div className="px-3 pt-3">
        <div
          className={`relative isolate flex aspect-[3/4] max-h-[min(72vh,640px)] min-h-[400px] w-full flex-col overflow-hidden rounded-[2.25rem] shadow-xl ${
            photo ? 'bg-stone-900 shadow-stone-900/20' : 'bg-gradient-to-b from-brand/25 via-brand/10 to-white shadow-stone-900/5 ring-1 ring-stone-200/70'
          }`}
        >
          {photo ? (
            <>
              <img
                src={assetUrl(product.image)}
                alt={product.name}
                className={`absolute inset-0 -z-10 size-full object-cover ${soldOut ? 'grayscale' : ''}`}
              />
              <div className="absolute inset-0 -z-10 bg-gradient-to-b from-black/35 via-transparent via-35% to-black/80" />
            </>
          ) : (
            <div className="pointer-events-none absolute inset-x-0 top-[14%] -z-10 flex justify-center text-[8.5rem] leading-none drop-shadow-xl select-none" aria-hidden>
              {emojiFor(product.name, category?.name)}
            </div>
          )}

          <div className="flex items-center justify-between p-4">
            <FloatButton onDark={photo} onClick={() => navigate(-1)} aria-label="Back">
              <ArrowLeft className="size-5" />
            </FloatButton>
            <FloatButton onDark={photo} onClick={() => navigate('/cart')} aria-label={`Cart, ${cart.count} items`} className="relative">
              <ShoppingBag className="size-5" />
              {cart.count > 0 && (
                <span className="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full bg-brand text-[11px] font-bold text-brand-ink shadow">
                  {cart.count}
                </span>
              )}
            </FloatButton>
          </div>

          <div className={`mt-auto p-5 ${photo ? 'text-white' : 'text-stone-900'}`}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <FoodMark type={product.foodType} />
              {product.isBestseller && (
                <span className={`chip backdrop-blur-md ${photo ? 'bg-white/20 text-white ring-1 ring-white/30' : 'bg-amber-100 text-amber-800'}`}>
                  <Flame className="size-3" /> Bestseller
                </span>
              )}
              {soldOut && <span className="chip bg-stone-900/80 text-white">Sold out</span>}
            </div>
            <h1 className={`font-display text-[2.6rem] leading-[0.95] font-black tracking-tight text-balance ${photo ? 'drop-shadow-md' : ''}`}>
              {product.name}
            </h1>
            {subtitle && <p className={`mt-2 text-[15px] ${photo ? 'text-white/85' : 'text-stone-600'}`}>{subtitle}</p>}

            <div
              ref={pillRef}
              className={`mt-5 flex items-center gap-3 rounded-full p-1.5 pl-5 ring-1 backdrop-blur-xl ${
                photo ? 'bg-white/15 ring-white/30' : 'bg-white/70 ring-stone-200 shadow-sm'
              }`}
            >
              <p className="flex-1 leading-tight">
                <span className="text-xl font-bold tabular-nums">{money(product.price)}</span>
                {byWeight && <span className={`text-sm font-medium ${photo ? 'text-white/75' : 'text-stone-500'}`}> / {unitLabel(pu)}</span>}
              </p>
              {soldOut ? (
                <span className={`rounded-full px-5 py-3 text-sm font-semibold ${photo ? 'bg-white/20' : 'bg-stone-200 text-stone-700'}`}>Sold out</span>
              ) : (
                <button
                  onClick={addToCart}
                  disabled={byWeight && !weightOk}
                  className="rounded-full bg-brand px-6 py-3 text-sm font-bold text-brand-ink shadow-lg transition hover:brightness-105 active:scale-95 disabled:opacity-50"
                >
                  {addLabel}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="px-5 pt-6">
        {product.description && product.description.trim() !== subtitle && (
          <section>
            <p className="text-xs font-semibold tracking-widest text-brand-strong uppercase">{category?.name || 'About'}</p>
            <p className="mt-1.5 leading-relaxed text-stone-600">{product.description}</p>
          </section>
        )}

        {soldOut ? (
          <p className="mt-6 rounded-2xl bg-stone-200 p-4 text-center font-semibold text-stone-700">Sold out right now</p>
        ) : (
          <>
            {byWeight ? (
              <div className="mt-6 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-stone-200/70">
                <p className="mb-3 font-semibold">How much?</p>
                <WeightPicker price={product.price} priceUnit={pu} amount={grams} onChange={setGrams} />
              </div>
            ) : (
              <div className="mt-6 flex items-center justify-between rounded-3xl bg-white p-4 shadow-sm ring-1 ring-stone-200/70">
                <span className="font-semibold">Quantity</span>
                <QuantityStepper value={quantity} min={1} onChange={setQuantity} />
              </div>
            )}

            <label className="mt-4 block rounded-3xl bg-white p-4 shadow-sm ring-1 ring-stone-200/70">
              <span className="font-semibold">Special instructions</span>
              <span className="ml-1 text-sm text-stone-400">(optional)</span>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value.slice(0, 200))}
                rows={3}
                placeholder="e.g. Less spicy, no onion, extra hot"
                className="input mt-2 resize-none rounded-2xl bg-stone-50"
              />
              <span className="mt-1 block text-right text-xs text-stone-400">{notes.length}/200</span>
            </label>

            <div
              className={`fixed inset-x-0 bottom-0 z-30 mx-auto max-w-xl bg-gradient-to-t from-cream via-cream to-transparent p-4 pt-8 transition duration-300 ${
                pillVisible ? 'pointer-events-none translate-y-full opacity-0' : 'translate-y-0 opacity-100'
              }`}
            >
              <button onClick={addToCart} disabled={byWeight && !weightOk} className="btn btn-primary btn-lg w-full justify-between rounded-full shadow-xl">
                <span>{byWeight && weightOk ? `Add ${formatWeight(grams, measure)}` : 'Add to cart'}</span>
                <span>{money(price)}</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
