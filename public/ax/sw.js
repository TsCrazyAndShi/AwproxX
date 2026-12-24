/* AWprox engine service worker, registered as /ax/sw.js (scope /ax/, direct pages), and as /axt/sw.js and /axi/sw.js (the same
 * file, scopes /axt/ and /axi/, pages through Tor and I2P). The server puts public/sw-block.js, the ad blocker, in front of it.
 * A page at /ax/~<origin>/ also asks for other addresses: absolute ones on other sites, and site-root ones like /api/x, which the
 * browser resolves against AWprox's own address. Each of those is sent to <this worker's scope>~<the right origin>/... instead, so
 * it goes through the engine on the server (server/awx-engine.js), and a Tor or I2P page's requests all stay there. What the
 * server can no longer see in such a request (what it is for, which site asked) goes along in x-awx-* headers.
 * Known ad and tracker hosts are answered here when ad blocking is on. */
/* global AwxBlock */
const enc = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const dec = (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
const ROOT = new URL(self.registration.scope).pathname; // "/ax/", "/axt/" or "/axi/"
const ADDRESS = /^\/ax[ti]?\/(~?)([A-Za-z0-9_-]+)(\/[^?]*)?$/; // "~": the page's scripts read the site's own address (server/awx-engine.js)
const FILES = /^\/ax\/(?:rt\.js|worker\.js|host|enter)$/; // the engine's own
// What a browser saves instead of showing it, also when the answer does not ask for that.
const SAVED = /^\s*(?:application\/(?!(?:pdf|json|xml|(?:x-)?javascript|ecmascript|[\w.-]+\+(?:xml|json))\b)|binary\/|font\/)/i;

/** What an engine address on this site (direct or through Tor) stands for: { url, mark }, or null. */
function realOf(href) {
  try {
    const u = new URL(href);
    const m = u.origin === location.origin && ADDRESS.exec(u.pathname);
    return m ? { url: new URL(dec(m[2]) + (m[3] || '/') + u.search), mark: m[1] } : null;
  } catch { return null; }
}

const opened = new Map(); // client id -> the address its page opened at (Chrome keeps that, whatever the page shows now)
const sites = new Map(); // an address a page in a frame shows -> what it stands for, for the blank frames that page makes
const setOut = new Map(); // a page load that is sent on -> the address it set out for
const asks = new Map(); // a page that wants a name and password -> 1: the browser has to load it itself, 2: it did
// shortcut: these maps only grow while this worker runs (Chrome stops it when idle), about 100 bytes an entry; cap them
// if hours of nonstop browsing ever show memory growth.

/** The page that made a request, as { url, mark }, or null when no engine page made it. */
async function pageOf(event) {
  const { referrer } = event.request;
  const page = realOf(referrer);
  if (page) return page;
  // A page whose scripts are not changed shows the site's own path on AWprox's address while it is in a frame (public/ax/rt.js):
  // the Referer has the path, and the address the page opened at has the site.
  const id = event.clientId;
  if (id && !opened.has(id)) opened.set(id, (await self.clients.get(id))?.url || '');
  const start = realOf(opened.get(id) || '');
  const site = start || sites.get(referrer);
  const shown = referrer ? new URL(referrer) : null;
  if (!site || shown?.origin !== location.origin) return start;
  sites.set(referrer, site);
  return { url: new URL(site.url.origin + shown.pathname + shown.search), mark: site.mark };
}

/** fetch() for a line that drops for a moment (a school's Wi-Fi, a tunnel that starts again): what only reads is asked for up to twice more. */
async function load(what, init) {
  const { method, signal } = init || what;
  for (const wait of [400, 1500]) {
    try { return await fetch(what, init); } catch (err) { if (!/^(?:GET|HEAD)$/.test(method) || signal.aborted) throw err; }
    await new Promise((done) => { setTimeout(done, wait); });
  }
  return fetch(what, init);
}

/** The headers of a request this worker sends on. The browser calls each of those "empty", so what it is for goes along: the server changes scripts and guards workers by that. */
function labelled(request) {
  const headers = new Headers(request.headers);
  headers.set('x-awx-dest', request.destination || 'empty');
  headers.set('x-awx-mode', request.mode);
  return headers;
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  // The browser asks for a page at once instead of waiting for this worker to wake up, and tells the server so in a header.
  await self.registration.navigationPreload?.enable().catch(() => {});
  await self.clients.claim();
})()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (!/^https?:$/.test(url.protocol)) return;
  const own = url.origin === location.origin;
  if (own && FILES.test(url.pathname)) return;
  const here = own && url.pathname.startsWith(ROOT) && Boolean(realOf(url.href)); // already an engine address of this worker's kind
  const blocked = here && AwxBlock.blockedUrl(realOf(url.href)?.url.href);
  const again = () => load(/^(?:GET|HEAD)$/.test(request.method) ? new Request(request, { mode: 'cors', headers: labelled(request), referrer: request.referrer }) : request);
  if (request.mode === 'navigate') {
    const page = url.href.split('#')[0];
    if (asks.get(page) === 1) asks.set(page, 2); // left to the browser: only for a page it loads itself does it ask
    else event.respondWith(open(event, blocked));
  }
  else if (!here) event.respondWith(send(event, url));
  else if (blocked) event.respondWith(AwxBlock.enabled().then((on) => (on ? AwxBlock.answer(request) : again())));
  else if (/^(?:GET|HEAD)$/.test(request.method)) event.respondWith(again());
});

/** Whether a request takes its cookies along, by the browser's own rule: a script can ask for "same-origin" or "omit". */
const anonymous = (request, same) => request.credentials === 'omit' || (request.credentials === 'same-origin' && !same);

/** A page. The server has to know that this worker has it: what the page loads is routed here, so its addresses can stay. */
async function open(event, blocked) {
  const { request } = event;
  if (blocked && (await AwxBlock.enabled())) return answered(event, AwxBlock.answer(request));
  const early = await Promise.resolve(event.preloadResponse).catch(() => null);
  if (early) return answered(event, early);
  const headers = new Headers(request.headers);
  headers.set('x-awx-worker', '1');
  headers.set('x-awx-dest', request.destination || 'document');
  headers.set('x-awx-mode', 'navigate');
  // A redirect goes back to the browser as it is, so the page ends up with its own address.
  const init = { method: request.method, headers, credentials: 'same-origin', redirect: 'manual', referrer: request.referrer, cache: request.cache, signal: request.signal };
  if (request.method !== 'GET' && request.method !== 'HEAD') init.body = await request.blob();
  return answered(event, await load(request.url, init));
}

/** The answer to a page load, on its way to the browser. */
function answered(event, res) {
  const { request, resultingClientId: id } = event; // the same all the way, however often it is sent on
  const first = setOut.get(id) || request.url;
  if (res.type === 'opaqueredirect') { if (id) setOut.set(id, first); } else setOut.delete(id);
  const page = request.url.split('#')[0];
  if (res.status === 401 && res.headers.has('www-authenticate') && request.method === 'GET' && !asks.has(page)) {
    asks.set(page, 1);
    return Response.redirect(request.url);
  }
  asks.delete(page);
  event.waitUntil(tellSaved(request, res, first));
  return res;
}

/** A page load that brings no page: a file to save, or nothing at all (204). No page will ever say so, so AWprox hears it from here (by public/ax/host.js). */
async function tellSaved(request, res, first) {
  const said = res.headers.get('content-disposition') || '';
  const real = realOf(request.url);
  const nothing = res.status === 204 || res.status === 205;
  if (!real || !res.ok || !(nothing || /^\s*attachment/i.test(said) || SAVED.test(res.headers.get('content-type') || ''))) return;
  const plain = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const name = plain(/filename\*\s*=\s*utf-8''([^;\s]+)/i.exec(said)?.[1] || '') || /filename\s*=\s*"?([^";]+)/i.exec(said)?.[1] || plain(real.url.pathname.split('/').pop()) || real.url.hostname;
  const news = { awx: 'download', nothing, first: realOf(first)?.url.href, url: real.url.href, name, size: Number(res.headers.get('content-length')) || 0 };
  for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) if (new URL(c.url).pathname === '/ax/host') c.postMessage(news);
}

async function send(event, url) {
  const { request } = event;
  const page = await pageOf(event);
  const own = url.origin === location.origin;
  if (own && !page) return fetch(request); // not from an engine page
  // An engine address of the other kind (direct from a Tor page, or the other way) is sent this worker's way.
  // "../x" on a site's front page leads out of its engine address; a browser stays at the top.
  const target = own ? realOf(url.href)?.url || new URL(page.url.origin + (url.pathname.startsWith(ROOT) ? url.pathname.slice(ROOT.length - 1) : url.pathname) + url.search) : url;
  if (AwxBlock.blockedUrl(target.href) && (await AwxBlock.enabled())) return AwxBlock.answer(request);
  const same = !page || target.origin === page.url.origin;
  const mark = page ? page.mark : '~';
  const headers = labelled(request);
  if (page) headers.set('x-awx-from', page.url.origin);
  if (anonymous(request, same)) headers.set('x-awx-cookies', 'no');
  // The Referer the site would have seen: the full page address on the same site, only its origin on another one.
  const policy = request.referrerPolicy;
  const whole = same || policy === 'unsafe-url' || policy === 'no-referrer-when-downgrade';
  const referrer = !page || policy === 'no-referrer' || (policy === 'same-origin' && !same) ? '' : `${ROOT}${mark}${enc(page.url.origin)}${whole ? page.url.pathname + page.url.search : '/'}`;
  const init = {
    method: request.method, headers, credentials: 'same-origin', redirect: request.redirect === 'manual' ? 'manual' : 'follow', referrer,
    cache: request.cache === 'only-if-cached' ? 'force-cache' : request.cache, keepalive: request.keepalive, signal: request.signal,
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') init.body = await request.blob();
  return load(`${ROOT}${mark}${enc(target.origin)}${target.pathname}${target.search}`, init);
}
