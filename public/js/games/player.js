/* The game screen: a now.gg game opened through the AWprox proxy (Rammerhead unless Settings say otherwise) inside the hub, with a
 * toolbar, reload and fullscreen. Status is only what really happened: "Streaming" appears once now.gg's video is
 * actually playing inside the page, never before. */
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { prefs } from '../core/prefs.js';
import { panicKeyHandler } from '../core/panic.js';
import { runtime, FRAME_ALLOW, FRAME_SANDBOX } from '../proxy/runtime.js';
import { profiles } from '../proxy/profiles.js';
import { ENGINES, usableEngine } from '../proxy/engine.js';
import { gameArt } from './art.js';
import { go } from '../core/views.js';

export const gameEngine = () => { const e = prefs.get('games.proxyEngine'); return usableEngine(ENGINES.includes(e) ? e : 'rammerhead'); };

let preparing = null;
/** Gets the proxy connected for games without showing anything. Safe to call many times (hover, opening a game). */
export function prepareProxy() {
  if (!preparing) preparing = connect().finally(() => { preparing = null; });
  return preparing;
}

async function connect() {
  if (!profiles.info) await profiles.loadInfo();
  const profile = profiles.active();
  if (!profile?.available) throw new Error(profile?.unavailableReason || 'No proxy server is available.');
  const engine = gameEngine();
  const live = runtime.status === 'ready' || runtime.status === 'degraded';
  if (!(live && runtime.engine === engine && runtime.profile?.id === profile.id)) await runtime.start({ engine, profile });
}

/** Opens a game in a normal proxy tab (a Browser window inside AWprox OS). */
export function openInBrowser(game) {
  const engine = gameEngine();
  if (document.documentElement.classList.contains('embed') && window.parent !== window) {
    window.parent.postMessage({ type: 'awx:open-url', url: game.url, engine }, location.origin);
    return;
  }
  go(`/awprox?${new URLSearchParams({ url: game.url, engine })}`); // the browser opens inside the XDS Global page
}

/** Finds a playing <video> in the proxied page or the frames inside it (they are same-origin through the proxy). */
function streaming(doc, depth = 0) {
  if (!doc || depth > 2) return false;
  try {
    for (const v of doc.querySelectorAll('video')) if (v.videoWidth > 0 && !v.paused && v.readyState >= 2) return true;
    for (const f of doc.querySelectorAll('iframe')) { let d = null; try { d = f.contentDocument; } catch { /* another origin */ } if (streaming(d, depth + 1)) return true; }
  } catch { /* page navigating */ }
  return false;
}

// Only the game: now.gg's page around it (header, ads, other games) is hidden and the game's section fills the screen.
// Only while the game or its Play button is on the page, so a changed now.gg page shows whole, never blank. Dialogs
// (sign-in, consent) stay. "Open in a browser tab" still shows the full page.
const PLAYING = ':root:has(#js-game-video, #ng-play-browser-btn)';
const GAME = 'section:has(#js-game-video, #ng-play-browser-btn):not(:has(section #js-game-video, section #ng-play-browser-btn))';
const GAME_ONLY = `${PLAYING}, ${PLAYING} body { overflow: hidden !important; background: #000 !important; }
${PLAYING} body * { visibility: hidden !important; }
${PLAYING} ${GAME}, ${PLAYING} ${GAME} *, ${PLAYING} [role=dialog], ${PLAYING} [role=dialog] *, ${PLAYING} dialog, ${PLAYING} dialog * { visibility: visible !important; }
${PLAYING} ${GAME} { position: fixed !important; inset: 0 !important; z-index: 2147483646 !important; width: 100vw !important; height: 100vh !important; max-width: none !important; max-height: none !important; margin: 0 !important; background: #000 !important; }`;

/** Adds the game-only style to the proxied page (a constructed sheet: the page's own rules cannot block it). */
function gameOnly(doc) {
  const win = doc?.defaultView;
  if (!win || win.__awxGameOnly) return;
  const sheet = new win.CSSStyleSheet();
  sheet.replaceSync(GAME_ONLY);
  doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
  win.__awxGameOnly = true;
}

export class GameScreen {
  /** @param {{game: object, onClose: () => void}} o */
  constructor({ game, onClose }) {
    this.game = game;
    this.onClose = onClose;
    this.state = 'idle';
    this.offs = [];
    this.build();
  }

  build() {
    const g = this.game;
    this.pill = h('span', { class: 'gs-pill', role: 'status' });
    this.fsBtn = h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'data-tip': 'Fullscreen', 'aria-label': 'Fullscreen', onclick: () => this.toggleFullscreen() }, icon('fullscreen'));
    this.frameHost = h('div', { class: 'gs-frame-host' });
    this.veil = h('div', { class: 'gs-veil' });
    this.float = h('div', { class: 'gs-float' },
      h('button', { class: 'btn btn-icon', type: 'button', 'aria-label': 'Reload game', onclick: () => this.reload() }, icon('reload')),
      h('button', { class: 'btn btn-icon', type: 'button', 'aria-label': 'Exit fullscreen', onclick: () => this.toggleFullscreen(false) }, icon('fullscreen-exit')));
    this.stage = h('div', { class: 'gs-stage', onpointermove: () => this.wake() }, this.frameHost, this.veil, this.float);
    this.el = h('section', { class: 'gs', 'aria-label': `${g.name} game screen` },
      h('header', { class: 'gs-bar' },
        h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'data-tip': 'Back to games', 'aria-label': 'Back to games', onclick: () => this.onClose() }, icon('arrow-left')),
        h('span', { class: 'gs-icon' }, gameArt(g, { size: 32, eager: true })),
        h('div', { class: 'gs-title' }, h('strong', { class: 'truncate' }, g.name), this.pill),
        h('div', { class: 'gs-actions' },
          h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'data-tip': 'Reload', 'aria-label': 'Reload game', onclick: () => this.reload() }, icon('reload')),
          this.fsBtn,
          h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'data-tip': 'Open in a browser tab', 'aria-label': 'Open in a browser tab', onclick: () => openInBrowser(g) }, icon('external')),
          h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'data-tip': 'Close', 'aria-label': 'Close game', onclick: () => this.onClose() }, icon('x')))),
      h('div', { class: 'gs-body' }, this.stage),
      h('p', { class: 'gs-hint dim' }, 'Press ', h('b', {}, 'Play in browser'), ' on now.gg to start. The game runs on now.gg’s servers: it may show its own ads, a queue or a busy message, and some games ask you to sign in to now.gg.'));
    const onFs = () => this.syncFullscreen();
    document.addEventListener('fullscreenchange', onFs);
    this.offs.push(() => document.removeEventListener('fullscreenchange', onFs));
    this.offs.push(runtime.on('status', (s, err) => this.onRuntime(s, err)));
  }

  setPill(tone, text) {
    this.pill.className = `gs-pill ${tone}`;
    mount(this.pill, h('span', { class: `dot ${tone}` }), text);
  }

  showVeil(title, detail = '', { error = false } = {}) {
    this.veil.hidden = false;
    this.veil.classList.toggle('error', error);
    mount(this.veil, h('div', { class: 'gs-veil-card' },
      h('span', { class: 'gs-veil-art' }, gameArt(this.game, { size: 96, eager: true })),
      h('strong', {}, title),
      detail ? h('span', { class: 'dim' }, detail) : null,
      error
        ? h('div', { class: 'row-wrap', style: { justifyContent: 'center' } }, h('button', { class: 'btn btn-primary', type: 'button', onclick: () => this.start() }, icon('reload'), 'Try again'), h('a', { class: 'btn', href: this.game.url, target: '_blank', rel: 'noopener noreferrer' }, icon('external'), 'Open on now.gg'))
        : h('span', { class: 'spinner' })));
  }

  async start() {
    this.t0 = performance.now();
    this.state = 'starting';
    this.setPill('busy', 'Connecting');
    this.showVeil(`Starting ${this.game.name}`, 'Connecting to the proxy...');
    try {
      await prepareProxy();
      // now.gg refuses to start a game when its ads are blocked ("Ad blocker detected"), so Settings > Proxy > Block ads
      // and trackers is paused while a game screen is open, and comes back by itself when it closes.
      await runtime.pauseBlocking();
    } catch (err) {
      this.fail('The proxy could not connect', err.message);
      return;
    }
    if (!this.el.isConnected) return;
    clearInterval(this.adsTimer);
    this.adsTimer = setInterval(() => runtime.pauseBlocking(), 10000);
    this.setPill('busy', 'Loading');
    this.showVeil(`Starting ${this.game.name}`, 'Loading now.gg...');
    this.destroyFrame();
    this.iframe = h('iframe', { class: 'gs-frame', title: this.game.name, allow: FRAME_ALLOW, sandbox: FRAME_SANDBOX, referrerpolicy: 'no-referrer', allowfullscreen: true });
    this.iframe.addEventListener('load', () => this.onLoad());
    this.frameHost.replaceChildren(this.iframe);
    this.frame = runtime.createFrame(this.iframe);
    this.frame.go(this.game.url);
    this.state = 'loading';
    this.ticks = 0;
    clearInterval(this.watch);
    this.watch = setInterval(() => this.check(), 250);
  }

  /** The game page is usable: called as soon as its document is parsed (ad-heavy pages fire `load` much later), or on `load`. */
  onLoad() {
    if (this.state === 'error' || this.state === 'idle') return;
    let href = '';
    try { href = this.iframe?.contentWindow?.location.href || ''; } catch { href = 'cross-origin'; }
    if (!href || href === 'about:blank') return; // the empty frame before the game page starts
    const problem = this.loadProblem();
    if (problem) { this.fail(problem.title, problem.detail, 'Did not load'); return; }
    this.veil.hidden = true;
    if (this.state === 'loading') this.loadedMs = Math.round(performance.now() - this.t0);
    this.state = 'ready';
    this.setPill('ok', this.loadedMs ? `Page loaded in ${(this.loadedMs / 1000).toFixed(1)} s` : 'Page loaded');
    try {
      const doc = this.frame?.document();
      doc?.addEventListener('keydown', panicKeyHandler, true); // proxied pages do not run our scripts
      gameOnly(doc);
    } catch { /* error page from another origin */ }
    this.iframe?.focus();
  }

  /** The page in the frame is an error rather than now.gg: the proxy's own error text, or an HTTP error from now.gg. */
  loadProblem() {
    let status = 0;
    let text = '';
    try { status = this.iframe.contentWindow.performance.getEntriesByType('navigation')[0]?.responseStatus || 0; } catch { /* not readable */ }
    try { text = (this.frame?.document()?.body?.innerText || '').trim(); } catch { /* not readable */ }
    if (/^Internal Service Worker Error/i.test(text)) return { title: 'now.gg could not be reached through the proxy', detail: `The proxy server could not open now.gg. ${text.replace(/^Internal Service Worker Error:\s*/i, '').slice(0, 140)}` };
    if (status >= 400) return { title: `now.gg answered with an error (HTTP ${status})`, detail: 'now.gg may be busy or refusing this connection. Try again in a moment, or open the game on now.gg directly.' };
    return null;
  }

  check() {
    if (document.hidden || !this.frame) return;
    const doc = this.frame.document();
    if (this.state === 'loading') {
      if (doc && doc.readyState !== 'loading' && doc.body?.childElementCount) this.onLoad();
      return;
    }
    if (++this.ticks % 4) return; // after loading, once a second is enough to notice the stream
    const live = streaming(doc);
    if (live && this.state !== 'streaming') { this.state = 'streaming'; this.setPill('ok live', 'Streaming'); }
    else if (!live && this.state === 'streaming') { this.state = 'ready'; this.setPill('ok', 'Page loaded'); }
  }

  onRuntime(status, err) {
    if (this.state === 'idle' || this.state === 'error') return;
    if (status === 'degraded') this.setPill('warn', 'Reconnecting');
    else if (status === 'ready' && this.state !== 'starting') this.setPill('ok', this.state === 'streaming' ? 'Streaming' : 'Page loaded');
    else if (status === 'error' && this.state !== 'starting') this.fail('The proxy connection was lost', err);
  }

  fail(title, detail, pill = 'Not connected') {
    this.state = 'error';
    clearInterval(this.watch);
    this.setPill('err', pill);
    this.showVeil(title, detail || '', { error: true });
  }

  reload() {
    if (!this.frame || this.state === 'error') { this.start(); return; }
    this.state = 'loading';
    this.setPill('busy', 'Loading');
    this.frame.reload();
  }

  // ------------------------------------------------------------- fullscreen
  get fullscreen() { return document.fullscreenElement === this.stage || this.el.classList.contains('gs-pseudo-fs'); }

  async toggleFullscreen(want = !this.fullscreen) {
    if (want === this.fullscreen) return;
    if (!want) {
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
      this.el.classList.remove('gs-pseudo-fs');
      this.syncFullscreen();
      return;
    }
    try {
      if (!this.stage.requestFullscreen) throw new Error('no Fullscreen API');
      await this.stage.requestFullscreen({ navigationUI: 'hide' });
      screen.orientation?.lock?.('landscape').catch(() => {}); // phones: games are mostly landscape
    } catch {
      this.el.classList.add('gs-pseudo-fs'); // iPhone Safari has no element fullscreen: fill the window instead
    }
    this.syncFullscreen();
    this.iframe?.focus();
  }

  syncFullscreen() {
    const on = this.fullscreen;
    this.el.classList.toggle('gs-fs', on);
    mount(this.fsBtn, icon(on ? 'fullscreen-exit' : 'fullscreen'));
    this.fsBtn.setAttribute('aria-label', on ? 'Exit fullscreen' : 'Fullscreen');
    this.fsBtn.dataset.tip = on ? 'Exit fullscreen' : 'Fullscreen';
    if (on) this.wake();
  }

  /** In fullscreen the small controls show while the pointer moves and fade after a moment. */
  wake() {
    if (!this.fullscreen) return;
    this.stage.classList.add('awake');
    clearTimeout(this.sleepTimer);
    this.sleepTimer = setTimeout(() => this.stage.classList.remove('awake'), 2500);
  }

  destroyFrame() {
    this.frame?.destroy();
    this.iframe?.remove();
    this.frame = null;
    this.iframe = null;
  }

  destroy() {
    this.state = 'idle';
    clearInterval(this.watch);
    clearInterval(this.adsTimer);
    if (this.adsTimer) runtime.resumeBlocking();
    clearTimeout(this.sleepTimer);
    if (document.fullscreenElement === this.stage) document.exitFullscreen().catch(() => {});
    this.offs.forEach((off) => off());
    this.destroyFrame();
    this.el.remove();
  }
}
