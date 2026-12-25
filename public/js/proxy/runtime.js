/* Proxy runtime: the AWprox engine (server/awx-engine.js and public/ax/), straight from this server or through Tor or I2P, with
 * connection tests, latency checks and reconnect. It never reports "ready" until the engine's service worker runs.
 * Websites can live at an address of their own (PROXY_SUBDOMAIN), out of this page's reach, so everything goes by message: a
 * page tells about itself (ProxyFrame), and a hidden page over there does what this one cannot (public/ax/host.js). */
import { Emitter } from '../core/emitter.js';
import { prefs } from '../core/prefs.js';
import { local } from '../core/storage.js';
import { h } from '../core/dom.js';
import { get } from '../core/api.js';
import { panicKeyHandler, panicKeys } from '../core/panic.js';
import { awxEncode, pingAwx } from './awx.js';
import { profiles, BUILTIN_ID } from './profiles.js';
import { auth } from '../core/auth.js';

const ROUTE = { direct: 'ax', tor: 'axt', i2p: 'axi' }; // each mode's engine addresses
const VIA = { direct: '', tor: ' through Tor', i2p: ' through I2P' };

/** What a proxied page may use, shared by the browser tabs and the game screen. */
export const FRAME_ALLOW = 'fullscreen; autoplay; clipboard-read; clipboard-write; encrypted-media; picture-in-picture; geolocation; microphone; camera; gamepad';
export const FRAME_SANDBOX = 'allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-pointer-lock allow-presentation allow-orientation-lock';

/** Set when AWprox closed with "clear on exit" on: what websites kept goes before the next one opens. */
export const CLEAR_FIRST = 'proxy.clearFirst';

/** Where websites open: this address, or their own (server/app.js puts it in the page). */
const webOrigin = () => { const { web } = document.documentElement.dataset; return web ? `${location.protocol}//${web}` : location.origin; };
const isWeb = (url) => typeof url === 'string' && /^https?:\/\//i.test(url);

function withTimeout(promise, ms, label) {
  let t;
  const timeout = new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

/**
 * One iframe showing websites through the engine, by one route: "ax" straight from this server, "axt" through Tor, "axi" through I2P.
 * What it shows is known only by what the page's engine script says (public/ax/rt.js).
 * Events: page(state) on every change; open(url) for a link that wants a tab of its own; key(event) for one of `keys`;
 * download({ url, name, size }) for a file the browser saves, and empty when it was going to one and there is no page.
 */
class ProxyFrame extends Emitter {
  constructor(runtime, iframe, route, keys) {
    super();
    Object.assign(this, { runtime, iframe, route, keys, generation: runtime.generation });
    this.page = null; // { id, url, title, icon, ready, filled, status, error, back, forward, playing }; null until the next page speaks
    this.url = '';
    this.next = ''; // where the frame is going
    this.left = ''; // the page being left goes on speaking until the next one is there
    this.sheets = new Map();
    this.onload = () => this.loaded();
    iframe.addEventListener('load', this.onload);
    runtime.frames.add(this);
  }

  go(url) {
    const [page, hash] = url.split('#');
    if (hash === undefined || page !== this.page?.url.split('#')[0]) this.leave(); // else it only scrolls
    this.url = this.next = url;
    this.iframe.src = this.address(url);
  }

  /** The engine address of a page. */
  address(url) { return this.runtime.web + awxEncode(url, this.route, '~'); }

  leave() { this.left = this.page?.id || this.left; this.page = null; }

  back() { if (this.page?.silent) this.go(this.last); else this.send({ do: 'back' }); }
  forward() { this.send({ do: 'forward' }); }
  reload() {
    if (!this.page || this.page.silent) { this.go(this.url); return; }
    this.send({ do: 'reload' });
    this.leave();
  }

  /** The browser saves a file from here. Of Tor and I2P nothing is listed. */
  saved({ url, name, size }) {
    this.emit('saved');
    if (this.route === 'ax' && isWeb(url)) this.emit('download', { url, name: String(name || '').slice(0, 200) || new URL(url).pathname.split('/').pop() || url, size: Number(size) || 0 });
  }

  /** Where it was going turned out to be a file to save, so the page that was here still is. */
  stayed() {
    if (!this.page && !this.left) { this.emit('empty'); return; }
    this.left = '';
    this.send({ do: 'hello' });
  }

  /** Adds a style to every page this frame shows, or takes it away (`text` ""). */
  css(id, text) { if (text) this.sheets.set(id, text); else this.sheets.delete(id); this.send({ do: 'css', id, text }); }

  /**
   * When a frame comes into view while its next page is on the way, Chrome (158) does not tell that page, if websites have an
   * address of their own: it would stay blank for good. Hidden and shown once more, it hears.
   */
  wake() {
    const { iframe } = this;
    if (!iframe.getClientRects().length) return; // out of view, and rightly so
    iframe.style.display = 'none';
    iframe.getClientRects(); // so that Chrome notices
    iframe.style.display = '';
  }

  send(message) {
    const w = this.iframe.contentWindow;
    // On one address the page has put its own postMessage over the window's, and through that the sender would look like the page.
    if (w) (this.runtime.web === location.origin ? window.postMessage : w.postMessage).call(w, { awx: 'do', ...message }, this.runtime.web);
  }

  sendKeys() { this.send({ do: 'keys', list: [...panicKeys(), ...this.keys] }); }

  /** A message from the page. It is a website's page: nothing in it is trusted beyond being shown. */
  hear(m) {
    this.heard = true;
    if (m.awx === 'next' && isWeb(m.url)) {
      this.next = m.url;
    } else if (m.awx === 'page' && isWeb(m.url) && m.id !== this.left) {
      const fresh = m.id !== this.page?.id;
      this.page = { ...m, title: String(m.title || '').slice(0, 300), icon: isWeb(m.icon) ? m.icon : '', error: String(m.error || '') };
      this.url = m.url;
      if (!m.silent) this.last = m.url;
      if (fresh) {
        this.left = '';
        if (m.laid === false) this.wake(); // a picture or a PDF cannot say
        this.sendKeys();
        for (const [id, text] of [...this.runtime.sheets, ...this.sheets]) this.send({ do: 'css', id, text });
      }
      this.emit('page', this.page);
    } else if (m.awx === 'open' && isWeb(m.url) && navigator.userActivation?.isActive !== false) { // as a browser: new tabs only after a click
      this.emit('open', m.url);
    } else if (m.awx === 'download') {
      this.saved(m);
    } else if (m.awx === 'key' && typeof m.key === 'string' && typeof m.code === 'string' && document.activeElement === this.iframe && navigator.userActivation?.isActive !== false) { // only the page that has the keyboard, and only after a real key
      let taken = false;
      const e = { ...m, repeat: false, preventDefault() {}, stopPropagation() { taken = true; } };
      panicKeyHandler(e);
      if (!taken) this.emit('key', e);
    }
  }

  /** Something finished loading. A page with the engine's script answers at once; a PDF or a picture never does. */
  loaded() {
    let blank = false; // a new frame's empty first page
    try { blank = this.iframe.contentWindow.location.href === 'about:blank'; } catch { /* another address: not blank */ }
    if (blank || !this.url) return;
    this.heard = false;
    this.send({ do: 'hello' });
    clearTimeout(this.wait);
    this.wait = setTimeout(() => {
      if (this.heard) return;
      this.hear({ awx: 'page', id: crypto.randomUUID(), silent: true, url: this.next, ready: 'complete', filled: true, back: Boolean(this.last) });
      this.iframe.blur(); // it would keep the shortcuts to itself
    }, 1000);
  }

  /** The address AWprox itself gets a file of the web from (an icon). */
  proxify(url) { return awxEncode(url, this.route); }

  destroy() {
    clearTimeout(this.wait);
    this.runtime.frames.delete(this);
    this.iframe.removeEventListener('load', this.onload);
    this.iframe.src = 'about:blank';
  }
}

class ProxyRuntime extends Emitter {
  constructor() {
    super();
    this.status = 'idle'; // idle | starting | ready | degraded | error
    this.error = '';
    this.mode = null; // 'direct' | 'tor' | 'i2p' once started
    this.profile = null;
    this.generation = 0;
    this.latencyMs = null;
    this.lastTest = null;
    this.lastStartedAt = 0;
    this._latencyTimer = null;
    this._reconnectTimer = null;
    this._failures = 0;
    this._starting = null;
    this.logs = [];
    this.frames = new Set();
    this.sheets = new Map(); // styles for every website page (screen effects)
    this._asked = new Map(); // id -> what to do with the hidden page's answer
    window.addEventListener('message', (e) => this._hear(e));
  }

  get web() { return webOrigin(); }

  _hear(e) {
    if (e.origin !== this.web || !e.data || typeof e.data !== 'object') return;
    if (this._helper && e.source === this._helper.contentWindow) { if (e.data.awx === 'host') this._asked.get(e.data.id)?.(e.data.error); else if (e.data.awx === 'download') this.saved(e.data); return; }
    // A page that went on right after it spoke has no window any more when its message arrives; its id still says which one it was.
    for (const f of this.frames) if (e.source ? f.iframe.contentWindow === e.source : f.page && f.page.id === e.data.id) { f.hear(e.data); return; }
  }

  /** A file the browser saves, or `nothing` where a page should have come, told by the engine's worker (public/ax/sw.js). `first`: the address its frame set out for. */
  saved(file) {
    for (const f of this.frames) if (f.next && (f.next === file.first || f.next === file.url)) { f.stayed(); if (!file.nothing) f.saved(file); }
  }

  /** What is running, for people: "AWprox", or "AWprox through Tor" or "through I2P". */
  get label() { return `AWprox${VIA[this.mode] || ''}`; }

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

  // ------------------------------------------------------------- the websites' address
  /** The hidden page over there (public/ax/host.js), once it is listening. */
  _host() {
    if (this._helper?.isConnected) return this._ready;
    this._helper = h('iframe', { src: `${this.web}/ax/host`, hidden: true, 'aria-hidden': 'true', tabindex: -1, title: '' });
    const { host } = new URL(this.web);
    const listening = new Promise((resolve, reject) => {
      this._asked.set(0, () => resolve());
      this._helper.addEventListener('load', () => setTimeout(() => reject(new Error(`Websites open at ${host}, which cannot be reached right now.`)), 1000)); // it speaks before it has loaded
    });
    this._ready = withTimeout(listening, 15000, `Reaching ${host}`).then(() => (local.get(CLEAR_FIRST) ? this._send('clear').then(() => local.remove(CLEAR_FIRST)) : null))
      .then(() => (this._leaving ? this._send('leave', { clear: true }) : null))
      .catch((err) => { box.remove(); this._helper = null; throw err; });
    // Out of sight for websites: they could reach a frame of this page by its number, but not one in a closed shadow root.
    const box = h('div', { hidden: true });
    box.attachShadow({ mode: 'closed' }).append(this._helper);
    document.body.append(box);
    return this._ready;
  }

  /** Asks it to do one of its jobs; rejects with its reason. */
  _ask(job, data) { return this._host().then(() => this._send(job, data)); }

  _send(job, data) {
    const id = (this._lastId = (this._lastId || 0) + 1);
    const answer = new Promise((resolve, reject) => { this._asked.set(id, (error) => (error ? reject(new Error(error)) : resolve())); });
    this._helper.contentWindow.postMessage({ awx: 'host', id, do: job, ...data }, this.web);
    return withTimeout(answer, 15000, 'The AWprox engine').finally(() => this._asked.delete(id));
  }

  /** `on`: what websites keep in this browser goes when AWprox closes. The page at their address does it, so it has to know in advance. */
  clearOnExit(on) { this._leaving = on; if (this._helper) this._ask('leave', { clear: on }).catch(() => {}); }

  /** The engine's service worker: /ax/sw.js for direct pages, /axt/sw.js and /axi/sw.js (the same file) through Tor and I2P. */
  startWorker(route = 'ax') { return this._ask('worker', { route }); }

  /**
   * Websites' own address does not get AWprox's sign-in cookie, so there an account shows a ticket (server/awx-pass.js): Tor and I2P
   * are for accounts only, and staff get in during maintenance.
   */
  async enter() {
    if (this.web === location.origin || !auth.isAccount) return;
    await this._ask('enter', await get('/api/proxy/ticket'));
  }

  /** Called when the page opens, before the server profile is even known: start the engine's worker now. */
  warm() {
    this.syncBlocking();
    return this.startWorker().catch(() => {});
  }

  // ------------------------------------------------------------- lifecycle
  /** Start (or switch) the runtime. Resolves when the engine is ready, rejects otherwise. */
  start({ profile }) {
    if (this._starting) {
      if (this._startingFor === profile?.id) return this._starting; // the same start is already on its way
      return this._starting.then(() => this.start({ profile }), () => this.start({ profile }));
    }
    this._startingFor = profile?.id;
    this._starting = this._start(profile).finally(() => { this._starting = null; this._startingFor = ''; });
    return this._starting;
  }

  async _start(profile) {
    clearTimeout(this._reconnectTimer);
    clearInterval(this._latencyTimer);
    if (profile?.tor || profile?.i2p) this.profile = profile; // from here on even a reconnect stays on Tor or I2P
    if (!profile?.available) {
      this._set('error', profile?.unavailableReason || 'The proxy is not available on this server.');
      throw new Error(this.error);
    }
    const mode = profile.tor ? 'tor' : profile.i2p ? 'i2p' : 'direct';
    const modeChanged = this.mode !== mode; // Tor and I2P pages live at other addresses (/axt/, /axi/), so open pages load again
    this.syncBlocking(); // the switch may have changed in another page (Settings in the OS)
    this._set('starting');
    this.log(`Starting the AWprox engine${VIA[mode]}`);
    try {
      const entered = this.enter();
      await Promise.all([this.startWorker(ROUTE[mode]), mode === 'direct' ? entered.catch(() => {}) : entered]);
      if (modeChanged) this.generation++;
      this.mode = mode;
      this.profile = profile;
      this.lastStartedAt = Date.now();
      this._failures = 0;
      this._set('ready');
      this.log('Connected');
      this._scheduleLatency();
      this.emit('started', { profile, modeChanged });
      this.measureLatency().catch(() => {}); // right away, so the UI shows a real number
    } catch (err) {
      this.log(`Start failed: ${err.message}`);
      this._set('error', err.message || String(err));
      throw err;
    }
  }

  stop() {
    clearInterval(this._latencyTimer);
    clearTimeout(this._reconnectTimer);
    this._set('idle');
  }

  async reconnect() {
    if (!this.profile) throw new Error('Nothing to reconnect to yet.');
    this.log('Reconnecting');
    await this.start({ profile: this.profile });
    this.emit('reconnected');
  }

  /** `keys`: shortcuts to be told of while the page has the keyboard, as "Ctrl+t" or "Alt+Shift+KeyX". */
  createFrame(iframe, { keys = [] } = {}) {
    if (this.status !== 'ready' && this.status !== 'degraded') throw new Error('The proxy is not connected.');
    return new ProxyFrame(this, iframe, ROUTE[this.mode] || 'ax', keys);
  }

  /** A frame for a Tor tab, whatever the other tabs use. Throws, and nothing loads, when Tor cannot be used. */
  async createTorFrame(iframe, { keys = [] } = {}) {
    const t = profiles.tor();
    if (!t.available) throw new Error(t.unavailableReason);
    await Promise.all([this.startWorker('axt'), this.enter()]);
    return new ProxyFrame(this, iframe, 'axt', keys);
  }

  // ------------------------------------------------------------- every website page at once (core/panic.js, fx/screen.js)
  pause() { for (const f of this.frames) f.send({ do: 'pause' }); }
  play() { for (const f of this.frames) f.send({ do: 'play' }); }
  css(id, text) { if (text) this.sheets.set(id, text); else this.sheets.delete(id); for (const f of this.frames) f.send({ do: 'css', id, text }); }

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
    if (!this.profile) return null;
    try {
      const r = await pingAwx(this.web);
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
  /** Runs a real end-to-end test of a profile (a real request through the engine) without disturbing the connection. */
  async test(profile, { onStep } = {}) {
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
    if (ok1 && profile.available) {
      ok2 = await run('server', 'The AWprox engine answers', async () => `in ${(await pingAwx(this.web)).ms} ms`);
    } else if (ok1) {
      push({ id: 'server', label: 'The AWprox engine', ok: false, ms: 0, detail: profile.unavailableReason || 'Not available on this server.' });
    }
    if (ok2) {
      const testUrl = (prefs.get('proxy.testUrl') || 'https://example.com/').trim();
      await run('request', `Request through the proxy${profile.tor ? ' and Tor' : profile.i2p ? ' and I2P' : ''} (${(() => { try { return new URL(testUrl).host; } catch { return 'test URL'; } })()})`, async () => {
        const res = await fetch(awxEncode(testUrl, profile.route), { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(profile.i2p ? 150000 : profile.tor ? 45000 : 20000) }); // I2P builds new tunnels first
        res.body?.cancel().catch(() => {});
        if (res.type === 'opaqueredirect') return 'a redirect';
        if (res.status >= 500) throw new Error(`The destination could not be reached (HTTP ${res.status}).`);
        if (res.status === 403) throw new Error('The server refused it (HTTP 403).');
        return `HTTP ${res.status}`;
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
    const worker = await this.startWorker().then(() => '', (err) => err.message);
    add('sw-reg', 'Engine service worker', !worker, worker || `Running at ${new URL(this.web).host}`);
    add('engine', 'Engine', this.mode ? true : null, this.mode ? `${this.label} (${this.status})` : 'Not started');
    add('profile', 'Connection', this.profile ? true : null, this.profile ? this.profile.name : 'None selected');
    add('latency', 'Server latency', this.latencyMs != null ? true : null, this.latencyMs != null ? `${this.latencyMs} ms` : 'Not measured');
    add('status', 'Runtime status', this.status === 'ready', this.error ? `${this.status}: ${this.error}` : this.status);
    add('cross-origin', 'Cross-origin isolated', null, String(self.crossOriginIsolated));
    add('storage', 'Persistent storage', navigator.storage?.persist ? true : null, navigator.storage?.persist ? 'Available' : 'Unavailable');
    add('ua', 'Browser', null, navigator.userAgent);
    return { items, logs: this.logs.slice(-30), lastTest: this.lastTest };
  }

  // ------------------------------------------------------------- ad blocking
  /** Applies Settings > Proxy > Block ads and trackers, which the engine's worker reads (public/sw-block.js). */
  syncBlocking() { return this._ask('block', { off: !prefs.get('proxy.blockAds') }).catch(() => { /* storage unavailable */ }); }

  /** A game screen is open: ad blocking pauses until `ms` from now (renewed while the screen stays open). */
  pauseBlocking(ms = 25000) { return this._ask('block', { pause: Date.now() + ms }).catch(() => { /* storage unavailable */ }); }
  resumeBlocking() { return this._ask('block', { pause: 0 }).catch(() => { /* storage unavailable */ }); }

  /** Forgets what websites kept in this browser: cookies, storage, databases, files. */
  async clearSiteData() {
    for (const name of ['__scramjet_controller', '__op', 'uv', 'uv$cookies']) { // left by the engines AWprox had before
      try { indexedDB.deleteDatabase(name); } catch { /* storage unavailable */ }
    }
    await this._ask('clear');
  }
}

export const runtime = new ProxyRuntime();
window.__awxPages = runtime; // for the page around this one: core/panic.js, fx/screen.js

// Every page with a running proxy (browser windows, game screens) follows the chosen connection, also when another window
// changed it (prefs fire on storage events), and re-checks Tor and I2P when the sign-in changes.
const follow = () => { if (runtime.status !== 'idle') runtime.start({ profile: profiles.active() }).catch(() => {}); };
prefs.on('change:proxy.profile', follow);
auth.on('change', () => {
  if (profiles.activeId() !== BUILTIN_ID) follow();
  else if (runtime.status !== 'idle') runtime.enter().catch(() => {});
});
prefs.on('change:panic.config', () => { for (const f of runtime.frames) f.sendKeys(); });
