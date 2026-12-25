/* AWprox browser: tabs, address bar, bookmarks bar, internal pages and proxy wiring.
 * Used full-screen on /awprox and inside the OS Browser window (embed mode). */
import { h, mount, uid, debounce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { logoEl } from '../core/brand.js';
import { prefs } from '../core/prefs.js';
import { toast, contextMenu, promptDialog } from '../core/ui.js';
import { runtime, FRAME_ALLOW, FRAME_SANDBOX } from './runtime.js';
import { profiles, TOR_ID, I2P_ID } from './profiles.js';
import { resolveInput, displayUrl, hostOf, searchEngine, searchUrl, fallbackFavicon } from './search.js';
import { bookmarks, history, downloads, sessionStore } from './library.js';
import { siteIcon, captureIcon, cachedIcon, siteIconEvents } from './site-icons.js';
import { createConnectPanel, statusInfo } from './connect-panel.js';
import { INTERNAL_RENDERERS, INTERNAL_TITLES } from './browser-pages.js';
import { go, viewUrl, setViewUrl } from '../core/views.js';
import { playSound } from '../os/sounds.js';

const MAX_TABS = 30;
/** What onKey() below answers to: a page that has the keyboard passes these on (public/ax/rt.js). */
const KEYS = ['Ctrl+Shift+n', 'Alt+Shift+n', 'Shift+Meta+n', 'Alt+t', 'Alt+w', 'Alt+arrowleft', 'Alt+arrowright', ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `Alt+${n}`), 'Ctrl+l', 'Meta+l', 'Ctrl+d', 'Meta+d', 'f6', 'f5', 'Ctrl+r', 'Meta+r'];

export class ProxyBrowser {
  /**
   * @param {HTMLElement} container
   * @param {{embed?: boolean, onActiveChange?: (info:{title:string, icon:string})=>void}} [options]
   */
  constructor(container, { embed = false, onActiveChange } = {}) {
    this.container = container;
    this.embed = embed;
    this.onActiveChange = onActiveChange;
    this.tabs = [];
    this.activeId = null;
    this.connectPanel = null;
    this.showingConnect = false;
    this.internalView = null; // { tabId, name, destroy }
    this.offs = [];
    this.build();
  }

  // ================================================================= lifecycle
  async init() {
    if (prefs.get('performance.preload')) runtime.warm(); // starts at once, while the server info is still loading
    await profiles.loadInfo();
    this.restoreSession();
    this.bindRuntime();
    this.bindPrefs();
    this.bindKeys();
    if (prefs.get('proxy.autoConnect')) this.autoConnect();
    else this.updateView();
    this.renderStatus();
  }

  destroy() {
    this.offs.forEach((o) => o());
    this.internalView?.destroy?.();
    this.connectPanel?.destroy();
    for (const t of this.tabs) t.frame?.destroy();
    this.container.replaceChildren();
  }

  get active() { return this.tabs.find((t) => t.id === this.activeId) || null; }
  get ready() { return runtime.status === 'ready' || runtime.status === 'degraded'; }

  autoConnect() {
    const profile = profiles.active();
    if (!profile?.available) { this.updateView(); return; }
    runtime.start({ profile }).catch(() => { /* surfaced through status */ });
  }

  // ================================================================= DOM
  build() {
    this.tabList = h('div', { class: 'pb-tablist', role: 'tablist', 'aria-label': 'Tabs' });
    this.newTabBtn = h('button', { class: 'pb-iconbtn', type: 'button', 'data-tip': 'New tab (Alt+T)', 'aria-label': 'New tab', onclick: () => this.newTab({ activate: true }) }, icon('plus'));
    this.backBtn = h('button', { class: 'pb-iconbtn', type: 'button', 'data-tip': 'Back (Alt+Left)', 'aria-label': 'Back', onclick: () => this.back() }, icon('arrow-left'));
    this.fwdBtn = h('button', { class: 'pb-iconbtn', type: 'button', 'data-tip': 'Forward (Alt+Right)', 'aria-label': 'Forward', onclick: () => this.forward() }, icon('arrow-right'));
    this.reloadBtn = h('button', { class: 'pb-iconbtn', type: 'button', 'data-tip': 'Reload (F5)', 'aria-label': 'Reload', onclick: () => this.reload() }, icon('reload'));
    this.homeBtn = h('button', { class: 'pb-iconbtn', type: 'button', 'data-tip': 'Home', 'aria-label': 'Home', onclick: () => this.goHome() }, icon('home'));
    this.omniIcon = h('span', { class: 'pb-omni-icon' }, icon('search'));
    this.omni = h('input', { class: 'pb-omni-input', type: 'text', spellcheck: false, autocomplete: 'off', autocapitalize: 'off', placeholder: 'Search or enter address', 'aria-label': 'Address bar', role: 'combobox', 'aria-expanded': 'false' });
    this.starBtn = h('button', { class: 'pb-iconbtn pb-star', type: 'button', 'data-tip': 'Bookmark this page (Ctrl+D)', 'aria-label': 'Bookmark this page', onclick: () => this.toggleBookmark() }, icon('star'));
    this.suggest = h('div', { class: 'pb-suggest', role: 'listbox', hidden: true });
    this.statusPill = h('button', { class: 'pb-status', type: 'button', onclick: () => this.toggleConnect(), 'aria-label': 'Connection status' });
    this.omniWrap = h('div', { class: 'pb-omni' }, this.omniIcon, this.omni, this.starBtn, this.statusPill, this.suggest);
    this.incogBtn = h('button', { class: 'pb-iconbtn pb-incog', type: 'button', 'data-tip': 'New incognito tab (Alt+Shift+N)', 'aria-label': 'New incognito tab', onclick: () => this.newTab({ activate: true, incognito: true }) }, icon('incognito'));
    this.menuBtn = h('button', { class: 'pb-iconbtn', type: 'button', 'data-tip': 'Menu', 'aria-label': 'Menu', onclick: () => this.openMenu() }, icon('more-v'));
    this.bmBar = h('div', { class: 'pb-bookmarks' });
    this.viewport = h('div', { class: 'pb-viewport' });
    this.pageHost = h('div', { class: 'pb-page', hidden: true });
    this.connectHost = h('div', { class: 'pb-connect', hidden: true });
    this.progress = h('div', { class: 'awl-progress', 'aria-hidden': 'true' }); // the line along the top of the page while it loads
    this.progressOn = false;
    this.viewport.append(this.pageHost, this.connectHost, this.progress);

    this.el = h(
      'div',
      { class: `pb ${this.embed ? 'embed' : ''}` },
      h('div', { class: 'pb-glow awl-drift', 'aria-hidden': 'true' }),
      h('div', { class: 'pb-tabs' }, this.embed ? null : h('a', { class: 'pb-brand', href: '/awprox', 'data-tip': 'AWprox browser', 'aria-label': 'AWprox browser' }, logoEl(24)), this.tabList, this.newTabBtn),
      h('div', { class: 'pb-toolbar' }, this.backBtn, this.fwdBtn, this.reloadBtn, this.homeBtn, this.omniWrap, this.incogBtn, this.menuBtn),
      this.bmBar,
      this.viewport,
    );
    this.container.replaceChildren(this.el);
    this.bindOmnibox();
    this.renderBookmarksBar();
  }

  // ================================================================= tabs
  /** `tor`: a Tor tab, whatever the other tabs use. It is always incognito too, so nothing from it is kept. */
  newTab({ url = '', activate = true, incognito = prefs.get('privacy.incognitoDefault'), internal = 'newtab', tor = false } = {}) {
    if (this.tabs.length >= MAX_TABS) { toast('Too many tabs', { body: `Close a tab before opening another (limit ${MAX_TABS}).`, type: 'warn' }); return null; }
    const tab = { id: uid('t_'), url: url || '', title: '', icon: '', liveIcon: '', iconSource: '', loading: false, incognito: incognito || tor, tor, blockedReason: '', internal: url ? null : internal, iframe: null, frame: null, heard: '', quiet: false, needsLoad: Boolean(url), pendingUrl: '', remote: false };
    this.tabs.push(tab);
    if (activate && this.tabs.length > 1) playSound('tabopen'); // the first tab is there by itself
    if (activate) this.activate(tab.id);
    else this.renderTabs();
    if (url && activate) this.loadUrl(tab, url);
    this.saveSession();
    return tab;
  }

  closeTab(id) {
    const i = this.tabs.findIndex((t) => t.id === id);
    if (i < 0) return;
    const [tab] = this.tabs.splice(i, 1);
    playSound('tabclose');
    tab.frame?.destroy();
    tab.iframe?.remove();
    if (this.internalView?.tabId === id) { this.internalView.destroy?.(); this.internalView = null; }
    if (!this.tabs.length) {
      this.newTab({ activate: true });
      return;
    }
    if (this.activeId === id) this.activate(this.tabs[Math.min(i, this.tabs.length - 1)].id);
    else this.renderTabs();
    this.saveSession();
  }

  activate(id) {
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab) return;
    this.activeId = id;
    this.showingConnect = false;
    if (tab.needsLoad && tab.url && this.ready && !tab.internal) this.loadUrl(tab, tab.url);
    this.renderTabs();
    this.updateView();
    this.syncChrome();
    this.saveSession();
    this.notifyActive();
  }

  renderTabs() {
    const frag = this.tabs.map((tab) => {
      const title = tab.internal ? INTERNAL_TITLES[tab.internal] : tab.title || hostOf(tab.url) || 'New tab';
      const el = h(
        'div',
        { class: `pb-tab ${tab.id === this.activeId ? 'active' : ''} ${tab.incognito ? 'incognito' : ''} ${tab.tor ? 'tor' : ''}`, role: 'tab', 'aria-selected': String(tab.id === this.activeId), tabindex: tab.id === this.activeId ? 0 : -1, title },
        h('span', { class: 'pb-tab-icon' }, this.tabIcon(tab)),
        h('span', { class: 'pb-tab-title truncate' }, title),
        h('button', { class: 'pb-tab-close', type: 'button', 'aria-label': `Close ${title}`, onclick: (e) => { e.stopPropagation(); this.closeTab(tab.id); } }, icon('x')),
      );
      el.addEventListener('mousedown', (e) => { if (e.button === 1) { e.preventDefault(); this.closeTab(tab.id); } });
      el.addEventListener('click', () => this.activate(tab.id));
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.activate(tab.id); } });
      el.addEventListener('contextmenu', (e) => { e.preventDefault(); this.tabMenu(tab, e.clientX, e.clientY); });
      return el;
    });
    mount(this.tabList, frag);
    this.syncProgress();
  }

  /** The progress line runs while the tab on screen loads a page, then finishes and fades. */
  syncProgress() {
    const on = Boolean(this.active?.loading && !this.active.internal);
    if (on === this.progressOn) return;
    this.progressOn = on;
    this.progress.className = `awl-progress ${on ? 'on' : 'done'}`;
  }

  tabIcon(tab) {
    if (tab.loading) return h('span', { class: `awl-ring${tab.tor ? ' onion' : tab.incognito ? ' violet' : ''}` });
    if (tab.tor) return icon('onion');
    if (tab.incognito && (tab.internal === 'newtab' || !tab.url)) return icon('incognito');
    if (tab.internal) return icon({ newtab: 'sparkles', history: 'history', bookmarks: 'star', downloads: 'download', diagnostics: 'activity', settings: 'settings', about: 'info' }[tab.internal] || 'globe');
    return siteIcon(tab.url, { size: 16, title: tab.title });
  }

  tabMenu(tab, x, y) {
    contextMenu([
      { label: 'Reload', icon: 'reload', onClick: () => { this.activate(tab.id); this.reload(); } },
      { label: 'Duplicate tab', icon: 'copy', onClick: () => this.newTab({ url: tab.url || undefined, incognito: tab.incognito, tor: tab.tor }) },
      { separator: true },
      { label: 'Close tab', icon: 'x', onClick: () => this.closeTab(tab.id) },
      { label: 'Close other tabs', onClick: () => this.tabs.filter((t) => t.id !== tab.id).forEach((t) => this.closeTab(t.id)), disabled: this.tabs.length < 2 },
    ], { x, y });
  }

  // ================================================================= navigation
  navigate(input, { newTab = false } = {}) {
    const r = resolveInput(input);
    if (r.type === 'blocked') { toast('Cannot open that address', { body: r.reason, type: 'warn' }); return; }
    let tab = this.active;
    if (newTab || !tab) tab = this.newTab({ activate: true, internal: r.type === 'internal' ? r.page : 'newtab' });
    if (!tab) return;
    if (r.type === 'internal') { this.showInternal(tab, r.page); return; }
    this.loadUrl(tab, r.url);
  }

  showInternal(tab, page) {
    tab.internal = page;
    tab.loading = false;
    this.renderTabs();
    this.updateView();
    this.syncChrome();
    this.saveSession();
    this.notifyActive();
  }

  loadUrl(tab, url) {
    tab.internal = null;
    tab.url = url;
    tab.title = hostOf(url);
    tab.needsLoad = false;
    if (tab.remote && prefs.get('proxy.remoteUrl').includes('{url}')) {
      tab.frame?.destroy(); // the page that is open would take the way there for one of its own
      tab.iframe?.remove();
      tab.iframe = null;
      this.ensureIframe(tab).src = `/remote?url=${encodeURIComponent(prefs.get('proxy.remoteUrl').replace('{url}', encodeURIComponent(url)))}`;
      tab.loading = true;
      tab.frame = null;
      this.renderTabs();
      this.updateView();
      this.syncChrome();
      return;
    }
    if (!this.ready) {
      tab.pendingUrl = url;
      if (runtime.status === 'idle' || runtime.status === 'error') this.showingConnect = true;
      this.renderTabs();
      this.updateView();
      this.syncChrome();
      return;
    }
    tab.pendingUrl = '';
    tab.loading = true;
    if (tab.tor) { this.loadTor(tab, url); return; }
    this.ensureFrame(tab).go(url);
    // Start fetching the site's icon (through the proxy) alongside the page instead of after it.
    if (!tab.incognito && !cachedIcon(url) && /^https?:/.test(url)) { tab.iconSource = fallbackFavicon(url); captureIcon(url, tab.frame.proxify(tab.iconSource)); }
    this.renderTabs();
    this.updateView();
    this.syncChrome();
    if (tab.id === this.activeId) history.record({ url, title: tab.title, incognito: tab.incognito });
    this.saveSession();
  }

  /** A Tor tab's page goes through Tor, or does not load at all (it says why instead). */
  async loadTor(tab, url) {
    tab.blockedReason = '';
    this.renderTabs();
    this.updateView();
    this.syncChrome();
    try {
      if (!tab.frame || tab.frame.generation !== runtime.generation) {
        tab.frame?.destroy();
        tab.iframe?.remove();
        tab.iframe = null;
        tab.frame = null;
        const frame = await runtime.createTorFrame(this.ensureIframe(tab), { keys: KEYS });
        if (!this.tabs.includes(tab)) { frame.destroy(); return; } // closed meanwhile
        this.watch(tab, frame);
      }
      tab.frame.go(url);
    } catch (err) {
      tab.loading = false;
      tab.iframe?.remove();
      tab.iframe = null;
      tab.frame = null;
      tab.blockedReason = `Tor is not available: ${err.message}`;
      this.loaded(tab, 'pagefail');
    }
    this.renderTabs();
    this.updateView();
    this.syncChrome();
  }

  ensureIframe(tab) {
    if (!tab.iframe) {
      tab.iframe = h('iframe', { class: 'pb-frame', allow: FRAME_ALLOW, sandbox: FRAME_SANDBOX, title: 'Web page', referrerpolicy: 'no-referrer', hidden: true });
      tab.iframe.addEventListener('load', () => { if (tab.remote && tab.iframe.src) { tab.loading = false; this.renderTabs(); this.loaded(tab, 'pageopen'); } }); // without one: the empty page it starts with
      this.viewport.insertBefore(tab.iframe, this.pageHost);
    }
    return tab.iframe;
  }

  ensureFrame(tab) {
    if (!tab.frame || tab.frame.generation !== runtime.generation) {
      tab.frame?.destroy();
      tab.iframe?.remove();
      tab.iframe = null;
      tab.frame = null;
      this.watch(tab, runtime.createFrame(this.ensureIframe(tab), { keys: KEYS }));
    }
    return tab.frame;
  }

  /** Follows what the page in a tab says about itself. */
  watch(tab, frame) {
    tab.frame = frame;
    frame.on('page', (page) => this.onPage(tab, page));
    frame.on('open', (url) => this.newTab({ url, activate: true, incognito: tab.incognito, tor: tab.tor })); // a Tor tab's links stay on Tor
    frame.on('key', (e) => this.onKey(e, true));
    frame.on('saved', () => playSound('download'));
    frame.on('download', (file) => { if (!tab.incognito) downloads.record(file); });
    frame.on('empty', () => { tab.url = ''; tab.title = ''; this.showInternal(tab, 'newtab'); });
  }

  back() {
    const tab = this.active;
    if (!tab) return;
    if (tab.internal) {
      if (tab.url && /^https?:/.test(tab.url) && (tab.iframe || tab.pendingUrl)) { tab.internal = null; this.updateView(); this.syncChrome(); this.renderTabs(); }
      return;
    }
    tab.frame?.back();
  }

  forward() { this.active?.frame?.forward(); }

  reload() {
    const tab = this.active;
    if (!tab) return;
    if (tab.internal) { this.showInternal(tab, tab.internal); return; }
    if (tab.url && this.ready) {
      tab.loading = true;
      if (tab.frame) tab.frame.reload();
      else this.loadUrl(tab, tab.url);
      this.renderTabs();
    } else if (tab.url) {
      this.loadUrl(tab, tab.url);
    }
  }

  goHome() {
    const home = prefs.get('browser.homepage').trim();
    if (home) this.navigate(home);
    else this.showInternal(this.active || this.newTab({ activate: true }), 'newtab');
  }

  // ================================================================= what the page says
  /** False while the OS window around it is minimized. */
  get onScreen() { return this.el.getClientRects().length > 0; }

  /** A page is there: heard only when it is on screen, and not when it came back by itself at the start. */
  loaded(tab, sound) {
    const { quiet } = tab;
    tab.quiet = false;
    if (!quiet && tab === this.active && !tab.internal && this.onScreen) playSound(sound);
  }

  onPage(tab, page) {
    const look = () => [tab.url, tab.title, tab.loading, tab.liveIcon].join('\n');
    const before = look();
    const moved = page.url !== tab.url;
    const named = Boolean(page.title) && page.title !== tab.title;
    tab.url = page.url;
    tab.title = page.title || (moved ? hostOf(page.url) : tab.title);
    tab.loading = page.ready !== 'complete';
    if (!tab.loading && page.id !== tab.heard) { // once a page: it speaks again when a file came instead of the next one
      tab.heard = page.id;
      this.loaded(tab, page.silent ? '' : page.error ? 'pagefail' : 'pageopen'); // silent: a picture, a PDF or the browser's own page about an error, and nobody knows which
    }
    if (moved) { history.record({ url: tab.url, title: tab.title, incognito: tab.incognito }); this.saveSessionSoon(); }
    else if (named) history.updateTitle(tab.url, tab.title);
    const favicon = page.icon || fallbackFavicon(tab.url);
    if (favicon !== tab.iconSource) {
      tab.iconSource = favicon;
      // Fetched through the proxy, never directly from this browser. Incognito tabs keep no icons.
      if (!tab.incognito) captureIcon(tab.url, tab.frame.proxify(favicon));
    }
    tab.liveIcon = cachedIcon(tab.url);
    if (look() !== before) this.renderTabs();
    if (tab === this.active) { this.syncChrome(); this.notifyActive(); }
  }

  notifyActive() {
    const tab = this.active;
    if (!tab) return;
    this.onActiveChange?.({ title: tab.internal ? INTERNAL_TITLES[tab.internal] : tab.title, icon: tab.internal ? '' : tab.liveIcon });
  }

  // ================================================================= view switching
  updateView() {
    const tab = this.active;
    const showConnect = Boolean(tab && ((tab.pendingUrl && !this.ready) || this.showingConnect));
    for (const t of this.tabs) {
      if (t.iframe) t.iframe.hidden = !(t === tab && !t.internal && !showConnect && (t.frame || t.remote));
    }
    tab?.iframe?.getClientRects(); // Chrome hears of it at once, not only when it has the next page ready (see wake() in runtime.js)
    // internal page
    const page = tab?.internal || (tab?.blockedReason ? 'blocked' : ''); // 'blocked': a Tor tab that could not connect
    const wantPage = page && !showConnect;
    if (this.internalView && (!wantPage || this.internalView.tabId !== tab.id || this.internalView.name !== page)) {
      this.internalView.destroy?.();
      this.internalView = null;
      this.pageHost.replaceChildren();
    }
    if (wantPage && !this.internalView) {
      const render = INTERNAL_RENDERERS[page];
      const view = render({ navigate: (u) => this.navigate(u, { newTab: false }), showConnect: () => this.toggleConnect(true), browser: this });
      this.internalView = { tabId: tab.id, name: page, destroy: view.destroy };
      this.pageHost.replaceChildren(view.el);
    }
    this.pageHost.hidden = !wantPage;
    // connect panel
    if (showConnect) {
      if (!this.connectPanel) {
        this.connectPanel = createConnectPanel({ onConnected: () => { this.showingConnect = false; this.updateView(); } });
        const close = h('button', { class: 'btn btn-ghost btn-icon pb-connect-close', type: 'button', 'aria-label': 'Close', onclick: () => { this.showingConnect = false; this.updateView(); } }, icon('x'));
        this.connectHost.replaceChildren(close, this.connectPanel.el);
      }
      this.connectHost.hidden = false;
    } else {
      this.connectHost.hidden = true;
    }
    // A web page is on screen: the background glow rests, so it costs nothing while the page scrolls.
    this.el.classList.toggle('browsing', Boolean(tab && !tab.internal && !showConnect && (tab.frame || tab.remote)));
    // Boot screen: only while the engine starts for the first time in this window (not on reconnects).
    if (runtime.status !== 'starting' && runtime.status !== 'idle') this.booted = true;
    this.showBoot(runtime.status === 'starting' && !this.booted && prefs.get('startup.boot') !== false);
  }

  /** The proxy's boot screen over the page area: logo, a gliding bar and the real step the engine is on. */
  showBoot(on) {
    if (on && !this.bootEl) {
      this.bootStep = h('div', { class: 'pb-boot-step' });
      this.bootEl = h('div', { class: 'pb-boot awl-fade', role: 'status', 'aria-live': 'polite' },
        h('div', { class: 'pb-boot-logo' }, h('span', { class: 'awl-ripple' }), h('span', { class: 'awl-ripple r2' }), h('span', { class: 'awl-pop' }, logoEl(60))),
        h('div', { class: 'pb-boot-title' }, 'Starting ', h('b', {}, profiles.active()?.tor ? 'AWprox through Tor' : profiles.active()?.i2p ? 'AWprox through I2P' : 'AWprox')),
        h('div', { class: 'pb-boot-bar' }, h('span', { class: 'awl-bootbar' })),
        this.bootStep);
      this.setBootStep(runtime.logs.at(-1)?.message || 'Starting');
      this.viewport.append(this.bootEl);
    } else if (!on && this.bootEl) {
      const el = this.bootEl;
      this.bootEl = null;
      el.classList.add('out');
      setTimeout(() => el.remove(), 300);
    }
  }

  setBootStep(message) {
    const step = h('div', { class: 'pb-boot-step awl-rise' }, message.replace(/ \(.+\)$/, '')); // without the server address
    this.bootStep.replaceWith(step);
    this.bootStep = step;
  }

  toggleConnect(force) {
    this.showingConnect = force === undefined ? !this.showingConnect : force;
    this.updateView();
  }

  // ================================================================= chrome sync
  syncChrome() {
    const tab = this.active;
    if (!tab) return;
    this.el.classList.toggle('incog', Boolean(tab.incognito));
    if (document.activeElement !== this.omni) this.omni.value = tab.internal ? (tab.internal === 'newtab' ? '' : `awprox://${tab.internal}`) : displayUrl(tab.pendingUrl || tab.url);
    this.omniIcon.replaceChildren(icon(tab.internal || !tab.url ? 'search' : /^https:/.test(tab.url) ? 'lock' : 'unlock'));
    this.omniIcon.classList.toggle('secure', Boolean(tab.url) && /^https:/.test(tab.url) && !tab.internal);
    const canBack = tab.internal ? Boolean(tab.url && /^https?:/.test(tab.url) && tab.iframe) : Boolean(tab.frame?.page?.back);
    this.backBtn.disabled = !canBack;
    this.fwdBtn.disabled = Boolean(tab.internal) || !tab.frame?.page?.forward;
    this.syncStar();
    document.dispatchEvent(new CustomEvent('awx:browser-chrome'));
  }

  syncStar() {
    const tab = this.active;
    const url = tab?.url;
    const on = Boolean(url) && !tab.internal && bookmarks.has(url);
    this.starBtn.classList.toggle('on', on);
    this.starBtn.replaceChildren(icon('star', { filled: on }));
    this.starBtn.hidden = !url || Boolean(tab.internal) || !/^https?:/.test(url);
  }

  toggleBookmark() {
    const tab = this.active;
    if (!tab?.url || tab.internal) return;
    const added = bookmarks.toggle({ url: tab.url, title: tab.title || hostOf(tab.url) });
    if (added && tab.iconSource && tab.frame) captureIcon(tab.url, tab.frame.proxify(tab.iconSource));
    toast(added ? 'Bookmark added' : 'Bookmark removed', { type: 'ok', timeout: 1800 });
  }

  renderStatus() {
    const info = statusInfo();
    this.statusPill.className = `pb-status ${info.tone}`;
    mount(this.statusPill, h('span', { class: `dot ${info.tone}` }), h('span', { class: 'pb-status-text' }, runtime.status === 'ready' ? [{ tor: 'Tor', i2p: 'I2P' }[runtime.mode] || '', 'AWprox', runtime.latencyMs != null ? `${runtime.latencyMs} ms` : ''].filter(Boolean).join(' · ') : info.short));
    this.statusPill.title = `${info.label}${runtime.profile ? ` - ${runtime.profile.name}` : ''}. Click for connection details.`;
  }

  renderBookmarksBar() {
    const show = prefs.get('browser.showBookmarksBar');
    this.bmBar.hidden = !show;
    if (!show) return;
    const items = bookmarks.all();
    mount(
      this.bmBar,
      items.length
        ? items.slice(0, 24).map((b) => {
          const btn = h('button', { class: 'pb-bm', type: 'button', title: b.url, onclick: () => this.navigate(b.url) }, siteIcon(b.url, { size: 14, title: b.title, fetchMissing: true }), h('span', { class: 'truncate' }, b.title));
          btn.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            contextMenu([
              { label: 'Open in new tab', icon: 'external', onClick: () => this.newTab({ url: b.url }) },
              { label: 'Rename', icon: 'edit', onClick: async () => { const t = await promptDialog({ title: 'Rename bookmark', value: b.title, okText: 'Save', validate: (v) => (v.trim() ? null : 'Enter a name') }); if (t) bookmarks.rename(b.id, t.trim()); } },
              { label: 'Delete', icon: 'trash', danger: true, onClick: () => bookmarks.remove(b.id) },
            ], { x: e.clientX, y: e.clientY });
          });
          return btn;
        })
        : h('span', { class: 'dim pb-bm-empty' }, 'Bookmarks you add with the star appear here.'),
    );
  }

  // ================================================================= omnibox
  bindOmnibox() {
    let sel = -1;
    let items = [];
    const close = () => { this.suggest.hidden = true; this.omni.setAttribute('aria-expanded', 'false'); sel = -1; };
    const render = () => {
      const q = this.omni.value.trim();
      if (!q || document.activeElement !== this.omni) { close(); return; }
      const r = resolveInput(q);
      items = [{ kind: r.type === 'search' ? 'search' : 'go', label: r.type === 'search' ? q : displayUrl(r.url, 'full'), value: q, hint: r.type === 'search' ? `Search ${searchEngine().label}` : 'Go' }];
      const seen = new Set();
      for (const b of bookmarks.all()) {
        if (items.length >= 7) break;
        if ((b.title + b.url).toLowerCase().includes(q.toLowerCase()) && !seen.has(b.url)) { seen.add(b.url); items.push({ kind: 'bookmark', label: b.title, value: b.url, hint: b.url }); }
      }
      for (const e of history.search(q, 8)) {
        if (items.length >= 8) break;
        if (!seen.has(e.url)) { seen.add(e.url); items.push({ kind: 'history', label: e.title || e.url, value: e.url, hint: e.url }); }
      }
      mount(this.suggest, items.map((it, i) => h('div', { class: `pb-sug ${i === sel ? 'sel' : ''}`, role: 'option', 'aria-selected': String(i === sel), onmousedown: (e) => { e.preventDefault(); pick(it); } }, icon(it.kind === 'search' ? 'search' : it.kind === 'bookmark' ? 'star' : it.kind === 'history' ? 'history' : 'globe'), h('span', { class: 'truncate' }, it.label), h('span', { class: 'dim truncate pb-sug-hint' }, it.hint))));
      this.suggest.hidden = false;
      this.omni.setAttribute('aria-expanded', 'true');
    };
    const pick = (it) => { close(); this.omni.blur(); this.navigate(it.value); };
    this.omni.addEventListener('input', debounce(() => { sel = -1; render(); }, 60));
    this.omni.addEventListener('focus', () => { this.omni.select(); });
    this.omni.addEventListener('blur', () => { close(); this.syncChrome(); });
    this.omni.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); sel = (sel + 1) % items.length; render(); }
      else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); sel = (sel - 1 + items.length) % items.length; render(); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        const value = sel >= 0 && items[sel] ? items[sel].value : this.omni.value;
        close();
        this.omni.blur();
        if (value.trim()) this.navigate(value, { newTab: e.altKey });
      } else if (e.key === 'Escape') { close(); this.syncChrome(); this.omni.blur(); }
    });
  }

  focusOmnibox() { this.omni.focus(); this.omni.select(); }

  // ================================================================= menu + keys
  openMenu() {
    const remote = prefs.get('proxy.remoteUrl').includes('{url}');
    const tab = this.active;
    contextMenu([
      { label: 'New tab', icon: 'plus', hint: 'Alt+T', onClick: () => this.newTab({ activate: true, incognito: false }) },
      { label: 'New incognito tab', icon: 'incognito', hint: 'Alt+Shift+N', onClick: () => this.newTab({ activate: true, incognito: true }) },
      profiles.tor().available ? { label: 'New Tor tab', icon: 'onion', onClick: () => this.newTab({ activate: true, tor: true }) } : null,
      { separator: true },
      { label: 'Bookmarks', icon: 'star', onClick: () => this.navigate('awprox://bookmarks', { newTab: this.active && !this.active.internal && Boolean(this.active.url) }) },
      { label: 'History', icon: 'history', onClick: () => this.navigate('awprox://history', { newTab: this.active && !this.active.internal && Boolean(this.active.url) }) },
      { label: 'Downloads', icon: 'download', onClick: () => this.navigate('awprox://downloads', { newTab: this.active && !this.active.internal && Boolean(this.active.url) }) },
      { separator: true },
      { label: 'Connection and servers', icon: 'server', onClick: () => this.toggleConnect(true) },
      remote ? { label: tab?.remote ? 'Stop using remote browser' : 'Open page in remote browser', icon: 'cast', disabled: !tab?.url, onClick: () => { tab.remote = !tab.remote; if (tab.url) this.loadUrl(tab, tab.url); } } : null,
      { label: 'Diagnostics', icon: 'activity', onClick: () => this.navigate('awprox://diagnostics') },
      { label: 'Settings', icon: 'settings', onClick: () => this.navigate('awprox://settings') },
      { label: 'About AWprox', icon: 'info', onClick: () => this.navigate('awprox://about') },
      this.embed ? null : { separator: true },
      this.embed ? null : { label: 'AWprox OS', icon: 'monitor', onClick: () => go('/os') },
      this.embed ? null : { label: 'Cloud Gaming', icon: 'gamepad', onClick: () => go('/cloud') },
      this.embed ? null : { label: 'AWprox AI', icon: 'sparkles', onClick: () => go('/ai') },
      { separator: true },
      { label: document.fullscreenElement ? 'Exit full screen' : 'Full screen', icon: document.fullscreenElement ? 'fullscreen-exit' : 'fullscreen', onClick: () => (document.fullscreenElement ? document.exitFullscreen() : this.el.requestFullscreen?.().catch(() => toast('Full screen is not available here', { type: 'warn' }))) },
    ], { anchor: this.menuBtn, align: 'right' });
  }

  bindKeys() {
    this.keyHandler = (e) => this.onKey(e, false);
    document.addEventListener('keydown', this.keyHandler);
    this.offs.push(() => document.removeEventListener('keydown', this.keyHandler));
  }

  onKey(e, fromFrame) {
    if (!this.onScreen) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if ((mod || e.altKey) && e.shiftKey && key === 'n') { e.preventDefault(); this.newTab({ activate: true, incognito: true }); }
    else if (e.altKey && key === 't') { e.preventDefault(); this.newTab({ activate: true }); }
    else if (e.altKey && key === 'w') { e.preventDefault(); if (this.active) this.closeTab(this.active.id); }
    else if (e.altKey && key === 'arrowleft') { e.preventDefault(); this.back(); }
    else if (e.altKey && key === 'arrowright') { e.preventDefault(); this.forward(); }
    else if (e.altKey && /^[1-9]$/.test(key)) { e.preventDefault(); const t = this.tabs[Number(key) - 1]; if (t) this.activate(t.id); }
    else if (mod && key === 'l') { e.preventDefault(); this.focusOmnibox(); }
    else if (mod && key === 'd') { e.preventDefault(); this.toggleBookmark(); }
    else if (key === 'f6') { e.preventDefault(); this.focusOmnibox(); }
    else if (key === 'f5' || (mod && key === 'r')) { if (fromFrame || document.activeElement !== this.omni) { e.preventDefault(); this.reload(); } }
  }

  // ================================================================= runtime + prefs wiring
  bindRuntime() {
    this.offs.push(
      runtime.on('status', () => { this.renderStatus(); this.updateView(); }),
      runtime.on('latency', () => this.renderStatus()),
      runtime.on('log', (message) => { if (this.bootEl) this.setBootStep(message); }),
      runtime.on('started', ({ modeChanged }) => {
        playSound('connected');
        this.renderStatus();
        if (modeChanged) {
          for (const t of this.tabs) { t.frame?.destroy(); t.iframe?.remove(); t.frame = null; t.iframe = null; if (t.url && !t.internal) t.needsLoad = true; }
        }
        this.showingConnect = false;
        const tab = this.active;
        if (tab?.pendingUrl) this.loadUrl(tab, tab.pendingUrl);
        else if (modeChanged && tab?.url && !tab.internal) this.loadUrl(tab, tab.url);
        this.updateView();
      }),
      runtime.on('reconnected', () => toast('Reconnected to the proxy server', { type: 'ok', timeout: 2500 })),
      bookmarks.on('change', () => { this.renderBookmarksBar(); this.syncStar(); }),
      siteIconEvents.on('change', () => { for (const t of this.tabs) t.liveIcon = cachedIcon(t.url); this.renderTabs(); this.renderBookmarksBar(); this.notifyActive(); }),
    );
  }

  bindPrefs() {
    this.offs.push(
      prefs.on('change:proxy.blockAds', () => runtime.syncBlocking()),
      // The runtime follows the chosen connection by itself (runtime.js). Turning Tor or I2P on also unloads every open page
      // at once: none may keep going out directly while that network starts.
      prefs.on('change:proxy.profile', (id) => { if (id === TOR_ID || id === I2P_ID) this.unloadPages(); }),
      prefs.on('change:proxy.latencyInterval', () => runtime.rescheduleLatency()),
      prefs.on('change:browser.showBookmarksBar', () => this.renderBookmarksBar()),
      prefs.on('change:browser.urlDisplay', () => this.syncChrome()),
      prefs.on('change:browser.searchEngine', () => {}),
    );
  }

  /** Unloads every tab's page; each loads again (the one on screen as soon as the proxy is ready). */
  unloadPages() {
    for (const t of this.tabs) {
      t.frame?.destroy();
      t.iframe?.remove();
      t.frame = null;
      t.iframe = null;
      t.loading = false;
      if (t.url && !t.internal) { t.needsLoad = true; if (t === this.active) t.pendingUrl = t.url; }
    }
    this.renderTabs();
    this.updateView();
  }

  // ================================================================= session
  saveSession() {
    if (!prefs.get('browser.restoreTabs')) { sessionStore.clear(); return; }
    const tabs = this.tabs.filter((t) => !t.incognito).map((t) => ({ url: t.internal ? '' : t.url || t.pendingUrl, internal: t.internal || '', title: t.title }));
    const activeIndex = Math.max(0, this.tabs.filter((t) => !t.incognito).findIndex((t) => t.id === this.activeId));
    sessionStore.save({ tabs, activeIndex, at: Date.now() });
  }

  saveSessionSoon() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.saveSession(), 600);
  }

  restoreSession() {
    const params = viewUrl().searchParams;
    const open = params.get('url') || params.get('q');
    if (open) { // opened once: a reload afterwards does not open it again
      const rest = new URLSearchParams(params); rest.delete('url'); rest.delete('q');
      setViewUrl(`/awprox${String(rest) ? `?${rest}` : ''}`);
    }
    const saved = prefs.get('browser.restoreTabs') ? sessionStore.load() : null;
    if (saved?.tabs?.length) {
      let activeTab = null;
      saved.tabs.slice(0, MAX_TABS).forEach((s, i) => {
        const tab = this.newTab({ url: s.url || '', activate: false, internal: s.internal || 'newtab', incognito: false });
        if (!tab) return;
        if (s.url) tab.title = s.title || hostOf(s.url);
        if (i === saved.activeIndex) activeTab = tab;
      });
      this.activate((activeTab || this.tabs[0]).id);
    } else {
      const home = prefs.get('browser.homepage').trim();
      const first = this.newTab({ activate: true });
      if (home && first) this.navigate(home);
    }
    if (open) {
      const blank = this.active && this.active.internal === 'newtab' && !this.active.url;
      this.navigate(open, { newTab: !blank });
    } else this.active.quiet = Boolean(this.active.url);
  }
}
