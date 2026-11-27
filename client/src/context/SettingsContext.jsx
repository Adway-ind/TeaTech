import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../services/api.js';
import { formatMoney } from '../utils/format.js';

const DEFAULTS = {
  cafeName: 'Teatech Café',
  currency: 'INR',
  taxPercent: 5,
  discountPercent: 0,
  brandColor: '#7a4a2a',
  paymentMethods: ['CASH', 'UPI', 'CARD'],
};

const SettingsContext = createContext(null);

// ---- readable colours from any brand colour (WCAG contrast) ----
const hexToRgb = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const n = parseInt(m ? m[1] : '7a4a2a', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const luminance = (rgb) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

export function brandPalette(hex) {
  const rgb = hexToRgb(hex);
  const L = luminance(rgb);
  // Text on the brand colour: whichever of white / near-black reads better.
  const ink = contrast(L, 1) >= contrast(L, luminance([20, 17, 15])) ? '#ffffff' : '#14110f';
  // Brand-coloured text on white: darken until it reaches 4.5:1.
  let strong = rgb;
  for (let i = 0; i < 20 && contrast(luminance(strong), 1) < 4.5; i++) strong = strong.map((v) => v * 0.88);
  return { brand: toHex(rgb), ink, strong: toHex(strong) };
}

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(DEFAULTS);
  // Festival screens swap the brand colour while they are open (see components/Festival.jsx).
  const [brandOverride, setBrandOverride] = useState(null);

  const refresh = useCallback(async () => {
    try {
      const { data } = await api.get('/settings/public');
      setSettings({ ...DEFAULTS, ...data.settings });
    } catch {
      /* keep defaults; pages show their own errors */
    }
  }, []);

  useEffect(() => {
    refresh();
    // Re-check every 15 min so screens left open (counter display) switch the
    // festival theme on and off by themselves when the dates change.
    const t = setInterval(refresh, 15 * 60 * 1000);
    return () => clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    const { brand, ink, strong } = brandPalette(brandOverride || settings.brandColor);
    const root = document.documentElement.style;
    root.setProperty('--color-brand', brand);
    root.setProperty('--color-brand-ink', ink);
    root.setProperty('--color-brand-strong', strong);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', brand);
  }, [settings.brandColor, brandOverride]);

  const value = useMemo(
    () => ({ settings, refresh, setBrandOverride, money: (v) => formatMoney(v, settings.currency) }),
    [settings, refresh],
  );
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export const useSettings = () => useContext(SettingsContext);
