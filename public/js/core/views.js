/* One page for everything. Every address is public/index.html filled in by the server with a view (server/views.js):
 * XDS Global, AWprox OS, the AWprox browser, Cloud Gaming, Home, AI, the update log and admin. This switches the page
 * that is open to another view without loading a new page, so the address bar keeps showing where you came in: the
 * XDS Global entry phrase opens AWprox OS while the address stays on the XDS address.
 *
 * - Only XDS Global ("/") can be visited. AWprox OS has no address at all (/os leads to the landing page), and the other
 *   apps (/awprox, /cloud, /home, /ai, /updates, /admin) say "page does not exist" when visited: they only load in
 *   place here, or as windows inside the OS. Links and menus that open an app come here (go()).
 * - From XDS Global an app is swapped in without loading a page. From one app to another the page reloads into the
 *   new one (still at "/", no history entry), so nothing of the old app is left running or styled in the page.
 * - A reload (or Back/Forward) in that tab comes back to the app; it is remembered per tab. Typing the address again,
 *   the panic key, a link back to XDS Global, or closing the tab ends it. */

const KEY = 'awx.view';
// Set by go() just before it loads "/" to bring an app up, so that load may resume it like a reload does.
const GO_KEY = 'awx.view.go';
// Set just before a reload into an app, so a second one in a row is refused instead of looping.
const RELOAD_KEY = 'awx.view.reload';
// App addresses (the XDS landing page, "/", is where they are opened in place). "/os" is only ever a name for the OS.
// Exact, as on the server: "/home/abc" is not an app but a page that does not exist.
const VIEW_PATH = /^\/(?:os|awprox|cloud|games|home|ai|updates|admin)\/?(?:[?#]|$)/;
// The page in charge of the tab: the top one, or the one inside the about:blank or blob: tab cloak (core/cloak.js).
export const isTop = window.top === window || (() => { try { return window.parent === window.top && /^(?:about:blank$|blob:)/.test(window.parent.location.href); } catch { return false; } })();
// A view's script starts once per page load. Only the scripts the server marks as a view's own count
// (server/views.js): a CDN can add a module script of its own to every page (Cloudflare's analytics beacon), and
// counting that one once made every switch reload, forever. Kept on window so a second copy of this module (from a
// newer release) sees the same list.
const started = (window.__awxStarted ||= new Set([...document.querySelectorAll('script[data-page-entry]')].map((s) => s.src)));
// The release this page runs (the /v/<release>/ part of script addresses, when the server versions them).
const releaseOf = (href) => (String(href).match(/\/v\/([^/]+)\//) || [])[1] || '';
const RELEASE = releaseOf(import.meta.url);

const session = {
  get(k) { try { return sessionStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); } catch { /* storage blocked: no memory */ } },
};
const stored = () => session.get(KEY);
const remember = (path) => session.set(KEY, path);

// Whether this load of "/" may bring the remembered app back: a reload or Back/Forward, a load go() asked for, or the
// about:blank or blob: tab cloak's frame (?resume). Not a plain visit: typing the address again shows XDS Global.
const atRoot = isTop && location.pathname === '/';
const mayResume = atRoot && (() => {
  let nav = '';
  try { nav = performance.getEntriesByType('navigation')[0]?.type || ''; } catch { /* old browser */ }
  const asked = session.get(GO_KEY) === '1';
  session.set(GO_KEY, '');
  return nav === 'reload' || nav === 'back_forward' || asked || new URLSearchParams(location.search).has('resume');
})();

/** The view behind an app address ("/os?safe=1" is "os"; /games is the Cloud Gaming hub). */
function viewIdOf(pathname) {
  const m = pathname.match(/^\/(os|awprox|cloud|games|home|ai|updates|admin)\/?$/);
  if (!m) return '';
  return m[1] === 'games' ? 'cloud' : m[1];
}

/** The app this load of "/" should bring back instead of showing XDS Global, or ''. */
export function pendingView() {
  const p = stored();
  return mayResume && VIEW_PATH.test(p) ? p : '';
}

/** True while this page shows a view in place, at the XDS address. */
export function inPlace() {
  return isTop && location.pathname === '/' && VIEW_PATH.test(stored()) && document.documentElement.dataset.view !== 'xds';
}

/** The address of the app on screen: the real address, or the one of the view opened in place. */
export function viewUrl() {
  return new URL(inPlace() ? stored() : location.href, location.href);
}

/** Changes the remembered address of the app on screen, e.g. to drop a one-time option once it has been used. */
export function setViewUrl(path) {
  if (inPlace() && VIEW_PATH.test(path)) remember(path);
}

/** Forget the view, so this tab's "/" is XDS Global again. */
export function forgetView() { remember(''); }

function loaded(link) {
  return new Promise((resolve) => {
    link.addEventListener('load', resolve, { once: true });
    link.addEventListener('error', resolve, { once: true }); // a missing style must not stop the app from starting
    setTimeout(resolve, 10000);
  });
}

function runClassic(src) {
  return new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = false;
    s.onload = s.onerror = () => resolve();
    document.head.append(s);
  });
}

function copyAttributes(from, to) {
  for (const a of [...to.attributes]) to.removeAttribute(a.name);
  for (const a of from.attributes) to.setAttribute(a.name, a.value);
}

/** A failure before anything on screen changed: the app that was open is still there and still works. */
const stay = (message) => Object.assign(new Error(message), { stayed: true });

/** Reloads "/" into `target` (address #part included). At most once in a row, so this can never loop. */
function reloadInto(target, hash) {
  const last = Number(session.get(RELOAD_KEY)) || 0;
  if (Date.now() - last < 15000) { session.set(RELOAD_KEY, ''); throw stay(`${target} would reload again`); }
  session.set(RELOAD_KEY, String(Date.now()));
  remember(target);
  if (location.hash !== hash) history.replaceState(history.state, '', `${location.pathname}${location.search}${hash}`);
  location.reload();
  return new Promise(() => {});
}

let switching = null;

/**
 * Shows the view at `path` (such as "/os") in this page. From XDS Global it is swapped in without a page load: the old
 * view is hidden while the new one's styles load, so nothing shows unstyled. From another app (or another release) the
 * page reloads into it instead. Rejects if the view could not be fetched; an error with `stayed` means nothing on
 * screen changed. Apps that route by the address's #part (Cloud Gaming, the staff console) get the path's #part on the
 * real address; `resume` (a reload) keeps the one already there, which is where the app had got to. While one switch
 * runs, more calls get that same switch.
 */
export function showView(path, options) {
  if (!switching) switching = swap(path, options).finally(() => { switching = null; });
  return switching;
}

async function swap(path, { resume = false } = {}) {
  const url = new URL(path, location.href);
  const target = url.pathname + url.search + url.hash;
  if (url.origin !== location.origin || !VIEW_PATH.test(target)) throw stay(`${path} is not a view`);
  const id = viewIdOf(url.pathname);
  // Asked for at "/" with a header a plain visit cannot send (the OS has no address of its own, server/app.js). The
  // query only keeps it apart from the landing page in any cache on the way; the server ignores it.
  let res;
  try {
    res = await fetch(`/?p=${id}`, { credentials: 'same-origin', cache: 'no-store', headers: { accept: 'text/html', 'x-awx-view': id } });
  } catch (err) { throw stay(`${target}: ${err.message}`); }
  // 503 is the maintenance notice, which is shown like a view (a reload tries again).
  if ((!res.ok && res.status !== 503) || !/text\/html/.test(res.headers.get('content-type') || '')) throw stay(`${target}: HTTP ${res.status}`);
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  // The app asked for, not something else a cache in between kept for this address (such as the landing page).
  if (res.ok && doc.documentElement.dataset.view !== id) throw stay(`${target}: got "${doc.documentElement.dataset.view || 'another page'}" instead`);

  // Only the view's own scripts run: its theme script, then its app. Anything else in the page is ignored.
  const src = (sel) => { const s = doc.querySelector(sel); return s ? new URL(s.getAttribute('src'), location.href).href : ''; };
  const preboot = src('script[data-page-preboot]');
  const entry = src('script[data-page-entry]');
  const hash = resume && location.hash ? location.hash : url.hash;
  if (!atRoot) { remember(target); session.set(GO_KEY, '1'); location.assign('/'); return new Promise(() => {}); }
  // Another app (or the maintenance notice) is on screen, the app already ran in this page, or the view comes from a
  // newer release than this page: a fresh page load brings it up cleanly, with nothing of the old one left over.
  const fromApp = document.documentElement.dataset.view !== 'xds';
  if (fromApp || (entry && started.has(entry)) || (RELEASE && releaseOf(entry) && releaseOf(entry) !== RELEASE)) return reloadInto(target, hash);
  remember(target);
  window.dispatchEvent(new CustomEvent('awx:view-leave', { detail: { to: target } }));

  // The old view steps aside (in the new view's colour) before the new styles arrive: left in place, the whole XDS
  // Global page was laid out again under the OS's styles just before being thrown away, ~150 ms of a ~750 ms switch.
  window.scrollTo(0, 0); // now, while the old layout is still current and this costs nothing
  document.documentElement.style.background = doc.querySelector('meta[name="theme-color"]')?.content || '';
  document.body.style.display = 'none';

  // Head: the new view's styles go in first. Its module hints go in once they have loaded: compiling 40-odd modules
  // in advance kept this page too busy to notice the styles had arrived.
  const old = [...document.head.children].filter((el) => !el.matches('meta[charset]'));
  const sheets = [];
  const rest = [];
  for (const el of doc.head.children) {
    if (el.matches('meta[charset], script')) continue;
    (el.matches('link[rel~="stylesheet"]') ? sheets : rest).push(document.importNode(el, true));
  }
  document.head.append(...sheets);
  await Promise.all(sheets.map(loaded));
  document.head.append(...rest);
  for (const el of old) el.remove();

  // Page: the view's attributes (its theme, which view this is) and starting elements replace the old ones (which also
  // clears the stand-in colour and shows the page again).
  document.body.replaceChildren(...[...doc.body.childNodes].filter((n) => !(n.nodeType === 1 && /^(SCRIPT|NOSCRIPT)$/.test(n.tagName))).map((n) => document.importNode(n, true)));
  copyAttributes(doc.documentElement, document.documentElement);
  copyAttributes(doc.body, document.body);
  if (location.hash !== hash) history.replaceState(history.state, '', `/${location.search}${hash}`);

  // Scripts: the theme script first (as in a page load), then the app.
  if (preboot) await runClassic(preboot);
  if (entry) { started.add(entry); await import(entry); }
  session.set(RELOAD_KEY, '');
}

/** Tells the person, without leaving the app, that it could not open another one. */
function couldNotOpen() {
  import('./ui.js').then(({ toast }) => toast('Could not open that', { body: 'Check the connection and try again.', type: 'err' })).catch(() => {});
}

/**
 * Opens an app address. The apps only run inside the XDS Global page: while one is open in place this switches to the
 * other, and from anywhere else in charge of the tab it goes there and the app comes up as after a reload. Inside an
 * OS window (a frame) the frame simply loads it.
 */
export function go(path) {
  const url = new URL(path, location.href);
  if (url.origin !== location.origin) { location.assign(url.href); return; }
  const target = url.pathname + url.search + url.hash;
  if (inPlace()) {
    if (url.pathname === '/') {
      // Back to XDS Global. Only the #part differs from this address, which would not load a page: reload instead.
      forgetView();
      if (url.search === location.search) { history.replaceState(history.state, '', url.href); location.reload(); } else location.assign(url.href);
      return;
    }
    showView(target).catch((err) => {
      if (err?.stayed) { couldNotOpen(); return; } // nothing changed: stay in the app that is open
      forgetView();
      location.assign('/');
    });
    return;
  }
  if (isTop && VIEW_PATH.test(target)) { remember(target); session.set(GO_KEY, '1'); location.assign('/'); return; }
  location.assign(url.href);
}

// Plain clicks on links to an app (or, from an app open in place, back to "/") go through go(), so the app opens
// inside the XDS Global page and the address bar stays put. Links to the OS point at "/" with data-app="os" (it has no
// address of its own), so even a copied or middle-clicked one only ever leads to the landing page.
if (isTop) {
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
    if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
    if (a.dataset.app && VIEW_PATH.test(`/${a.dataset.app}`)) { e.preventDefault(); go(`/${a.dataset.app}`); return; }
    if (a.getAttribute('href').startsWith('#')) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin) return;
    if (!VIEW_PATH.test(url.pathname) && !(inPlace() && url.pathname === '/')) return;
    e.preventDefault();
    go(url.href);
  });
}
