/* The desktop shell: wallpaper, taskbar (a status bar and dock on phones), windows, notifications and the session.
 * Its parts: start.js (Start), flyouts.js (quick settings, notifications), keys.js (shortcuts), desktop-icons.js, wm.js and wm-tools.js. */
import { Emitter } from '../core/emitter.js';
import { h, mount, debounce, uid, motionOn } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { logoEl } from '../core/brand.js';
import { prefs } from '../core/prefs.js';
import { auth } from '../core/auth.js';
import { local } from '../core/storage.js';
import { contextMenu, closeMenu, toast } from '../core/ui.js';
import { formatTime, formatDate } from '../core/theme.js';
import { runtime } from '../proxy/runtime.js';
import { WindowManager, PHONE } from './wm.js';
import { WindowTools } from './wm-tools.js';
import { APP_BY_ID, appTile } from './apps.js';
import { vfs } from './vfs.js';
import { clip } from './clip.js';
import { wallpaperCss, isBright } from './wallpapers.js';
import { DesktopIcons } from './desktop-icons.js';
import { Start } from './start.js';
import { quickSettings, notificationCenter } from './flyouts.js';
import { onKey, showKeys } from './keys.js';
import { playSound } from './sounds.js';
import { go } from '../core/views.js';

const STATUS_H = 36; // phones: the status bar at the top
const DOCK_H = 84; // phones: the dock at the bottom
const BAR_H = { small: 44, medium: 52, large: 62 }; // the taskbar (--bar-h in os-desktop.css)
const BAR_GAP = 8; // between a floating taskbar and the edge
const RANK = { ready: 4, degraded: 3, starting: 2, error: 1, idle: 0 };

export class Desktop extends Emitter {
  constructor(root, os) {
    super();
    this.root = root;
    this.os = os;
    this.notifications = [];
    this.dnd = local.get('os.dnd', false);
    this.badges = new Map();
    this.popover = null;
    this.idleTimer = null;
    this.proxies = new Map(); // Browser windows run a proxy of their own and tell how it is: window -> state
    this.start = new Start(this);
  }

  get launcherOpen() { return this.start.isOpen; }
  openLauncher() { this.start.open(); }
  closeLauncher() { this.start.close(); }
  toggleLauncher() { this.start.toggle(); }

  mount() {
    this.root.className = 'os-desktop';
    this.wall = h('div', { class: 'os-wall' });
    this.wallDim = h('div', { class: 'os-wall-dim' });
    this.layer = h('div', { class: 'os-windows' });
    this.status = h('header', { class: 'os-status' });
    this.dock = h('nav', { class: 'os-dock', 'aria-label': 'Taskbar' });
    this.dockWrap = h('div', { class: 'os-dock-wrap' }, this.dock);
    this.hot = h('div', { class: 'os-dock-hot' });
    this.toasts = h('div', { class: 'os-toasts', 'aria-live': 'polite' });
    this.root.replaceChildren(this.wall, this.wallDim, this.layer, this.status, this.dockWrap, this.hot, this.start.el, this.toasts);
    // Wider than a phone the status icons and clock sit at the right end of the taskbar; on phones they are a bar at the top.
    this.placeStatus = () => {
      if (PHONE.matches) this.root.insertBefore(this.status, this.dockWrap); else this.dockWrap.append(this.status);
      mount(this.status, PHONE.matches ? [this.left, this.center, this.right] : [this.right, this.center]);
    };
    PHONE.addEventListener('change', this.placeStatus);

    this.icons = new DesktopIcons(this);
    this.icons.mount(this.root, this.layer);
    import('../ui/staff-messages.js').then(({ staffMessageCard }) => { this.staffCard = staffMessageCard({ variant: 'float' }); this.root.insertBefore(this.staffCard.el, this.layer); }).catch(() => {});

    this.wm = new WindowManager(this.layer, (maximized) => this.bounds(maximized));
    this.tools = new WindowTools(this.wm);
    this.wm.on('change', () => { this.fitBar(); this.renderDock(); this.renderStatusLeft(); this.saveSessionSoon(); });
    this.wm.buttonFor = (id) => this.dockItems?.get(id) || null;
    this.wm.on('open', (win) => { playSound('open'); this.hopDock(win.appId); this.listen(win); });
    this.wm.on('close', () => { playSound('close'); setTimeout(() => this.renderStatusRight(), 400); });

    this.bindPrefs();
    window.addEventListener('awx:apps', this.onApps = () => this.appsChanged());
    this.appsChanged();
    this.renderStatus();
    this.renderDock();
    this.bindDockHover();
    this.bindShortcuts();
    this.bindContext();
    this.startClock();
    this.resetIdle();
    for (const e of ['status', 'latency']) runtime.on(e, () => this.proxyChanged());
    auth.on('change', () => this.renderStatusRight());
    window.addEventListener('resize', () => this.wm.refit());
    document.addEventListener('pointerdown', (e) => { if (this.popover && !this.popover.el.contains(e.target) && !e.target.closest('.os-status, .menu')) this.closePopover(); });
  }

  /** The part of the screen windows may use. A maximized one goes down to a taskbar that has docked to the edge. */
  bounds(maximized = false) {
    const w = this.layer.clientWidth || window.innerWidth;
    const ht = this.layer.clientHeight || window.innerHeight;
    if (PHONE.matches) return { top: STATUS_H, left: 0, right: w, bottom: ht - DOCK_H };
    const gap = maximized || prefs.get('dock.style') === 'full' ? 0 : BAR_GAP;
    return { top: 0, left: 0, right: w, bottom: prefs.get('dock.autohide') ? ht : ht - BAR_H[prefs.get('dock.size')] - 2 * gap };
  }

  /** The taskbar docks to the edge while a maximized window is on screen, and floats again afterwards. */
  fitBar() {
    this.root.classList.toggle('bar-full', prefs.get('dock.style') === 'full' || this.wm.list.some((w) => w.state.maximized && !w.state.minimized));
  }

  // ================================================================= prefs
  bindPrefs() {
    prefs.watch(['wallpaper.id', 'appearance.theme'], async (id, theme) => {
      const css = this.wallCss = await wallpaperCss(id, theme);
      this.wall.style.backgroundImage = css;
      const bright = await isBright(css);
      if (this.wallCss === css) this.root.classList.toggle('bright', bright);
    });
    // Light windows stand out by themselves: there the same setting dims less.
    prefs.watch(['wallpaper.dim', 'appearance.theme'], (v, theme) => { this.wallDim.style.opacity = String((v / 100) * (theme === 'light' ? 0.3 : 1)); });
    prefs.watch(['wallpaper.blur'], (v) => { this.wall.style.filter = v ? `blur(${v}px)` : ''; this.wall.style.transform = v ? 'scale(1.06)' : ''; });
    prefs.watch(['wallpaper.animated', 'performance.lowPower'], (on, low) => this.wall.classList.toggle('animated', Boolean(on) && !low));
    prefs.watch(['dock.autohide', 'dock.labels', 'dock.indicators', 'dock.style', 'dock.align', 'dock.size'], (auto, labels, ind, style, align, size) => {
      this.dockWrap.classList.toggle('autohide', Boolean(auto));
      this.dock.classList.toggle('no-labels', !labels);
      this.dock.classList.toggle('no-ind', !ind);
      this.root.classList.toggle('bar-left', align === 'left');
      this.root.dataset.bar = size;
      this.fitBar();
      this.wm.refit();
      this.icons.paint();
    });
    prefs.on('change:dock.pinned', () => this.renderDock());
    prefs.on('change:appearance.clock24', () => this.tick());
    prefs.on('change:appearance.locale', () => this.tick());
    prefs.on('change:sound.effects', () => this.renderStatusRight());
    prefs.on('change:security.lockMinutes', () => this.resetIdle());
  }

  // ================================================================= status icons
  renderStatus() {
    this.left = h('div', { class: 'os-status-left' });
    this.center = h('button', { class: 'os-clock', type: 'button', 'aria-haspopup': 'dialog', onclick: () => this.openCalendar() });
    this.right = h('div', { class: 'os-status-right' });
    this.placeStatus();
    this.renderStatusLeft();
    this.renderStatusRight();
    this.initBattery();
  }

  renderStatusLeft() {
    if (!this.left) return;
    const app = this.wm?.active ? APP_BY_ID.get(this.wm.active.appId) : null;
    mount(this.left,
      h('button', { class: 'os-logo-btn', type: 'button', 'aria-label': 'Open Start', onclick: () => this.toggleLauncher() }, logoEl(20)),
      h('span', { class: 'os-appname' }, app ? app.name : 'Desktop'));
  }

  /** How the proxy is doing, wherever in AWprox OS it runs: { ready, status, latencyMs, text }. */
  proxy() {
    for (const w of this.proxies.keys()) if (w.closed) this.proxies.delete(w);
    const best = [{ status: runtime.status, latencyMs: runtime.latencyMs, via: runtime.profile?.id }, ...this.proxies.values()].sort((a, b) => (RANK[b.status] || 0) - (RANK[a.status] || 0))[0];
    const label = { tor: 'Proxy connected through Tor', i2p: 'Proxy connected through I2P' }[best.via] || 'Proxy connected';
    const text = { ready: best.latencyMs != null ? `${label} · ${best.latencyMs} ms` : label, degraded: 'Proxy: connection lost, trying again', starting: 'Proxy: connecting', error: 'Proxy: not connected', idle: 'Proxy: starts with the Browser' }[best.status] || 'Proxy';
    return { ready: best.status === 'ready', status: best.status, latencyMs: best.latencyMs, text };
  }

  /** A Browser window says how its proxy is (proxy/app.js). */
  proxyState(win, state) { this.proxies.set(win, state); this.proxyChanged(); }
  proxyChanged() { this.renderStatusRight(); this.emit('proxy'); }

  renderStatusRight() {
    if (!this.right) return;
    const p = this.proxy();
    const tone = { degraded: 'warn', starting: 'warn', error: 'err', idle: 'off' }[p.status] || '';
    const sound = prefs.get('sound.effects');
    const unread = this.notifications.filter((n) => !n.read).length;
    const words = [p.text, sound ? 'System sounds on' : 'System sounds off', this.batteryText].filter(Boolean).join(' · ');
    mount(this.right,
      h('button', { class: 'os-bell', type: 'button', 'aria-label': unread ? `Notifications, ${unread} new` : 'Notifications', 'data-tip': this.dnd ? 'Do not disturb is on' : 'Notifications', 'aria-haspopup': 'dialog', onclick: () => this.openNotifications() }, icon(this.dnd ? 'bell-off' : 'bell'), unread ? h('span', { class: 'os-dot' }) : null),
      h('button', { class: 'os-tray', type: 'button', 'aria-label': `Quick settings. ${words}`, 'data-tip': words, 'aria-haspopup': 'dialog', onclick: () => this.openQuick() },
        h('span', { class: tone }, icon(p.ready || p.status === 'starting' ? 'wifi' : 'wifi-off')), h('span', { class: sound ? '' : 'off' }, icon(sound ? 'volume' : 'volume-off')), this.batteryText ? h('span', {}, icon('battery')) : null));
  }

  async initBattery() {
    if (this.batteryReady || !navigator.getBattery) return;
    this.batteryReady = true;
    try {
      const b = await navigator.getBattery();
      const paint = () => { this.batteryText = b.charging && b.level === 1 ? 'Fully charged' : `${Math.round(b.level * 100)}%${b.charging ? ', charging' : ''}`; this.renderStatusRight(); };
      b.addEventListener('levelchange', paint); b.addEventListener('chargingchange', paint); paint();
    } catch { /* not available */ }
  }

  startClock() {
    this.tick();
    this.clockTimer = setInterval(() => {
      this.tick();
      if (navigator.userActivation?.isActive) this.resetIdle(); // clicks and keys inside a website count too: its page does not tell, but the browser does
    }, 1000);
  }

  tick() {
    const d = new Date();
    const [time, date] = [formatTime(d), formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' })];
    if (this.shownTime === time + date) return;
    this.shownTime = time + date;
    this.center.replaceChildren(h('span', { class: 'os-time' }, time), h('span', { class: 'os-date' }, date));
    this.center.title = formatDate(d, { dateStyle: 'full' });
  }

  // ================================================================= flyouts
  closePopover({ refocus = false } = {}) {
    const p = this.popover;
    if (!p) return;
    this.popover = null;
    document.removeEventListener('keydown', p.onKey);
    p.el.destroy?.();
    p.el.remove();
    if (refocus) (p.before?.isConnected ? p.before : this.right.querySelector(p.kind === 'quick' ? '.os-tray' : '.os-bell'))?.focus({ preventScroll: true }); // the button may have been drawn again meanwhile
  }

  /** Opens a flyout, or closes it when it is the one that is open. */
  openPopover(kind, label, make) {
    const same = this.popover?.kind === kind;
    this.closePopover();
    closeMenu();
    this.start.close();
    if (same) return;
    const before = document.activeElement;
    const el = make(this);
    el.classList.add('os-popover');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', label);
    el.tabIndex = -1;
    const onKey = (e) => { if (e.key === 'Escape') this.closePopover({ refocus: true }); };
    document.addEventListener('keydown', onKey);
    this.root.append(el);
    this.popover = { el, kind, before, onKey };
    el.focus({ preventScroll: true });
  }

  openQuick() { this.openPopover('quick', 'Quick settings', quickSettings); }
  openNotifications() {
    this.toasts.replaceChildren(); // they are in the list now
    this.openPopover('notifications', 'Notifications and calendar', notificationCenter);
  }
  openCalendar() { this.openNotifications(); }

  setDnd(on) {
    this.dnd = on;
    local.set('os.dnd', on);
    this.renderStatusRight();
    this.emit('dnd');
  }

  fullScreen() {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => toast('Full screen is not available here', { type: 'warn' }));
  }

  powerMenu(anchor) {
    const r = anchor.getBoundingClientRect();
    const user = auth.user && !auth.user.isGuest;
    contextMenu([
      { label: 'Lock', icon: 'lock', hint: 'Alt+L', onClick: () => { this.closeAll(); this.os.lock(); } },
      { label: 'Restart', icon: 'refresh', onClick: () => this.os.restart() },
      user ? { label: 'Sign out', icon: 'logout', onClick: async () => { this.closeAll(); await auth.logout(); toast('Signed out', { type: 'ok' }); } } : null,
      { separator: true },
      { label: 'Startup console', icon: 'terminal', onClick: () => { this.closeAll(); this.os.console(); } },
      { label: 'Recovery mode', icon: 'shield', onClick: () => this.os.recovery() },
    ].filter(Boolean), { x: r.right, y: r.top - 220 });
  }

  closeAll() { this.closePopover(); this.start.close(); }
  showKeys() { this.closeAll(); showKeys(); }

  /** Show an OS notification. Respects Do not disturb (still kept in the notification list). `theirs`: 'title' and 'body', when they are somebody's name and words. */
  notify({ title, body = '', appId = '', onClick, silent = false, theirs = [] }) {
    const app = APP_BY_ID.get(appId) || null;
    const n = { id: uid('n_'), title, body, theirs, at: Date.now(), app, onClick, read: false };
    this.notifications.unshift(n);
    this.notifications.length = Math.min(this.notifications.length, 50);
    this.renderStatusRight();
    this.emit('notify');
    if (this.dnd || silent) return n;
    playSound('notify');
    if (this.popover?.kind === 'notifications') return n; // it shows in the list
    const el = h('button', { class: 'os-toast', type: 'button', onclick: () => { el.remove(); n.read = true; this.renderStatusRight(); onClick?.(); } }, app ? appTile(app, 34) : icon('bell'), h('div', { class: 'grow' }, h('div', { class: 'os-n-title', translate: theirs.includes('title') ? 'no' : null }, title), body ? h('div', { class: 'muted os-n-body', translate: theirs.includes('body') ? 'no' : null }, body) : null));
    this.toasts.prepend(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), motionOn() ? 340 : 250); }, 5200);
    return n;
  }

  setBadge(appId, count) {
    if (count > 0) this.badges.set(appId, count); else this.badges.delete(appId);
    this.renderDock();
  }

  // ================================================================= taskbar
  pinned() {
    return (this.arranging || prefs.get('dock.pinned')).filter((id) => APP_BY_ID.has(id));
  }

  togglePin(id) {
    const now = prefs.get('dock.pinned');
    prefs.set('dock.pinned', now.includes(id) ? now.filter((x) => x !== id) : [...now, id]);
  }

  renderDock() {
    if (!this.dock) return;
    const pinned = this.pinned();
    const running = new Set(this.wm.list.map((w) => w.appId));
    const extra = [...running].filter((id) => !pinned.includes(id));
    const items = [...pinned, ...(extra.length ? ['|', ...extra] : [])];
    // Buttons stay between paints (by app id), so the running mark can glide and an opening app can hop. This taskbar's
    // first paint pops every button in, one after another (--i, os-dock.css); a button added later pops in on its own.
    const fresh = this.dockHead?.parentNode !== this.dock;
    const old = fresh ? new Map() : this.dockItems;
    if (fresh) {
      const head = (cls, label, i, child, onclick) => h('button', { class: `os-dock-item ${cls}`, type: 'button', 'aria-label': label, 'data-name': label, style: { '--i': i }, onclick }, child);
      this.dockHeadBtn = head('os-dock-launcher', 'Start', 0, h('span', { class: 'app-tile launcher-tile' }, logoEl(28)), () => this.toggleLauncher());
      this.dockHeadBtn.setAttribute('aria-expanded', 'false');
      this.dockHead = h('span', { class: 'os-dock-sep' });
      mount(this.dock, this.dockHeadBtn, head('os-dock-search', 'Search', 1, icon('search'), () => this.openLauncher()), head('os-dock-view', 'All windows', 2, icon('overview'), () => { this.closeAll(); this.tools.overview(); }), this.dockHead);
    }
    this.dockItems = new Map(items.map((id) => {
      const app = APP_BY_ID.get(id);
      const el = old.get(id);
      if (id === '|') return [id, el || h('span', { class: 'os-dock-sep' })];
      return [id, el?.app === app ? el : this.dockItem(id, app)]; // a changed app (a renamed staff panel) gets a new button
    }));
    const keep = new Set(this.dockItems.values());
    for (const el of old.values()) if (!keep.has(el)) el.remove();
    let prev = this.dockHead;
    [...this.dockItems].forEach(([id, el], i) => {
      if (prev.nextSibling !== el) prev.after(el); // moves only what changed places, so the rest keep their animations
      prev = el;
      if (fresh) el.style.setProperty('--i', String(i + 3));
      if (id === '|') return;
      const wins = this.wm.byApp(id);
      const badge = this.badges.get(id);
      el.classList.toggle('running', wins.length > 0);
      el.classList.toggle('active', wins.some((w) => w.id === this.wm.activeId));
      el.setAttribute('aria-label', [el.app.name, wins.length ? `${wins.length} window${wins.length === 1 ? '' : 's'}` : '', badge ? `${badge} new` : ''].filter(Boolean).join(' · '));
      el.querySelector('.os-badge')?.remove();
      if (badge) el.append(h('span', { class: 'os-badge' }, badge > 99 ? '99+' : String(badge)));
    });
  }

  /** A taskbar button for an app. Whether it runs, is active or has a badge is painted by renderDock. */
  dockItem(id, app) {
    const el = h('button', { class: 'os-dock-item', type: 'button', 'aria-label': app.name, 'data-name': app.name, 'data-app': id }, appTile(app, 100));
    el.app = app;
    el.addEventListener('click', () => {
      if (el.dragged) { el.dragged = false; return; }
      this.hidePeek();
      const wins = this.wm.byApp(id);
      if (!wins.length) this.launch(id); else if (wins.length === 1) this.wm.toggle(wins[0].id); else if (PHONE.matches) this.dockMenu(el, id); else this.peek(el, id, true);
    });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); this.hidePeek(); this.dockMenu(el, id); });
    el.addEventListener('animationend', (e) => { if (e.animationName === 'dock-bounce') el.classList.remove('bounce'); });
    el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { clearTimeout(this.peekTimer); this.peekTimer = setTimeout(() => this.peek(el, id), this.peekEl ? 60 : 420); } });
    el.addEventListener('pointerleave', () => { clearTimeout(this.peekTimer); this.hidePeekSoon(); });
    el.addEventListener('pointerdown', (e) => this.dragDock(el, id, e));
    return el;
  }

  /** An app's windows above its taskbar button. Pointing at one shows where it is; `focus`: for the keyboard. */
  peek(el, id, focus = false) {
    const wins = this.wm.byApp(id);
    this.hidePeek();
    if (!wins.length || PHONE.matches || this.launcherOpen || !el.isConnected) return;
    const point = (win) => { this.layer.classList.toggle('peek', Boolean(win)); for (const w of this.wm.list) w.el.classList.toggle('peeked', w === win); };
    const box = h('div', { class: 'os-peek', onpointerenter: () => clearTimeout(this.peekLeave), onpointerleave: () => { point(null); this.hidePeekSoon(); } }, wins.map((w) => h('div', { class: `os-peek-card ${w.id === this.wm.activeId ? 'on' : ''}`, onpointerenter: () => point(w.state.minimized ? null : w) },
      appTile(el.app, 26), h('span', { class: 'grow truncate' }, w.title || el.app.name),
      h('button', { class: 'os-peek-open', type: 'button', 'aria-label': `Open ${w.title || el.app.name}`, onclick: () => { this.hidePeek(); this.wm.focus(w.id); } }),
      h('button', { class: 'os-peek-x', type: 'button', 'aria-label': `Close window: ${w.title || el.app.name}`, onclick: () => { this.wm.close(w.id); if (this.wm.byApp(id).length) this.peek(el, id); else this.hidePeek(); } }, icon('x')))));
    this.root.append(box);
    const r = el.getBoundingClientRect();
    box.style.left = `${Math.max(8, Math.min(innerWidth - box.offsetWidth - 8, r.left + r.width / 2 - box.offsetWidth / 2))}px`;
    this.dockWrap.classList.add('peeking');
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.hidePeek(); el.focus(); } });
    this.peekEl = box;
    if (focus) box.querySelector('.os-peek-open').focus();
  }

  hidePeekSoon() { clearTimeout(this.peekLeave); this.peekLeave = setTimeout(() => this.hidePeek(), 220); }

  hidePeek() {
    clearTimeout(this.peekTimer);
    clearTimeout(this.peekLeave);
    this.peekEl?.remove();
    this.peekEl = null;
    this.dockWrap.classList.remove('peeking');
    this.layer.classList.remove('peek');
    this.layer.querySelectorAll('.peeked').forEach((e) => e.classList.remove('peeked'));
  }

  /** A pinned button can be dragged to another place in the taskbar. */
  dragDock(el, id, e) {
    if (e.button !== 0 || e.pointerType === 'touch' || !prefs.get('dock.pinned').includes(id)) return;
    let order = null;
    const move = (ev) => {
      if (!order) {
        if (Math.abs(ev.clientX - e.clientX) < 8) return;
        order = this.pinned();
        this.hidePeek();
        el.classList.add('dropping');
      }
      clearTimeout(this.peekTimer);
      const rest = order.filter((x) => x !== id);
      const before = rest.findIndex((x) => { const r = this.dockItems.get(x).getBoundingClientRect(); return ev.clientX < r.left + r.width / 2; });
      const next = before < 0 ? [...rest, id] : [...rest.slice(0, before), id, ...rest.slice(before)];
      if (next.join() !== order.join()) { order = next; this.arranging = next; this.renderDock(); }
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      if (!order) return;
      el.classList.remove('dropping');
      el.dragged = true; // the click that follows only ends the drag
      setTimeout(() => { el.dragged = false; }, 60);
      this.arranging = null;
      prefs.set('dock.pinned', [...order, ...prefs.get('dock.pinned').filter((x) => !order.includes(x))]); // also those that do not show now (a staff panel while signed out)
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }

  /** An app's taskbar button hops when the app opens a window. */
  hopDock(id) {
    const el = this.dockItems?.get(id);
    if (!el) return;
    el.classList.remove('bounce');
    void el.offsetWidth; // starts the hop again when it is already hopping
    el.classList.add('bounce');
  }

  dockMenu(el, id) {
    const app = APP_BY_ID.get(id);
    const wins = this.wm.byApp(id);
    const r = el.getBoundingClientRect();
    const byItself = id !== 'viewer'; // that one only opens with a file
    const items = [
      byItself && !(app.single && wins.length) ? { label: wins.length ? 'New window' : `Open ${app.name}`, icon: 'plus', onClick: () => this.launch(id, {}, { fresh: true }) } : null,
      ...wins.map((w, i) => ({ label: `${w.title || app.name}${wins.length > 1 ? ` (${i + 1})` : ''}`, icon: 'monitor', onClick: () => this.wm.focus(w.id) })),
      { separator: true },
      byItself ? { label: this.pinned().includes(id) ? 'Unpin from taskbar' : 'Pin to taskbar', icon: 'pin', onClick: () => this.togglePin(id) } : null,
      wins.length ? { label: wins.length > 1 ? 'Close all windows' : 'Close window', icon: 'x', danger: true, onClick: () => wins.forEach((w) => this.wm.close(w.id)) } : null,
    ].filter(Boolean);
    const menu = contextMenu(items, { x: r.left, y: 8 });
    menu.style.top = `${Math.max(8, r.top - menu.offsetHeight - 10)}px`; // above the button, however long it is
    menu.style.transformOrigin = '20% 100%';
  }

  bindDockHover() {
    const show = () => this.dockWrap.classList.add('reveal');
    const hide = debounce(() => { if (!this.dockWrap.matches(':hover') && !this.launcherOpen && !this.peekEl && !this.popover) this.dockWrap.classList.remove('reveal'); }, 500);
    this.hot.addEventListener('mouseenter', show);
    this.dockWrap.addEventListener('mouseenter', show);
    this.dockWrap.addEventListener('focusin', show);
    this.dockWrap.addEventListener('focusout', hide);
    this.dockWrap.addEventListener('mouseleave', hide);
    // The arrow keys go along the taskbar.
    this.dockWrap.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step || e.altKey) return;
      const all = [...this.dockWrap.querySelectorAll('button')].filter((b) => b.offsetParent);
      const i = all.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      all[(i + step + all.length) % all.length].focus();
    });
  }

  // ================================================================= launching apps
  /** Opens an app, or focuses its window. `fresh` forces a new window, except for an app that has only one (`single`). */
  async launch(id, args = {}, { fresh = false } = {}) {
    const app = APP_BY_ID.get(id);
    if (!app) return null;
    this.closePopover();
    const existing = this.wm.byApp(id);
    if (existing.length && (!fresh || app.single)) {
      const win = existing[existing.length - 1];
      this.wm.focus(win.id);
      win.app?.onLaunchArgs?.(args);
      return win;
    }
    let mod;
    try {
      mod = await app.load();
    } catch (err) {
      toast(`${app.name} could not start`, { body: err.message, type: 'err' });
      return null;
    }
    return this.wm.open({
      appId: id,
      title: app.name,
      icon: app.icon,
      img: app.img,
      size: app.size,
      minSize: app.minSize,
      x: args.x,
      y: args.y,
      maximized: args.maximized,
      mount: (body, ctx) => mod.mount(body, { ...ctx, os: this.os, args, app }),
    });
  }

  // ================================================================= keyboard, context menu, idle
  bindShortcuts() {
    document.addEventListener('keydown', (e) => {
      this.resetIdle();
      if (!this.root.isConnected || this.root.inert || document.querySelector('.lock')) return;
      onKey(this, e);
    }, true);
    document.addEventListener('keyup', (e) => { if (e.key === 'Alt') this.tools.commit(); });
    window.addEventListener('blur', () => setTimeout(() => { if (!document.hasFocus()) this.tools.commit(false); })); // Alt is let go in another program (an app's own page still counts as here)
    ['pointerdown', 'pointermove', 'wheel', 'touchstart'].forEach((ev) => document.addEventListener(ev, debounce(() => this.resetIdle(), 400), { passive: true }));
  }

  /** An app that is a page of its own (Browser, Games, AI) has the keyboard and the mouse to itself: what it leaves over counts here too. */
  listen(win) {
    for (const frame of win.el.querySelectorAll('iframe.app-frame')) {
      const hook = () => {
        let w; try { w = frame.contentWindow; if (!w?.document || w.__awxOs) return; } catch { return; /* a website */ }
        w.__awxOs = true;
        w.addEventListener('keydown', (e) => { this.resetIdle(); if (!e.defaultPrevented && !this.root.inert) onKey(this, e); });
        w.addEventListener('keyup', (e) => { if (e.key === 'Alt') this.tools.commit(); });
        const alive = debounce(() => this.resetIdle(), 400);
        for (const ev of ['pointerdown', 'pointermove', 'wheel', 'touchstart']) w.addEventListener(ev, alive, { passive: true });
        w.addEventListener('pointerdown', () => { if (this.wm.windows.has(win.id) && this.wm.activeId !== win.id) this.wm.focus(win.id); this.closePopover(); this.start.close(); closeMenu(); }, true);
      };
      frame.addEventListener('load', hook);
      hook();
    }
  }

  /** Right-click on the empty desktop. Icons and windows handle their own menus. */
  bindContext() {
    this.root.addEventListener('contextmenu', (e) => {
      if (!['os-wall', 'os-wall-dim', 'os-icons', 'os-windows'].some((c) => e.target.classList.contains(c))) return;
      e.preventDefault();
      const folder = vfs.dir('Desktop');
      const make = async (kind) => {
        if (!folder) return;
        try {
          const node = kind === 'folder' ? await vfs.mkdir(folder.id, 'New folder') : await vfs.writeFile(folder.id, 'New note.md', '# New note\n\n', 'text/markdown');
          this.icons.select(`node:${node.id}`);
          if (kind === 'note') this.os.openFile(node);
        } catch (err) { toast(`Could not create the ${kind}`, { body: err.message, type: 'err' }); }
      };
      const size = prefs.get('desktop.iconSize');
      const shown = prefs.get('desktop.icons');
      contextMenu([
        { label: 'New folder', icon: 'folder-plus', onClick: () => make('folder') },
        { label: 'New note', icon: 'note', onClick: () => make('note') },
        { label: 'Paste', icon: 'clipboard', hint: 'Ctrl+V', disabled: !clip.full, onClick: () => this.icons.paste() },
        { separator: true },
        ...(shown ? [['small', 'Small icons'], ['medium', 'Medium icons'], ['large', 'Large icons']].map(([id, label]) => ({ label, icon: size === id ? 'check' : 'blank', onClick: () => prefs.set('desktop.iconSize', id) })) : []),
        shown ? { label: 'Arrange icons', icon: 'grid', onClick: () => this.icons.arrange() } : null,
        { label: shown ? 'Hide desktop icons' : 'Show desktop icons', icon: shown ? 'eye-off' : 'eye', onClick: () => prefs.set('desktop.icons', !shown) },
        { separator: true },
        { label: 'Change wallpaper', icon: 'wallpaper', onClick: () => this.launch('settings', { category: 'wallpaper' }) },
        { label: 'Personalize', icon: 'palette', onClick: () => this.launch('settings', { category: 'appearance' }) },
        { label: 'Open Terminal', icon: 'terminal', onClick: () => this.launch('terminal') },
        { label: 'Task Manager', icon: 'activity', onClick: () => this.launch('taskmgr') },
        { label: 'AWprox home', icon: 'home', onClick: () => go('/home') },
        { label: 'Settings', icon: 'settings', onClick: () => this.launch('settings') },
      ], { x: e.clientX, y: e.clientY });
    });
  }

  resetIdle() {
    clearTimeout(this.idleTimer);
    const mins = Number(prefs.get('security.lockMinutes'));
    if (!mins || !this.root?.isConnected) return;
    this.idleTimer = setTimeout(() => { if (this.root.isConnected) this.os.lock(); }, mins * 60_000);
  }

  // ================================================================= session
  saveSessionSoon() {
    if (this.restoring || !this.wm) return;
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => this.saveSession(), 700);
  }

  saveSession() {
    if (!prefs.get('startup.restoreSession')) { local.remove('os.session'); return; }
    local.set('os.session', { at: Date.now(), windows: this.wm.snapshot() });
  }

  async restoreSession() {
    const saved = local.get('os.session');
    if (!saved?.windows?.length || !prefs.get('startup.restoreSession')) return 0;
    this.restoring = true;
    let n = 0;
    for (const w of saved.windows.slice(0, 12)) {
      if (!APP_BY_ID.has(w.appId)) continue;
      const win = await this.launch(w.appId, { x: w.x, y: w.y, restored: w.app }, { fresh: true });
      if (win) {
        Object.assign(win.state, { x: w.x, y: w.y, w: w.w, h: w.h });
        this.wm.applyRect(win);
        if (w.snap) this.wm.snap(win, w.snap);
        if (w.maximized) this.wm.maximize(win.id, true);
        if (w.top) this.wm.setOnTop(win.id, true);
        if (w.minimized) this.wm.minimize(win.id);
        n++;
      }
    }
    this.restoring = false;
    return n;
  }

  async runStartupApps() {
    for (const id of prefs.get('startup.apps')) if (APP_BY_ID.has(id) && !this.wm.byApp(id).length) await this.launch(id);
  }

  /** The staff panel joined or left the app list: pin it once for new staff, then repaint. */
  appsChanged() {
    for (const w of [...this.wm.list]) if (!APP_BY_ID.has(w.appId)) this.wm.close(w.id); // the staff panel and the IDE go with the sign-in
    if (APP_BY_ID.has('staff') && !local.get('os.staffPinned')) {
      local.set('os.staffPinned', true);
      const now = prefs.get('dock.pinned');
      if (!now.includes('staff')) prefs.set('dock.pinned', [...now, 'staff'], { at: 0 }); // never beats pins chosen on another device
    }
    if (APP_BY_ID.has('abuse') && !local.get('os.abusePinned')) {
      local.set('os.abusePinned', true);
      const now = prefs.get('dock.pinned');
      if (!now.includes('abuse')) prefs.set('dock.pinned', [...now, 'abuse'], { at: 0 });
    }
    this.renderDock?.();
    this.icons?.paint?.();
  }

  destroy() {
    window.removeEventListener('awx:apps', this.onApps);
    PHONE.removeEventListener('change', this.placeStatus);
    clearInterval(this.clockTimer);
    clearTimeout(this.idleTimer);
  }
}
