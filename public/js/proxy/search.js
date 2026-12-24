/* Address bar logic: decide whether typed text is a URL, a search, or an internal page. */
import { prefs } from '../core/prefs.js';
import { SEARCH_ENGINES } from '../core/settings-schema.js';

export const INTERNAL_PAGES = ['newtab', 'history', 'bookmarks', 'downloads', 'settings', 'diagnostics', 'about'];

export function searchEngine() {
  const id = prefs.get('browser.searchEngine');
  if (id === 'custom') {
    const tpl = prefs.get('browser.customSearch');
    if (tpl.includes('%s')) return { id, label: 'Custom', url: tpl };
  }
  return SEARCH_ENGINES.find((e) => e.id === id && e.url) || SEARCH_ENGINES[0];
}

export function searchUrl(query) {
  return searchEngine().url.replace('%s', encodeURIComponent(query));
}

const HOSTLIKE = /^(localhost|(\d{1,3}\.){3}\d{1,3}|\[[0-9a-f:]+\]|([a-z0-9-]+\.)+[a-z]{2,63})(:\d{2,5})?([/?#].*)?$/i;

/** Returns { type: 'url' | 'search' | 'internal' | 'blocked', url, page? } */
export function resolveInput(text) {
  const raw = String(text || '').trim();
  if (!raw) return { type: 'internal', url: 'awprox://newtab', page: 'newtab' };

  const internal = raw.match(/^awprox:\/\/([a-z]+)\/?$/i);
  if (internal) {
    const page = internal[1].toLowerCase();
    if (INTERNAL_PAGES.includes(page)) return { type: 'internal', url: `awprox://${page}`, page };
  }

  const scheme = raw.match(/^([a-z][a-z0-9+.-]*):/i);
  if (scheme && !/^(localhost|\d{1,3}(\.\d{1,3}){3}):\d/i.test(raw)) {
    const s = scheme[1].toLowerCase();
    if (s === 'http' || s === 'https') {
      try {
        return { type: 'url', url: new URL(raw).toString() };
      } catch {
        return { type: 'search', url: searchUrl(raw) };
      }
    }
    // javascript:, data:, blob:, file: and friends are never navigated to.
    if (['javascript', 'data', 'blob', 'file', 'vbscript'].includes(s)) return { type: 'blocked', url: '', reason: `${s}: addresses are not supported` };
  }

  if (!/\s/.test(raw) && HOSTLIKE.test(raw)) {
    const local = /^(localhost|(\d{1,3}\.){3}\d{1,3}|\[[0-9a-f:]+\])(:\d+)?([/?#]|$)/i.test(raw);
    try {
      return { type: 'url', url: new URL(`${local ? 'http' : 'https'}://${raw}`).toString() };
    } catch { /* fall through to search */ }
  }
  return { type: 'search', url: searchUrl(raw) };
}

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function displayUrl(url, mode = prefs.get('browser.urlDisplay')) {
  if (!url || url.startsWith('awprox://')) return url === 'awprox://newtab' ? '' : url;
  try {
    const u = new URL(url);
    if (mode === 'domain') return u.hostname.replace(/^www\./, '');
    if (mode === 'simplified') {
      const path = u.pathname === '/' ? '' : u.pathname;
      return `${u.hostname}${u.port ? `:${u.port}` : ''}${path}${u.search}${u.hash}`;
    }
    return u.toString();
  } catch {
    return url;
  }
}

/** Favicon guess for a site when the page does not provide one. Served from the page itself, never a third party. */
export function fallbackFavicon(url) {
  try {
    return `${new URL(url).origin}/favicon.ico`;
  } catch {
    return '';
  }
}
