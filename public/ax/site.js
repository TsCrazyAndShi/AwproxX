/* AWprox engine, inside pages (public/ax/rt.js) and workers: every website shares one address, so what a site keeps in the
 * browser is kept under its own name here. localStorage, IndexedDB, caches, broadcast channels, locks and private files of one
 * site are out of another's way, and a site that clears its storage clears only its own. (Sites on one address could still
 * reach each other's on purpose; this keeps them from doing it by accident.) Also here, for both: WebSockets, which the engine's
 * worker never sees, and how workers are started. */
(function (out) {
  const enc = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const dec = (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const ADDRESS = /^\/(ax[ti]?)\/(~?)([A-Za-z0-9_-]+)(\/.*)?$/;

  /** Where a page or worker at an engine address belongs: { web, root, mark, site } (see below), or null. */
  const place = (l) => { const m = /^\/ax[ti]?\/~?aHR0c/.test(l.pathname) && ADDRESS.exec(l.pathname); return m ? { web: l.origin, root: `/${m[1]}/`, mark: m[2], site: dec(m[3]) } : null; }; // "aHR0c": http in base64

  /**
   * What an address means to a page, and where the engine keeps it. `at`: { web (this address's origin), root ("/ax/", "/axt/" or
   * "/axi/"), mark ("~" or ""), site (the website's origin) }; it can change. `base()`: what relative addresses count from.
   */
  function addresses(at, base) {
    /** The real URL: an engine address is decoded, and a plain path on this address belongs to the page's own site. */
    const real = (href) => {
      const u = new URL(String(href), base());
      if (u.origin !== at.web || !/^https?:$/.test(u.protocol)) return u; // blob: addresses carry this origin too
      const m = place(u) && ADDRESS.exec(u.pathname);
      if (!m && u.pathname.startsWith(at.root)) u.pathname = u.pathname.slice(at.root.length - 1); // "../x" on a site's front page: a browser stays at the top
      return new URL((m ? dec(m[3]) + (m[4] || '/') : at.site + u.pathname) + u.search + (/#.*/.exec(u.href)?.[0] || '')); // "#" alone counts too: it stays on the page
    };
    /** The engine address (a whole one: a page's <base> would send a path elsewhere); blob:, data:, javascript: and the like stay. */
    const to = (href) => {
      let u;
      try { u = real(href); } catch { return href; }
      return /^https?:$/.test(u.protocol) ? `${at.web}${at.root}${at.mark}${enc(u.origin)}${u.pathname}${u.search}${u.hash}` : href;
    };
    return { real, to };
  }

  /** Takes something away that the browser has: a site asks "is there one?" before it uses it. */
  const hide = (self, name) => { delete self[name]; if (name in self) Object.defineProperty(self, name, { configurable: true, value: undefined }); };
  const accessor = (proto, name) => proto && Object.getOwnPropertyDescriptor(proto, name)?.get;

  /** Storage of its own for this window or worker. */
  function isolate(self, at) {
    const mark = () => `${at.site}|`;
    const cut = (names) => names.filter((n) => n.startsWith(mark())).map((n) => n.slice(mark().length));
    const named = (proto, method, change) => { const native = proto?.[method]; if (native) proto[method] = change(native); };
    const shortName = (proto) => { const get = accessor(proto, 'name'); if (get) Object.defineProperty(proto, 'name', { configurable: true, enumerable: true, get() { const n = get.call(this); return n.startsWith(mark()) ? n.slice(mark().length) : n; } }); };

    webStorage(self, mark, cut);

    const F = self.IDBFactory?.prototype;
    for (const m of ['open', 'deleteDatabase']) named(F, m, (native) => function (name, ...rest) { return native.call(this, mark() + name, ...rest); });
    named(F, 'databases', (native) => async function () { const list = await native.call(this); return list.filter((d) => d.name.startsWith(mark())).map((d) => ({ ...d, name: d.name.slice(mark().length) })); });
    shortName(self.IDBDatabase?.prototype);

    const C = self.CacheStorage?.prototype;
    const keys = C?.keys;
    for (const m of ['open', 'has', 'delete']) named(C, m, (native) => function (name) { return native.call(this, mark() + name); });
    named(C, 'keys', (native) => async function () { return cut(await native.call(this)); });
    named(C, 'match', (native) => async function (request, options) {
      for (const cacheName of options?.cacheName != null ? [mark() + options.cacheName] : (await keys.call(this)).filter((n) => n.startsWith(mark()))) {
        const hit = await native.call(this, request, { ...options, cacheName });
        if (hit) return hit;
      }
      return undefined;
    });

    if (self.BroadcastChannel) {
      self.BroadcastChannel = new Proxy(self.BroadcastChannel, { construct: (T, [name], N) => Reflect.construct(T, [mark() + name], N) });
      shortName(self.BroadcastChannel.prototype);
    }
    const L = self.LockManager?.prototype;
    named(L, 'request', (native) => function (name, ...rest) { return native.call(this, mark() + name, ...rest); });
    named(L, 'query', (native) => async function () {
      const all = await native.call(this); const own = (list) => list.filter((l) => l.name.startsWith(mark())).map((l) => ({ ...l, name: l.name.slice(mark().length) }));
      return { held: own(all.held), pending: own(all.pending) };
    });
    named(self.StorageManager?.prototype, 'getDirectory', (native) => async function () { return (await native.call(this)).getDirectoryHandle(enc(at.site), { create: true }); });
    // Shows cookies by AWprox's names (public/ax/cookies.js); without it sites use document.cookie, which is right.
    hide(self, 'cookieStore');
  }

  /** localStorage and sessionStorage: the page gets a view of the browser's own that adds and removes the site's mark. */
  function webStorage(self, mark, cut) {
    const P = self.Storage?.prototype;
    if (!P) return;
    const { getItem, setItem, removeItem, clear, key } = P;
    const size = accessor(P, 'length');
    const real = new WeakMap(); // view -> the browser's own
    const names = (r) => { const list = []; for (let i = 0, n = size.call(r); i < n; i++) list.push(key.call(r, i)); return cut(list); };
    const both = (own, native) => function (...a) { const r = real.get(this); return r ? own(r, ...a) : native.apply(this, a); };
    P.getItem = both((r, k) => getItem.call(r, mark() + k), getItem);
    P.setItem = both((r, k, v) => setItem.call(r, mark() + k, v), setItem);
    P.removeItem = both((r, k) => removeItem.call(r, mark() + k), removeItem);
    P.key = both((r, i) => names(r)[i] ?? null, key);
    P.clear = both((r) => { for (const k of names(r)) removeItem.call(r, mark() + k); }, clear);
    Object.defineProperty(P, 'length', { configurable: true, enumerable: true, get: both((r) => names(r).length, size) });

    const view = (r) => {
      const inherited = (k) => typeof k === 'symbol' || k in P;
      const read = (k) => getItem.call(r, mark() + k);
      const v = new Proxy(Object.create(P), {
        get: (_t, k) => (inherited(k) ? Reflect.get(P, k, v) : read(k) ?? undefined),
        set: (_t, k, value) => { if (typeof k !== 'symbol') setItem.call(r, mark() + k, value); return true; },
        defineProperty: (_t, k, d) => { setItem.call(r, mark() + k, d.value); return true; },
        has: (_t, k) => inherited(k) || read(k) !== null,
        deleteProperty: (_t, k) => { if (typeof k !== 'symbol') removeItem.call(r, mark() + k); return true; },
        ownKeys: () => names(r),
        getOwnPropertyDescriptor: (_t, k) => { const value = typeof k === 'symbol' ? null : read(k); return value === null ? undefined : { value, writable: true, enumerable: true, configurable: true }; },
      });
      real.set(v, r);
      return v;
    };
    const views = new Map();
    for (const name of ['localStorage', 'sessionStorage']) {
      const get = accessor(self, name) || accessor(self.Window?.prototype, name);
      if (get) Object.defineProperty(self, name, { configurable: true, enumerable: true, get() { const r = get.call(self); if (!views.has(r)) views.set(r, view(r)); return views.get(r); } });
    }
    // Another tab changed something: only the site's own changes are told, under the names it knows.
    const told = new WeakSet();
    self.addEventListener?.('storage', (e) => {
      if (told.has(e)) return;
      e.stopImmediatePropagation();
      if (e.key !== null && !e.key.startsWith(mark())) return;
      const own = new self.StorageEvent('storage', { key: e.key === null ? null : e.key.slice(mark().length), oldValue: e.oldValue, newValue: e.newValue, url: e.url });
      Object.defineProperty(own, 'storageArea', { value: views.get(e.storageArea) || null });
      told.add(own);
      self.dispatchEvent(own);
    }, true);
  }

  /** WebSockets go to the engine address of the same http(s) URL, where the site's cookies are; this page's origin goes along at the end of the query. */
  function sockets(self, at, { real }, base) {
    const ws = at.web.replace(/^http/, 'ws');
    const url = accessor(self.WebSocket?.prototype, 'url');
    if (!url) return;
    self.WebSocket = new Proxy(self.WebSocket, {
      construct(T, [address, protocols], N) {
        let u = new URL(String(address), base());
        if (`//${u.host}` === ws.replace(/^\w+:/, '')) u = real(`${at.web}${u.pathname}${u.search}`); // relative, or made from AWprox's own host: this site's
        const origin = `${/^(?:https|wss):$/.test(u.protocol) ? 'https' : 'http'}://${u.host}`;
        return Reflect.construct(T, [`${ws}${at.root}${at.mark}${enc(origin)}${u.pathname}${u.search}${u.search ? '&' : '?'}awx-from=${enc(at.site)}`, ...(protocols === undefined ? [] : [protocols])], N);
      },
    });
    Object.defineProperty(self.WebSocket.prototype, 'url', { configurable: true, enumerable: true, get() { const u = new URL(url.call(this)); const m = ADDRESS.exec(u.pathname); return m ? `${dec(m[3]).replace(/^http/, 'ws')}${m[4] || '/'}${u.search.replace(/[?&]awx-from=[\w-]*$/, '')}` : u.href; } });
    Object.defineProperty(self.WebSocket.prototype, 'constructor', { configurable: true, writable: true, value: self.WebSocket });
    // Straight to the website and not through any server of ours, so never from here.
    for (const name of ['WebTransport', 'WebSocketStream']) hide(self, name);
  }

  /**
   * Workers. One from a file starts at its engine address, and the server puts this file first in it (server/awx-engine.js); one from
   * a blob: or data: address gets it here. `keep()`: leave those as they are (a page whose scripts are not changed).
   */
  function workers(self, at, { to }, version, keep) {
    for (const name of ['Worker', 'SharedWorker']) {
      if (!self[name]) continue;
      self[name] = new Proxy(self[name], {
        construct(T, [url, ...rest], N) {
          let address = String(url);
          if (!/^\s*(?:blob|data):/i.test(address)) address = to(address);
          else if (!keep()) {
            try {
              const x = new self.XMLHttpRequest(); x.open('GET', address, false); x.send();
              const who = `self.__awxSite=${JSON.stringify(at)};`; const file = JSON.stringify(`${at.web}/ax/worker.js?${version}`);
              const start = rest[0]?.type === 'module' ? `import ${JSON.stringify(`data:text/javascript,${encodeURIComponent(who)}`)};import ${file};` : `${who}importScripts(${file});`;
              address = self.URL.createObjectURL(new self.Blob([start, x.responseText], { type: 'text/javascript' }));
            } catch { /* already revoked: the browser says so itself */ }
          }
          return Reflect.construct(T, [address, ...rest], N);
        },
      });
    }
  }

  /** The names scripts were changed to (public/ax/script.js), for a place where nothing but the address needs a stand-in. */
  function standIns(self, own, shown, linked) {
    self.$awxL = (v) => (v === own ? shown : v);
    self.$awxT = self.$awxP = (v) => v;
    const view = { get location() { return shown; }, get top() { return self.top; }, get parent() { return self.parent; } };
    self.$awxS = (v) => (v === self ? view : v);
    self.$awxI = linked;
    self.$awxM = 'postMessage';
    for (const [k, name] of [['l', 'location'], ['t', 'top'], ['p', 'parent']]) {
      Object.defineProperty(self.Object.prototype, `$awx_${k}`, { configurable: true, get() { return self.$awxL(this[name]); }, set(v) { if (v !== undefined) this[name] = v; } });
    }
  }

  /** Everything a worker needs. `given`: where it belongs, when its own address does not say (a blob: worker). */
  function worker(given) {
    const self = globalThis;
    const m = place(self.location);
    const at = m || given;
    if (self.__awx || !at) return;
    Object.defineProperty(self, '__awx', { value: at });
    const own = self.location;
    const base = () => (m ? own.href : `${at.site}/`);
    const go = addresses(at, base);
    isolate(self, at);
    sockets(self, at, go, base);
    workers(self, at, go, '__AWX_VERSION__', () => false);
    const u = m ? go.real(own.href) : null;
    const strict = at.root !== '/ax/'; // through Tor and I2P the browser may connect to engine addresses only
    standIns(self, own, u ? { ...Object.fromEntries(['href', 'origin', 'protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash'].map((k) => [k, u[k]])), toString: () => u.href } : own, (v, here) => (strict && /^(?:https?:)?\/\/|^\//i.test(v) ? go.to(here ? new URL(v, go.real(here)).href : v) : v));
    if (!strict) return;
    const { fetch, importScripts, Request } = self;
    self.fetch = (what, init) => fetch.call(self, what instanceof Request ? new Request(go.to(what.url), what) : go.to(String(what)), init);
    if (importScripts) self.importScripts = (...files) => importScripts.apply(self, files.map((f) => go.to(String(f))));
    const X = self.XMLHttpRequest?.prototype; const open = X?.open;
    if (open) X.open = function (method, address, ...rest) { return open.call(this, method, go.to(String(address)), ...rest); };
    if (self.EventSource) self.EventSource = new Proxy(self.EventSource, { construct: (T, [address, ...rest], N) => Reflect.construct(T, [go.to(String(address)), ...rest], N) });
  }

  out.AwxSite = { place, addresses, isolate, sockets, workers, worker };
})(typeof module === 'object' && module.exports ? module.exports : self);
