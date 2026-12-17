/* A site in a window of its own, the way a game opens on its game screen: only the site, through AWprox, with Back,
 * Reload and what really happened (connecting, loading, loaded, or why not). Tabs, the address bar and bookmarks stay
 * in the Browser, and a link that opens a new tab opens it there. */
import { h, mount as fill } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { prefs } from '../../core/prefs.js';
import { panicKeyHandler } from '../../core/panic.js';
import { runtime, FRAME_ALLOW, FRAME_SANDBOX } from '../../proxy/runtime.js';
import { prepareProxy } from '../../games/player.js';
import { appTile } from '../apps.js';

const NET = { ready: ['ok', 'Loaded'], degraded: ['warn', 'Reconnecting'], error: ['err', 'Not connected'], idle: ['err', 'Not connected'] };

export function mount(body, ctx) {
  const { app } = ctx;
  let iframe = null;
  let frame = null;
  let state = 'starting'; // starting | loading | ready | error
  let t0 = 0;
  let seen = null; // the page last shown: a reload waits for the next one
  let run = 0; // a newer start (or closing the window) wins over one still connecting

  const pill = h('span', { class: 'site-pill', role: 'status' });
  const setPill = (tone, text) => fill(pill, h('span', { class: `dot ${tone}` }), text);
  const veil = h('div', { class: 'site-veil' });
  const stage = h('div', { class: 'site-body' }, veil);
  const btn = (name, label, onclick) => h('button', { class: 'btn btn-icon btn-ghost btn-sm', type: 'button', 'aria-label': label, 'data-tip': label, 'data-tip-pos': 'bottom', onclick }, icon(name));
  body.append(h('section', { class: 'site-app' }, h('div', { class: 'site-bar' }, btn('arrow-left', 'Back', () => frame?.back()), btn('reload', 'Reload', reload), pill), stage));

  function showVeil(title, detail, error = false) {
    veil.hidden = false;
    veil.classList.toggle('error', error);
    fill(veil, h('div', {}, appTile(app, 72), h('strong', {}, title), h('span', { class: 'dim' }, detail),
      error ? h('button', { class: 'btn btn-primary', type: 'button', onclick: start }, icon('reload'), 'Try again') : h('span', { class: 'spinner' })));
  }

  function destroyFrame() {
    frame?.destroy();
    iframe?.remove();
    frame = iframe = seen = null;
  }

  function fail(detail) {
    state = 'error';
    setPill('err', 'Not connected');
    showVeil('The proxy could not connect', detail, true);
  }

  async function start() {
    const mine = ++run;
    destroyFrame(); // at once: nothing goes on loading the old way while the connection changes
    state = 'starting';
    setPill('busy', 'Connecting');
    showVeil(`Opening ${app.name}`, 'Connecting to the proxy...');
    try {
      await prepareProxy();
      if (mine !== run) return;
      iframe = h('iframe', { class: 'site-frame', title: app.name, allow: FRAME_ALLOW, sandbox: FRAME_SANDBOX, referrerpolicy: 'no-referrer', allowfullscreen: true });
      frame = runtime.createFrame(iframe);
    } catch (err) {
      if (mine === run) fail(err.message);
      return;
    }
    iframe.addEventListener('load', shown);
    stage.prepend(iframe);
    state = 'loading';
    t0 = performance.now();
    setPill('busy', 'Loading');
    showVeil(`Opening ${app.name}`, `Loading ${new URL(app.url).host}...`);
    frame.go(app.url);
  }

  /** The page can be used: as soon as it is parsed (busy pages fire `load` much later), or on `load`. Once per page. */
  function shown() {
    const doc = frame?.document();
    if (!doc || doc === seen || state === 'error' || !frame.currentUrl()) return; // not the empty frame before the page
    seen = doc;
    const own = doc.title === 'AWprox'; // the engine's own error page (server/awx-engine.js): the site was not reached
    setPill(own ? 'err' : 'ok', own ? 'Did not load' : state === 'loading' ? `Loaded in ${((performance.now() - t0) / 1000).toFixed(1)} s` : 'Loaded');
    state = 'ready';
    veil.hidden = true;
    doc.addEventListener('keydown', panicKeyHandler, true); // proxied pages do not run our scripts
    doc.addEventListener('click', newTab, true);
  }

  /** A link that opens a new tab opens it in the Browser, as links out of an installed app do. */
  function newTab(e) {
    const a = e.target?.closest?.('a[href]');
    if (!a || e.defaultPrevented || !(a.target === '_blank' || e.ctrlKey || e.metaKey)) return;
    const real = frame?.decode(a.href);
    if (!real || !/^https?:/i.test(real)) return;
    e.preventDefault();
    e.stopPropagation();
    ctx.os.desktop.launch('browser', { url: real });
  }

  function reload() {
    if (!frame || state === 'error') { start(); return; }
    state = 'loading';
    t0 = performance.now();
    setPill('busy', 'Loading');
    frame.reload();
  }

  const watch = setInterval(() => {
    const doc = state === 'loading' && !document.hidden && frame?.document();
    if (doc && doc.readyState !== 'loading' && doc.body?.childElementCount) shown();
  }, 250);
  const offs = [
    runtime.on('status', (s) => { if (state === 'ready' && NET[s]) setPill(...NET[s]); }),
    // Another connection was chosen (Tor on or off, here or in another window): load the site again that way. As in the
    // Browser, the page goes at once, so it never keeps going out directly while Tor starts.
    prefs.on('change:proxy.profile', () => start()),
    runtime.on('started', ({ modeChanged }) => { if (modeChanged && state !== 'starting') start(); }),
  ];
  start();

  return {
    destroy() { run++; clearInterval(watch); offs.forEach((off) => off()); destroyFrame(); },
    onFocus() { try { iframe?.contentWindow?.focus(); } catch { /* ignore */ } },
  };
}
