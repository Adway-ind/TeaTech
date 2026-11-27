import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Coffee, ScanLine, Smartphone, Volume2 } from 'lucide-react';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useSocketConnected, useSocketEvent } from '../../services/socket.js';
import { playPaidSound, unlockAudio } from '../../utils/orders.js';
import { FestivalLights, FestivalTheme, SeasonCard, SeasonIcon, seasonGradient, useFestival } from '../../components/Festival.jsx';
import { assetUrl } from '../../services/config.js';

/**
 * Customer display - open this on a phone/tablet on a stand at the counter,
 * facing the customer (log in as counter staff first). When staff press
 * "Show on customer screen" on a bill, its pay QR appears here; when the
 * payment comes in it shows "Paid ✓" and returns to the welcome screen.
 */
export default function CustomerDisplay() {
  const { settings, money } = useSettings();
  const connected = useSocketConnected();
  const festival = useFestival();
  const [shown, setShown] = useState(null); // display:show payload
  const [paid, setPaid] = useState(null); // { total, billNumber }
  const timer = useRef(null);
  // Browsers only play sound after one tap on the page - ask once when the display opens.
  const [soundOn, setSoundOn] = useState(false);
  const enableSound = () => {
    if (soundOn) return;
    unlockAudio();
    try {
      window.speechSynthesis?.speak(new SpeechSynthesisUtterance(' ')); // unlock speech too
    } catch {
      /* optional */
    }
    setSoundOn(true);
  };

  // Keep the screen on while the display is open (where the browser allows it).
  useEffect(() => {
    let lock = null;
    const request = async () => {
      try {
        lock = await navigator.wakeLock?.request('screen');
      } catch {
        /* not supported / not allowed - fine */
      }
    };
    request();
    const onVisible = () => document.visibilityState === 'visible' && request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      lock?.release?.();
    };
  }, []);

  useSocketEvent('display:show', (d) => {
    clearTimeout(timer.current);
    setPaid(null);
    setShown(d);
  });
  useSocketEvent('display:clear', () => {
    clearTimeout(timer.current);
    setShown(null);
    setPaid(null);
  });
  useSocketEvent('bill:updated', (b) => {
    if (!shown || b.id !== shown.billId || b.paymentStatus !== 'PAID') return;
    setPaid({
      total: b.total,
      billNumber: b.billNumber,
      method: b.paymentMethod,
    });
    if (soundOn) playPaidSound(b.total);
    setShown(null);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPaid(null), 8000);
  });

  const Logo = () =>
    settings.logo ? (
      <img src={assetUrl(settings.logo)} alt="" className="mx-auto size-20 rounded-2xl object-cover" />
    ) : (
      <span className="mx-auto flex size-20 items-center justify-center rounded-2xl bg-brand text-brand-ink">
        <Coffee className="size-10" />
      </span>
    );

  return (
    <div
      className={`flex min-h-dvh flex-col select-none ${festival ? 'text-white' : 'bg-gradient-to-b from-cream to-stone-100'}`}
      style={festival ? seasonGradient(festival) : undefined}
      onClick={enableSound}
    >
      <FestivalTheme />
      <FestivalLights />
      {!soundOn && (
        <button
          className="mx-auto mt-3 flex items-center gap-2 rounded-full bg-stone-900 px-4 py-2 text-sm font-semibold text-white shadow"
          onClick={enableSound}
        >
          <Volume2 className="size-4" /> Tap once to turn on the “payment received” sound
        </button>
      )}
      <div className={`flex items-center justify-between px-5 py-3 text-xs ${festival ? 'text-white/70' : 'text-stone-500'}`}>
        <span className={`font-display text-base font-bold ${festival ? 'text-white' : 'text-stone-800'}`}>{settings.cafeName}</span>
        <span className="flex items-center gap-1.5">
          <span className={`size-2 rounded-full ${connected ? 'bg-emerald-500' : 'animate-pulse bg-red-500'}`} />
          {connected ? 'Ready' : 'Reconnecting…'}
        </span>
      </div>

      <main className="flex flex-1 flex-col items-center justify-center px-6 pb-10 text-center">
        {paid ? (
          <div className="animate-pop-in">
            <CheckCircle2 className={`mx-auto size-28 ${festival ? 'text-emerald-300' : 'text-emerald-600'}`} />
            <p className="mt-4 font-display text-4xl font-bold">Paid {money(paid.total)}</p>
            {festival ? (
              <p className="mt-2 flex items-center justify-center gap-2 text-2xl font-bold">
                <SeasonIcon name={festival.icon} className="size-7" /> {festival.greeting}
              </p>
            ) : null}
            <p className={`mt-2 text-lg ${festival ? 'text-white/85' : 'text-stone-600'}`}>Thank you! Visit again 🙏</p>
            <p className={`mt-1 text-sm ${festival ? 'text-white/60' : 'text-stone-400'}`}>Bill {paid.billNumber}</p>
          </div>
        ) : shown ? (
          <div className="animate-pop-in w-full max-w-md">
            <p className={`text-sm font-semibold tracking-widest uppercase ${festival ? 'text-white/70' : 'text-stone-500'}`}>
              {shown.tableNumber === 'Counter' ? 'Counter' : `Table ${shown.tableNumber}`} · Bill {shown.billNumber}
            </p>
            <p className="mt-1 font-display text-5xl font-bold">{money(shown.total)}</p>
            <div className="mx-auto mt-5 w-fit rounded-3xl bg-white p-4 shadow-lg ring-1 ring-stone-200">
              <img src={shown.qr.qrDataUrl} alt={`QR code to pay ${money(shown.total)}`} className="size-64 sm:size-72" />
            </div>
            <p className="mt-4 flex items-center justify-center gap-2 text-lg font-semibold">
              <ScanLine className={`size-5 ${festival ? 'text-white' : 'text-brand-strong'}`} /> Scan to pay
            </p>
            <p className={`mt-1 text-sm ${festival ? 'text-white/75' : 'text-stone-500'}`}>
              {shown.qr.kind === 'LINK'
                ? 'Open your phone camera, scan, then pay with GPay, PhonePe, Paytm or any UPI app.'
                : 'Scan with GPay, PhonePe, Paytm or any UPI app.'}
            </p>
            {shown.qr.testMode && (
              <p className={`mt-2 text-xs font-semibold ${festival ? 'text-violet-200' : 'text-violet-700'}`}>TEST MODE - no real money</p>
            )}
            {shown.items?.length > 0 && (
              <ul className={`mx-auto mt-5 max-w-xs space-y-0.5 text-left text-sm ${festival ? 'text-white/80' : 'text-stone-600'}`}>
                {shown.items.slice(0, 6).map((i, n) => (
                  <li key={n} className="flex justify-between gap-3">
                    <span className="truncate">
                      {i.qty ? `${i.qty}${typeof i.qty === 'number' ? '×' : ''} ` : ''}
                      {i.name}
                    </span>
                    <span className="tabular-nums">{money(i.total)}</span>
                  </li>
                ))}
                {shown.items.length > 6 && <li className="opacity-60">+ {shown.items.length - 6} more</li>}
              </ul>
            )}
          </div>
        ) : (
          <div className="animate-pop-in">
            {festival?.cardImage ? (
              <SeasonCard season={festival} className="mx-auto mb-4 w-full max-w-lg" />
            ) : festival ? (
              <>
                <SeasonIcon name={festival.icon} aria-hidden strokeWidth={1.5} className="mx-auto size-28 drop-shadow-xl" />
                {festival.preview && (
                  <span className="mt-2 inline-block rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-bold tracking-widest uppercase">
                    Preview
                  </span>
                )}
                <p className="mt-4 font-display text-5xl leading-none font-black">{festival.greeting}</p>
                {festival.message && <p className="mx-auto mt-3 max-w-md text-lg text-white/85">{festival.message}</p>}
              </>
            ) : (
              <>
                <Logo />
                <p className="mt-5 font-display text-4xl font-bold">Welcome!</p>
              </>
            )}
            <p className={`mt-2 text-lg ${festival ? 'text-white/70' : 'text-stone-600'}`}>Your bill and payment QR will appear here.</p>
            <p className={`mt-8 flex items-center justify-center gap-2 text-sm ${festival ? 'text-white/55' : 'text-stone-400'}`}>
              <Smartphone className="size-4" /> Pay with any UPI app
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
