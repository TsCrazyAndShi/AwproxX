/* AWprox engine service worker, registered by public/js/proxy/runtime.js twice: as /ax/sw.js (scope /ax/, direct pages) and
 * as /axt/sw.js (the same file, scope /axt/, pages through Tor). A page at /ax/<origin>/ also asks for other addresses:
 * absolute ones on other sites, and site-root ones like /api/x, which the browser resolves against AWprox's own address.
 * Each of those is sent to <this worker's scope><the right origin>/... instead, so it goes through the engine on the
 * server (server/awx-engine.js), and a Tor page's requests all stay on Tor. Known ad and tracker hosts are answered here
 * when ad blocking is on (public/sw-block.js). */
importScripts('/sw-block.js'); // defines AwxBlock

const enc = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const dec = (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
const ROOT = new URL(self.registration.scope).pathname; // "/ax/" or "/axt/"
const ADDRESS = /^\/axt?\/([A-Za-z0-9_-]+)(\/[^?]*)?/;
const FILES = /^\/ax\/(?:rt|cookies)\.js$/; // the engine's own scripts, which every engine page loads

/** The real URL behind an engine address on this site (direct or through Tor), or null. */
function realOf(href) {
  try {
    const u = new URL(href);
    const m = u.origin === location.origin && ADDRESS.exec(u.pathname);
    return m ? new URL((m[2] || '/') + u.search, dec(m[1])) : null;
  } catch { return null; }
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
  // The page that asked: from the Referer when it is a full engine address, else from the page (client) itself.
  let page = realOf(request.referrer);
  if (!page && event.clientId) page = realOf((await self.clients.get(event.clientId))?.url || '');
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
