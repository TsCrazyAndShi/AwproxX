/* Internal pages of the AWprox browser (awprox://newtab, history, bookmarks, downloads, diagnostics, settings). */
import { h, mount, formatBytes, timeAgo, copyText } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { logoEl } from '../core/brand.js';
import { toast, confirmDialog, promptDialog, contextMenu } from '../core/ui.js';
import { prefs } from '../core/prefs.js';
import { runtime, FRAME_ALLOW, FRAME_SANDBOX } from './runtime.js';
import { profiles } from './profiles.js';
import { bookmarks, history, downloads } from './library.js';
import { siteIcon, siteIconEvents } from './site-icons.js';
import { ENGINES, ENGINE_NAMES } from './engine.js';
import { hostOf, searchEngine, resolveInput } from './search.js';
import { shortcuts, shortcutIcon } from './shortcuts.js';
import { statusInfo } from './connect-panel.js';
import { aboutPage } from './about-page.js';
import { staffMessageCard } from '../ui/staff-messages.js';

function pageShell(title, subtitle, ...body) {
  return h('div', { class: 'pb-page-inner' }, h('header', { class: 'pb-page-head' }, h('h1', {}, title), subtitle ? h('p', { class: 'muted' }, subtitle) : null), ...body);
}

// ------------------------------------------------------------------ new tab
function newTabPage(ctx) {
  const incognito = Boolean(ctx.browser?.active?.incognito);
  const torTab = Boolean(ctx.browser?.active?.tor);
  const root = h('div', { class: 'pb-page-inner pb-newtab' });
  const staffCard = staffMessageCard({ variant: 'inline' });
  const placeholder = () => `Search ${searchEngine().label} or enter a web address`;
  const input = h('input', { class: 'pb-nt-input', type: 'text', placeholder: placeholder(), 'aria-label': 'Search or enter address', spellcheck: false, autocomplete: 'off' });
  const form = h('form', { class: 'pb-nt-search', onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) ctx.navigate(input.value); } }, icon('search'), input);
  const conn = h('div', { class: 'pb-nt-conn' });
  const grid = h('div', {});
  let first = true; // tiles pop in one after another the first time only, not on every later update

  // The launcher grid: the site shortcuts (shared with the AWprox OS desktop), then "Add".
  function tile(s, i) {
    const art = shortcutIcon(s, 34);
    const box = h('span', { class: 'pb-tile-icon' }, art);
    if (art.tagName === 'IMG' && !art.complete) { // a shimmer until the icon is in
      box.classList.add('awl-skel');
      const done = () => box.classList.remove('awl-skel');
      art.addEventListener('load', done, { once: true });
      art.addEventListener('error', done, { once: true });
    }
    const t = h('button', { class: `pb-tile${first ? ' awl-pop' : ''}`, type: 'button', onclick: () => ctx.navigate(s.url), 'data-tip': s.url }, box, h('span', { class: 'pb-tile-title truncate' }, s.name));
    t.addEventListener('contextmenu', (e) => { e.preventDefault(); shortcutMenu(s, e.clientX, e.clientY); });
    if (first) t.style.setProperty('--awl-delay', `${i * 35}ms`);
    return t;
  }

  async function addShortcut() {
    const v = await promptDialog({ title: 'Add a shortcut', label: 'Web address', placeholder: 'example.com', okText: 'Add', validate: (x) => (resolveInput(x).type === 'url' ? null : 'Enter a web address, for example example.com') });
    if (!v) return;
    const { url } = resolveInput(v);
    shortcuts.add(hostOf(url) || url, url);
  }

  function shortcutMenu(s, x, y) {
    const list = shortcuts.all();
    const i = list.findIndex((o) => o.url === s.url);
    contextMenu([
      { label: 'Open in new tab', icon: 'external', onClick: () => ctx.browser?.newTab({ url: s.url }) },
      { label: 'Rename', icon: 'edit', onClick: async () => { const n = await promptDialog({ title: 'Rename shortcut', value: s.name, okText: 'Save', validate: (v) => (v.trim() ? null : 'Enter a name') }); if (n) shortcuts.rename(s.url, n.trim()); } },
      { label: 'Move left', icon: 'arrow-left', disabled: i <= 0, onClick: () => shortcuts.move(s.url, -1) },
      { label: 'Move right', icon: 'arrow-right', disabled: i < 0 || i >= list.length - 1, onClick: () => shortcuts.move(s.url, 1) },
      { label: 'Remove', icon: 'trash', danger: true, onClick: () => shortcuts.remove(s.url) },
      { separator: true },
      { label: 'Restore the built-in sites', icon: 'refresh', disabled: !shortcuts.edited(), onClick: () => shortcuts.restore() },
    ], { x, y });
  }

  // The connection line updates on its own: the latency check runs every few seconds and must not redraw the page
  // (that also took the focus out of the search box).
  function renderConn() {
    const info = statusInfo();
    mount(conn, ...(runtime.status !== 'ready'
      ? [h('span', { class: `dot ${info.tone}` }), h('span', { class: 'muted' }, runtime.status === 'starting' ? 'Connecting to the proxy server...' : 'Not connected to a proxy server yet.'), runtime.status === 'starting' ? null : h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => ctx.showConnect() }, 'Connect a server')]
      : [h('span', { class: 'dot ok' }), h('span', { class: 'muted' }, `Connected${runtime.latencyMs != null ? ` · ${runtime.latencyMs} ms` : ''} · ${ENGINE_NAMES[runtime.engine] || runtime.engine}`)]));
  }

  function renderTiles() {
    const list = shortcuts.all();
    const add = h('button', { class: `pb-tile pb-tile-add${first ? ' awl-pop' : ''}`, type: 'button', onclick: addShortcut, 'data-tip': 'Add a shortcut' }, h('span', { class: 'pb-tile-icon' }, icon('plus')), h('span', { class: 'pb-tile-title' }, 'Add'));
    if (first) add.style.setProperty('--awl-delay', `${list.length * 35}ms`);
    mount(grid, h('div', { class: 'pb-tiles' }, list.map(tile), add));
    first = false;
  }

  const hero = torTab
    ? h('div', { class: 'pb-nt-hero' }, h('span', { class: 'pb-nt-mask tor awl-pop' }, icon('onion')), h('h1', {}, 'Tor tab'))
    : incognito
    ? h('div', { class: 'pb-nt-hero' }, h('span', { class: 'pb-nt-mask awl-pop' }, icon('incognito')), h('h1', {}, 'You\'re incognito'))
    : h('div', { class: 'pb-nt-hero' }, logoEl(64), h('h1', {}, 'AWprox', h('span', { class: 'accent-text' }, ' X')));
  // What incognito tabs do here, exactly (public/js/proxy/browser.js and library.js).
  const note = torTab
    ? h('div', { class: 'pb-incog-note one' }, h('div', { class: 'awl-rise' }, h('strong', {}, 'Only this tab goes through Tor'), h('p', { class: 'muted' }, 'Sites see a Tor exit instead of this server, and .onion sites open. Like an incognito tab, nothing from it is kept. Your other tabs stay as they are. Slower than direct.')))
    : incognito
    ? h('div', { class: 'pb-incog-note' },
      h('div', { class: 'awl-rise' }, h('strong', {}, 'Not kept'), h('p', { class: 'muted' }, 'Pages you open in incognito tabs stay out of history, the speed cache and the site icons, and these tabs are not reopened next time.')),
      h('div', { class: 'awl-rise', style: { '--awl-delay': '60ms' } }, h('strong', {}, 'Still shared'), h('p', { class: 'muted' }, 'Sign-ins and site data are shared with your normal tabs. Downloads still show in the Downloads list, and bookmarks you add are kept.')),
      h('div', { class: 'awl-rise', style: { '--awl-delay': '120ms' } }, h('strong', {}, 'Not hidden'), h('p', { class: 'muted' }, 'The proxy server can still see where your traffic goes, and your network can see that you use this site.')))
    : null;
  mount(root, hero, form, conn, note, grid, staffCard.el,
    h('p', { class: 'hint', style: { textAlign: 'center', marginTop: '2rem' } }, 'Proxies hide your address from the sites you visit, not from the proxy server itself. They do not guarantee anonymity.'));
  renderConn();
  renderTiles();
  const offs = [runtime.on('status', renderConn), runtime.on('latency', renderConn), shortcuts.onChange(renderTiles), siteIconEvents.on('change', renderTiles), prefs.on('change:browser.searchEngine', () => { input.placeholder = placeholder(); })];
  setTimeout(() => input.focus(), 50);
  return { el: root, destroy: () => { staffCard.destroy(); offs.forEach((o) => o()); } };
}

// ------------------------------------------------------------------ history
function historyPage(ctx) {
  const root = h('div', {});
  let query = '';
  function render() {
    const entries = (query ? history.search(query, 400) : history.recent(400));
    const groups = new Map();
    for (const e of entries) {
      const key = new Date(e.visitedAt).toDateString();
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(e);
    }
    const list = h('div', { class: 'pb-list' });
    for (const [day, items] of groups) {
      list.appendChild(h('div', { class: 'pb-list-group' }, new Date(day).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })));
      for (const e of items) {
        list.appendChild(
          h('div', { class: 'pb-item' },
            h('span', { class: 'dim mono pb-time' }, new Date(e.visitedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })),
            siteIcon(e.url, { size: 18, title: e.title }),
            h('button', { class: 'pb-link grow', type: 'button', onclick: () => ctx.navigate(e.url) }, h('span', { class: 'truncate' }, e.title || e.url), h('span', { class: 'dim truncate' }, hostOf(e.url))),
            h('button', { class: 'btn btn-ghost btn-icon btn-sm', type: 'button', 'data-tip': 'Remove', onclick: () => history.remove(e.id) }, icon('x')),
          ),
        );
      }
    }
    mount(
      root,
      pageShell('History', history.persistent ? 'Visited pages are stored only on this device.' : 'Your browser blocked persistent storage, so history lasts until you close this page.',
        h('div', { class: 'row pb-toolbar-row' },
          h('div', { class: 'pb-search' }, icon('search'), h('input', { class: 'input', placeholder: 'Search history', value: query, oninput: (e) => { query = e.target.value; render2(); } })),
          h('button', { class: 'btn btn-danger', type: 'button', disabled: !history.recent(1).length, onclick: async () => { if (await confirmDialog({ title: 'Clear all history?', body: 'This removes every visited page from this device.', confirmText: 'Clear history', danger: true })) { await history.clear(); toast('History cleared', { type: 'ok' }); } } }, icon('trash'), 'Clear all'),
        ),
        entries.length ? list : h('div', { class: 'pb-empty' }, icon('history'), h('p', {}, query ? 'Nothing matches your search.' : 'No history yet.')),
      ),
    );
  }
  // Re-render only the list while typing so the input keeps focus.
  function render2() {
    const active = document.activeElement;
    const pos = active?.selectionStart;
    render();
    const input = root.querySelector('.pb-search input');
    if (input) { input.focus(); try { input.setSelectionRange(pos, pos); } catch { /* ignore */ } }
  }
  render();
  const off = history.on('change', render);
  return { el: root, destroy: off };
}

// ------------------------------------------------------------------ bookmarks
function bookmarksPage(ctx) {
  const root = h('div', {});
  function render() {
    const items = bookmarks.all();
    mount(
      root,
      pageShell('Bookmarks', 'Saved sites stay on this device.',
        items.length
          ? h('div', { class: 'pb-list' }, items.map((b, i) =>
            h('div', { class: 'pb-item' },
              siteIcon(b.url, { size: 20, title: b.title }),
              h('button', { class: 'pb-link grow', type: 'button', onclick: () => ctx.navigate(b.url) }, h('span', { class: 'truncate' }, b.title), h('span', { class: 'dim truncate' }, b.url)),
              h('button', { class: 'btn btn-ghost btn-icon btn-sm', type: 'button', 'data-tip': 'Move up', disabled: i === 0, onclick: () => bookmarks.move(b.id, -1) }, icon('arrow-up')),
              h('button', { class: 'btn btn-ghost btn-icon btn-sm', type: 'button', 'data-tip': 'Move down', disabled: i === items.length - 1, onclick: () => bookmarks.move(b.id, 1) }, icon('arrow-down')),
              h('button', { class: 'btn btn-ghost btn-icon btn-sm', type: 'button', 'data-tip': 'Rename', onclick: async () => { const t = await promptDialog({ title: 'Rename bookmark', value: b.title, okText: 'Save', validate: (v) => (v.trim() ? null : 'Enter a name') }); if (t) bookmarks.rename(b.id, t.trim()); } }, icon('edit')),
              h('button', { class: 'btn btn-ghost btn-icon btn-sm', type: 'button', 'data-tip': 'Delete', onclick: () => bookmarks.remove(b.id) }, icon('trash')),
            )))
          : h('div', { class: 'pb-empty' }, icon('star'), h('p', {}, 'No bookmarks yet. Press the star in the address bar to save a page.')),
      ),
    );
  }
  render();
  const offs = [bookmarks.on('change', render), siteIconEvents.on('change', render)];
  return { el: root, destroy: () => offs.forEach((o) => o()) };
}

// ------------------------------------------------------------------ downloads
function downloadsPage() {
  const root = h('div', {});
  function render() {
    const items = downloads.all();
    mount(
      root,
      pageShell('Downloads', 'Files downloaded through the proxy in this browser. Your browser saves the files itself; this list is only a log.',
        h('div', { class: 'row pb-toolbar-row', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn btn-danger', type: 'button', disabled: !items.length, onclick: () => { downloads.clear(); toast('Downloads list cleared', { type: 'ok' }); } }, icon('trash'), 'Clear list')),
        items.length
          ? h('div', { class: 'pb-list' }, items.map((d) =>
            h('div', { class: 'pb-item' },
              icon('file'),
              h('div', { class: 'pb-link grow' }, h('span', { class: 'truncate' }, d.name), h('span', { class: 'dim truncate' }, `${hostOf(d.url)} · ${d.size ? formatBytes(d.size) : 'size unknown'} · ${timeAgo(d.startedAt)}`)),
              h('span', { class: 'chip' }, d.via || 'proxy'),
              h('button', { class: 'btn btn-ghost btn-icon btn-sm', type: 'button', 'data-tip': 'Remove from list', onclick: () => downloads.remove(d.id) }, icon('x')),
            )))
          : h('div', { class: 'pb-empty' }, icon('download'), h('p', {}, 'No downloads yet.')),
      ),
    );
  }
  render();
  const off = downloads.on('change', render);
  return { el: root, destroy: off };
}

// ------------------------------------------------------------------ diagnostics
/**
 * Engine speed test: loads one page once in each engine, from this browser through the chosen server, and shows how long
 * each took until the page finished loading (its load event), with the title it reached. One try each, not an average.
 */
function speedTestCard() {
  const input = h('input', { class: 'input', type: 'text', value: 'https://en.wikipedia.org/wiki/Web_browser', 'aria-label': 'Page to test', spellcheck: 'false', autocomplete: 'off' });
  const body = h('div', {});
  let rows = [];
  let frame = null;
  let stopped = false;
  const torOn = () => Boolean(profiles.active()?.tor);
  const paint = () => {
    const busy = rows.some((r) => !r.done);
    mount(body,
      h('div', { class: 'row', style: { gap: '0.5rem', margin: '0.5rem 0' } }, input,
        h('button', { class: 'btn btn-primary', type: 'button', disabled: busy || torOn(), onclick: run }, busy ? h('span', { class: 'spinner' }) : icon('activity'), busy ? 'Testing' : 'Run test')),
      torOn() ? h('p', { class: 'hint' }, 'Turn off Through Tor to compare engines: Rammerhead and AWprox would load the page outside Tor.') : null,
      rows.length ? h('table', { class: 'table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Engine'), h('th', {}, 'Until loaded'), h('th', {}, 'Page reached'))),
        h('tbody', { 'aria-live': 'polite' }, rows.map((r) => h('tr', { 'data-done': r.done ? '' : null }, h('td', {}, ENGINE_NAMES[r.engine]), h('td', {}, r.result || (r.active ? 'testing…' : 'waiting')), h('td', { class: 'muted' }, r.title || ''))))) : null);
  };
  async function measure(row, url) {
    frame = h('iframe', { class: 'pb-speed-frame', allow: FRAME_ALLOW, sandbox: FRAME_SANDBOX, referrerpolicy: 'no-referrer', 'aria-hidden': 'true', tabindex: '-1', style: { position: 'fixed', left: '-10000px', top: '0', width: '1280px', height: '800px', border: '0' } });
    document.body.append(frame);
    try {
      const started = await Promise.race([runtime.testFrame(row.engine, frame), new Promise((_, no) => setTimeout(() => no(new Error('the engine did not start in 20 s')), 20000))]);
      const t0 = performance.now(); // the engine is ready: from here on it is the page alone
      const loaded = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve(false), 40000);
        frame.addEventListener('load', () => { clearTimeout(timer); resolve(true); }, { once: true });
        started.go(url);
      });
      row.result = loaded ? `${((performance.now() - t0) / 1000).toFixed(1)} s` : 'did not finish in 40 s';
      try { row.title = frame.contentDocument?.title || ''; } catch { /* another origin */ }
    } catch (err) {
      row.result = `failed: ${err.message}`;
    } finally {
      frame.remove();
      frame = null;
    }
  }
  async function run() {
    const target = resolveInput(input.value);
    if (target.type !== 'url' || torOn()) return;
    rows = ENGINES.map((engine) => ({ engine, result: (engine === 'rammerhead' && profiles.info?.rammerhead?.enabled === false) || (engine === 'awprox' && profiles.info?.awprox?.enabled === false) ? 'off on this server' : '' }));
    for (const r of rows) if (r.result) r.done = true;
    paint();
    for (const row of rows) {
      if (row.done) continue;
      row.active = true;
      paint();
      await measure(row, target.url);
      if (stopped) return;
      row.done = true;
      paint();
    }
  }
  paint();
  const el = h('div', { class: 'card pb-speed', style: { marginTop: '1rem' } },
    h('h3', {}, 'Engine speed test'),
    h('p', { class: 'muted' }, 'Loads one page once in each engine, in this order, and times it until the page finished loading. The first engine can be slower because the site is new to the server, and pages you visited before can come faster from the speed cache.'),
    body);
  return { el, refresh: paint, stop() { stopped = true; frame?.remove(); } };
}

function diagnosticsPage(ctx) {
  const root = h('div', {});
  const speed = speedTestCard();
  let data = null;
  let busy = false;
  async function load() {
    busy = true;
    render();
    data = await runtime.diagnostics();
    busy = false;
    render();
  }
  function report() {
    return [
      'AWprox X diagnostics',
      ...data.items.map((i) => `${i.ok === true ? '[ok]  ' : i.ok === false ? '[FAIL]' : '[info]'} ${i.label}: ${i.detail}`),
      '', 'Recent log:', ...data.logs.map((l) => `${new Date(l.t).toISOString()} ${l.message}`),
    ].join('\n');
  }
  function render() {
    mount(
      root,
      pageShell('Diagnostics', 'What the proxy runtime can see right now.',
        h('div', { class: 'row pb-toolbar-row' },
          h('button', { class: 'btn', type: 'button', disabled: busy, onclick: load }, busy ? h('span', { class: 'spinner' }) : icon('refresh'), 'Refresh'),
          h('button', { class: 'btn', type: 'button', disabled: !data, onclick: () => copyText(report()).then(() => toast('Report copied', { type: 'ok' })) }, icon('copy'), 'Copy report'),
          h('button', { class: 'btn btn-primary', type: 'button', onclick: () => ctx.showConnect() }, icon('server'), 'Connection and servers'),
        ),
        data
          ? h('div', { class: 'card' }, h('table', { class: 'table' }, h('tbody', {}, data.items.map((i) => h('tr', {}, h('td', { style: { width: '2rem' } }, h('span', { class: `dot ${i.ok === true ? 'ok' : i.ok === false ? 'err' : ''}` })), h('td', {}, i.label), h('td', { class: 'muted mono', style: { wordBreak: 'break-all' } }, i.detail))))))
          : h('div', { class: 'skeleton', style: { height: '12rem' } }),
        speed.el,
        data?.logs.length ? h('div', { class: 'card', style: { marginTop: '1rem' } }, h('h3', { style: { marginBottom: '0.5rem' } }, 'Recent log'), h('pre', { class: 'pb-log' }, data.logs.map((l) => `${new Date(l.t).toLocaleTimeString()}  ${l.message}`).join('\n'))) : null,
      ),
    );
    speed.refresh(); // Through Tor may have changed
  }
  render();
  load();
  return { el: root, destroy() { speed.stop(); } };
}

// ------------------------------------------------------------------ settings (shared panel)
function settingsPage() {
  const root = h('div', { class: 'pb-settings-host' }, h('div', { class: 'skeleton', style: { height: '16rem' } }));
  import('../ui/settings-panel.js')
    .then((m) => {
      const panel = m.createSettingsPanel({ categories: ['browser', 'proxy', 'privacy', 'appearance', 'performance'] });
      mount(root, panel.el);
      root._destroy = panel.destroy;
    })
    .catch((err) => mount(root, h('div', { class: 'notice err' }, icon('alert'), h('div', {}, `Settings could not load: ${err.message}`))));
  return { el: root, destroy: () => root._destroy?.() };
}

/** A Tor tab that could not connect: it says why, and nothing was opened (so nothing went out directly). */
function blockedPage(ctx) {
  return { el: pageShell('This Tor tab is not connected', ctx.browser?.active?.blockedReason || 'Tor is not available.', h('div', { class: 'pb-empty' }, icon('onion'), h('p', {}, 'Nothing was opened, so nothing went out directly.'), h('button', { class: 'btn btn-primary', type: 'button', onclick: () => ctx.browser.reload() }, icon('reload'), 'Try again'))) };
}

export const INTERNAL_RENDERERS = {
  blocked: blockedPage,
  newtab: newTabPage,
  history: historyPage,
  bookmarks: bookmarksPage,
  downloads: downloadsPage,
  diagnostics: diagnosticsPage,
  settings: settingsPage,
  about: () => ({ el: aboutPage(pageShell) }),
};

export const INTERNAL_TITLES = {
  newtab: 'New tab',
  history: 'History',
  bookmarks: 'Bookmarks',
  downloads: 'Downloads',
  diagnostics: 'Diagnostics',
  settings: 'Settings',
  about: 'About AWprox',
};
