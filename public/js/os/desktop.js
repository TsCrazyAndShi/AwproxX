/* The desktop shell: wallpaper, taskbar (a status bar and dock on phones), Start menu, notifications, quick settings and windows. */
import { Emitter } from '../core/emitter.js';
import { h, mount, clamp, debounce, uid, motionOn } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { logoEl } from '../core/brand.js';
import { prefs } from '../core/prefs.js';
import { auth } from '../core/auth.js';
import { local } from '../core/storage.js';
import { contextMenu, closeMenu, toast, toggle } from '../core/ui.js';
import { formatTime, formatDate, locale } from '../core/theme.js';
import { avatarEl } from '../ui/account.js';
import { runtime } from '../proxy/runtime.js';
import { WindowManager, PHONE } from './wm.js';
import { APPS, APP_BY_ID, appTile } from './apps.js';
import { vfs } from './vfs.js';
import { wallpaperCss } from './wallpapers.js';
import { profile } from './profile.js';
import { DesktopIcons } from './desktop-icons.js';
import { playSound } from './sounds.js';
import { lib } from '../games/library.js';
import { go } from '../core/views.js';

const STATUS_H = 34; // phones: the status bar at the top
const TASKBAR_H = 48; // wider screens: the taskbar at the bottom

export class Desktop extends Emitter {
  constructor(root, os) {
    super();
    this.root = root;
    this.os = os;
    this.notifications = [];
    this.dnd = local.get('os.dnd', false);
    this.badges = new Map();
    this.launcherOpen = false;
    this.popover = null;
    this.idleTimer = null;
  }

  mount() {
    this.root.className = 'os-desktop';
    this.wall = h('div', { class: 'os-wall' });
    this.wallDim = h('div', { class: 'os-wall-dim' });
    this.layer = h('div', { class: 'os-windows' });
    this.status = h('header', { class: 'os-status' });
    this.dock = h('nav', { class: 'os-dock', 'aria-label': 'Taskbar' });
    this.dockWrap = h('div', { class: 'os-dock-wrap' }, this.dock);
    this.hot = h('div', { class: 'os-dock-hot' });
    this.launcher = h('div', { class: 'os-launcher', hidden: true });
    this.toasts = h('div', { class: 'os-toasts', 'aria-live': 'polite' });
    this.root.replaceChildren(this.wall, this.wallDim, this.layer, this.status, this.dockWrap, this.hot, this.launcher, this.toasts);
    // Wider than a phone the status icons and clock sit at the right end of the taskbar; on phones they are a bar at the top.
    this.placeStatus = () => (PHONE.matches ? this.root.insertBefore(this.status, this.dockWrap) : this.dockWrap.append(this.status));
    PHONE.addEventListener('change', this.placeStatus);
    this.placeStatus();

    this.icons = new DesktopIcons(this);
    this.icons.mount(this.root, this.layer);
    import('../ui/staff-messages.js').then(({ staffMessageCard }) => { this.staffCard = staffMessageCard({ variant: 'float' }); this.root.insertBefore(this.staffCard.el, this.layer); }).catch(() => {});

    this.wm = new WindowManager(this.layer, () => this.bounds());
    this.wm.on('change', () => { this.renderDock(); this.renderStatusLeft(); this.saveSessionSoon(); });
    this.wm.buttonFor = (id) => this.dockItems?.get(id) || null;
    this.wm.on('open', (win) => { playSound('open'); this.hopDock(win.appId); });
    this.wm.on('close', () => playSound('close'));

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
    runtime.on('status', () => this.renderStatusRight());
    runtime.on('latency', () => this.renderStatusRight());
    auth.on('change', () => this.renderStatusRight());
    window.addEventListener('resize', () => this.wm.refit());
    document.addEventListener('pointerdown', (e) => { if (this.popover && !this.popover.el.contains(e.target) && !e.target.closest('.os-status')) this.closePopover(); });
  }

  bounds() {
    const w = this.layer.clientWidth || window.innerWidth;
    const ht = this.layer.clientHeight || window.innerHeight;
    const dockH = prefs.get('dock.autohide') ? 8 : PHONE.matches ? 70 : TASKBAR_H;
    return { top: PHONE.matches ? STATUS_H : 0, left: 0, right: w, bottom: ht - dockH };
  }

  // ================================================================= prefs
  bindPrefs() {
    prefs.watch(['wallpaper.id'], async (id) => { this.wall.style.backgroundImage = await wallpaperCss(id); });
    prefs.watch(['wallpaper.dim'], (v) => { this.wallDim.style.opacity = String(v / 100); });
    prefs.watch(['wallpaper.blur'], (v) => { this.wall.style.filter = v ? `blur(${v}px)` : ''; this.wall.style.transform = v ? 'scale(1.06)' : ''; });
    prefs.watch(['wallpaper.animated', 'performance.lowPower'], (on, low) => this.wall.classList.toggle('animated', Boolean(on) && !low));
    prefs.watch(['dock.autohide', 'dock.labels', 'dock.indicators'], (auto, labels, ind) => {
      this.dockWrap.classList.toggle('autohide', Boolean(auto));
      this.dock.classList.toggle('no-labels', !labels);
      this.dock.classList.toggle('no-ind', !ind);
      this.wm?.refit();
    });
    prefs.on('change:dock.pinned', () => this.renderDock());
    prefs.on('change:appearance.clock24', () => this.tick());
    prefs.on('change:appearance.locale', () => this.tick());
    prefs.on('change:security.lockMinutes', () => this.resetIdle());
    prefs.on('change:chat.presence', () => {});
  }

  // ================================================================= status bar
  renderStatus() {
    this.left = h('div', { class: 'os-status-left' });
    this.center = h('button', { class: 'os-clock', type: 'button', onclick: () => this.openCalendar() });
    this.right = h('div', { class: 'os-status-right' });
    mount(this.status, this.left, this.center, this.right);
    this.renderStatusLeft();
    this.renderStatusRight();
  }

  renderStatusLeft() {
    const active = this.wm?.active;
    const app = active ? APP_BY_ID.get(active.appId) : null;
    mount(this.left,
      h('button', { class: 'os-logo-btn', type: 'button', 'aria-label': 'Open Start', 'data-tip': 'Start (Alt+Space)', 'data-tip-pos': 'bottom', onclick: () => this.toggleLauncher() }, logoEl(20)),
      h('span', { class: 'os-appname' }, app ? app.name : 'Desktop'));
  }

  renderStatusRight() {
    const st = runtime.status;
    const tone = st === 'ready' ? 'ok' : st === 'starting' || st === 'degraded' ? 'warn' : st === 'error' ? 'err' : '';
    const wifi = h('button', { class: `os-sicon ${tone}`, type: 'button', 'data-tip': `Proxy: ${st === 'ready' ? `connected${runtime.latencyMs != null ? ` (${runtime.latencyMs} ms)` : ''}` : st === 'idle' ? 'not connected' : st}`, 'data-tip-pos': 'bottom', 'aria-label': 'Proxy connection', onclick: () => this.launch('settings', { category: 'proxy' }) }, icon(st === 'ready' ? 'wifi' : 'wifi-off'));
    const unread = [...this.badges.values()].reduce((n, v) => n + v, 0);
    const bell = h('button', { class: 'os-sicon', type: 'button', 'aria-label': 'Notifications', 'data-tip': this.dnd ? 'Do not disturb is on' : 'Notifications', 'data-tip-pos': 'bottom', onclick: () => this.openNotifications() }, icon(this.dnd ? 'bell-off' : 'bell'), this.notifications.some((n) => !n.read) ? h('span', { class: 'os-dot' }) : null);
    const user = h('button', { class: 'os-user', type: 'button', 'aria-label': 'Account and power', onclick: () => this.openQuick() }, auth.user ? avatarEl(auth.user, { size: 'sm' }) : avatarEl({ displayName: profile.data.displayName || 'Guest', avatarColor: profile.data.avatarColor }, { size: 'sm' }));
    void unread;
    mount(this.right, this.batteryEl || null, wifi, bell, user);
    this.initBattery();
  }

  async initBattery() {
    if (this.batteryReady || !navigator.getBattery) return;
    this.batteryReady = true;
    try {
      const b = await navigator.getBattery();
      const el = h('span', { class: 'os-sicon os-battery', 'data-tip-pos': 'bottom' });
      const paint = () => { el.replaceChildren(icon('battery'), h('span', { class: 'os-bat-pct' }, `${Math.round(b.level * 100)}%`)); el.dataset.tip = `${b.charging ? 'Charging' : 'On battery'}`; };
      b.addEventListener('levelchange', paint); b.addEventListener('chargingchange', paint); paint();
      this.batteryEl = el;
      this.right.prepend(el);
    } catch { /* not available */ }
  }

  startClock() {
    this.tick();
    this.clockTimer = setInterval(() => this.tick(), 1000);
  }

  tick() {
    const d = new Date();
    this.center.replaceChildren(h('span', { class: 'os-time' }, formatTime(d)), h('span', { class: 'os-date hide-sm' }, formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' })));
    this.center.title = formatDate(d, { dateStyle: 'full' });
  }

  // ================================================================= popovers
  closePopover() {
    this.popover?.el.remove();
    this.popover = null;
  }

  openPopover(el, { right = 8, left = null } = {}) {
    this.closePopover();
    closeMenu();
    el.classList.add('os-popover');
    if (left !== null) el.style.left = `${left}px`; else el.style.right = `${right}px`;
    this.root.append(el);
    this.popover = { el };
    return el;
  }

  openCalendar() {
    if (this.popover?.kind === 'calendar') return this.closePopover();
    let view = new Date();
    view.setDate(1);
    const box = h('div', { class: 'os-cal' });
    const paint = () => {
      const first = new Date(view.getFullYear(), view.getMonth(), 1);
      const startDow = (first.getDay() + 6) % 7;
      const days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
      const today = new Date();
      const cells = [];
      for (let i = 0; i < startDow; i++) cells.push(h('span'));
      for (let d = 1; d <= days; d++) cells.push(h('span', { class: `os-cal-d ${today.getFullYear() === view.getFullYear() && today.getMonth() === view.getMonth() && today.getDate() === d ? 'today' : ''}` }, String(d)));
      const names = [...Array(7)].map((_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'narrow' }));
      mount(box, h('div', { class: 'os-cal-head' }, h('strong', {}, view.toLocaleDateString(locale(), { month: 'long', year: 'numeric' })), h('div', { class: 'row', style: { gap: '2px' } }, h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button', 'aria-label': 'Previous month', onclick: () => { view = new Date(view.getFullYear(), view.getMonth() - 1, 1); paint(); } }, icon('chevron-left')), h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button', 'aria-label': 'Next month', onclick: () => { view = new Date(view.getFullYear(), view.getMonth() + 1, 1); paint(); } }, icon('chevron-right')))),
        h('div', { class: 'os-cal-grid' }, names.map((n) => h('span', { class: 'dim' }, n)), cells));
    };
    paint();
    const wrap = h('div', {}, h('div', { class: 'os-cal-big' }, h('div', { class: 'os-cal-time' }, formatTime(new Date(), { seconds: true })), h('div', { class: 'muted' }, formatDate(new Date(), { dateStyle: 'full' }))), box);
    this.openPopover(wrap);
    this.popover.kind = 'calendar';
  }

  openQuick() {
    const user = auth.user;
    const name = user?.displayName || profile.data.displayName || 'Guest';
    const row = (label, ic, control) => h('div', { class: 'os-q-row' }, icon(ic), h('span', { class: 'grow' }, label), control);
    const el = h('div', { class: 'os-quick stack-sm' },
      h('div', { class: 'row os-q-user' }, avatarEl(user || { displayName: name, avatarColor: profile.data.avatarColor }, { size: 'lg' }), h('div', { class: 'grow' }, h('strong', {}, name), h('div', { class: 'dim' }, user ? (user.isGuest ? 'Guest session' : `@${user.username}`) : `${profile.data.deviceName} · local profile`))),
      h('div', { class: 'divider' }),
      row('Do not disturb', 'bell-off', toggle({ checked: this.dnd, onChange: (v) => { this.dnd = v; local.set('os.dnd', v); this.renderStatusRight(); } })),
      row('Low power mode', 'zap', toggle({ checked: prefs.get('performance.lowPower'), onChange: (v) => prefs.set('performance.lowPower', v) })),
      row('Dark theme', 'moon', toggle({ checked: prefs.get('appearance.theme') !== 'light', onChange: (v) => prefs.set('appearance.theme', v ? 'dark' : 'light') })),
      row('Glass transparency', 'layers', toggle({ checked: prefs.get('appearance.glass'), onChange: (v) => prefs.set('appearance.glass', v) })),
      h('div', { class: 'divider' }),
      h('div', { class: 'os-q-actions' },
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { this.closePopover(); this.launch('settings', { category: 'account' }); } }, icon('user'), user ? 'Account' : 'Sign in'),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { this.closePopover(); this.os.lock(); } }, icon('lock'), 'Lock'),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { this.closePopover(); this.launch('settings'); } }, icon('settings'), 'Settings')),
      h('div', { class: 'os-q-actions' },
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => this.os.restart() }, icon('refresh'), 'Restart'),
        user ? h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => { this.closePopover(); await auth.logout(); toast('Signed out', { type: 'ok' }); } }, icon('logout'), 'Sign out') : null,
        h('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: () => this.os.recovery() }, icon('shield'), 'Recovery')));
    this.openPopover(el);
  }

  openNotifications() {
    const el = h('div', { class: 'os-notif stack-sm' });
    const paint = () => {
      this.notifications.forEach((n) => { n.read = true; });
      this.renderStatusRight();
      mount(el, h('div', { class: 'row' }, h('strong', { class: 'grow' }, 'Notifications'), h('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: !this.notifications.length, onclick: () => { this.notifications = []; paint(); } }, 'Clear all')),
        this.notifications.length ? this.notifications.slice(0, 30).map((n) => h('button', { class: 'os-n-item', type: 'button', onclick: () => { this.closePopover(); n.onClick?.(); } }, n.app ? appTile(n.app, 30) : icon('bell'), h('div', { class: 'grow' }, h('div', { class: 'os-n-title' }, n.title), n.body ? h('div', { class: 'dim os-n-body' }, n.body) : null), h('span', { class: 'dim' }, new Date(n.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })))) : h('div', { class: 'pb-empty', style: { padding: '1.5rem' } }, icon('bell'), h('p', {}, 'You are all caught up.')));
    };
    paint();
    this.openPopover(el);
  }

  /** Show an OS notification. Respects Do not disturb (still kept in the notification list). */
  notify({ title, body = '', appId = '', onClick, silent = false }) {
    const app = APP_BY_ID.get(appId) || null;
    const n = { id: uid('n_'), title, body, at: Date.now(), app, onClick, read: false };
    this.notifications.unshift(n);
    this.notifications.length = Math.min(this.notifications.length, 50);
    this.renderStatusRight();
    if (this.dnd || silent) return n;
    playSound('notify');
    const el = h('button', { class: 'os-toast', type: 'button', onclick: () => { el.remove(); onClick?.(); } }, app ? appTile(app, 34) : icon('bell'), h('div', { class: 'grow' }, h('div', { class: 'os-n-title' }, title), body ? h('div', { class: 'dim os-n-body' }, body) : null));
    this.toasts.prepend(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), motionOn() ? 340 : 250); }, 5200);
    return n;
  }

  setBadge(appId, count) {
    if (count > 0) this.badges.set(appId, count); else this.badges.delete(appId);
    this.renderDock();
  }

  // ================================================================= dock
  pinned() {
    return prefs.get('dock.pinned').filter((id) => APP_BY_ID.has(id));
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
      const launcherBtn = h('button', { class: 'os-dock-item os-dock-launcher', type: 'button', 'aria-label': 'Start', 'data-name': 'Start', style: { '--i': 0 }, onclick: () => this.toggleLauncher() }, h('span', { class: 'app-tile launcher-tile' }, logoEl(24)));
      const searchBtn = h('button', { class: 'os-dock-item os-dock-search', type: 'button', 'aria-label': 'Search', 'data-name': 'Search', style: { '--i': 1 }, onclick: () => this.openLauncher() }, icon('search'));
      this.dockHead = h('span', { class: 'os-dock-sep' });
      mount(this.dock, launcherBtn, searchBtn, this.dockHead);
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
      if (fresh) el.style.setProperty('--i', String(i + 2));
      if (id === '|') return;
      const wins = this.wm.byApp(id);
      el.classList.toggle('running', wins.length > 0);
      el.classList.toggle('active', wins.some((w) => w.id === this.wm.activeId));
      const badge = this.badges.get(id);
      el.querySelector('.os-badge')?.remove();
      if (badge) el.append(h('span', { class: 'os-badge' }, badge > 99 ? '99+' : String(badge)));
    });
  }

  /** A taskbar button for an app. Whether it runs, is active or has a badge is painted by renderDock. */
  dockItem(id, app) {
    const el = h('button', { class: 'os-dock-item', type: 'button', 'aria-label': app.name, 'data-name': app.name, 'data-app': id }, appTile(app, 100));
    el.app = app;
    el.addEventListener('click', () => { const wins = this.wm.byApp(id); if (!wins.length) this.launch(id); else if (wins.length === 1) this.wm.toggle(wins[0].id); else this.dockMenu(el, id); });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); this.dockMenu(el, id, e); });
    el.addEventListener('animationend', (e) => { if (e.animationName === 'dock-bounce') el.classList.remove('bounce'); });
    return el;
  }

  /** An app's taskbar button hops when the app opens a window. */
  hopDock(id) {
    const el = this.dockItems?.get(id);
    if (!el) return;
    el.classList.remove('bounce');
    void el.offsetWidth; // starts the hop again when it is already hopping
    el.classList.add('bounce');
  }

  dockMenu(el, id, ev) {
    const app = APP_BY_ID.get(id);
    const wins = this.wm.byApp(id);
    const pinned = this.pinned().includes(id);
    const r = el.getBoundingClientRect();
    contextMenu([
      { label: wins.length ? 'New window' : `Open ${app.name}`, icon: 'plus', onClick: () => this.launch(id, {}, { fresh: true }) },
      ...wins.map((w, i) => ({ label: `${w.title || app.name}${wins.length > 1 ? ` (${i + 1})` : ''}`, icon: 'monitor', onClick: () => this.wm.focus(w.id) })),
      { separator: true },
      pinned ? { label: 'Unpin from taskbar', icon: 'pin', onClick: () => prefs.set('dock.pinned', this.pinned().filter((x) => x !== id)) } : { label: 'Pin to taskbar', icon: 'pin', onClick: () => prefs.set('dock.pinned', [...this.pinned(), id]) },
      wins.length ? { label: 'Close all', icon: 'x', danger: true, onClick: () => wins.forEach((w) => this.wm.close(w.id)) } : null,
    ], { x: ev ? ev.clientX : r.left, y: Math.max(8, r.top - 190 - (wins.length * 36)) });
  }

  bindDockHover() {
    const show = () => this.dockWrap.classList.add('reveal');
    const hide = debounce(() => { if (!this.dockWrap.matches(':hover') && !this.launcherOpen) this.dockWrap.classList.remove('reveal'); }, 500);
    this.hot.addEventListener('mouseenter', show);
    this.dockWrap.addEventListener('mouseenter', show);
    this.dockWrap.addEventListener('mouseleave', hide);
  }

  // ================================================================= launcher
  toggleLauncher() {
    if (this.launcherOpen) this.closeLauncher(); else this.openLauncher();
  }

  closeLauncher() {
    this.launcherOpen = false;
    this.root.classList.remove('launcher-open');
    clearTimeout(this.launcherShut);
    if (!motionOn() || this.launcher.hidden) { this.launcher.hidden = true; return; }
    this.launcher.classList.add('closing'); // slides away first (os-launcher.css)
    this.launcherShut = setTimeout(() => { this.launcher.hidden = true; this.launcher.classList.remove('closing'); }, 240);
  }

  openLauncher() {
    this.closePopover();
    clearTimeout(this.launcherShut);
    this.launcher.classList.remove('closing');
    this.launcherOpen = true;
    this.root.classList.add('launcher-open');
    const input = h('input', { class: 'os-l-search', type: 'search', placeholder: 'Search apps, files and settings', 'aria-label': 'Search', autocomplete: 'off' });
    const body = h('div', { class: 'os-l-body' });
    const power = h('div', { class: 'os-l-power' },
      h('button', { class: 'os-l-user', type: 'button', onclick: () => { this.closeLauncher(); this.launch('settings', { category: 'account' }); } }, avatarEl(auth.user || { displayName: profile.data.displayName || 'Guest', avatarColor: profile.data.avatarColor }, { size: 'sm' }), h('span', {}, auth.user?.displayName || profile.data.displayName || 'Guest')),
      h('div', { class: 'row' }, h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'data-tip': 'Lock', 'aria-label': 'Lock', onclick: () => { this.closeLauncher(); this.os.lock(); } }, icon('lock')), h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'data-tip': 'Restart', 'aria-label': 'Restart', onclick: () => this.os.restart() }, icon('power'))));
    let sel = 0;
    let results = [];

    const startApp = (app) => { this.closeLauncher(); this.launch(app.id, app.args); };
    // Games installed from the Games hub are listed with the apps, as on the desktop; they open in the Games app.
    const allApps = [...APPS, ...lib.apps.map((g) => ({ ...APP_BY_ID.get('store'), name: g.name, keywords: 'game', args: { game: g.id, play: true }, img: g.icon || APP_BY_ID.get('store').img }))];
    const rowTile = (a) => (a.img ? h('img', { class: 'os-l-img', src: a.img, alt: '', width: 30, height: 30, decoding: 'async' }) : appTile(a, 30));
    const tile = (app, i) => h('button', { class: `os-l-app ${i === sel ? 'sel' : ''}`, type: 'button', style: { '--i': i }, onclick: () => startApp(app) }, appTile(app, 52), h('span', { class: 'truncate' }, app.name));

    const paint = () => {
      const q = input.value.trim().toLowerCase();
      if (!q) {
        results = APPS;
        mount(body, h('div', { class: 'os-l-label' }, 'Pinned'), h('div', { class: 'os-l-grid' }, this.pinned().map((id) => APP_BY_ID.get(id)).map((a, i) => tile(a, i))), h('div', { class: 'os-l-label' }, 'All apps'), h('div', { class: 'os-l-list' }, allApps.map((a) => h('button', { class: 'os-l-row', type: 'button', onclick: () => startApp(a) }, rowTile(a), h('span', {}, a.name)))), this.recentFiles());
        return;
      }
      const apps = allApps.filter((a) => `${a.name} ${a.keywords}`.toLowerCase().includes(q));
      const files = vfs.ready ? vfs.find(q, 8) : [];
      const settings = this.settingsMatches(q);
      results = [...apps.map((a) => ({ kind: 'app', a })), ...files.map((f) => ({ kind: 'file', f })), ...settings.map((s) => ({ kind: 'setting', s }))];
      sel = clamp(sel, 0, Math.max(0, results.length - 1));
      let idx = 0;
      const rows = (label, list, render) => (list.length ? [h('div', { class: 'os-l-label' }, label), ...list.map(render)] : []);
      mount(body,
        ...rows('Apps', apps, (a) => { const i = idx++; return h('button', { class: `os-l-row ${i === sel ? 'sel' : ''}`, type: 'button', onclick: () => startApp(a) }, rowTile(a), h('span', {}, a.name)); }),
        ...rows('Files', files, (f) => { const i = idx++; return h('button', { class: `os-l-row ${i === sel ? 'sel' : ''}`, type: 'button', onclick: () => { this.closeLauncher(); this.os.openFile(f); } }, icon(f.type === 'dir' ? 'folder' : 'file'), h('span', {}, f.name), h('span', { class: 'dim', style: { marginLeft: 'auto' } }, vfs.path(f.parent).map((p) => p.name).join(' / '))); }),
        ...rows('Settings', settings, (s) => { const i = idx++; return h('button', { class: `os-l-row ${i === sel ? 'sel' : ''}`, type: 'button', onclick: () => { this.closeLauncher(); this.launch('settings', { query: s.label }); } }, icon('settings'), h('span', {}, s.label), h('span', { class: 'dim', style: { marginLeft: 'auto' } }, s.cat)); }),
        results.length ? null : h('div', { class: 'pb-empty' }, icon('search'), h('p', {}, `Nothing found for "${input.value.trim()}".`)));
    };
    const activate = () => {
      const r = results[sel];
      if (!r) return;
      if (r.id) startApp(r); else if (r.kind === 'app') startApp(r.a); else if (r.kind === 'file') { this.closeLauncher(); this.os.openFile(r.f); } else if (r.kind === 'setting') { this.closeLauncher(); this.launch('settings', { query: r.s.label }); }
    };
    input.addEventListener('input', () => { sel = 0; paint(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); this.closeLauncher(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(results.length - 1, sel + 1); paint(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); paint(); }
      else if (e.key === 'Enter') { e.preventDefault(); activate(); }
    });
    const panel = h('div', { class: 'os-l-panel intro', onclick: (e) => e.stopPropagation() }, h('div', { class: 'os-l-searchwrap' }, icon('search'), input), body, power);
    mount(this.launcher, panel);
    setTimeout(() => panel.classList.remove('intro'), 1100); // the tiles pop in as Start opens, not again on every repaint (typing, arrow keys)
    this.launcher.hidden = false;
    this.launcher.onclick = () => this.closeLauncher();
    paint();
    input.focus();
  }

  recentFiles() {
    if (!vfs.ready) return null;
    const files = [...vfs.cache.values()].filter((n) => n.type === 'file').sort((a, b) => b.modified - a.modified).slice(0, 5);
    if (!files.length) return null;
    return h('div', {}, h('div', { class: 'os-l-label' }, 'Recent files'), h('div', { class: 'os-l-list' }, files.map((f) => h('button', { class: 'os-l-row', type: 'button', onclick: () => { this.closeLauncher(); this.os.openFile(f); } }, icon('file'), h('span', {}, f.name)))));
  }

  settingsMatches(q) {
    const hits = this.os.settingsIndex?.(q) || [];
    return hits.slice(0, 6);
  }

  // ================================================================= launching apps
  /** Opens an app, or focuses its window. `fresh` forces a new window. */
  async launch(id, args = {}, { fresh = false } = {}) {
    const app = APP_BY_ID.get(id);
    if (!app) return null;
    const existing = this.wm.byApp(id);
    if (existing.length && !fresh) {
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

  // ================================================================= shortcuts, context menu, idle
  bindShortcuts() {
    document.addEventListener('keydown', (e) => {
      this.resetIdle();
      if (!this.root.isConnected || document.querySelector('.lock')) return;
      if (e.altKey && e.code === 'Space') { e.preventDefault(); this.toggleLauncher(); return; }
      if (e.key === 'Escape' && this.launcherOpen && !e.defaultPrevented) { this.closeLauncher(); return; }
      if (!e.altKey) return;
      const w = this.wm.active;
      if (e.code === 'KeyW' && w) { e.preventDefault(); this.wm.close(w.id); }
      else if (e.code === 'KeyM' && w) { e.preventDefault(); this.wm.minimize(w.id); }
      else if (e.code === 'KeyF' && w) { e.preventDefault(); this.wm.maximize(w.id); }
      else if (e.code === 'ArrowLeft' && w) { e.preventDefault(); this.wm.snap(w, 'left'); }
      else if (e.code === 'ArrowRight' && w) { e.preventDefault(); this.wm.snap(w, 'right'); }
      else if (/^Digit[1-8]$/.test(e.code)) {
        const id = this.pinned()[Number(e.code.slice(5)) - 1];
        if (id) { e.preventDefault(); const wins = this.wm.byApp(id); if (wins.length) this.wm.focus(wins[wins.length - 1].id); else this.launch(id); }
      }
    }, true);
    ['pointerdown', 'pointermove', 'wheel', 'touchstart'].forEach((ev) => document.addEventListener(ev, debounce(() => this.resetIdle(), 400), { passive: true }));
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
      contextMenu([
        { label: 'New folder', icon: 'folder-plus', onClick: () => make('folder') },
        { label: 'New note', icon: 'note', onClick: () => make('note') },
        { separator: true },
        { label: prefs.get('desktop.icons') ? 'Hide desktop icons' : 'Show desktop icons', icon: 'grid', onClick: () => prefs.set('desktop.icons', !prefs.get('desktop.icons')) },
        { label: 'Change wallpaper', icon: 'wallpaper', onClick: () => this.launch('settings', { category: 'wallpaper' }) },
        { label: 'Personalize', icon: 'palette', onClick: () => this.launch('settings', { category: 'appearance' }) },
        { separator: true },
        { label: 'Open Terminal', icon: 'terminal', onClick: () => this.launch('terminal') },
        { label: 'Task Manager', icon: 'activity', onClick: () => this.launch('taskmgr') },
        { label: 'AWprox home', icon: 'home', onClick: () => go('/home') },
        { label: 'Lock', icon: 'lock', onClick: () => this.os.lock() },
        { label: 'Settings', icon: 'settings', onClick: () => this.launch('settings') },
      ], { x: e.clientX, y: e.clientY });
    });
  }

  resetIdle() {
    clearTimeout(this.idleTimer);
    const mins = Number(prefs.get('security.lockMinutes'));
    if (!mins || !this.root?.isConnected) return;
    this.idleTimer = setTimeout(() => { if (this.root.isConnected && profile.hasPin) this.os.lock(); else if (this.root.isConnected) this.os.lock(); }, mins * 60_000);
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
      const win = await this.launch(w.appId, { x: w.x, y: w.y, maximized: w.maximized, restored: w.app }, { fresh: true });
      if (win) {
        Object.assign(win.state, { x: w.x, y: w.y, w: w.w, h: w.h });
        this.wm.applyRect(win);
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
