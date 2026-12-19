/* Desktop icons: app shortcuts, games added from the Games hub, the site shortcuts (also on the browser's new tab page; here each opens as an app in a window of its own), and everything in the Desktop folder. Click to select, double-click or Enter to open.
 * On touch screens one tap opens, like a phone home screen. */
import { h, mount } from '../core/dom.js';
import { prefs } from '../core/prefs.js';
import { contextMenu, toast, confirmDialog, promptDialog } from '../core/ui.js';
import { APP_BY_ID, appTile, siteApp } from './apps.js';
import { vfs, ROOT } from './vfs.js';
import { shortcuts, shortcutIcon } from '../proxy/shortcuts.js';
import { siteIconEvents } from '../proxy/site-icons.js';
import { lib } from '../games/library.js';

const SHORTCUTS = ['files', 'browser', 'store', 'messenger', 'terminal', 'notes', 'staff'];

export class DesktopIcons {
  constructor(desktop) {
    this.d = desktop;
    this.sel = null;
    this.el = h('div', { class: 'os-icons', role: 'listbox', 'aria-label': 'Desktop', tabindex: 0 });
    this.el.addEventListener('click', (e) => { if (e.target === this.el) this.select(null); });
    this.el.addEventListener('keydown', (e) => this.onKey(e));
  }

  get folder() { return vfs.byName(ROOT, 'Desktop'); }

  mount(parent, before = null) {
    parent.insertBefore(this.el, before);
    this.offs = [vfs.on('change', () => this.paint()), prefs.on('change:desktop.icons', () => this.paint()), shortcuts.onChange(() => this.paint()), lib.on('change', () => this.paint()), siteIconEvents.on('change', () => this.paint())]; // a shortcut's icon got through the proxy
    this.paint();
  }

  destroy() { this.offs?.forEach((f) => f()); this.el.remove(); }

  items() {
    if (!prefs.get('desktop.icons')) return [];
    const apps = SHORTCUTS.map((id) => APP_BY_ID.get(id)).filter(Boolean).map((app) => ({ key: `app:${id(app)}`, label: app.id === 'files' ? 'This device' : app.name, app }));
    const f = this.folder;
    const files = f ? vfs.list(f.id).map((node) => ({ key: `node:${node.id}`, label: node.name, node })) : [];
    const sites = shortcuts.all().map((s) => ({ key: `site:${s.url}`, label: s.name, site: s }));
    const games = lib.apps.map((g) => ({ key: `game:${g.id}`, label: g.name, game: g }));
    return [...apps, ...games, ...sites, ...files];
  }

  paint() {
    if (!vfs.ready) return;
    const items = this.items();
    if (this.sel && !items.some((i) => i.key === this.sel)) this.sel = null;
    // The icons pop in one after another as the desktop first shows (os-desktop2.css); a repaint meanwhile (a site icon
    // arriving) carries on where the pop was instead of starting it again.
    this.shownAt ??= performance.now();
    const age = performance.now() - this.shownAt;
    this.el.classList.toggle('intro', age < 1500);
    this.el.style.setProperty('--intro-age', `${-Math.round(age)}ms`);
    mount(this.el, items.map((it, i) => {
      const tile = it.app ? appTile(it.app, 52) : it.game ? (it.game.icon ? h('img', { class: 'dicon-game', src: it.game.icon, alt: '', width: 52, height: 52, decoding: 'async', draggable: 'false' }) : appTile(APP_BY_ID.get('store'), 52)) : it.site ? h('span', { class: 'dicon-site' }, shortcutIcon(it.site, 48)) : appTile({ img: `/img/apps/${it.node.type === 'dir' ? 'files' : /^image\//.test(it.node.mime || '') ? 'picture' : 'file'}.webp` }, 52);
      const b = h('button', { class: `dicon ${this.sel === it.key ? 'sel' : ''}`, type: 'button', role: 'option', 'aria-selected': String(this.sel === it.key), 'data-key': it.key, title: it.label, style: { '--i': i } },
        tile, h('span', { class: 'dicon-label' }, it.label));
      b.addEventListener('animationend', (e) => { if (e.animationName === 'icon-launch') b.classList.remove('launch'); });
      let openedAt = 0;
      const openOnce = () => { if (Date.now() - openedAt < 700) return; openedAt = Date.now(); this.open(it); };
      b.addEventListener('click', (e) => { e.stopPropagation(); this.select(it.key); if (e.pointerType === 'touch' || matchMedia('(hover: none)').matches) openOnce(); });
      b.addEventListener('dblclick', openOnce);
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); this.select(it.key); this.menu(it, e.clientX, e.clientY); });
      return b;
    }));
  }

  select(key) {
    this.sel = key;
    this.el.querySelectorAll('.dicon').forEach((b) => { const on = b.dataset.key === key; b.classList.toggle('sel', on); b.setAttribute('aria-selected', String(on)); });
  }

  open(it) {
    const b = this.el.querySelector(`.dicon[data-key="${CSS.escape(it.key)}"]`);
    if (b) { b.classList.remove('launch'); void b.offsetWidth; b.classList.add('launch'); } // hops as it opens (again on a quick second open)
    if (it.app) this.d.launch(it.app.id);
    else if (it.game) this.d.launch('store', { game: it.game.id, play: true });
    else if (it.site) this.d.launch(siteApp(it.site).id); // a window of its own, like a game (apps/site.js)
    else this.d.os.openFile(it.node);
  }

  current() { return this.items().find((i) => i.key === this.sel) || null; }

  onKey(e) {
    const list = this.items(); const i = list.findIndex((x) => x.key === this.sel);
    if (e.key === 'Enter' && i >= 0) { e.preventDefault(); this.open(list[i]); }
    else if (e.key === 'Delete' && i >= 0 && list[i].node) this.remove(list[i]);
    else if (e.key === 'F2' && i >= 0 && list[i].node) this.rename(list[i]);
    else if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(e.key) && list.length) {
      e.preventDefault();
      const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
      this.select(list[Math.min(list.length - 1, Math.max(0, i + step))].key);
      this.el.querySelector('.dicon.sel')?.focus();
    }
  }

  async rename(it) {
    const name = await promptDialog({ title: 'Rename', value: it.node.name, okText: 'Rename' });
    if (name && name.trim() && name !== it.node.name) await vfs.rename(it.node.id, name.trim()).catch((e) => toast('Could not rename', { body: e.message, type: 'err' }));
  }

  async remove(it) {
    if (await confirmDialog({ title: `Delete "${it.node.name}"?`, body: it.node.type === 'dir' ? 'The folder and everything in it will be deleted.' : 'This cannot be undone.', confirmText: 'Delete', danger: true })) await vfs.remove(it.node.id).catch((e) => toast('Could not delete', { body: e.message, type: 'err' }));
  }

  menu(it, x, y) {
    contextMenu([
      { label: 'Open', icon: 'play', onClick: () => this.open(it) },
      it.node ? { label: 'Rename', icon: 'edit', onClick: () => this.rename(it) } : null,
      it.site ? { label: 'Rename', icon: 'edit', onClick: async () => { const n = await promptDialog({ title: 'Rename shortcut', value: it.site.name, okText: 'Save', validate: (v) => (v.trim() ? null : 'Enter a name') }); if (n) shortcuts.rename(it.site.url, n.trim()); } } : null,
      it.site ? { label: 'Remove', icon: 'trash', danger: true, onClick: () => shortcuts.remove(it.site.url) } : null,
      it.game ? { label: 'Uninstall', icon: 'trash', danger: true, onClick: () => lib.toggleApp(it.game) } : null,
      it.site ? { label: 'Restore the built-in sites', icon: 'refresh', disabled: !shortcuts.edited(), onClick: () => shortcuts.restore() } : null,
      it.node ? { separator: true } : null,
      it.node ? { label: 'Delete', icon: 'trash', danger: true, onClick: () => this.remove(it) } : null,
    ].filter(Boolean), { x, y });
  }
}

const id = (app) => app.id;
