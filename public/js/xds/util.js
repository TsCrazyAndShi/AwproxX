/* Small helpers shared by the XDS Global pages and activities. */
export const rand = (n) => Math.floor(Math.random() * n);
export const between = (a, b) => a + rand(b - a + 1);
export const pick = (arr) => arr[rand(arr.length)];
export const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Picks n different items. */
export const sample = (arr, n) => shuffle(arr).slice(0, n);

export const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));

/** Is the browser able to read text aloud? */
export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

/** Reads text aloud with the device's own voices. Returns false when the browser has none. */
export function speak(text, { lang = 'en-US', rate = 0.9 } = {}) {
  if (!canSpeak()) return false;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text));
    u.lang = lang;
    u.rate = rate;
    const voice = speechSynthesis.getVoices().find((v) => v.lang === lang) || speechSynthesis.getVoices().find((v) => v.lang?.startsWith(lang.slice(0, 2)));
    if (voice) u.voice = voice;
    speechSynthesis.speak(u);
    return true;
  } catch { return false; }
}

export const stopSpeaking = () => { try { speechSynthesis?.cancel(); } catch { /* ignore */ } };

/** Formats a ratio as a whole-number percent. */
export const pct = (n, d) => (d ? Math.round((n / d) * 100) : 0);

export function fmtNum(n) {
  if (Number.isInteger(n)) return String(n);
  return String(Math.round(n * 1000) / 1000);
}

/** Parses "3/4", "0.75", "-2", " 12 " into a number, or NaN. */
export function parseAnswer(text) {
  const t = String(text).trim().replace(/\s+/g, '');
  if (!t) return NaN;
  const frac = t.match(/^(-?\d+)\/(-?\d+)$/);
  if (frac) return Number(frac[2]) === 0 ? NaN : Number(frac[1]) / Number(frac[2]);
  return /^-?\d*\.?\d+$/.test(t) ? Number(t) : NaN;
}

export const sameNumber = (a, b) => Number.isFinite(a) && Math.abs(a - b) < 1e-6;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
