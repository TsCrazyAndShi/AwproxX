/* Site icon cache.
 * Favicons shown for tabs, bookmarks, history and quick links come from a local cache of small data URLs that were
 * captured *through the proxy* while the page was open, or, for a shortcut or bookmark of a site not opened yet, fetched
 * through the proxy (fetchSiteIcon). We never fetch a site's favicon directly from the browser, because that would tell
 * the site you visited it without going through the proxy.
 * Speed: the saved icons are read once at start and every view is told when they arrive, a capture starts as soon as a
 * page begins loading (not when it finishes), and images are decoded and shrunk off the main thread. */
import { h, hueFrom } from '../core/dom.js';
import { createIdbStore } from '../core/storage.js';
import { Emitter } from '../core/emitter.js';
import { prefs } from '../core/prefs.js';
import { awxEncode, awxDecode } from './awx.js';
import { BUILTIN_ID } from './profiles.js';

const SIZE = 32;
const store = createIdbStore('site-icons');
const memory = new Map();
const pending = new Set();
export const siteIconEvents = new Emitter();

const ready = store
  .entries()
  .then((entries) => {
    for (const [k, v] of entries) if (!memory.has(k)) memory.set(k, v);
    if (entries.length) siteIconEvents.emit('change', '*'); // views drawn before the cache was read now show the icons
  })
  .catch(() => {});

export function originOf(url) {
  try { return new URL(url).origin; } catch { return ''; }
}

export function cachedIcon(url) {
  return memory.get(originOf(url)) || '';
}

const asDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

/**
 * Decodes an image blob and draws it at SIZE x SIZE. Raster images decode off the main thread; SVG goes through <img>.
 * The PNG is made off the main thread too (OffscreenCanvas): toDataURL encoded it in place, ~30-50 ms in the middle of
 * the first visit to every site.
 */
async function draw(blob) {
  const offscreen = typeof OffscreenCanvas === 'function';
  let canvas;
  if (offscreen) canvas = new OffscreenCanvas(SIZE, SIZE);
  else { canvas = document.createElement('canvas'); canvas.width = canvas.height = SIZE; }
  const ctx = canvas.getContext('2d');
  if (/svg/i.test(blob.type)) {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image(SIZE, SIZE);
      img.src = url;
      await img.decode();
      ctx.drawImage(img, 0, 0, SIZE, SIZE);
    } finally { URL.revokeObjectURL(url); }
  } else {
    const bmp = await createImageBitmap(blob, { resizeWidth: SIZE, resizeHeight: SIZE, resizeQuality: 'high' }).catch(() => createImageBitmap(blob));
    ctx.drawImage(bmp, 0, 0, SIZE, SIZE);
    bmp.close?.();
  }
  return offscreen ? asDataUrl(await canvas.convertToBlob({ type: 'image/png' })) : canvas.toDataURL('image/png');
}

/** Fetch `href` (a same-origin, proxied favicon URL) and keep a 32px PNG data URL for the site's origin. */
export async function captureIcon(pageUrl, href) {
  const origin = originOf(pageUrl);
  if (!origin || !href || memory.has(origin) || pending.has(origin)) return;
  pending.add(origin);
  try {
    // Tor and I2P addresses (/axt/, /axi/) need the sign-in cookie; the engine never passes AWprox's own cookies on.
    const tunneled = /^\/ax[ti]\//.test(new URL(href, location.href).pathname);
    const res = await fetch(href, { credentials: tunneled ? 'same-origin' : 'omit', priority: 'high' });
    if (!res.ok) return;
    const blob = await res.blob();
    if (blob.size > 400_000 || (blob.type && !/^image\//.test(blob.type))) return;
    const dataUrl = await draw(blob);
    await ready; // never let the saved copy loaded at start overwrite a fresh one
    memory.set(origin, dataUrl);
    siteIconEvents.emit('change', origin);
    store.set(origin, dataUrl).catch(() => {});
  } catch {
    // Unsupported or broken images simply fall back to the letter avatar; a later candidate may still work.
  } finally {
    pending.delete(origin);
  }
}

const tried = new Set();
let queue = Promise.resolve();

/**
 * Gets the icon of a site that was never opened here (a new shortcut, a bookmark from another device) through the proxy:
 * the site's /favicon.ico, else the icon its page names. Once per site in each page session, one site at a time. Not
 * while the connection is Tor or I2P, which this would go around: the icon then comes when the site is opened.
 */
export function fetchSiteIcon(url) {
  const origin = originOf(url);
  const tor = () => (prefs.get('proxy.profile') || BUILTIN_ID) !== BUILTIN_ID; // Tor or I2P
  if (!/^https?:/.test(origin) || memory.has(origin) || tried.has(origin) || tor()) return;
  tried.add(origin);
  queue = queue.then(async () => {
    await ready; // the saved icons may have it
    if (tor()) { tried.delete(origin); return; } // Tor was chosen while this waited
    await captureIcon(url, awxEncode(`${origin}/favicon.ico`));
    if (memory.has(origin)) return;
    const res = await fetch(awxEncode(url), { credentials: 'omit' });
    if (!res.ok || !/html/i.test(res.headers.get('content-type') || '')) return;
    const raw = new DOMParser().parseFromString(await res.text(), 'text/html').querySelector('link[rel~="icon"]')?.getAttribute('href');
    // As runtime.js favicon(): an engine address, else relative to the page (where any redirect led).
    let href = '';
    try { href = raw ? awxDecode(raw) || new URL(raw, awxDecode(res.url) || url).href : ''; } catch { /* not an address */ }
    if (/^https?:/i.test(href)) await captureIcon(url, awxEncode(href));
  }).catch(() => { /* no icon: the letter tile stays */ });
}

export function clearIcons() {
  memory.clear();
  tried.clear();
  return store.clear();
}

/** An <img> (cached icon) or a colored letter tile; `fetchMissing` gets a missing icon through the proxy (fetchSiteIcon). */
export function siteIcon(url, { size = 20, title = '', fetchMissing = false } = {}) {
  const icon = cachedIcon(url);
  if (!icon && fetchMissing) fetchSiteIcon(url);
  const style = { width: `${size}px`, height: `${size}px`, flex: 'none' };
  if (icon) return h('img', { src: icon, alt: '', width: size, height: size, decoding: 'async', style: { ...style, borderRadius: '4px' } });
  let host = '';
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { host = title || '?'; }
  const letter = (host[0] || '?').toUpperCase();
  return h('span', { 'aria-hidden': 'true', style: { ...style, display: 'inline-grid', placeItems: 'center', borderRadius: '5px', fontSize: `${Math.round(size * 0.55)}px`, fontWeight: 700, color: '#fff', background: `hsl(${hueFrom(host)} 45% 38%)` } }, letter);
}
