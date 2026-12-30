/* Desktop icons: app shortcuts, games added from the Games hub, the site shortcuts (also on the browser's new tab page; here each
 * opens as an app in a window of its own), and everything in the Desktop folder. Click to select, double-click or Enter to open,
 * drag to put one somewhere else; it stays there on this device. On touch screens one tap opens, like a phone home screen. */
import { h, mount, clamp, debounce } from '../core/dom.js';
import { prefs } from '../core/prefs.js';
import { local } from '../core/storage.js';
import { contextMenu, toast, confirmDialog, promptDialog } from '../core/ui.js';
import { APP_BY_ID, appTile, siteApp } from './apps.js';
import { vfs, ROOT } from './vfs.js';
import { clip } from './clip.js';
import { PHONE } from './wm.js';
import { shortcuts, shortcutIcon } from '../proxy/shortcuts.js';
import { siteIconEvents } from '../proxy/site-icons.js';
import { lib } from '../games/library.js';

const SHORTCUTS = ['files', 'browser', 'store', 'messenger', 'terminal', 'notes', 'staff'];
const PLACES = 'os.icons.places'; // key -> [column, row]
const NODES = 'text/x-awx-nodes'; // files dragged out of the Files app

export class DesktopIcons {
  constructor(desktop) {
    this.d = desktop;
    this.sel = null; // the one the keyboard acts on
    this.picked = new Set(); // all that are selected
    this.el = h('div', { class: 'os-icons', role: 'listbox', 'aria-label': 'Desktop', 'aria-multiselectable': 'true', tabindex: 0 });
    this.el.addEventListener('pointerdown', (e) => { if (e.target === this.el && e.button === 0) this.lasso(e); });
    this.el.addEventListener('keydown', (e) => this.onKey(e));
  }

  get folder() { return vfs.byName(ROOT, 'Desktop'); }

  mount(parent, before = null) {
    parent.insertBefore(this.el, before);
    const again = () => this.paint();
    const fit = debounce(again, 120);
    window.addEventListener('resize', fit);
    this.offs = [vfs.on('change', again), prefs.on('change:desktop.icons', again), prefs.on('change:desktop.iconSize', again), shortcuts.onChange(again), lib.on('change', again), siteIconEvents.on('change', again), // a shortcut's icon got through the proxy
      () => window.removeEventListener('resize', fit)];
    this.acceptFiles(parent);
    this.paint();
  }

  destroy() { this.offs?.forEach((f) => f()); this.el.remove(); }

  items() {
    if (!prefs.get('desktop.icons')) return [];
    const apps = SHORTCUTS.map((id) => APP_BY_ID.get(id)).filter(Boolean).map((app) => ({ key: `app:${app.id}`, label: app.id === 'files' ? 'This device' : app.name, app }));
    const f = this.folder;
    const files = f ? vfs.list(f.id).map((node) => ({ key: `node:${node.id}`, label: node.name, node })) : [];
    const sites = shortcuts.all().map((s) => ({ key: `site:${s.url}`, label: s.name, site: s }));
    const games = lib.apps.map((g) => ({ key: `game:${g.id}`, label: g.name, game: g }));
    return [...apps, ...games, ...sites, ...files];
  }

  // ------------------------------------------------------------------ the grid
  /** How many columns and rows fit, and the size of a cell. */
  grid() {
    const s = getComputedStyle(this.el);
    const [w, ht] = [parseFloat(s.getPropertyValue('--cell-w')) || 92, parseFloat(s.getPropertyValue('--cell-h')) || 98];
    return { w, h: ht, cols: Math.max(1, Math.floor((this.el.clientWidth - 14) / w)), rows: Math.max(1, Math.floor((this.el.clientHeight - 14) / ht)) };
  }

  /** key -> [column, row]: where each was put, and the first free place, top to bottom, for the rest. */
  places(items) {
    const { cols, rows } = this.grid();
    const own = local.get(PLACES, {}) || {};
    const at = new Map();
    const taken = new Set();
    for (const { key } of items) {
      const [c, r] = own[key] || [];
      if (!(c >= 0 && c < cols && r >= 0 && r < rows) || taken.has(`${c},${r}`)) continue;
      at.set(key, [c, r]);
      taken.add(`${c},${r}`);
    }
    let i = 0;
    for (const { key } of items) {
      if (at.has(key)) continue;
      while (taken.has(`${Math.floor(i / rows)},${i % rows}`)) i++;
      at.set(key, [Math.floor(i / rows), i % rows]);
      i++;
    }
    return at;
  }

  paint() {
    if (!vfs.ready || this.dragging) return;
    const items = this.items();
    const keys = new Set(items.map((i) => i.key));
    if (this.sel && !keys.has(this.sel)) this.sel = null;
    for (const key of this.picked) if (!keys.has(key)) this.picked.delete(key);
    this.el.dataset.size = prefs.get('desktop.iconSize');
    // The icons pop in one after another as the desktop first shows (os-desktop2.css); a repaint meanwhile (a site icon
    // arriving) carries on where the pop was instead of starting it again.
    this.shownAt ??= performance.now();
    const age = performance.now() - this.shownAt;
    this.el.classList.toggle('intro', age < 1500);
    this.el.style.setProperty('--intro-age', `${-Math.round(age)}ms`);
    const at = this.places(items);
    this.at = at;
    const had = this.el.contains(document.activeElement) && document.activeElement !== this.el;
    mount(this.el, items.map((it, i) => {
      const tile = it.app ? appTile(it.app, 48) : it.game ? (it.game.icon ? h('img', { class: 'dicon-game', src: it.game.icon, alt: '', width: 48, height: 48, decoding: 'async', draggable: 'false' }) : appTile(APP_BY_ID.get('store'), 48)) : it.site ? h('span', { class: 'dicon-site' }, shortcutIcon(it.site, 48)) : appTile({ img: `/img/apps/${it.node.type === 'dir' ? 'files' : /^image\//.test(it.node.mime || '') ? 'picture' : 'file'}.webp` }, 48);
      const [col, row] = at.get(it.key);
      const b = h('button', { class: `dicon ${this.picked.has(it.key) ? 'sel' : ''}`, type: 'button', role: 'option', 'aria-selected': String(this.picked.has(it.key)), 'data-key': it.key, title: it.label, tabindex: -1, style: { '--i': i, '--col': col, '--row': row, opacity: it.node && clip.isCut(it.node.id) ? 0.5 : null } },
        tile, h('span', { class: 'dicon-label', translate: it.app ? null : 'no' }, it.label));
      b.addEventListener('animationend', (e) => { if (e.animationName === 'icon-launch') b.classList.remove('launch'); });
      let openedAt = 0;
      const openOnce = () => { if (Date.now() - openedAt < 700) return; openedAt = Date.now(); this.open(it); };
      b.addEventListener('pointerdown', (e) => { if (e.button === 0 && e.pointerType !== 'touch') this.drag(b, it, e); });
      b.addEventListener('click', (e) => { e.stopPropagation(); if (this.moved) { this.moved = false; return; } this.select(it.key, e.ctrlKey || e.metaKey); if (e.pointerType === 'touch' || matchMedia('(hover: none)').matches) openOnce(); });
      b.addEventListener('dblclick', openOnce);
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); if (!this.picked.has(it.key)) this.select(it.key); this.menu(it, e.clientX, e.clientY); });
      return b;
    }));
    if (had && this.sel) this.button(this.sel)?.focus({ preventScroll: true });
  }

  button(key) { return this.el.querySelector(`.dicon[data-key="${CSS.escape(key)}"]`); }

  /** Selects one icon, or (`more`) adds it to the others or takes it out. */
  select(key, more = false) {
    if (!more) this.picked.clear();
    if (key && more && this.picked.has(key)) this.picked.delete(key); else if (key) this.picked.add(key);
    this.sel = key;
    this.show();
  }

  show() {
    this.el.querySelectorAll('.dicon').forEach((b) => { const on = this.picked.has(b.dataset.key); b.classList.toggle('sel', on); b.setAttribute('aria-selected', String(on)); });
  }

  /** A frame drawn over the empty desktop selects what it touches. */
  lasso(e) {
    this.select(null);
    this.el.focus({ preventScroll: true });
    const host = this.el.getBoundingClientRect();
    const box = h('div', { class: 'os-icons-box' });
    const move = (ev) => {
      const [l, r] = [Math.min(e.clientX, ev.clientX), Math.max(e.clientX, ev.clientX)];
      const [t, b] = [Math.min(e.clientY, ev.clientY), Math.max(e.clientY, ev.clientY)];
      if (r - l < 5 && b - t < 5) return;
      if (!box.isConnected) this.el.append(box);
      Object.assign(box.style, { left: `${l - host.left}px`, top: `${t - host.top}px`, width: `${r - l}px`, height: `${b - t}px` });
      this.picked = new Set([...this.el.querySelectorAll('.dicon')].filter((d) => { const q = d.getBoundingClientRect(); return q.left < r && q.right > l && q.top < b && q.bottom > t; }).map((d) => d.dataset.key));
      this.sel = [...this.picked].at(-1) || null;
      this.show();
    };
    const up = () => { box.remove(); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }

  /** Dragging moves the icon (and the others that are selected) to another place, or a file into a folder. */
  drag(b, it, e) {
    if (PHONE.matches) return;
    let on = null; // [button, key] of everything that moves
    let into = null;
    const move = (ev) => {
      const [dx, dy] = [ev.clientX - e.clientX, ev.clientY - e.clientY];
      if (!on) {
        if (Math.hypot(dx, dy) < 6) return;
        if (!this.picked.has(it.key)) this.select(it.key);
        on = [...this.picked].map((key) => [this.button(key), key]).filter(([el]) => el);
        this.dragging = true;
        on.forEach(([el]) => el.classList.add('moving'));
      }
      on.forEach(([el]) => { el.style.translate = `${dx}px ${dy}px`; });
      const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.dicon');
      const target = under && this.items().find((x) => x.key === under.dataset.key);
      const folder = target?.app?.id === 'files' ? null : target?.node?.type === 'dir' ? target.node : null;
      into?.classList.remove('sel');
      into = folder && on.every(([, key]) => key.startsWith('node:')) ? under : null;
      into?.classList.add('sel');
    };
    const up = (ev) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      if (!on) return;
      this.moved = true; // the click that follows is the end of the drag
      setTimeout(() => { this.moved = false; }, 50);
      this.dragging = false;
      if (into && ev.type === 'pointerup') {
        const folder = into.dataset.key.slice(5);
        this.move(on.map(([, key]) => key.slice(5)), folder);
      } else if (ev.type === 'pointerup') this.put(on.map(([, key]) => key), it.key, ev);
      this.paint();
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }

  async move(ids, folder) {
    try { for (const id of ids) if (id !== folder) await vfs.move(id, folder); } catch (err) { toast('Could not move', { body: err.message, type: 'err' }); }
  }

  /** Puts icons down: the dragged one at the pointer, the others as far from it as they were. Who is in the way goes to the next free place. */
  put(keys, lead, ev) {
    const g = this.grid();
    const host = this.el.getBoundingClientRect();
    const [c0, r0] = this.at.get(lead);
    const dc = clamp(Math.floor((ev.clientX - host.left - 10) / g.w), 0, g.cols - 1) - c0;
    const dr = clamp(Math.floor((ev.clientY - host.top - 10) / g.h), 0, g.rows - 1) - r0;
    const own = Object.fromEntries([...this.at].filter(([key]) => !keys.includes(key))); // everybody keeps the place it has now
    const wanted = new Map(keys.map((key) => { const [c, r] = this.at.get(key); return [key, [clamp(c + dc, 0, g.cols - 1), clamp(r + dr, 0, g.rows - 1)]]; }));
    for (const [key, spot] of wanted) {
      const other = Object.keys(own).find((k) => own[k][0] === spot[0] && own[k][1] === spot[1]);
      if (other) { if (keys.length === 1) own[other] = this.at.get(key); else delete own[other]; } // two change places
      own[key] = spot;
    }
    local.set(PLACES, own);
  }

  arrange() { local.remove(PLACES); this.paint(); }

  /** Files from this computer, or out of the Files app, can be dropped on the desktop. */
  acceptFiles(root) {
    const ours = (e) => [...(e.dataTransfer?.types || [])].some((t) => t === 'Files' || t === NODES) && !e.target.closest?.('.wm-win');
    root.addEventListener('dragover', (e) => { if (ours(e)) { e.preventDefault(); e.dataTransfer.dropEffect = e.dataTransfer.types.includes('Files') ? 'copy' : 'move'; } });
    root.addEventListener('drop', async (e) => {
      if (!ours(e) || !this.folder) return;
      e.preventDefault();
      const under = this.items().find((x) => x.key === e.target.closest('.dicon')?.dataset.key)?.node;
      const into = under?.type === 'dir' ? under.id : this.folder.id; // onto a folder's icon: into that folder
      const ids = (e.dataTransfer.getData(NODES) || '').split(',').filter(Boolean);
      if (ids.length) { await this.move(ids.filter((id) => vfs.get(id)?.parent !== into), into); return; }
      for (const f of [...e.dataTransfer.files]) {
        try { await vfs.writeFile(into, f.name, f, f.type); } catch (err) { toast(`Could not save ${f.name}`, { body: err.message, type: 'err' }); }
      }
    });
  }

  open(it) {
    const b = this.button(it.key);
    if (b) { b.classList.remove('launch'); void b.offsetWidth; b.classList.add('launch'); } // hops as it opens (again on a quick second open)
    if (it.app) this.d.launch(it.app.id);
    else if (it.game) this.d.launch('store', { game: it.game.id, play: true });
    else if (it.site) this.d.launch(siteApp(it.site).id); // a window of its own, like a game (apps/site.js)
    else this.d.os.openFile(it.node);
  }

  current() { return this.items().find((i) => i.key === this.sel) || null; }
  files() { return this.items().filter((i) => i.node && this.picked.has(i.key)).map((i) => i.node); }

  async paste() {
    if (!this.folder) return;
    try { await clip.paste(this.folder.id); } catch (err) { toast('Could not paste', { body: err.message, type: 'err' }); }
  }

  onKey(e) {
    const it = this.current();
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (e.key === 'Enter' && it) { e.preventDefault(); this.open(it); }
    else if (e.key === 'Delete' && this.files().length) this.remove(this.files());
    else if (e.key === 'F2' && it?.node) this.rename(it);
    else if (mod && key === 'a') { e.preventDefault(); this.picked = new Set(this.items().map((i) => i.key)); this.show(); }
    else if (mod && (key === 'c' || key === 'x') && this.files().length) { e.preventDefault(); clip[key === 'c' ? 'copy' : 'cut'](this.files().map((n) => n.id)); }
    else if (mod && key === 'v' && clip.full) { e.preventDefault(); this.paste(); }
    else if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(e.key) && !e.altKey && this.at?.size) {
      e.preventDefault();
      const [c, r] = this.at.get(this.sel) || [-1, 0];
      const [dc, dr] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      // The nearest icon in that direction.
      const next = this.sel ? [...this.at].filter(([, [x, y]]) => (dc ? Math.sign(x - c) === dc : Math.sign(y - r) === dr)).sort((a, b) => { const far = ([, [x, y]]) => (dc ? Math.abs(x - c) + Math.abs(y - r) * 3 : Math.abs(y - r) + Math.abs(x - c) * 3); return far(a) - far(b); })[0] : [...this.at][0];
      if (next) { this.select(next[0]); this.button(next[0])?.focus(); }
    }
  }

  async rename(it) {
    const name = await promptDialog({ title: 'Rename', value: it.node.name, okText: 'Rename' });
    if (name && name.trim() && name !== it.node.name) await vfs.rename(it.node.id, name.trim()).catch((e) => toast('Could not rename', { body: e.message, type: 'err' }));
  }

  async remove(nodes) {
    const [one] = nodes;
    const sure = await confirmDialog({ title: nodes.length === 1 ? `Delete "${one.name}"?` : `Delete ${nodes.length} items?`, body: nodes.some((n) => n.type === 'dir') ? 'Folders are deleted with everything in them.' : 'This cannot be undone.', confirmText: 'Delete', danger: true });
    if (sure) for (const n of nodes) await vfs.remove(n.id).catch((e) => toast('Could not delete', { body: e.message, type: 'err' }));
  }

  menu(it, x, y) {
    const nodes = this.files();
    contextMenu([
      { label: 'Open', icon: 'external', hint: 'Enter', onClick: () => this.open(it) },
      it.app ? { label: this.d.pinned().includes(it.app.id) ? 'Unpin from taskbar' : 'Pin to taskbar', icon: 'pin', onClick: () => this.d.togglePin(it.app.id) } : null,
      it.node ? { label: 'Cut', icon: 'scissors', hint: 'Ctrl+X', onClick: () => clip.cut(nodes.map((n) => n.id)) } : null,
      it.node ? { label: 'Copy', icon: 'copy', hint: 'Ctrl+C', onClick: () => clip.copy(nodes.map((n) => n.id)) } : null,
      it.node ? { label: 'Rename', icon: 'edit', hint: 'F2', onClick: () => this.rename(it) } : null,
      it.site ? { label: 'Rename', icon: 'edit', onClick: async () => { const n = await promptDialog({ title: 'Rename shortcut', value: it.site.name, okText: 'Save', validate: (v) => (v.trim() ? null : 'Enter a name') }); if (n) shortcuts.rename(it.site.url, n.trim()); } } : null,
      it.site ? { label: 'Remove', icon: 'trash', danger: true, onClick: () => shortcuts.remove(it.site.url) } : null,
      it.game ? { label: 'Uninstall', icon: 'trash', danger: true, onClick: () => lib.toggleApp(it.game) } : null,
      it.site ? { label: 'Restore the built-in sites', icon: 'refresh', disabled: !shortcuts.edited(), onClick: () => shortcuts.restore() } : null,
      it.node ? { separator: true } : null,
      it.node ? { label: nodes.length > 1 ? `Delete ${nodes.length} items` : 'Delete', icon: 'trash', hint: 'Del', danger: true, onClick: () => this.remove(nodes) } : null,
    ].filter(Boolean), { x, y });
  }
}
