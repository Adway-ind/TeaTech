export const NEXT_ACTION = {
  PLACED: { status: 'ACCEPTED', label: 'Accept order' },
  ACCEPTED: { status: 'PREPARING', label: 'Start preparing' },
  PREPARING: { status: 'READY', label: 'Mark ready' },
  READY: { status: 'DELIVERED', label: 'Mark delivered' },
};

/** The next step for this order (parcels are handed over, not served). */
export function nextAction(order) {
  const next = NEXT_ACTION[order.status];
  if (!next) return null;
  if (order.orderType === 'PARCEL') {
    if (order.status === 'PREPARING') return { ...next, label: 'Packed - ready' };
    if (order.status === 'READY') return { ...next, label: 'Hand over parcel' };
  }
  return next;
}

export const STAFF_CANCEL_REASONS = ['Item out of stock', 'Customer asked to cancel', 'Duplicate order', 'Kitchen problem', 'Customer left'];
export const CUSTOMER_CANCEL_REASONS = ['Ordered by mistake', 'Taking too long', 'Want to change my order', 'Changed my mind'];

/** True when the customer (not staff) cancelled - customer changes have no staff user. */
export const cancelledByCustomer = (order) =>
  order.status === 'CANCELLED' && !!order.history?.some((h) => h.status === 'CANCELLED' && !h.changer && h.note?.startsWith('Cancelled by customer'));

export const ACTIVE_STATUSES = ['PLACED', 'ACCEPTED', 'PREPARING', 'READY'];

/** Short "ding-dong" made with Web Audio, so no sound file is needed. */
let audioCtx = null;
export function playNewOrderSound() {
  try {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    [880, 660].forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + i * 0.22);
      gain.gain.exponentialRampToValueAtTime(0.35, now + i * 0.22 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.22 + 0.5);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(now + i * 0.22);
      osc.stop(now + i * 0.22 + 0.55);
    });
  } catch {
    /* sound is optional */
  }
}

/**
 * "Payment received" sound, like a UPI soundbox: a bright 3-note chime, then
 * (optionally) a spoken "Received 150 rupees" using the device's voice.
 */
export function playPaidSound(amount, { speak = true } = {}) {
  try {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    [1046.5, 1318.5, 1568].forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const t = now + i * 0.12;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + (i === 2 ? 0.9 : 0.35));
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + 1);
    });
  } catch {
    /* sound is optional */
  }
  if (!speak || !('speechSynthesis' in window) || !(Number(amount) > 0)) return;
  try {
    const rupees = Math.round(Number(amount) * 100) / 100;
    const u = new SpeechSynthesisUtterance(`Received ${rupees} rupees`);
    const voices = window.speechSynthesis.getVoices();
    u.voice = voices.find((v) => v.lang === 'en-IN') || voices.find((v) => v.lang?.startsWith('en')) || null;
    u.rate = 0.95;
    setTimeout(() => window.speechSynthesis.speak(u), 650); // after the chime
  } catch {
    /* speech is optional */
  }
}

/** Browsers only allow audio after a user gesture - call this from a click. */
export function unlockAudio() {
  try {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
    audioCtx.resume();
  } catch {
    /* ignore */
  }
}
