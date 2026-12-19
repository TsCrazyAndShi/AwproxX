/* Proxy runtime: the AWprox engine (server/awx-engine.js and public/ax/), straight from this server or through Tor, with
 * connection tests, latency checks and reconnect. It never reports "ready" until the engine's service worker runs. */
import { Emitter } from '../core/emitter.js';
import { prefs } from '../core/prefs.js';
import { awxEncode, awxDecode, pingAwx } from './awx.js';
import { profiles, BUILTIN_ID } from './profiles.js';
import { auth } from '../core/auth.js';

const ROUTE = { direct: 'ax', tor: 'axt', i2p: 'axi' }; // each mode's engine addresses
const VIA = { direct: '', tor: ' through Tor', i2p: ' through I2P' };

/** What a proxied page may use, shared by the browser tabs and the game screen. */
export const FRAME_ALLOW = 'fullscreen; autoplay; clipboard-read; clipboard-write; encrypted-media; picture-in-picture; geolocation; microphone; camera; gamepad';
export const FRAME_SANDBOX = 'allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-pointer-lock allow-presentation allow-orientation-lock';

const CONTROL = 'awx-assets-control'; // the ad blocking switches, read by public/sw-block.js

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

/** One frame showing proxied pages: straight from this server, or through Tor or I2P (`route`: "ax", "axt" or "axi"). */
class ProxyFrame {
  constructor(runtime, iframe, route = 'ax') {
    this.runtime = runtime;
    this.iframe = iframe;
    this.route = route;
    this.generation = runtime.generation;
  }

  go(url) { this.iframe.src = awxEncode(url, this.route); }
  back() { this.traverse('back'); }
  forward() { this.traverse('forward'); }

  /** Through this frame's own pages. history.back() steps the whole tab's history, so it could move another frame (a
   * window or tab that changed page since); the Navigation API keeps to this one. */
  traverse(dir) {
    try {
      const w = this.iframe.contentWindow;
      const nav = w?.navigation;
      if (!nav) w?.history[dir]();
      else if (dir === 'back' ? nav.canGoBack : nav.canGoForward) for (const p of Object.values(nav[dir]())) p.catch(() => {}); // a newer navigation may cancel it
    } catch { /* ignore */ }
  }
  reload() { try { this.iframe.contentWindow?.location.reload(); } catch { this.iframe.src = this.iframe.src; } }

  /** Turn a proxied URL (location or link href) back into the real address, or null. */
  decode(href) {
    try { return awxDecode(new URL(href, this.iframe.contentWindow?.location.href || location.href).href); } catch { return null; }
  }

  /** The real (decoded) URL of the page currently shown, or null when not on a proxied page. */
  currentUrl() {
    try {
      const w = this.iframe.contentWindow;
      const href = w?.location.href;
      if (!href || href === 'about:blank') return null;
      // A proxied page in a frame shows its site's own path on this server's address, and names its site (public/ax/rt.js).
      const site = w.__awxEngine;
      return this.decode(href) || (typeof site === 'string' ? new URL(w.location.pathname + w.location.search + w.location.hash, site).href : null);
    } catch { return null; }
  }

  document() {
    try { return this.iframe.contentDocument; } catch { return null; }
  }

  title() {
    return this.document()?.title || '';
  }

  /** The REAL favicon address declared by the page (http/https only), or '' when none. Never fetch this directly. */
  favicon() {
    const raw = this.document()?.querySelector?.('link[rel~="icon"], link[rel="shortcut icon"]')?.getAttribute('href');
    const page = this.currentUrl();
    if (!raw || !page) return '';
    let href = '';
    // Not link.href: the page sits at an engine address, so "/icon.png" would resolve to this server instead of the site.
    try { href = this.decode(raw) || new URL(raw, page).href; } catch { /* not an address */ }
    return /^https?:/i.test(href) ? href : '';
  }

  /** Build the proxied (same-origin, service-worker routed) URL for a real address. */
  proxify(realUrl) { return awxEncode(realUrl, this.route); }

  destroy() {
    try { this.iframe.src = 'about:blank'; } catch { /* ignore */ }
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
    this._workers = {};
    this.logs = [];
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

  // ------------------------------------------------------------- service workers
  /** The engine's service worker: /ax/sw.js for direct pages, /axt/sw.js and /axi/sw.js (the same file) through Tor and I2P. */
  async startWorker(route = 'ax') {
    if (!('serviceWorker' in navigator)) throw new Error('This browser does not support service workers, which the proxy needs.');
    if (!window.isSecureContext) throw new Error('The proxy needs a secure page (https:// or http://localhost). Open AWprox over https.');
    const scope = `/${route}/`;
    this._workers[scope] ||= navigator.serviceWorker.register(`${scope}sw.js`, { scope, updateViaCache: 'none' }).catch((err) => { delete this._workers[scope]; throw err; });
    return waitActive(await this._workers[scope]);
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
      await withTimeout(this.startWorker(ROUTE[mode]), 15000, 'Starting the AWprox engine');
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

  createFrame(iframe) {
    if (this.status !== 'ready' && this.status !== 'degraded') throw new Error('The proxy is not connected.');
    return new ProxyFrame(this, iframe, ROUTE[this.mode] || 'ax');
  }

  /** A frame for a Tor tab, whatever the other tabs use. Throws, and nothing loads, when Tor cannot be used. */
  async createTorFrame(iframe) {
    const t = profiles.tor();
    if (!t.available) throw new Error(t.unavailableReason);
    await withTimeout(this.startWorker('axt'), 15000, 'Starting the AWprox engine through Tor');
    return new ProxyFrame(this, iframe, 'axt');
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
    if (!this.profile) return null;
    try {
      const r = await pingAwx();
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
      ok2 = await run('server', 'The AWprox engine answers', async () => `in ${(await pingAwx()).ms} ms`);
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
    let reg = null;
    try { reg = await navigator.serviceWorker?.getRegistration('/ax/'); } catch { /* ignore */ }
    add('sw-reg', 'Engine service worker', Boolean(reg?.active), reg ? `scope ${reg.scope}, state ${reg.active?.state || reg.installing?.state || reg.waiting?.state}` : 'Not registered yet');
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
  async syncBlocking() {
    try {
      const c = await caches.open(CONTROL);
      if (prefs.get('proxy.blockAds')) await c.delete('/__awx_block/off');
      else await c.put('/__awx_block/off', new Response('1'));
    } catch { /* storage unavailable */ }
  }

  /** A game screen is open: ad blocking pauses until `ms` from now (renewed while the screen stays open). */
  async pauseBlocking(ms = 25000) {
    try { await (await caches.open(CONTROL)).put('/__awx_block/pause', new Response(String(Date.now() + ms))); } catch { /* storage unavailable */ }
  }

  async resumeBlocking() {
    try { await (await caches.open(CONTROL)).delete('/__awx_block/pause'); } catch { /* storage unavailable */ }
  }

  async clearSiteData() {
    // The engine keeps sites' cookies in this browser under engine paths, some HttpOnly: a new generation leaves them all
    // behind at once (public/ax/cookies.js).
    try { document.cookie = `awx_axg=${Date.now().toString(36)}; path=/; max-age=31536000; SameSite=Lax`; } catch { /* cookies blocked */ }
    for (const name of ['__scramjet_controller', '__op', 'uv', 'uv$cookies']) { // left by the engines AWprox had before
      try { indexedDB.deleteDatabase(name); } catch { /* storage unavailable */ }
    }
  }
}

export const runtime = new ProxyRuntime();

// Every page with a running proxy (browser windows, game screens) follows the chosen connection, also when another window
// changed it (prefs fire on storage events), and re-checks Tor and I2P when the sign-in changes.
const follow = () => { if (runtime.status !== 'idle') runtime.start({ profile: profiles.active() }).catch(() => {}); };
prefs.on('change:proxy.profile', follow);
auth.on('change', () => { if (profiles.activeId() !== BUILTIN_ID) follow(); });
