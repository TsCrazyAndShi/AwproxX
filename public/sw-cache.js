/* AWprox X asset cache (runs in the service worker).
 * Responses made by a service worker never reach the browser's HTTP cache, so without this every proxied script, style,
 * image and font is downloaded AND rewritten again on every load. This keeps the finished, rewritten copy.
 * It follows HTTP rules: only GET requests for those four kinds of file, only 200s that the site itself marks cacheable,
 * and never anything no-store, no-cache, private, or varying by cookie or login. Pages and API calls are never stored. */
(function (root) {
  const VERSION = root.__awxAssetVersion || 'dev';
  const NAME = `awx-assets-${VERSION}`;
  const CONTROL = 'awx-assets-control';
  const MAX_ENTRY = 6 * 1048576;
  const MAX_BYTES = 256 * 1048576;
  const MAX_ENTRIES = 4000;
  const MAX_FRESH = 7 * 86400000;
  const HEURISTIC_MAX = 86400000;
  const KINDS = ['script', 'style', 'image', 'font'];
  const SJ_TOKEN = '/~/sj/__awxframe__/';
  const stats = { hits: 0, misses: 0, stored: 0 };

  function parseCacheControl(value) {
    const out = {};
    for (const part of String(value || '').toLowerCase().split(',')) {
      const [k, v] = part.trim().split('=');
      if (!k) continue;
      out[k] = v === undefined ? true : Number(String(v).replace(/"/g, ''));
    }
    return out;
  }

  /** How long a response may be reused: { fresh, swr } in ms, or null when it must not be stored. */
  function lifetime(h, now) {
    const cc = parseCacheControl(h.get('cache-control'));
    if (cc['no-store'] || cc['no-cache'] || cc.private) return null;
    const vary = String(h.get('vary') || '').toLowerCase().split(',').map((x) => x.trim());
    if (vary.some((x) => x === '*' || x === 'cookie' || x === 'authorization')) return null;
    const age = Math.max(0, Number(h.get('age')) || 0) * 1000;
    const date = Date.parse(h.get('date') || '') || now;
    let fresh = 0;
    if (Number.isFinite(cc['max-age'])) fresh = cc['max-age'] * 1000 - age;
    else if (h.get('expires')) fresh = (Date.parse(h.get('expires')) || 0) - date - age;
    else if (h.get('last-modified')) fresh = Math.min(((date - (Date.parse(h.get('last-modified')) || date)) * 0.1), HEURISTIC_MAX) - age;
    if (!(fresh > 0)) return null;
    const swr = Number.isFinite(cc['stale-while-revalidate']) ? cc['stale-while-revalidate'] * 1000 : 0;
    return { fresh: Math.min(fresh, MAX_FRESH), swr: Math.min(swr, MAX_FRESH) };
  }

  /** The cache key for a proxied address. Scramjet's per-tab prefix is removed so every tab shares one copy. */
  function keyFor(href, kind, destination, mode) {
    const u = new URL(href);
    if (kind === 'sj') {
      const parts = u.pathname.split('/'); // ['', '~', 'sj', controller, frame, ...rest]
      if (parts.length < 6 || parts[1] !== '~' || parts[2] !== 'sj') return null;
      const prefix = `/${parts.slice(1, 5).join('/')}/`;
      return { prefix, url: `${u.origin}/__awx_assets/sj/${destination}/${mode}/${parts.slice(5).join('/')}${u.search}` };
    }
    return { prefix: '', url: `${u.origin}/__awx_assets/uv/${destination}/${mode}${u.pathname}${u.search}` };
  }

  const readable = (req) => req.method === 'GET' && KINDS.includes(req.destination) && !req.headers.has('range') && req.cache !== 'no-store';
  const mayReuse = (req) => req.cache !== 'reload' && req.cache !== 'no-cache';

  // Settings > Performance can turn the cache off; an open incognito tab pauses writing. Both live in Cache Storage so they
  // survive this worker being stopped and restarted by the browser.
  let flags = { at: 0, off: false, pauseUntil: 0 };
  async function readFlags() {
    if (Date.now() - flags.at < 1500) return flags;
    const next = { at: Date.now(), off: false, pauseUntil: 0 };
    try {
      const c = await caches.open(CONTROL);
      next.off = Boolean(await c.match('/__awx_assets/off'));
      const p = await c.match('/__awx_assets/pause');
      if (p) next.pauseUntil = Number(await p.text()) || 0;
    } catch { /* storage unavailable: behave as if nothing is set */ }
    flags = next;
    return flags;
  }

  let storedSinceTrim = 0;
  let trackedBytes = null;
  async function trim(cache) {
    const keys = await cache.keys();
    if (trackedBytes === null) {
      trackedBytes = 0;
      for (const k of keys) { const r = await cache.match(k); trackedBytes += Number(r?.headers.get('x-awx-size')) || 0; }
    }
    let excess = keys.length - MAX_ENTRIES;
    for (const k of keys) {
      if (excess <= 0 && trackedBytes <= MAX_BYTES) break;
      const r = await cache.match(k);
      trackedBytes -= Number(r?.headers.get('x-awx-size')) || 0;
      await cache.delete(k);
      excess--;
    }
  }

  /**
   * Reads a response into a Blob, which the browser keeps itself, so storing it never copies the file through this
   * worker's JavaScript (that copying used to cost ~150 ms of worker time on a script-heavy page, time every other
   * proxied file waited for). A file of unknown length is read piece by piece and abandoned as soon as it passes the
   * size limit, so an endless stream (such as a live camera image) is never kept.
   */
  async function readCapped(response, finite) {
    if (!response.body) return new Blob([]);
    if (finite) { const blob = await response.blob(); return blob.size > MAX_ENTRY ? null : blob; }
    const reader = response.body.getReader();
    const parts = [];
    let total = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_ENTRY) { reader.cancel().catch(() => {}); return null; }
      parts.push(value);
    }
    return new Blob(parts);
  }

  async function store(cache, keyInfo, response, destination, kind) {
    const now = Date.now();
    if (response.status !== 200) return;
    const life = lifetime(response.headers, now);
    if (!life) return;
    if ((Number(response.headers.get('content-length')) || 0) > MAX_ENTRY) return;
    const f = await readFlags();
    if (f.off || now < f.pauseUntil) return;
    // Scripts and styles were already read whole by the engine to rewrite them; anything with a stated length ends.
    const text = destination === 'script' || destination === 'style';
    let body = await readCapped(response, text || response.headers.has('content-length'));
    if (!body) return;
    const headers = new Headers(response.headers);
    for (const h of ['content-length', 'content-encoding', 'transfer-encoding', 'vary']) headers.delete(h);
    if (kind === 'sj' && text) {
      const source = await body.text();
      if (source.includes(keyInfo.prefix)) { body = source.split(keyInfo.prefix).join(SJ_TOKEN); headers.set('x-awx-frame', '1'); }
    }
    headers.set('x-awx-expires', String(now + life.fresh));
    headers.set('x-awx-stale', String(now + life.fresh + life.swr));
    const size = typeof body === 'string' ? body.length : body.size;
    headers.set('x-awx-size', String(size));
    await cache.put(keyInfo.url, new Response(body, { status: 200, statusText: response.statusText, headers }));
    stats.stored++;
    if (trackedBytes !== null) trackedBytes += size;
    if (++storedSinceTrim >= 60 || (trackedBytes !== null && trackedBytes > MAX_BYTES)) { storedSinceTrim = 0; await trim(cache); }
  }

  async function materialize(hit, keyInfo) {
    if (hit.headers.get('x-awx-frame') !== '1') return hit;
    const text = await hit.text();
    return new Response(text.split(SJ_TOKEN).join(keyInfo.prefix), { status: 200, statusText: hit.statusText, headers: hit.headers });
  }

  /** Answers a proxied request from the cache when allowed; otherwise runs the engine and keeps the result if it may. */
  async function serve(event, kind, run) {
    const req = event.request;
    if (!readable(req)) return run();
    let cache; let info;
    try {
      if ((await readFlags()).off) return run();
      info = keyFor(req.url, kind, req.destination, req.mode);
      if (!info) return run();
      cache = await open();
      if (mayReuse(req)) {
        const hit = await cache.match(info.url);
        if (hit) {
          const now = Date.now();
          const fresh = now < Number(hit.headers.get('x-awx-expires'));
          const usable = fresh || now < Number(hit.headers.get('x-awx-stale'));
          if (usable) {
            stats.hits++;
            const answer = await materialize(hit, info);
            if (!fresh) event.waitUntil(run().then((r) => store(cache, info, r, req.destination, kind)).catch(() => {})); // serve now, refresh behind it
            return answer;
          }
          event.waitUntil(cache.delete(info.url).catch(() => {}));
        }
      }
    } catch {
      return run(); // the cache must never be able to break a page
    }
    stats.misses++;
    const res = await run();
    try { event.waitUntil(store(cache, info, res.clone(), req.destination, kind).catch(() => {})); } catch { /* could not keep it: fine */ }
    return res;
  }

  // The page tells the worker when a setting changed or the cache was emptied, so it does not wait for its own refresh.
  if (typeof addEventListener === 'function') {
    addEventListener('message', (e) => {
      if (e.data?.type === 'awx:assets-flags') flags = { at: 0, off: false, pauseUntil: 0 };
      if (e.data?.type === 'awx:assets-cleared') { trackedBytes = null; opened = null; }
    });
  }

  /** Removes caches left by older engine versions. */
  // Opened once and reused: opening Cache Storage for every request costs a round trip to the browser each time.
  let opened = null;
  function open() {
    if (!opened) { opened = caches.open(NAME); opened.catch(() => { opened = null; }); }
    return opened;
  }

  async function cleanOld() {
    for (const n of await caches.keys()) if (n.startsWith('awx-assets-') && n !== NAME && n !== CONTROL) await caches.delete(n);
  }

  const api = { NAME, CONTROL, stats, serve, cleanOld, parseCacheControl, lifetime, keyFor };
  root.AwxAssets = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
