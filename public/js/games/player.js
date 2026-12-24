/* The game screen: a now.gg game opened through the AWprox proxy inside the hub, with a
 * toolbar, reload and fullscreen. Status is only what really happened: "Streaming" appears once now.gg's video is
 * actually playing inside the page, never before. */
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { runtime, FRAME_ALLOW, FRAME_SANDBOX } from '../proxy/runtime.js';
import { profiles } from '../proxy/profiles.js';
import { gameArt } from './art.js';

let preparing = null;
/** Gets the proxy connected for games (and site windows, os/apps/site.js) without showing anything. Safe to call many times (hover, opening a game). */
export function prepareProxy() {
  if (!preparing) preparing = connect().finally(() => { preparing = null; });
  return preparing;
}

async function connect() {
  if (!profiles.info) await profiles.loadInfo();
  const profile = profiles.active();
  if (!profile?.available) throw new Error(profile?.unavailableReason || 'No proxy server is available.');
  const live = runtime.status === 'ready' || runtime.status === 'degraded';
  if (!(live && runtime.profile?.id === profile.id)) await runtime.start({ profile });
}

// Only the game: now.gg's page around it (header, ads, other games) is hidden and the game's section fills the screen.
// Only while the game or its Play button is on the page, so a changed now.gg page shows whole, never blank. Dialogs
// (sign-in, consent) stay. The game is an Android stream's video, or a web (HTML5) game's frame.
const MARKS = ['#js-game-video', '#ng-play-browser-btn', '#htmlFrame'];
const PLAYING = `:root:has(${MARKS.join(', ')})`;
const GAME = `section:has(${MARKS.join(', ')}):not(:has(${MARKS.map((m) => `section ${m}`).join(', ')}))`;
const GAME_ONLY = `${PLAYING}, ${PLAYING} body { overflow: hidden !important; background: #000 !important; }
${PLAYING} body * { visibility: hidden !important; }
${PLAYING} ${GAME}, ${PLAYING} ${GAME} *, ${PLAYING} [role=dialog], ${PLAYING} [role=dialog] *, ${PLAYING} dialog, ${PLAYING} dialog * { visibility: visible !important; }
${PLAYING} ${GAME} { position: fixed !important; inset: 0 !important; z-index: 2147483646 !important; width: 100vw !important; height: 100vh !important; max-width: none !important; max-height: none !important; margin: 0 !important; background: #000 !important; }`;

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
          h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'data-tip': 'Close', 'aria-label': 'Close game', onclick: () => this.onClose() }, icon('x')))),
      h('div', { class: 'gs-body' }, this.stage),
      h('p', { class: 'gs-hint dim' }, 'Press ', h('b', {}, 'Play in browser'), ` on now.gg to start. ${g.web ? 'This web game is loaded from now.gg and runs in this page' : 'The game runs on now.gg’s servers'}: it may show its own ads, a queue or a busy message, and some games ask you to sign in to now.gg.`));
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
    this.frameHost.replaceChildren(this.iframe);
    this.frame = runtime.createFrame(this.iframe);
    this.frame.css('game', GAME_ONLY);
    this.frame.on('page', (page) => this.onPage(page));
    this.frame.on('open', (url) => window.open(this.frame.address(url), '_blank', 'noopener'));
    this.frame.go(this.game.url);
    this.state = 'loading';
  }

  /** What the page in the frame says about itself. It can be used as soon as it is parsed: ad-heavy pages finish loading much later. */
  onPage(page) {
    if (this.state === 'error' || this.state === 'idle') return;
    const problem = page.ready !== 'loading' && this.problem(page);
    if (problem) { this.fail(problem.title, problem.detail, 'Did not load'); return; }
    if (this.state === 'loading') {
      if (page.ready === 'loading' || !page.filled) return;
      this.veil.hidden = true;
      this.state = 'ready';
      this.setPill('ok', `Page loaded in ${((performance.now() - this.t0) / 1000).toFixed(1)} s`);
      this.iframe?.focus();
    }
    if (page.playing && this.state !== 'streaming') { this.state = 'streaming'; this.setPill('ok live', 'Streaming'); }
    else if (!page.playing && this.state === 'streaming') { this.state = 'ready'; this.setPill('ok', 'Page loaded'); }
  }

  /** The page is an error rather than now.gg: the engine's own error page, or an HTTP error from now.gg. */
  problem({ error, status }) {
    if (error) return { title: 'now.gg could not be reached through the proxy', detail: `The proxy server could not open now.gg. ${error.slice(0, 140)}` };
    if (status >= 400) return { title: `now.gg answered with an error (HTTP ${status})`, detail: 'now.gg may be busy or refusing this connection. Try again in a moment, or open the game on now.gg directly.' };
    return null;
  }

  onRuntime(status, err) {
    if (this.state === 'idle' || this.state === 'error') return;
    if (status === 'degraded') this.setPill('warn', 'Reconnecting');
    else if (status === 'ready' && this.state !== 'starting') this.setPill('ok', this.state === 'streaming' ? 'Streaming' : 'Page loaded');
    else if (status === 'error' && this.state !== 'starting') this.fail('The proxy connection was lost', err);
  }

  fail(title, detail, pill = 'Not connected') {
    this.state = 'error';
    this.setPill('err', pill);
    this.showVeil(title, detail || '', { error: true });
  }

  reload() {
    if (!this.frame || this.state === 'error') { this.start(); return; }
    this.state = 'loading';
    this.t0 = performance.now();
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
    clearInterval(this.adsTimer);
    if (this.adsTimer) runtime.resumeBlocking();
    clearTimeout(this.sleepTimer);
    if (document.fullscreenElement === this.stage) document.exitFullscreen().catch(() => {});
    this.offs.forEach((off) => off());
    this.destroyFrame();
    this.el.remove();
  }
}
