/* Proxy runtime: service worker, engines (Scramjet / Ultraviolet), transports (Epoxy / libcurl / Bare),
 * connection tests, latency checks and reconnect. It never reports "ready" until a transport has
 * actually initialised against a real server. */
import { Emitter } from '../core/emitter.js';
import { prefs } from '../core/prefs.js';
import { BareTransportAdapter } from './bare-adapter.js';
import { BareMuxTransport } from './baremux-transport.js';
import { connectRammerhead, pingRammerhead } from './rammerhead.js';
import { awxEncode, awxDecode, awxAvailable, pingAwx } from './awx.js';
import { profiles, TOR_ID } from './profiles.js';
import { engineChoice, usableEngine } from './engine.js';
import { auth } from '../core/auth.js';
import FallbackTransport from './fallback-transport.js';

// The same Epoxy-first transport inside the BareMux worker, which loads it by address.
const FALLBACK_PATH = new URL('./fallback-transport.js', import.meta.url).pathname;

/** What a proxied page may use, shared by the browser tabs and the game screen. */
export const FRAME_ALLOW = 'fullscreen; autoplay; clipboard-read; clipboard-write; encrypted-media; picture-in-picture; geolocation; microphone; camera; gamepad';
export const FRAME_SANDBOX = 'allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-pointer-lock allow-presentation allow-orientation-lock';

const ASSET_CONTROL = 'awx-assets-control'; // see public/sw-cache.js
/** Tells the worker a switch changed, also from a page it does not control yet (the first visit). */
const tellWorker = (type) => {
  try { navigator.serviceWorker?.controller?.postMessage({ type }); } catch { /* no worker yet */ }
  navigator.serviceWorker?.getRegistration('/').then((r) => { if (r?.active && r.active !== navigator.serviceWorker.controller) r.active.postMessage({ type }); }).catch(() => {});
};
const MUX_KEY = 'awx.mux.key'; // which server and transport the shared BareMux worker was last set to

const SCRIPTS = {
  scramjet: ['/scramjet/scramjet.js', '/controller/controller.api.js'],
  ultraviolet: ['/uv/uv.bundle.js', '/uv/uv.config.js'],
  rammerhead: [], // rewrites on the server: nothing to load here
  awprox: [], // AWprox's own engine: the server, its own worker and a script in each page (public/ax/)
};

const imported = new Map();
/** import() a transport module once. Calling it early (while other startup steps run) overlaps the download. */
const importOnce = (url) => { if (!imported.has(url)) imported.set(url, import(url).catch((e) => { imported.delete(url); throw e; })); return imported.get(url); };

const loaded = new Map();
function loadScript(src) {
  if (loaded.has(src)) return loaded.get(src);
  const p = new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.async = false;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error(`Could not load ${src}. Is the proxy engine installed on the server (npm install)?`));
    document.head.appendChild(el);
  });
  loaded.set(src, p);
  p.catch(() => loaded.delete(src));
  return p;
}

function withTimeout(promise, ms, label) {
  let t;
  const timeout = new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

async function waitActive(reg, timeoutMs = 15000) {
  if (reg.active) return reg.active;
  const sw = reg.installing || reg.waiting;
  if (!sw) throw new Error('The service worker did not install.');
  await withTimeout(new Promise((resolve, reject) => {
    const check = () => {
      if (sw.state === 'activated') resolve();
      else if (sw.state === 'redundant') reject(new Error('The service worker was replaced before it started.'));
    };
    sw.addEventListener('statechange', check);
    check();
  }), timeoutMs, 'Service worker start');
  return reg.active;
}

/** Wisp handshake probe: resolves with timing and protocol version, or rejects with a readable reason. */
export function probeWisp(url, timeoutMs = 7000) {
  return new Promise((resolve, reject) => {
    const t0 = performance.now();
    let ws;
    let opened = 0;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      return reject(new Error(`Invalid Wisp address: ${err.message}`));
    }
    ws.binaryType = 'arraybuffer';
    const done = (fn, value) => {
      clearTimeout(timer);
      try { ws.close(); } catch { /* ignore */ }
      fn(value);
    };
    const timer = setTimeout(() => done(reject, new Error(opened ? 'Connected, but the server did not speak the Wisp protocol.' : 'No answer from the Wisp server.')), timeoutMs);
    ws.onopen = () => { opened = performance.now() - t0; };
    ws.onerror = () => done(reject, new Error('Could not open a WebSocket to the Wisp server. Check the address, that it is online, and that wss:// is used on https pages.'));
    ws.onclose = (e) => { if (!opened) done(reject, new Error(`The Wisp server closed the connection (code ${e.code}).`)); };
    ws.onmessage = (e) => {
      const bytes = new Uint8Array(e.data instanceof ArrayBuffer ? e.data : []);
      const type = bytes[0];
      const streamId = bytes.length >= 5 ? new DataView(bytes.buffer).getUint32(1, true) : -1;
      if (streamId === 0 && (type === 0x03 || type === 0x05)) {
        done(resolve, { ms: Math.round(performance.now() - t0), version: type === 0x05 ? 2 : 1 });
      } else {
        done(reject, new Error('Connected, but the server did not speak the Wisp protocol.'));
      }
    };
  });
}

export async function probeBare(url, timeoutMs = 7000) {
  const t0 = performance.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok) throw new Error(`The Bare server answered with HTTP ${res.status}.`);
    const data = await res.json().catch(() => null);
    if (!data || !Array.isArray(data.versions)) throw new Error('That address answered, but it is not a Bare server.');
    if (!data.versions.includes('v3')) throw new Error(`This Bare server only supports ${data.versions.join(', ')}. AWprox needs v3.`);
    return { ms: Math.round(performance.now() - t0), versions: data.versions };
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('No answer from the Bare server.');
    if (err instanceof TypeError) throw new Error('Could not reach the Bare server (network error or blocked by CORS).');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

class ProxyFrame {
  constructor(runtime, iframe, tor = null) {
    this.runtime = runtime;
    this.iframe = iframe;
    this.generation = runtime.generation;
    this.engine = tor ? 'scramjet' : runtime.engine; // a Tor tab runs on Scramjet whatever the main engine is
    this.sj = this.engine === 'scramjet' ? (tor || runtime.controller).createFrame(iframe) : null;
    this.rh = this.engine === 'rammerhead' ? runtime.rh : null;
    this.ax = this.engine === 'awprox';
  }

  go(url) {
    if (this.engine === 'scramjet') this.sj.go(url);
    else if (this.rh) this.iframe.src = this.rh.encode(url);
    else if (this.ax) this.iframe.src = awxEncode(url);
    else {
      const cfg = self.__uv$config;
      this.iframe.src = cfg.prefix + cfg.encodeUrl(url);
    }
  }

  back() { try { this.iframe.contentWindow?.history.back(); } catch { /* ignore */ } }
  forward() { try { this.iframe.contentWindow?.history.forward(); } catch { /* ignore */ } }
  reload() { try { this.iframe.contentWindow?.location.reload(); } catch { this.iframe.src = this.iframe.src; } }

  /** Turn a proxied URL (location or link href) back into the real address, or null. */
  decode(href) {
    try {
      const loc = new URL(href, this.iframe.contentWindow?.location.href || location.href);
      if (this.rh) return this.rh.decode(loc.href);
      if (this.ax) return awxDecode(loc.href);
      if (this.engine === 'scramjet') {
        const prefix = this.sj.prefix;
        if (!loc.pathname.startsWith(prefix)) return null;
        let real = decodeURIComponent(loc.pathname.slice(prefix.length));
        if (loc.search && !real.includes('?')) real += loc.search;
        if (loc.hash && !real.includes('#')) real += loc.hash;
        return real;
      }
      const cfg = self.__uv$config;
      if (!loc.pathname.startsWith(cfg.prefix)) return null;
      return cfg.decodeUrl(loc.pathname.slice(cfg.prefix.length) + loc.search + loc.hash);
    } catch {
      return null;
    }
  }

  /** The real (decoded) URL of the page currently shown, or null when not on a proxied page. */
  currentUrl() {
    let href;
    try { href = this.iframe.contentWindow?.location.href; } catch { return null; }
    if (!href || href === 'about:blank') return null;
    return this.decode(href);
  }

  document() {
    try { return this.iframe.contentDocument; } catch { return null; }
  }

  title() {
    return this.document()?.title || '';
  }

  /** The REAL favicon address declared by the page (http/https only), or '' when none. Never fetch this directly. */
  favicon() {
    const doc = this.document();
    const link = doc?.querySelector?.('link[rel~="icon"], link[rel="shortcut icon"]');
    let href = link?.href || '';
    if (href) href = this.decode(href) || href; // some engines hand back an already-proxied address
    return /^https?:/i.test(href) ? href : '';
  }

  /** Build the proxied (same-origin, service-worker routed) URL for a real address. */
  proxify(realUrl) {
    if (this.rh) return this.rh.encode(realUrl);
    if (this.ax) return awxEncode(realUrl);
    if (this.engine === 'scramjet') return this.sj.prefix + encodeURIComponent(realUrl);
    const cfg = self.__uv$config;
    return cfg.prefix + cfg.encodeUrl(realUrl);
  }

  destroy() {
    try { this.iframe.src = 'about:blank'; } catch { /* ignore */ }
    if (this.sj) {
      const frames = this.sj.controller?.frames || this.runtime.controller?.frames;
      const i = frames?.indexOf(this.sj);
      if (i >= 0) frames.splice(i, 1);
    }
  }
}

class ProxyRuntime extends Emitter {
  constructor() {
    super();
    this.status = 'idle'; // idle | starting | ready | degraded | error
    this.error = '';
    this.engine = null;
    this.profile = null;
    this.transport = null;
    this.controller = null;
    this.registration = null;
    this.generation = 0;
    this.latencyMs = null;
    this.lastTest = null;
    this.lastStartedAt = 0;
    this._latencyTimer = null;
    this._reconnectTimer = null;
    this._failures = 0;
    this._starting = null;
    this.logs = [];
    this.bareMux = null;
  }

  log(message) {
    this.logs.push({ t: Date.now(), message });
    if (this.logs.length > 100) this.logs.shift();
    this.emit('log', message);
  }

  _set(status, error = '') {
    this.status = status;
    this.error = error;
    this.emit('status', status, error);
  }

  // ------------------------------------------------------------- service worker
  ensureServiceWorker() {
    if (!this._swReady) { this._swReady = this._registerServiceWorker(); this._swReady.catch(() => { this._swReady = null; }); }
    return this._swReady;
  }

  async _registerServiceWorker() {
    if (!('serviceWorker' in navigator)) throw new Error('This browser does not support service workers, which the proxy needs.');
    if (!window.isSecureContext) throw new Error('The proxy needs a secure page (https:// or http://localhost). Open AWprox over https.');
    if (!this.registration) {
      this.log('Registering service worker');
      this.registration = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
    }
    const sw = await waitActive(this.registration);
    return navigator.serviceWorker.controller || sw;
  }

  /** The AWprox engine's own service worker (scope /ax/), once this server is known to run the engine. */
  async startAwx() {
    if (!('serviceWorker' in navigator)) throw new Error('This browser does not support service workers, which the AWprox engine needs.');
    if (!window.isSecureContext) throw new Error('The proxy needs a secure page (https:// or http://localhost). Open AWprox over https.');
    await awxAvailable();
    if (!this.awxRegistration) this.awxRegistration = await navigator.serviceWorker.register('/ax/sw.js', { scope: '/ax/', updateViaCache: 'none' });
    return waitActive(this.awxRegistration);
  }

  async loadEngine(engine) {
    if (engine === 'rammerhead') return;
    await Promise.all(SCRIPTS[engine].map(loadScript)); // appended together: downloaded in parallel, run in order
    if (engine === 'scramjet' && !(self.$scramjet && self.$scramjetController)) throw new Error('The Scramjet engine files loaded, but its API was not found.');
    if (engine === 'ultraviolet' && !(self.Ultraviolet && self.__uv$config)) throw new Error('The Ultraviolet engine files loaded, but its API was not found.');
  }

  /** Code the transport for this profile needs. Started early so it downloads while the service worker registers. */
  prefetchTransport(engine, p) {
    if (engine === 'rammerhead' || engine === 'awprox') return Promise.resolve();
    const mux = engine !== 'scramjet' || p.mux;
    const mods = engine === 'scramjet' && !mux
      ? [p.kind === 'bare' ? '/baremod/index.mjs' : p.transport === 'libcurl' ? '/libcurl/index.mjs' : '/epoxy/index.mjs']
      : ['/baremux/index.mjs'];
    const legacy = !mux ? [] : [p.kind === 'bare' ? '/baremod/index.mjs' : p.transport === 'libcurl' ? '/libcurl-legacy/index.mjs' : '/epoxy-legacy/index.mjs'];
    legacy.forEach((u) => fetch(u).catch(() => {})); // UV loads it inside the BareMux worker; this fills the HTTP cache for it
    return Promise.all(mods.map((u) => importOnce(u).catch(() => {})));
  }

  /** Called when the page opens, before the server profile is even known: register the worker and load engine files now. */
  warm(engine) {
    this.syncAssetCache();
    return Promise.all([this.ensureServiceWorker(), this.loadEngine(engine)]).catch(() => {});
  }

  // ------------------------------------------------------------- transports
  async createScramjetTransport(profile) {
    if (profile.mux) { await this.ensureMux(profile); return new BareMuxTransport(this.muxClient); }
    if (profile.kind === 'bare') {
      const { default: Bare } = await importOnce('/baremod/index.mjs');
      return new BareTransportAdapter(new Bare(profile.url));
    }
    if (profile.transport === 'libcurl') {
      const { default: Libcurl } = await importOnce('/libcurl/index.mjs');
      return new Libcurl({ wisp: profile.url });
    }
    // Epoxy, with libcurl for sites Epoxy's HTTP/2 client fails on (fallback-transport.js). A 64 KB read buffer instead of
    // Epoxy's default: an 8 MB download measured 53-65 MB/s instead of 44-52 MB/s here (44-48 vs 39-42 with 40 ms of delay).
    // Larger buffers measured no better and use more memory per request.
    return new FallbackTransport({ primary: '/epoxy/index.mjs', secondary: '/libcurl/index.mjs', wisp: profile.url, buffer_size: 65536 });
  }

  /** Ultraviolet always talks through the shared BareMux worker. Scramjet can too (profile.mux). */
  async setUvTransport(profile) { await this.ensureMux(profile); }

  /**
   * Points the shared BareMux worker at this profile's server, but only if it is not already set that way.
   * Every tab and window shares the worker, so a second tab finds a connection that is already open.
   */
  async ensureMux(profile) {
    const mod = await importOnce('/baremux/index.mjs');
    if (!this.bareMux) this.bareMux = new mod.BareMuxConnection('/baremux/worker.js');
    if (!this.muxClient) this.muxClient = new mod.BareClient('/baremux/worker.js');
    // "3|": workers set up by an older release (without the libcurl fallback below) are set up again once.
    const key = `3|${profile.kind}|${profile.transport}|${profile.url}`;
    if (await this.muxAlreadySet(key)) return false;
    if (profile.kind === 'bare') await this.bareMux.setTransport('/baremod/index.mjs', [profile.url]);
    else if (profile.transport === 'libcurl') await this.bareMux.setTransport('/libcurl-legacy/index.mjs', [{ wisp: profile.url }]);
    // The same 64 KB read buffer as Scramjet's Epoxy: an 8 MB download through this (Ultraviolet's) Epoxy measured
    // 49-63 MB/s instead of 40-54 MB/s here, and 34-37 instead of 31-34 with 80 ms of delay.
    else await this.bareMux.setTransport(FALLBACK_PATH, [{ primary: '/epoxy-legacy/index.mjs', secondary: '/libcurl-legacy/index.mjs', wisp: profile.url, buffer_size: 65536 }]);
    try { localStorage.setItem(MUX_KEY, key); } catch { /* storage blocked: the worker is simply set again next time */ }
    await this.primeBareMux(profile);
    return true;
  }

  async muxAlreadySet(key) {
    try {
      if (localStorage.getItem(MUX_KEY) !== key) return false;
      return Boolean(await withTimeout(this.bareMux.getTransport(), 1500, 'BareMux check')); // false if the worker was closed and restarted empty
    } catch { return false; }
  }
  /**
   * BareMux creates its transport lazily on the first request. If the page and its first sub-requests arrive together,
   * the transport can be initialised twice and the first request is lost (the page never loads). Sending one throwaway
   * request to the server itself makes the transport ready before anything real uses it. Errors are expected and ignored.
   */
  async primeBareMux(profile) {
    let target = profile.tor ? 'https://check.torproject.org/' : ''; // through Tor, not a request back to this server
    if (!target) try { const u = new URL(profile.url); u.protocol = profile.kind === 'wisp' ? (u.protocol === 'wss:' ? 'https:' : 'http:') : u.protocol; u.pathname = '/'; u.search = ''; target = u.toString(); } catch { return; }
    try {
      await withTimeout(this.muxClient.fetch(target, { redirect: 'manual', cache: 'no-store' }).then((r) => r.body?.cancel?.(), () => {}), 4000, 'BareMux warm-up');
    } catch { /* warm-up only: a slow or refused request still leaves the transport initialised */ }
  }

  static disposeTransport(t) {
    try { t?.client?.free?.(); } catch { /* ignore */ }
    try { t?.session?.close?.(); } catch { /* ignore */ }
  }

  /** Whether Scramjet should use the shared BareMux worker for this profile: its own setting, else the global one. */
  wantsMux(profile) {
    if (typeof profile.mux === 'boolean') return profile.mux;
    return prefs.get('proxy.connection') === 'baremux';
  }

  /** Profile with the global transport preference applied for Wisp profiles. */
  effectiveProfile(profile) {
    if (profile.kind === 'wisp') {
      const transport = profile.builtIn ? prefs.get('proxy.transport') : profile.transport || prefs.get('proxy.transport');
      return { ...profile, url: profile.wispUrl || profile.url, transport, mux: this.wantsMux(profile) };
    }
    return { ...profile, url: profile.bareUrl || profile.url, transport: 'bare', mux: this.wantsMux(profile) };
  }

  // ------------------------------------------------------------- lifecycle
  /** Start (or switch) the runtime. Resolves when a real transport is initialised, rejects otherwise. */
  start({ engine, profile }) {
    const use = usableEngine(engine, profile); // every caller, a game's own engine included, gets the same swap
    if (this._starting) {
      if (this._startingFor === `${use}|${profile?.id}`) return this._starting; // the same start is already on its way
      return this._starting.then(() => this.start({ engine, profile }), () => this.start({ engine, profile }));
    }
    this.wanted = engine; // what was asked for: once Tor is off again, `follow` goes back to it
    this._startingFor = `${use}|${profile?.id}`;
    this._starting = this._start({ engine: use, profile }).finally(() => { this._starting = null; this._startingFor = ''; });
    return this._starting;
  }

  /**
   * Tor was chosen: stop using the current connection before Tor's is up (or has failed), so nothing keeps going out
   * directly. Scramjet's controller keeps a released transport (its requests fail) until Tor's replaces it, and the
   * shared BareMux worker (Ultraviolet) is pointed at Tor at once.
   */
  async dropDirect(p) {
    ProxyRuntime.disposeTransport(this.transport);
    this.transport = null;
    if (!this.bareMux) return;
    try { localStorage.removeItem(MUX_KEY); } catch { /* the worker is set again on the next start either way */ }
    await withTimeout(this.bareMux.setTransport('/epoxy-legacy/index.mjs', [{ wisp: p.url, buffer_size: 65536 }]), 3000, 'BareMux').catch(() => {});
  }

  async _start({ engine, profile }) {
    clearTimeout(this._reconnectTimer);
    clearInterval(this._latencyTimer);
    const p = this.effectiveProfile(profile);
    const rh = engine === 'rammerhead'; // runs on this AWprox server whatever the server profile says
    const ax = engine === 'awprox'; // so does the AWprox engine
    if (profile.tor) {
      this.profile = profile; // from here on even a reconnect means Tor
      await this.dropDirect(p);
    }
    const refused = profile.tor && !profile.available && profile.unavailableReason;
    if (refused || (!p.url && !rh && !ax)) {
      this._set('error', refused || profile.unavailableReason || 'No server address is configured.');
      throw new Error(this.error);
    }
    const engineChanged = this.engine !== engine;
    this.syncAssetCache(); // the worker's switches may have changed in another page (Settings in the OS)
    this._set('starting');
    this.log(rh ? 'Starting rammerhead on this server' : ax ? 'Starting the AWprox engine on this server' : `Starting ${engine} via ${p.transport} (${p.url})`);
    try {
      // Rammerhead needs no service worker, so it also works where service workers are unavailable.
      const [sw] = rh ? [null] : ax ? [await withTimeout(this.startAwx(), 15000, 'Starting the AWprox engine')] : await Promise.all([this.ensureServiceWorker(), this.loadEngine(engine), this.prefetchTransport(engine, p)]);

      if (rh) {
        this.rh = await withTimeout(connectRammerhead(), 15000, 'Starting Rammerhead');
      } else if (ax) {
        // nothing more: the worker is running and the server answered
      } else if (engine === 'scramjet') {
        const transport = await this.createScramjetTransport(p);
        await withTimeout(transport.init(), 15000, 'Connecting to the server');
        if (!this.controller) {
          this.controller = new self.$scramjetController.Controller({ serviceworker: sw, transport });
          await withTimeout(this.controller.wait(), 15000, 'Starting the Scramjet controller');
        } else {
          this.controller.setTransport(transport);
        }
        ProxyRuntime.disposeTransport(this.transport);
        this.transport = transport;
      } else {
        // BareMux only reports an error lazily, so verify the server is really there (alongside setting the transport up).
        await Promise.all([withTimeout(this.setUvTransport(p), 15000, 'Connecting to the server'), p.kind === 'wisp' ? probeWisp(p.url, 8000) : probeBare(p.url, 8000)]);
        this.transport = null;
      }

      if (engineChanged) this.generation++;
      this.engine = engine;
      this.profile = profile;
      this.lastStartedAt = Date.now();
      this._failures = 0;
      this._set('ready');
      this.log('Connected');
      this._scheduleLatency();
      this.emit('started', { engine, profile, engineChanged });
      // Measure once right away so the UI shows a real number.
      this.measureLatency().catch(() => {});
    } catch (err) {
      this.log(`Start failed: ${err.message}`);
      this._set('error', err.message || String(err));
      throw err;
    }
  }

  stop() {
    clearInterval(this._latencyTimer);
    clearTimeout(this._reconnectTimer);
    ProxyRuntime.disposeTransport(this.transport);
    this.transport = null;
    this._set('idle');
  }

  async reconnect() {
    if (!this.profile || !this.engine) throw new Error('Nothing to reconnect to yet.');
    this.log('Reconnecting');
    await this.start({ engine: this.engine, profile: this.profile });
    this.emit('reconnected');
  }

  createFrame(iframe) {
    if (this.status !== 'ready' && this.status !== 'degraded') throw new Error('The proxy is not connected.');
    return new ProxyFrame(this, iframe);
  }

  /**
   * A frame for a Tor tab. Scramjet only: a second controller of its own, whose transport goes through this server's
   * /tor/ address, runs beside the normal one (each controller has its own address prefix; saved cookies are shared).
   * Throws, and nothing loads, when Tor cannot be used.
   */
  async createTorFrame(iframe) {
    const t = profiles.tor();
    if (!t.available) throw new Error(t.unavailableReason);
    this._tor ||= (async () => {
      await this.loadEngine('scramjet'); // already loaded when it is the main engine
      const transport = await this.createScramjetTransport({ ...t, mux: false });
      await withTimeout(transport.init(), 15000, 'Connecting to Tor');
      const controller = new self.$scramjetController.Controller({ serviceworker: await this.ensureServiceWorker(), transport });
      await withTimeout(controller.wait(), 15000, 'Starting the Tor tab engine');
      return controller;
    })().catch((err) => { this._tor = null; throw err; });
    return new ProxyFrame(this, iframe, await this._tor);
  }

  /**
   * A frame on `engine` whatever engine this window runs, through the chosen server, for the engine speed test
   * (Diagnostics). Resolves once the engine is ready, so the time a page takes can be measured on its own.
   */
  async testFrame(engine, iframe) {
    const profile = profiles.active();
    if (profile?.tor) throw new Error('Turn off Through Tor first: Rammerhead and AWprox would load the page outside Tor.');
    if (engine === 'rammerhead') { const rh = await connectRammerhead(); return { go: (url) => { iframe.src = rh.encode(url); } }; }
    if (engine === 'awprox') { await this.startAwx(); return { go: (url) => { iframe.src = awxEncode(url); } }; }
    const p = this.effectiveProfile(profile);
    await Promise.all([this.ensureServiceWorker(), this.loadEngine(engine)]);
    if (engine === 'ultraviolet') {
      await withTimeout(this.setUvTransport(p), 15000, 'Connecting to the server');
      const cfg = self.__uv$config;
      return { go: (url) => { iframe.src = cfg.prefix + cfg.encodeUrl(url); } };
    }
    const key = `${p.id}|${p.url}|${p.transport}`; // a server change means a new connection for the next test
    if (this._testSjKey !== key) { this._testSj = null; this._testSjKey = key; }
    const controller = this.engine === 'scramjet' && this.controller ? this.controller : await (this._testSj ||= (async () => {
      const transport = await this.createScramjetTransport(p);
      await withTimeout(transport.init(), 15000, 'Connecting to the server');
      const c = new self.$scramjetController.Controller({ serviceworker: await this.ensureServiceWorker(), transport });
      await withTimeout(c.wait(), 15000, 'Starting Scramjet');
      return c;
    })().catch((err) => { this._testSj = null; throw err; }));
    const frame = controller.createFrame(iframe);
    return { go: (url) => frame.go(url) };
  }

  // ------------------------------------------------------------- latency + auto reconnect
  _scheduleLatency() {
    clearInterval(this._latencyTimer);
    const secs = Number(prefs.get('proxy.latencyInterval'));
    if (!secs) return;
    this._latencyTimer = setInterval(() => {
      if (document.hidden || this.status === 'starting') return;
      this.measureLatency().catch(() => {});
    }, secs * 1000);
  }

  rescheduleLatency() { this._scheduleLatency(); }

  async measureLatency() {
    const p = this.profile && this.effectiveProfile(this.profile);
    if (!p) return null;
    try {
      const r = this.engine === 'rammerhead' ? await pingRammerhead() : this.engine === 'awprox' ? await pingAwx() : p.kind === 'bare' ? await probeBare(p.url, 6000) : await probeWisp(p.url, 6000);
      this.latencyMs = r.ms;
      this._failures = 0;
      if (this.status === 'degraded') this._set('ready');
      this.emit('latency', r.ms);
      return r.ms;
    } catch (err) {
      this.latencyMs = null;
      this._failures++;
      this.emit('latency', null);
      this.log(`Latency check failed: ${err.message}`);
      if (this._failures >= 2 && this.status === 'ready') {
        this._set('degraded', err.message);
        if (prefs.get('proxy.autoReconnect')) this._autoReconnect(1);
      }
      throw err;
    }
  }

  _autoReconnect(attempt) {
    clearTimeout(this._reconnectTimer);
    const delay = Math.min(30000, 1500 * 2 ** (attempt - 1));
    this.log(`Auto-reconnect attempt ${attempt} in ${Math.round(delay / 1000)}s`);
    this._reconnectTimer = setTimeout(async () => {
      if (this.status !== 'degraded') return;
      try {
        await this.reconnect();
      } catch {
        if (this.status !== 'idle' && attempt < 8) {
          this._set('degraded', this.error);
          this._autoReconnect(attempt + 1);
        }
      }
    }, delay);
  }

  // ------------------------------------------------------------- connection test
  /** Runs a real end-to-end test against a profile without disturbing the active connection. */
  async test(profile, { onStep } = {}) {
    const p = this.effectiveProfile(profile);
    const steps = [];
    const started = performance.now();
    const push = (step) => { steps.push(step); onStep?.(step, steps); return step; };
    const run = async (id, label, fn) => {
      const t0 = performance.now();
      try {
        const detail = await fn();
        push({ id, label, ok: true, ms: Math.round(performance.now() - t0), detail: detail || '' });
        return true;
      } catch (err) {
        push({ id, label, ok: false, ms: Math.round(performance.now() - t0), detail: err.message || String(err) });
        return false;
      }
    };

    const ok1 = await run('context', 'Secure page and service worker support', async () => {
      if (!window.isSecureContext) throw new Error('This page is not secure. Open it over https:// (or http://localhost).');
      if (!('serviceWorker' in navigator)) throw new Error('Service workers are not available in this browser.');
      return 'OK';
    });
    let ok2 = false;
    if (ok1 && p.url) {
      ok2 = await run('server', p.kind === 'bare' ? 'Bare server answers' : 'Wisp server answers', async () => {
        if (p.kind === 'bare') {
          const r = await probeBare(p.url);
          return `Bare ${r.versions.join(', ')} in ${r.ms} ms`;
        }
        const r = await probeWisp(p.url);
        return `Wisp v${r.version} handshake in ${r.ms} ms`;
      });
    } else if (ok1) {
      push({ id: 'server', label: 'Server address', ok: false, ms: 0, detail: profile.unavailableReason || 'No address is configured.' });
    }
    if (ok2) {
      const testUrl = (prefs.get('proxy.testUrl') || 'https://example.com/').trim();
      await run('request', `Request through the proxy (${(() => { try { return new URL(testUrl).host; } catch { return 'test URL'; } })()})`, async () => {
        const transport = await this.createScramjetTransport({ ...p, mux: false });
        try {
          await withTimeout(transport.init(), 12000, 'Transport start');
          const res = await withTimeout(transport.request(new URL(testUrl), 'GET', null, [['accept', '*/*']], undefined), 15000, 'Test request');
          if (res.body && typeof res.body.cancel === 'function') res.body.cancel().catch(() => {});
          if (res.status >= 500) throw new Error(`The destination answered with HTTP ${res.status}.`);
          return `HTTP ${res.status} via ${p.kind === 'bare' ? 'Bare' : p.transport}`;
        } finally {
          ProxyRuntime.disposeTransport(transport);
        }
      });
    }
    const result = { ok: steps.length > 0 && steps.every((s) => s.ok), steps, totalMs: Math.round(performance.now() - started), at: Date.now(), profileId: profile.id };
    this.lastTest = result;
    this.emit('test', result);
    return result;
  }

  // ------------------------------------------------------------- diagnostics
  async diagnostics() {
    const items = [];
    const add = (id, label, ok, detail) => items.push({ id, label, ok, detail });
    add('secure', 'Secure context', window.isSecureContext, window.isSecureContext ? location.protocol : 'Service workers need https:// or localhost');
    add('sw-api', 'Service worker support', 'serviceWorker' in navigator, 'serviceWorker' in navigator ? 'Available' : 'Not available');
    let reg = null;
    try { reg = await navigator.serviceWorker?.getRegistration('/'); } catch { /* ignore */ }
    add('sw-reg', 'Service worker registered', Boolean(reg?.active), reg ? `scope ${reg.scope}, state ${reg.active?.state || reg.installing?.state || reg.waiting?.state}` : 'Not registered yet');
    add('engine', 'Engine', this.engine ? true : null, this.engine ? `${this.engine} (${this.status})` : 'Not started');
    add('profile', 'Server profile', this.profile ? true : null, this.profile ? `${this.profile.name} - ${this.profile.kind} ${this.effectiveProfile(this.profile).url}` : 'None selected');
    add('transport', 'Transport', this.status === 'ready' ? true : this.status === 'error' ? false : null, this.profile ? this.effectiveProfile(this.profile).transport : 'n/a');
    add('latency', 'Server latency', this.latencyMs != null ? true : null, this.latencyMs != null ? `${this.latencyMs} ms` : 'Not measured');
    add('status', 'Runtime status', this.status === 'ready', this.error ? `${this.status}: ${this.error}` : this.status);
    add('cross-origin', 'Cross-origin isolated', null, String(self.crossOriginIsolated));
    add('storage', 'Persistent storage', navigator.storage?.persist ? true : null, navigator.storage?.persist ? 'Available' : 'Unavailable');
    add('ua', 'Browser', null, navigator.userAgent);
    return { items, logs: this.logs.slice(-30), lastTest: this.lastTest };
  }

  /** Warm the HTTP cache for the engine so the first page load is quick. */
  preload(engine) {
    const urls = engine === 'scramjet'
      ? ['/scramjet/scramjet.js', '/controller/controller.api.js', '/scramjet/scramjet.wasm', '/epoxy/index.mjs']
      : engine === 'rammerhead'
        ? ['/hammerhead.js', '/rammerhead.js', '/transport-worker.js'] // what every Rammerhead page loads first
        : engine === 'awprox' ? ['/ax/rt.js', '/ax/sw.js']
        : ['/uv/uv.bundle.js', '/uv/uv.config.js', '/baremux/index.mjs', '/baremux/worker.js', '/epoxy-legacy/index.mjs'];
    const run = () => urls.forEach((u) => fetch(u, { priority: 'low' }).catch(() => {}));
    if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 4000 });
    else setTimeout(run, 1500);
  }

  // ------------------------------------------------------------- speed cache
  /** Applies the Settings switches the worker reads: the speed cache (turning it off also empties it) and ad blocking. */
  async syncAssetCache() {
    // Rammerhead blocks ads on the server, so it learns this switch from a cookie (server/rammerhead.js). Set first, so
    // it is in place before the first page whatever happens to Cache Storage.
    try { document.cookie = `awx_rh_ads=${prefs.get('proxy.blockAds') ? 1 : 0}; path=/; max-age=31536000; SameSite=Lax`; } catch { /* cookies blocked */ }
    try {
      const c = await caches.open(ASSET_CONTROL);
      if (prefs.get('proxy.assetCache')) await c.delete('/__awx_assets/off');
      else { await c.put('/__awx_assets/off', new Response('1')); await this.clearAssetCache(); }
      if (prefs.get('proxy.blockAds')) await c.delete('/__awx_block/off');
      else await c.put('/__awx_block/off', new Response('1'));
      tellWorker('awx:assets-flags');
      tellWorker('awx:block-flags');
    } catch { /* storage unavailable */ }
  }

  /** An incognito tab is open: nothing new is kept for the next `ms`. The browser page renews this while the tab exists. */
  async pauseAssetCache(ms = 20000) {
    try {
      const c = await caches.open(ASSET_CONTROL);
      await c.put('/__awx_assets/pause', new Response(String(Date.now() + ms)));
      tellWorker('awx:assets-flags');
    } catch { /* storage unavailable */ }
  }

  /** A game screen is open: ad blocking pauses until `ms` from now (renewed while the screen stays open). */
  async pauseBlocking(ms = 25000) {
    try {
      // Rammerhead blocks on the server, so it learns of the pause from a cookie that runs out by itself (server/rammerhead.js).
      try { document.cookie = `awx_rh_pause=1; path=/; max-age=${Math.ceil(ms / 1000)}; SameSite=Lax`; } catch { /* cookies blocked */ }
      await (await caches.open(ASSET_CONTROL)).put('/__awx_block/pause', new Response(String(Date.now() + ms)));
      tellWorker('awx:block-flags');
    } catch { /* storage unavailable */ }
  }

  async resumeBlocking() {
    try {
      try { document.cookie = 'awx_rh_pause=; path=/; max-age=0; SameSite=Lax'; } catch { /* cookies blocked */ }
      await (await caches.open(ASSET_CONTROL)).delete('/__awx_block/pause');
      tellWorker('awx:block-flags');
    } catch { /* storage unavailable */ }
  }

  async clearAssetCache() {
    const names = (await caches.keys()).filter((n) => n.startsWith('awx-assets-') && n !== ASSET_CONTROL);
    await Promise.all(names.map((n) => caches.delete(n)));
    tellWorker('awx:assets-cleared');
  }

  async assetCacheInfo() {
    let entries = 0; let bytes = 0;
    for (const n of (await caches.keys()).filter((x) => x.startsWith('awx-assets-') && x !== ASSET_CONTROL)) {
      const c = await caches.open(n);
      for (const k of await c.keys()) { entries++; bytes += Number((await c.match(k))?.headers.get('x-awx-size')) || 0; }
    }
    return { entries, bytes };
  }

  async clearSiteData() {
    await this.clearAssetCache().catch(() => {});
    if (this.rh) {
      await this.rh.forget(); // Rammerhead keeps a session's cookies on the server: end it and start a clean one
      this.rh = null;
      if (this.engine === 'rammerhead') { this.generation++; this.reconnect().catch(() => {}); }
    }
    const names = ['__scramjet_controller', '__op', 'uv', 'uv$cookies'];
    for (const n of names) {
      await new Promise((resolve) => {
        try {
          const req = indexedDB.deleteDatabase(n);
          req.onsuccess = req.onerror = req.onblocked = () => resolve();
        } catch { resolve(); }
      });
    }
    try { this.controller?.cookieJar?.clear?.(); } catch { /* ignore */ }
    // AWprox's engine keeps sites' cookies in this browser under engine paths, some HttpOnly: a new generation leaves them all
    // behind at once (public/ax/cookies.js).
    try { document.cookie = `awx_axg=${Date.now().toString(36)}; path=/; max-age=31536000; SameSite=Lax`; } catch { /* cookies blocked */ }
  }
}

export const runtime = new ProxyRuntime();

// Every page with a running proxy (browser windows, game screens) follows the chosen server, also when another window
// changed it (prefs fire on storage events), and re-checks Tor when the sign-in changes.
const follow = () => { if (runtime.status !== 'idle') runtime.start({ engine: runtime.wanted || engineChoice(), profile: profiles.active() }).catch(() => {}); };
prefs.on('change:proxy.profile', follow);
auth.on('change', () => { if (profiles.activeId() === TOR_ID) follow(); });
