/* Game sites: GeForce NOW plus any websites the user adds. Every site opens through the proxy browser
 * (Scramjet or Ultraviolet, chosen in Settings > Games). Nothing here promises that a site works through a proxy. */
import { prefs } from '../core/prefs.js';
import { uid } from '../core/dom.js';

export const GEFORCE = {
  id: 'geforcenow', builtin: true, name: 'GeForce NOW', url: 'https://play.geforcenow.com/',
  blurb: 'NVIDIA\'s game streaming service. You sign in with your own NVIDIA account and need a GeForce NOW plan.',
};

export const ENGINES = { browser: 'Same as the browser', scramjet: 'Scramjet', ultraviolet: 'Ultraviolet' };

/** Turns what someone typed into a safe http(s) address, or returns null. */
export function normalizeUrl(text) {
  let t = String(text || '').trim();
  if (!t || /\s/.test(t)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = `https://${t}`;
  try {
    const u = new URL(t);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return null;
    return u.href;
  } catch { return null; }
}

export const customSites = () => (Array.isArray(prefs.get('games.sites')) ? prefs.get('games.sites') : []).filter((s) => s && s.url && s.name);
export const allSites = () => [...(prefs.get('games.geforce') ? [GEFORCE] : []), ...customSites()];

export function addSite(name, url) {
  const clean = normalizeUrl(url);
  if (!clean) throw new Error('Enter a web address such as https://example.com');
  const title = String(name || '').trim().slice(0, 40) || new URL(clean).hostname.replace(/^www\./, '');
  const list = customSites();
  if (list.length >= 40) throw new Error('You can save up to 40 game sites.');
  if (list.some((s) => s.url === clean)) throw new Error('That site is already in your list.');
  prefs.set('games.sites', [...list, { id: uid('s_'), name: title, url: clean }]);
}

export const removeSite = (id) => prefs.set('games.sites', customSites().filter((s) => s.id !== id));

/** Which engine a game link should ask for, or '' to follow the browser's own setting. */
export function engineForGames() {
  const e = prefs.get('games.engine');
  return e === 'scramjet' || e === 'ultraviolet' ? e : '';
}

/**
 * Opens a site. Proxied sites go to the proxy browser: a new tab on the standalone page, or an OS browser window when the
 * hub is embedded in AWprox OS. `direct` skips the proxy and opens the address as a normal link.
 */
export function openSite(url, { direct = false } = {}) {
  if (direct) { window.open(url, '_blank', 'noopener,noreferrer'); return; }
  const engine = engineForGames();
  if (document.documentElement.classList.contains('embed') && window.parent !== window) {
    window.parent.postMessage({ type: 'awx:open-url', url, engine }, location.origin);
    return;
  }
  const q = new URLSearchParams({ url });
  if (engine) q.set('engine', engine);
  window.open(`/awprox?${q}`, '_blank', 'noopener');
}
