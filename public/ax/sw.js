/* AWprox engine service worker, registered by public/js/proxy/runtime.js as /ax/sw.js (scope /ax/, direct pages), and as
 * /axt/sw.js and /axi/sw.js (the same file, scopes /axt/ and /axi/, pages through Tor and I2P). A page at /ax/<origin>/ also asks for other addresses:
 * absolute ones on other sites, and site-root ones like /api/x, which the browser resolves against AWprox's own address.
 * Each of those is sent to <this worker's scope><the right origin>/... instead, so it goes through the engine on the
 * server (server/awx-engine.js), and a Tor or I2P page's requests all stay there. Known ad and tracker hosts are answered here
 * when ad blocking is on (public/sw-block.js). */
importScripts('/sw-block.js'); // defines AwxBlock

const enc = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const dec = (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
const ROOT = new URL(self.registration.scope).pathname; // "/ax/", "/axt/" or "/axi/"
const ADDRESS = /^\/ax[ti]?\/([A-Za-z0-9_-]+)(\/[^?]*)?/;
const FILES = /^\/ax\/(?:rt|cookies)\.js$/; // the engine's own scripts, which every engine page loads

/** The real URL behind an engine address on this site (direct or through Tor), or null. */
function realOf(href) {
  try {
    const u = new URL(href);
    const m = u.origin === location.origin && ADDRESS.exec(u.pathname);
    return m ? new URL((m[2] || '/') + u.search, dec(m[1])) : null;
  } catch { return null; }
}

const opened = new Map(); // client id -> the address its page opened at (Chrome keeps that, whatever the page shows now)
const sites = new Map(); // an address a page in a frame shows -> its site, for the blank frames that page makes
// shortcut: both maps only grow while this worker runs (Chrome stops it when idle), about 100 bytes an entry; cap them
// if hours of nonstop browsing ever show memory growth.

/** The real address of the page that made a request, or null when no engine page made it. */
async function pageOf(event) {
  const { referrer } = event.request;
  const page = realOf(referrer);
  if (page) return page;
  // Inside a frame a page shows the site's own path on AWprox's address (public/ax/rt.js): the Referer has the path, and
  // the address the page opened at has the site.
  const id = event.clientId;
  if (id && !opened.has(id)) opened.set(id, (await self.clients.get(id))?.url || '');
  const start = realOf(opened.get(id) || '');
  const site = start?.origin || sites.get(referrer);
  const shown = referrer ? new URL(referrer) : null;
  if (!site || shown?.origin !== location.origin) return start;
  sites.set(referrer, site);
  return new URL(shown.pathname + shown.search, site);
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (!/^https?:$/.test(url.protocol)) return;
  const own = url.origin === location.origin;
  if (own && FILES.test(url.pathname)) return;
  if (own && url.pathname.startsWith(ROOT)) {
    const real = realOf(url.href); // already an engine address of this worker's kind: only ad blocking applies
    if (real && AwxBlock.blockedUrl(real.href)) event.respondWith(AwxBlock.enabled().then((on) => (on ? AwxBlock.answer(event.request) : fetch(event.request))));
    return;
  }
  event.respondWith(send(event, url));
});

async function send(event, url) {
  const { request } = event;
  const page = await pageOf(event);
  const own = url.origin === location.origin;
  if (own && !page) return fetch(request); // not from an engine page
  // An engine address of the other kind (direct from a Tor page, or the other way) is sent this worker's way.
  const target = own ? realOf(url.href) || new URL(url.pathname + url.search, page.origin) : url;
  if (AwxBlock.blockedUrl(target.href) && (await AwxBlock.enabled())) return AwxBlock.answer(request);
  // The Referer the site would have seen: the full page address on the same site, only its origin on another one.
  const referrer = !page || request.referrerPolicy === 'no-referrer' ? '' : `${ROOT}${enc(page.origin)}${target.origin === page.origin ? page.pathname + page.search : '/'}`;
  const init = { method: request.method, headers: request.headers, credentials: 'same-origin', redirect: request.redirect === 'manual' ? 'manual' : 'follow', referrer, signal: request.signal };
  if (request.method !== 'GET' && request.method !== 'HEAD') init.body = await request.blob();
  return fetch(`${ROOT}${enc(target.origin)}${target.pathname}${target.search}`, init);
}
