import { useEffect, useMemo, useState } from 'react';
import {
  Cake,
  Flame,
  Flower2,
  Gift,
  Heart,
  Leaf,
  Moon,
  Music,
  Palette,
  PartyPopper,
  Snowflake,
  Sparkles,
  Star,
  Sun,
  TreePine,
  Wheat,
} from 'lucide-react';
import { useSettings } from '../context/SettingsContext.jsx';
import { api } from '../services/api.js';
import { assetUrl } from '../services/config.js';

/**
 * Festival seasons for customer screens (menu, cart, tracking, bill) and the
 * counter display. Admin creates seasons (Admin > Seasons) with dates,
 * colours, an icon, a falling effect and an optional greeting-card image;
 * the server says which one runs today. Outside every season nothing here
 * renders and the normal theme is used. Staff/admin screens never change.
 *
 * Preview: add ?festival=<season id> to a customer/display URL; ?festival=off
 * ends it. A preview only affects that browser tab.
 */

/** lucide-react icons a season can use (names are stored on the season). */
export const SEASON_ICONS = {
  TreePine,
  Gift,
  Snowflake,
  PartyPopper,
  Sparkles,
  Star,
  Flower2,
  Sun,
  Moon,
  Heart,
  Flame,
  Cake,
  Wheat,
  Leaf,
  Palette,
  Music,
};

export function SeasonIcon({ name, ...props }) {
  const Icon = SEASON_ICONS[name] || PartyPopper;
  return <Icon {...props} />;
}

export const DECOR_OPTIONS = [
  ['SNOW', 'Snowflakes', Snowflake],
  ['FLOWERS', 'Flowers', Flower2],
  ['SPARKLES', 'Sparkles', Sparkles],
  ['CONFETTI', 'Confetti', PartyPopper],
  ['NONE', 'Nothing', null],
];

/** CSS background for a season's two colours. */
export const seasonGradient = (s) => ({ backgroundImage: `linear-gradient(135deg, ${s.color} 0%, ${s.color2} 100%)` });

// ---- preview (?festival=ID) ----
const PREVIEW_KEY = 'teatech.festivalPreview';

function readPreview() {
  try {
    const q = new URLSearchParams(window.location.search).get('festival');
    if (q) {
      if (/^\d+$/.test(q)) sessionStorage.setItem(PREVIEW_KEY, q);
      else sessionStorage.removeItem(PREVIEW_KEY);
    }
    return sessionStorage.getItem(PREVIEW_KEY);
  } catch {
    return null;
  }
}

/** Season id being previewed in this tab, or null. */
export const festivalPreviewKey = () => readPreview();

const previewCache = new Map(); // id -> Promise<season|null>
function loadPreview(id) {
  if (!previewCache.has(id)) {
    previewCache.set(
      id,
      api
        .get(`/seasons/${id}/preview`)
        .then(({ data }) => data.season)
        .catch(() => null),
    );
  }
  return previewCache.get(id);
}

/** The season to show right now ({ ...season, preview }) or null. */
export function useFestival() {
  const { settings } = useSettings();
  const live = settings.festival;
  const previewId = readPreview();
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!previewId || String(live?.id) === previewId) return setPreview(null);
    let on = true;
    loadPreview(previewId).then((s) => on && setPreview(s));
    return () => {
      on = false;
    };
  }, [previewId, live?.id]);
  return useMemo(() => {
    if (preview) return { ...preview, preview: true };
    return live ? { ...live, preview: false } : null;
  }, [preview, live]);
}

/** Plain-text greeting for printed receipts (or '' when no season). */
export function festivalReceiptLine(settings) {
  return settings.festival?.greeting || '';
}

/**
 * Put this once on a customer-facing screen: swaps the brand colour to the
 * season colour and adds the falling layer.
 */
export function FestivalTheme() {
  const festival = useFestival();
  const { setBrandOverride } = useSettings();
  const color = festival?.color;
  useEffect(() => {
    setBrandOverride(color || null);
    return () => setBrandOverride(null);
  }, [color, setBrandOverride]);
  if (!festival || festival.decor === 'NONE') return null;
  if (festival.decor === 'CONFETTI') return <Confetti />;
  return <Showers decor={festival.decor} />;
}

// Fixed pseudo-random layout so the pattern is stable between renders.
const rand = (i, salt) => {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};
const CONFETTI = ['#f5c542', '#f472b6', '#60a5fa', '#34d399', '#a78bfa', '#fb923c'];
const FLOWER_COLORS = ['#facc15', '#fb923c', '#f472b6', '#fde68a', '#fdba74'];

// Snow / flowers / sparkles come in showers: one shower (~15 s), then a 50 s break.
const SHOWER_MS = 15000;
const GAP_MS = 50000;

function Showers({ decor }) {
  const [wave, setWave] = useState(0); // a new key restarts the shower
  const [falling, setFalling] = useState(true);
  useEffect(() => {
    let t;
    const stop = () => {
      setFalling(false);
      t = setTimeout(start, GAP_MS);
    };
    const start = () => {
      setWave((w) => w + 1);
      setFalling(true);
      t = setTimeout(stop, SHOWER_MS);
    };
    t = setTimeout(stop, SHOWER_MS);
    return () => clearTimeout(t);
  }, []);
  const pieces = useMemo(
    () =>
      Array.from({ length: 30 }, (_, i) => ({
        left: rand(i, 1) * 100,
        delay: rand(i, 2) * 4, // all start within 4 s, so they fall together
        duration: 8 + rand(i, 3) * 3, // and are gone by ~15 s
        size: 14 + rand(i, 4) * 14,
        drift: (rand(i, 5) - 0.5) * 90,
        opacity: 0.7 + rand(i, 6) * 0.3,
      })),
    [],
  );
  if (!falling) return null;
  const Icon = decor === 'FLOWERS' ? Flower2 : decor === 'SPARKLES' ? Sparkles : Snowflake;
  return (
    <div key={wave} aria-hidden className="festival-decor pointer-events-none fixed inset-0 z-40 overflow-hidden">
      {pieces.map((p, i) => (
        <span
          key={i}
          className={`festival-snow ${decor === 'SNOW' ? 'is-snow' : ''}`}
          style={{
            left: `${p.left}%`,
            opacity: p.opacity,
            color: decor === 'FLOWERS' ? FLOWER_COLORS[i % FLOWER_COLORS.length] : decor === 'SPARKLES' ? '#fde047' : '#ffffff',
            animationDuration: `${p.duration}s`,
            animationDelay: `${p.delay}s`,
            '--drift': `${p.drift}px`,
          }}
        >
          <Icon style={{ width: p.size, height: p.size }} strokeWidth={2.25} />
        </span>
      ))}
    </div>
  );
}

function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 26 }, (_, i) => ({
        left: rand(i, 1) * 100,
        delay: -rand(i, 2) * 14,
        duration: 9 + rand(i, 3) * 9,
        size: 6 + rand(i, 4) * 6,
        drift: (rand(i, 5) - 0.5) * 80,
        color: CONFETTI[i % CONFETTI.length],
        opacity: 0.55 + rand(i, 6) * 0.45,
      })),
    [],
  );
  return (
    <div aria-hidden className="festival-decor pointer-events-none fixed inset-0 z-40 overflow-hidden">
      {pieces.map((p, i) => (
        <span
          key={i}
          className="festival-confetti"
          style={{
            left: `${p.left}%`,
            width: p.size,
            height: p.size * 0.45,
            opacity: p.opacity,
            background: p.color,
            animationDuration: `${p.duration}s`,
            animationDelay: `${p.delay}s`,
            '--drift': `${p.drift}px`,
          }}
        />
      ))}
    </div>
  );
}

/** Row of twinkling fairy lights - hangs under the customer header during a season. */
export function FestivalLights() {
  const festival = useFestival();
  if (!festival) return null;
  const colors = ['#ef4444', '#facc15', '#22c55e', '#38bdf8'];
  return (
    <div aria-hidden className="festival-lights pointer-events-none flex h-3 items-start justify-between overflow-hidden px-2">
      {Array.from({ length: 22 }, (_, i) => (
        <span
          key={i}
          className="festival-bulb"
          style={{ background: colors[i % colors.length], color: colors[i % colors.length], animationDelay: `${(i % 4) * 0.35}s` }}
        />
      ))}
    </div>
  );
}

function PreviewChip({ className = '' }) {
  return (
    <span className={`inline-block rounded-full bg-white/25 px-2 py-0.5 text-[10px] font-bold tracking-widest text-white uppercase ${className}`}>
      Preview
    </span>
  );
}

/**
 * Greeting card: the uploaded card image if the season has one, otherwise a
 * card in the season colours with its icon, greeting and message.
 */
export function SeasonCard({ season, className = '', big = false }) {
  if (season.cardImage) {
    return (
      <div className={`${className} animate-pop-in relative overflow-hidden rounded-3xl shadow-lg`}>
        <img src={assetUrl(season.cardImage)} alt={season.greeting} className="block h-auto w-full" />
        {season.preview && <PreviewChip className="absolute top-3 left-3 bg-black/40" />}
      </div>
    );
  }
  return (
    <div
      className={`${className} animate-pop-in relative overflow-hidden rounded-3xl text-white shadow-lg ${big ? 'p-8' : 'p-5'}`}
      style={seasonGradient(season)}
    >
      <SeasonIcon
        name={season.icon}
        aria-hidden
        strokeWidth={1.5}
        className={`pointer-events-none absolute text-white/30 ${big ? '-top-6 -right-6 size-48' : '-top-4 -right-4 size-32'}`}
      />
      {season.preview && <PreviewChip className="mb-2" />}
      <p className={`relative max-w-[75%] font-display leading-none font-black tracking-tight ${big ? 'text-5xl' : 'text-3xl'}`}>{season.greeting}</p>
      {season.message && <p className={`relative mt-2 max-w-[80%] text-white/85 ${big ? 'text-lg' : 'text-sm'}`}>{season.message}</p>}
    </div>
  );
}

/** Greeting card for the top of the menu. */
export function FestivalBanner({ className = '' }) {
  const festival = useFestival();
  if (!festival) return null;
  return <SeasonCard season={festival} className={className} />;
}
