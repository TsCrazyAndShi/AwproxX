/* Start: search over everything, pinned apps, installed games and recent files, and every app from A to Z. */
import { h, mount, motionOn } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { prefs } from '../core/prefs.js';
import { auth } from '../core/auth.js';
import { contextMenu } from '../core/ui.js';
import { avatarEl } from '../ui/account.js';
import { lib } from '../games/library.js';
import { shortcuts, shortcutIcon } from '../proxy/shortcuts.js';
import { APPS, APP_BY_ID, appTile, siteApp } from './apps.js';
import { evaluate, fmt } from './apps/calculator.js';
import { vfs, shownName } from './vfs.js';
import { PHONE } from './wm.js';
import { profile, keep } from './profile.js';
import { tr } from '../core/i18n.js';

const has = (text, words) => words.every((w) => text.includes(w));
/** The better match first: a name that begins with the words, then one that has them at the start of a word, then the rest. */
const rank = (name, q) => (name.startsWith(q) ? 0 : ` ${name}`.includes(` ${q}`) ? 1 : 2);

export class Start {
  constructor(desktop) {
    this.d = desktop;
    this.isOpen = false;
    this.el = h('div', { class: 'os-launcher', hidden: true, onclick: () => this.close() });
  }

  toggle() { if (this.isOpen) this.close(); else this.open(); }

  close({ refocus = false } = {}) {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.d.root.classList.remove('launcher-open');
    this.d.dockHeadBtn?.setAttribute('aria-expanded', 'false');
    clearTimeout(this.shut);
    if (refocus) this.before?.focus?.({ preventScroll: true });
    if (!motionOn()) { this.el.hidden = true; return; }
    this.el.classList.add('closing'); // slides away first (os-launcher.css)
    this.shut = setTimeout(() => { this.el.hidden = true; this.el.classList.remove('closing'); }, 240);
  }

  open() {
    this.d.closePopover();
    clearTimeout(this.shut);
    this.el.classList.remove('closing');
    this.before = document.activeElement;
    this.isOpen = true;
    this.view = 'home';
    this.d.root.classList.add('launcher-open');
    this.d.dockHeadBtn?.setAttribute('aria-expanded', 'true');
    this.input = h('input', { class: 'os-l-search', type: 'search', placeholder: PHONE.matches ? 'Search' : 'Search apps, files, settings and the web', 'aria-label': 'Search', autocomplete: 'off', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'os-start-items' });
    this.body = h('div', { class: 'os-l-body', id: 'os-start-items' });
    const user = auth.user || { displayName: profile.data.displayName || 'Guest', avatarColor: profile.data.avatarColor };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); this.close({ refocus: true }); } };
    // The keyboard or a click went on to something else. Its own menus belong to it, and the buttons that open Start decide by themselves.
    const onLeave = ({ relatedTarget: to }) => { if (to && !this.el.contains(to) && !to.closest('.menu, .os-dock-launcher, .os-dock-search, .os-logo-btn')) this.close(); };
    const panel = h('div', { class: 'os-l-panel intro', role: 'dialog', 'aria-label': 'Start', onclick: (e) => e.stopPropagation(), onkeydown: onKey, onfocusout: onLeave },
      h('div', { class: 'os-l-searchwrap' }, icon('search'), this.input),
      this.body,
      h('div', { class: 'os-l-power' },
        h('button', { class: 'os-l-user', type: 'button', onclick: () => this.go(() => this.d.launch('settings', { category: 'account' })) }, avatarEl(user, { size: 'sm' }), h('span', { class: 'truncate', translate: keep(user.displayName) }, user.displayName)),
        h('div', { class: 'row', style: { gap: '2px' } },
          h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'data-tip': 'Settings', 'aria-label': 'Settings', onclick: () => this.go(() => this.d.launch('settings')) }, icon('settings')),
          h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'data-tip': 'Lock', 'aria-label': 'Lock', onclick: () => this.go(() => this.d.os.lock()) }, icon('lock')),
          h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'data-tip': 'Power', 'aria-label': 'Power', onclick: (e) => this.d.powerMenu(e.currentTarget) }, icon('power')))));
    mount(this.el, panel);
    this.el.hidden = false;
    setTimeout(() => panel.classList.remove('intro'), 1100); // the tiles pop in as Start opens, not again on every repaint
    this.input.addEventListener('input', () => this.paint());
    this.input.addEventListener('keydown', (e) => this.key(e));
    this.paint();
    this.input.focus();
  }

  /** Closes Start, then does it. */
  go(fn) { this.close(); fn(); }

  // ------------------------------------------------------------------ what can be opened
  /** Built-in apps, and the games installed from the Games hub (they open in the Games app). */
  apps() {
    const store = APP_BY_ID.get('store');
    return [...APPS, ...lib.apps.map((g) => ({ ...store, name: g.name, keywords: 'game', game: g, args: { game: g.id, play: true }, img: g.icon || store.img }))];
  }

  actions() {
    const { d } = this;
    const dark = prefs.get('appearance.theme') !== 'light';
    return [
      ['Lock', 'lock', 'lock screen', () => d.os.lock()],
      ['Restart AWprox OS', 'refresh', 'reload reboot', () => d.os.restart()],
      ['Startup console', 'terminal', 'command line boot cli network proxy tor i2p npm', () => d.os.console()],
      ['Recovery mode', 'shield', 'repair safe', () => d.os.recovery()],
      ['Show the desktop', 'monitor', 'minimize all windows', () => d.wm.showDesktop()],
      ['All windows', 'overview', 'overview task view', () => d.tools.overview(true)],
      ['Full screen', 'fullscreen', 'fullscreen whole screen', () => d.fullScreen()],
      [dark ? 'Light theme' : 'Dark theme', dark ? 'sun' : 'moon', 'dark light mode appearance', () => prefs.set('appearance.theme', dark ? 'light' : 'dark')],
      ['Do not disturb', 'bell-off', 'focus quiet notifications', () => d.setDnd(!d.dnd)],
      ['Keyboard shortcuts', 'keyboard', 'keys hotkeys help', () => d.showKeys()],
    ];
  }

  // ------------------------------------------------------------------ pages
  paint() {
    const q = this.input.value.trim();
    if (q) this.results(q); else if (this.view === 'all') this.all(); else this.home();
    this.select(q ? this.items()[0] : null);
    this.body.scrollTop = 0;
  }

  tile(app, i) {
    return h('button', { class: 'os-l-app', type: 'button', style: { '--i': i }, onclick: () => this.start(app), oncontextmenu: (e) => this.menu(e, app) }, appTile(app, 40), h('span', { class: 'truncate' }, app.name));
  }

  row(app) {
    return h('button', { class: 'os-l-row', type: 'button', onclick: () => this.start(app), oncontextmenu: (e) => this.menu(e, app) }, app.img ? h('img', { class: 'os-l-img', src: app.img, alt: '', width: 28, height: 28, decoding: 'async' }) : appTile(app, 28), h('span', { class: 'truncate' }, app.name));
  }

  file(f) {
    return h('button', { class: 'os-l-row', type: 'button', onclick: () => this.go(() => this.d.os.openFile(f)) }, icon(f.type === 'dir' ? 'folder' : 'file-text'), h('span', { class: 'grow truncate', translate: 'no' }, shownName(f), h('span', { class: 'os-l-sub truncate' }, vfs.path(f.parent).map(shownName).join(' / '))));
  }

  /** The site shortcuts, which open in windows of their own like apps. */
  sites() {
    const all = shortcuts.all().slice(0, 12);
    if (!all.length) return null;
    return [this.label('Sites', h('button', { class: 'os-l-more', type: 'button', onclick: () => this.go(() => this.d.launch('browser')) }, 'Browser', icon('chevron-right'))),
      h('div', { class: 'os-l-grid' }, all.map((s) => h('button', { class: 'os-l-app site', type: 'button', onclick: () => this.go(() => this.d.launch(siteApp(s).id)) }, h('span', { class: 'os-l-site' }, shortcutIcon(s, 34)), h('span', { class: 'truncate' }, s.name))))];
  }

  label(text, more) { return h('div', { class: 'os-l-label' }, h('span', {}, text), more || null); }

  home() {
    const games = this.apps().filter((a) => a.game);
    const files = vfs.ready ? [...vfs.cache.values()].filter((n) => n.type === 'file').sort((a, b) => b.modified - a.modified).slice(0, 6) : [];
    mount(this.body,
      this.label('Pinned', h('button', { class: 'os-l-more', type: 'button', onclick: () => { this.view = 'all'; this.paint(); this.input.focus(); } }, 'All apps', icon('chevron-right'))),
      h('div', { class: 'os-l-grid' }, this.d.pinned().map((id, i) => this.tile(APP_BY_ID.get(id), i))),
      this.sites(),
      games.length ? [this.label('Your games'), h('div', { class: 'os-l-list two' }, games.map((g) => this.row(g)))] : null,
      files.length ? [this.label('Recent files'), h('div', { class: 'os-l-list two' }, files.map((f) => this.file(f)))] : null);
  }

  all() {
    const byLetter = new Map();
    for (const a of this.apps().sort((x, y) => tr(x.name).localeCompare(tr(y.name)))) {
      const l = /^\p{L}/u.test(tr(a.name)) ? tr(a.name)[0].toUpperCase() : '#';
      byLetter.set(l, [...(byLetter.get(l) || []), a]);
    }
    mount(this.body,
      this.label('All apps', h('button', { class: 'os-l-more', type: 'button', onclick: () => { this.view = 'home'; this.paint(); this.input.focus(); } }, icon('chevron-left'), 'Back')),
      [...byLetter].map(([l, apps]) => [h('div', { class: 'os-l-letter' }, l), h('div', { class: 'os-l-list two' }, apps.map((a) => this.row(a)))]));
  }

  results(query) {
    const q = query.toLowerCase();
    const words = q.split(/\s+/);
    const by = (name) => (a, b) => rank(name(a), q) - rank(name(b), q);
    const apps = this.apps().filter((a) => has(`${tr(a.name)} ${a.name} ${a.keywords}`.toLowerCase(), words)).sort(by((a) => tr(a.name).toLowerCase())).slice(0, 8);
    const files = vfs.ready ? vfs.find(q, 8, shownName) : [];
    const settings = (this.d.os.settingsIndex?.(q) || []).slice(0, 6);
    const actions = this.actions().filter(([name, , keys]) => has(`${tr(name)} ${name} ${keys}`.toLowerCase(), words)).slice(0, 4);
    const section = (title, list, make) => (list.length ? [this.label(title), h('div', { class: 'os-l-list' }, list.map(make))] : null);
    mount(this.body,
      this.answer(query),
      section('Apps', apps, (a) => this.row(a)),
      section('Actions', actions, ([name, ic, , run]) => h('button', { class: 'os-l-row', type: 'button', onclick: () => this.go(run) }, icon(ic), h('span', { class: 'truncate' }, name))),
      section('Settings', settings, (s) => h('button', { class: 'os-l-row', type: 'button', onclick: () => this.go(() => this.d.launch('settings', { setting: s.id })) }, icon('settings'), h('span', { class: 'truncate' }, s.label), h('span', { class: 'os-l-kind' }, s.cat))),
      section('Files', files, (f) => this.file(f)),
      section('Web', [query], () => h('button', { class: 'os-l-row', type: 'button', onclick: () => this.go(() => this.d.launch('browser', { url: query })) }, icon('globe'), h('span', { class: 'truncate' }, `Search the web for "${query}"`), h('span', { class: 'os-l-kind' }, 'Browser'))));
  }

  /** A sum typed into the search is worked out on the spot. */
  answer(q) {
    if (!/\d/.test(q) || !/[^\d\s.,]/.test(q)) return null;
    try {
      const value = fmt(evaluate(q, false));
      if (value === q || !/\d/.test(value)) return null;
      return h('div', { class: 'os-l-best' }, icon('calculator'), h('div', { class: 'grow' }, h('div', { class: 'dim' }, `${q} =`), h('div', { class: 'os-l-answer' }, value)), h('button', { class: 'btn btn-sm', type: 'button', onclick: (e) => { e.stopPropagation(); navigator.clipboard?.writeText(value).catch(() => {}); e.currentTarget.lastChild.textContent = 'Copied'; } }, icon('copy'), h('span', {}, 'Copy')));
    } catch { return null; }
  }

  start(app) { this.go(() => this.d.launch(app.id, app.args)); }

  menu(e, app) {
    e.preventDefault();
    const pins = this.d.pinned();
    const pinned = pins.includes(app.id);
    contextMenu([
      { label: 'Open', icon: 'external', onClick: () => this.start(app) },
      app.game || app.single ? null : { label: 'New window', icon: 'plus', onClick: () => this.go(() => this.d.launch(app.id, {}, { fresh: true })) },
      app.game ? { label: 'Uninstall', icon: 'trash', danger: true, onClick: () => { lib.toggleApp(app.game); this.paint(); } } : { label: pinned ? 'Unpin' : 'Pin', icon: 'pin', onClick: () => { prefs.set('dock.pinned', pinned ? prefs.get('dock.pinned').filter((x) => x !== app.id) : [...prefs.get('dock.pinned'), app.id]); this.paint(); } },
    ], { x: e.clientX, y: e.clientY });
  }

  // ------------------------------------------------------------------ keyboard
  items() { return [...this.body.querySelectorAll('.os-l-app, .os-l-row')]; }

  select(el) {
    this.sel?.classList.remove('sel');
    this.sel = el || null;
    if (!el) { this.input.removeAttribute('aria-activedescendant'); return; }
    el.classList.add('sel');
    el.id = 'os-start-sel';
    this.input.setAttribute('aria-activedescendant', el.id);
    for (const other of this.items()) if (other !== el) other.removeAttribute('id');
  }

  key(e) {
    if (e.key === 'Escape') {
      e.stopPropagation(); e.preventDefault();
      if (this.input.value) { this.input.value = ''; this.paint(); } else this.close({ refocus: true });
      return;
    }
    if (e.key === 'Enter') { e.preventDefault(); (this.sel || (this.input.value.trim() ? this.items()[0] : null))?.click(); return; }
    const sideways = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
    if (!sideways && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    if (sideways && (this.input.value || !this.sel)) return; // moves in the text
    e.preventDefault();
    const items = this.items();
    if (!this.sel) { this.select(e.key === 'ArrowUp' ? items.at(-1) : items[0]); this.sel?.scrollIntoView({ block: 'nearest' }); return; }
    // The nearest one in that direction, whether the page is a grid or a list there.
    const at = this.sel.getBoundingClientRect();
    const [x, y] = [at.left + at.width / 2, at.top + at.height / 2];
    let best = null; let least = Infinity;
    for (const el of items) {
      if (el === this.sel) continue;
      const r = el.getBoundingClientRect();
      const [dx, dy] = [r.left + r.width / 2 - x, r.top + r.height / 2 - y];
      const ahead = { ArrowLeft: -dx, ArrowRight: dx, ArrowUp: -dy, ArrowDown: dy }[e.key];
      if (ahead < 4 || (sideways && Math.abs(dy) > at.height / 2)) continue;
      const far = ahead + Math.abs(sideways ? dy : dx) * (sideways ? 3 : 0.35);
      if (far < least) { least = far; best = el; }
    }
    if (best) { this.select(best); best.scrollIntoView({ block: 'nearest' }); }
  }
}
