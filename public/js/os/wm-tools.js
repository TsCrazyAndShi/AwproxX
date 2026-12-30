/* What people do with windows beyond moving them: a menu of layouts at the maximize button, a choice of windows for the other
 * half after snapping one, all windows at a glance, a switcher for the keyboard, and the title bar's own menu. */
import { h, mount, motionOn } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { contextMenu, closeMenu } from '../core/ui.js';
import { PHONE, ZONES } from './wm.js';

/** The layouts offered at the maximize button. */
const LAYOUTS = [['left', 'right'], ['wide-left', 'third-3'], ['third-1', 'third-2', 'third-3'], ['left', 'top-right', 'bottom-right'], ['top-left', 'top-right', 'bottom-left', 'bottom-right'], ['third-1', 'wide-right']];
const NAMES = { left: 'left half', right: 'right half', 'top-left': 'top left quarter', 'top-right': 'top right quarter', 'bottom-left': 'bottom left quarter', 'bottom-right': 'bottom right quarter', 'third-1': 'left third', 'third-2': 'middle third', 'third-3': 'right third', 'wide-left': 'left two thirds', 'wide-right': 'right two thirds' };
/** The part of the desktop that is free once a window has taken this one. */
const REST = { left: 'right', right: 'left', 'wide-left': 'third-3', 'wide-right': 'third-1', 'third-1': 'wide-right', 'third-3': 'wide-left' };

const picture = (win, size) => (win.img ? h('img', { src: win.img, alt: '', width: size, height: size, draggable: 'false' }) : icon(win.icon));
const wait = 420; // before the menu opens under a resting pointer

export class WindowTools {
  /** @param {import('./wm.js').WindowManager} wm */
  constructor(wm) {
    this.wm = wm;
    this.layer = wm.layer;
    wm.on('open', (win) => this.watchMaximize(win));
    wm.on('menu', (win, x, y) => this.titleMenu(win, x, y));
    wm.on('dropped', (win, zone) => this.assist(win, zone));
    for (const what of ['focus', 'minimize', 'close']) wm.on(what, () => this.showing?.()); // the taskbar was used during the overview
  }

  // ------------------------------------------------------------------ layouts
  watchMaximize(win) {
    if (!win.maxBtn) return;
    delete win.maxBtn.dataset.tip; // the menu below takes the place of its tooltip
    let timer = 0;
    const open = () => { if (!PHONE.matches) this.layouts(win); };
    win.maxBtn.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') timer = setTimeout(open, wait); });
    win.maxBtn.addEventListener('pointerleave', () => { clearTimeout(timer); this.closeLayoutsSoon(); });
    win.maxBtn.addEventListener('click', () => { clearTimeout(timer); this.closeLayouts(); });
  }

  /** The menu of layouts below a window's maximize button. `focus`: opened with the keyboard, so the arrow keys work in it. */
  layouts(win, { focus = false } = {}) {
    this.closeLayouts();
    if (!win?.resizable) return;
    const pick = (zone) => { this.closeLayouts(); this.wm.focus(win.id); this.wm.snap(win, zone); this.assist(win, zone); };
    const el = h('div', { class: 'wm-layouts', role: 'menu', 'aria-label': 'Window layouts', onpointerenter: () => clearTimeout(this.leaving), onpointerleave: () => this.closeLayoutsSoon(), onpointerdown: (e) => e.stopPropagation() },
      LAYOUTS.map((zones) => h('div', { class: 'wm-layout' }, zones.map((zone) => {
        const [x, y, w, ht] = ZONES[zone];
        return h('button', { type: 'button', role: 'menuitem', class: win.state.snap === zone ? 'on' : '', 'aria-label': `Snap to the ${NAMES[zone]}`, style: { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${ht * 100}%` }, onclick: () => pick(zone) }, h('span'));
      }))));
    const b = win.maxBtn.getBoundingClientRect();
    const box = this.layer.getBoundingClientRect();
    this.layer.append(el);
    el.style.left = `${Math.max(8, Math.min(box.width - el.offsetWidth - 8, b.left - box.left + b.width / 2 - el.offsetWidth / 2))}px`;
    el.style.top = `${Math.max(8, b.bottom - box.top + 6)}px`;
    this.menu = el;
    el.addEventListener('keydown', (e) => {
      const all = [...el.querySelectorAll('button')];
      const i = all.indexOf(document.activeElement);
      const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
      if (e.key === 'Escape') { e.stopPropagation(); this.closeLayouts(); win.el.focus({ preventScroll: true }); } else if (to !== undefined) { e.preventDefault(); all[(to + all.length) % all.length].focus(); }
    });
    el.addEventListener('focusout', (e) => { if (focus && !el.contains(e.relatedTarget)) this.closeLayouts(); });
    if (focus) el.querySelector('button').focus();
  }

  closeLayoutsSoon() { clearTimeout(this.leaving); this.leaving = setTimeout(() => this.closeLayouts(), 260); }

  closeLayouts() {
    clearTimeout(this.leaving);
    const el = this.menu;
    this.menu = null; // first: removing it takes the focus out of it, which asks for this again
    el?.remove();
  }

  // ------------------------------------------------------------------ the other half
  /** After a window was snapped: offers the other windows for the part that is still free. */
  assist(win, zone) {
    this.closeAssist?.(false);
    const rest = REST[zone];
    const others = this.wm.list.filter((w) => w !== win && w.resizable && !w.state.snap);
    if (!rest || !others.length || this.wm.list.some((w) => w !== win && w.state.snap === rest && !w.state.minimized)) return;
    const r = this.wm.zoneBox(rest);
    const close = this.closeAssist = (back = true) => {
      const held = el.contains(document.activeElement);
      this.closeAssist = null;
      el.remove();
      off();
      document.removeEventListener('keydown', onKey, true);
      if (back && held) win.el.focus({ preventScroll: true });
    };
    const el = h('div', { class: 'wm-assist', role: 'dialog', 'aria-label': 'Choose a window for the other side', style: { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }, onclick: (e) => { if (e.target === el) close(); } },
      h('div', { class: 'wm-assist-list' }, others.map((w) => h('button', { type: 'button', class: 'wm-card', onclick: () => { close(false); this.wm.focus(w.id); this.wm.snap(w, rest); } }, picture(w, 34), h('span', { class: 'truncate' }, w.title)))));
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    this.layer.append(el);
    const off = this.wm.on('focus', () => close(false));
  }

  // ------------------------------------------------------------------ all windows at a glance
  /** Every window, live and small, side by side. Choosing one brings it to the front. */
  overview(want = !this.showing) {
    if (want === Boolean(this.showing)) return;
    if (!want) { this.showing(); return; }
    closeMenu();
    this.closeLayouts();
    const wins = this.wm.stack.reverse();
    const away = this.wm.list.filter((w) => w.state.minimized);
    if (!wins.length && !away.length) return;
    const b = this.wm.getBounds();
    const [W, H] = [b.right - b.left, b.bottom - b.top - (away.length ? 92 : 0)];
    const cols = Math.ceil(Math.sqrt(wins.length * (W / H) * 0.62)) || 1;
    const rows = Math.ceil(wins.length / cols) || 1;
    const cards = [];
    const done = (win) => {
      this.showing = null;
      document.removeEventListener('keydown', onKey, true);
      removeEventListener('resize', leave);
      this.layer.classList.remove('overview');
      shade.remove();
      for (const [w, card] of cards) { card.remove(); w.el.style.transform = ''; w.el.inert = false; }
      if (win) this.wm.focus(win.id);
      (win || this.wm.active)?.el.focus({ preventScroll: true });
    };
    const leave = () => done(null);
    const shade = h('div', { class: 'wm-shade', onclick: leave }, away.length ? h('div', { class: 'wm-away' }, away.map((w) => h('button', { type: 'button', class: 'wm-card', onclick: (e) => { e.stopPropagation(); done(w); } }, picture(w, 26), h('span', { class: 'truncate' }, w.title)))) : null);
    this.layer.prepend(shade);
    this.layer.classList.add('overview');
    wins.forEach((w, i) => {
      const [col, row] = [i % cols, Math.floor(i / cols)];
      const inRow = row === rows - 1 ? wins.length - row * cols : cols;
      const cell = { w: W / cols, h: H / rows };
      const [ww, wh] = [w.el.offsetWidth, w.el.offsetHeight];
      const scale = Math.min((cell.w - 48) / ww, (cell.h - 76) / wh, 1);
      const x = b.left + (W - inRow * cell.w) / 2 + col * cell.w + (cell.w - ww * scale) / 2;
      const y = b.top + row * cell.h + (cell.h - 28 - wh * scale) / 2;
      w.el.style.transform = `translate(${x - w.el.offsetLeft}px, ${y - w.el.offsetTop}px) scale(${scale})`;
      w.el.inert = true;
      const card = h('div', { class: 'wm-view', style: { left: `${x}px`, top: `${y}px`, width: `${ww * scale}px`, height: `${wh * scale}px` } },
        h('button', { type: 'button', class: 'wm-view-pick', 'aria-label': w.title, onclick: () => done(w) }),
        h('button', { type: 'button', class: 'wm-view-x', 'aria-label': `Close window: ${w.title}`, onclick: () => { this.wm.close(w.id); if (this.wm.list.length) requestAnimationFrame(() => this.overview(true)); } }, icon('x')),
        h('div', { class: 'wm-view-name' }, picture(w, 16), h('span', { class: 'truncate' }, w.title)));
      this.layer.append(card);
      cards.push([w, card]);
    });
    const picks = () => [...this.layer.querySelectorAll('.wm-view-pick, .wm-away .wm-card')];
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); leave(); return; }
      const step = { ArrowRight: 1, ArrowDown: cols, ArrowLeft: -1, ArrowUp: -cols }[e.key];
      if (!step) return;
      e.preventDefault();
      const all = picks();
      all[(Math.max(0, all.indexOf(document.activeElement)) + step + all.length) % all.length].focus();
    };
    document.addEventListener('keydown', onKey, true);
    addEventListener('resize', leave);
    this.showing = done;
    setTimeout(() => { if (this.showing === done) (picks()[wins.length - 1] || picks()[0])?.focus({ preventScroll: true }); }, motionOn() ? 60 : 0);
  }

  // ------------------------------------------------------------------ the switcher
  /** One step through the windows, the last used first. The choice counts once `commit()` is called (the key is let go). */
  switcher(back = false) {
    const wins = [...this.wm.stack, ...this.wm.list.filter((w) => w.state.minimized)];
    if (wins.length < 2 && !wins[0]?.state.minimized) return false;
    if (!this.switching) {
      this.switching = { wins, at: 0, el: h('div', { class: 'wm-switch', role: 'listbox', 'aria-label': 'Windows' }) };
      this.layer.append(this.switching.el);
    }
    const s = this.switching;
    s.at = (s.at + (back ? -1 : 1) + s.wins.length) % s.wins.length;
    mount(s.el, s.wins.map((w, i) => h('div', { class: `wm-card ${i === s.at ? 'on' : ''}`, role: 'option', 'aria-selected': String(i === s.at), onclick: () => { s.at = i; this.commit(); } }, picture(w, 40), h('span', { class: 'truncate' }, w.title))));
    s.el.children[s.at].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return true;
  }

  commit(take = true) {
    const s = this.switching;
    if (!s) return;
    this.switching = null;
    s.el.remove();
    const win = s.wins[s.at];
    if (take && this.wm.windows.has(win.id)) { this.wm.focus(win.id); win.el.focus({ preventScroll: true }); }
  }

  // ------------------------------------------------------------------ the title bar's menu
  titleMenu(win, x, y) {
    const s = win.state;
    const { wm } = this;
    contextMenu([
      s.maximized || s.snap ? { label: 'Restore', icon: 'restore', onClick: () => (s.maximized ? wm.maximize(win.id, false) : wm.snap(win, '')) } : null,
      win.resizable && !s.maximized ? { label: 'Maximize', icon: 'maximize', hint: 'Alt+F', onClick: () => wm.maximize(win.id, true) } : null,
      { label: 'Minimize', icon: 'minus', hint: 'Alt+M', onClick: () => wm.minimize(win.id) },
      win.resizable ? { label: 'Snap layouts', icon: 'layout', hint: 'Alt+Z', onClick: () => this.layouts(win, { focus: true }) } : null,
      { label: 'Move with the arrow keys', icon: 'move', disabled: s.maximized, onClick: () => this.byKeys(win, false) },
      win.resizable ? { label: 'Resize with the arrow keys', icon: 'resize', disabled: s.maximized, onClick: () => this.byKeys(win, true) } : null,
      { label: 'Always on top', icon: s.top ? 'check' : 'pin', onClick: () => wm.setOnTop(win.id, !s.top) },
      { separator: true },
      { label: 'Close', icon: 'x', hint: 'Alt+W', danger: true, onClick: () => wm.close(win.id) },
    ], { x, y });
  }

  /** Moves or resizes a window with the arrow keys (Shift: finer) until Enter keeps it, or Esc puts it back. */
  byKeys(win, resize) {
    const { wm } = this;
    const before = { ...win.state };
    const hint = h('div', { class: 'wm-hint', role: 'status' }, icon(resize ? 'resize' : 'move'), resize ? 'Arrow keys resize, Shift for small steps, Enter keeps it, Esc undoes it' : 'Arrow keys move, Shift for small steps, Enter keeps it, Esc undoes it');
    win.el.append(hint);
    win.el.focus({ preventScroll: true });
    if (win.state.snap) { win.state.snap = ''; wm.applyRect(win); }
    const stop = (undo) => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', end, true);
      hint.remove();
      if (undo) Object.assign(win.state, before);
      if (wm.windows.has(win.id)) { wm.applyRect(win); wm.emit('change'); }
    };
    const end = () => stop(false);
    const onKey = (e) => {
      const by = e.shiftKey ? 4 : 32;
      const [dx, dy] = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key] || [0, 0];
      if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop(e.key === 'Escape'); return; }
      if (!dx && !dy) return;
      e.preventDefault(); e.stopPropagation();
      if (resize) { win.state.w += dx; win.state.h += dy; } else { win.state.x += dx; win.state.y += dy; }
      wm.applyRect(win);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', end, true);
  }
}
