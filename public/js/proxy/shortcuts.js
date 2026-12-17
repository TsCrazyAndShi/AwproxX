/* Site shortcuts: one list for the browser's new tab page and the AWprox OS desktop. It is a setting (browser.shortcuts),
 * so it follows the account like the others; unset means the built-in list (public/js/proxy/shortcut-sites.js).
 * Built-in sites show the icon shipped with AWprox; others show the site's icon, captured or fetched through the proxy
 * (site-icons.js). */
import { h } from '../core/dom.js';
import { prefs } from '../core/prefs.js';
import { siteIcon } from './site-icons.js';
import { DEFAULT_SHORTCUTS, shippedIconUrl } from './shortcut-sites.js';

const KEY = 'browser.shortcuts';
const SHIPPED = new Set(DEFAULT_SHORTCUTS.map((s) => s.id));
const valid = (s) => s && typeof s.name === 'string' && typeof s.url === 'string' && /^https?:\/\//i.test(s.url);

export const shortcuts = {
  all() {
    const list = prefs.get(KEY);
    return Array.isArray(list) ? list.filter(valid) : DEFAULT_SHORTCUTS;
  },
  edited: () => Array.isArray(prefs.get(KEY)),
  save(list) { prefs.set(KEY, list.filter(valid).slice(0, 48).map(({ id, name, url }) => ({ ...(SHIPPED.has(id) ? { id } : {}), name: name.slice(0, 40), url }))); },
  add(name, url) { this.save([...this.all(), { name, url }]); },
  rename(url, name) { this.save(this.all().map((s) => (s.url === url ? { ...s, name } : s))); },
  remove(url) { this.save(this.all().filter((s) => s.url !== url)); },
  move(url, by) {
    const list = [...this.all()];
    const i = list.findIndex((s) => s.url === url);
    if (i < 0 || i + by < 0 || i + by >= list.length) return;
    [list[i], list[i + by]] = [list[i + by], list[i]];
    this.save(list);
  },
  restore() { prefs.set(KEY, null); },
  onChange: (fn) => prefs.on(`change:${KEY}`, fn),
};

/** A shortcut's icon: the one shipped with AWprox for a built-in site, else the site's icon, got through the proxy. */
export function shortcutIcon(s, size) {
  if (!SHIPPED.has(s.id)) return siteIcon(s.url, { size, title: s.name, fetchMissing: true });
  const img = h('img', { src: shippedIconUrl(s.id), alt: '', width: size, height: size, decoding: 'async', draggable: 'false', style: { width: `${size}px`, height: `${size}px`, borderRadius: `${Math.round(size / 5)}px` } });
  img.addEventListener('error', () => img.replaceWith(siteIcon(s.url, { size, title: s.name, fetchMissing: true })), { once: true });
  return img;
}
