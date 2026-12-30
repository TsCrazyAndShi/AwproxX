/* Window manager: movable, resizable, snappable windows with focus ordering and session snapshots.
 * What a person sees on top of it (snap menu, overview, switcher, the title bar's menu) is in wm-tools.js. */
import { Emitter } from '../core/emitter.js';
import { h, uid, clamp, motionOn } from '../core/dom.js';
import { icon } from '../core/icons.js';

const HANDLES = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
const SNAP_EDGE = 10;
const CORNER = 90; // this close to a corner along an edge, a window takes the quarter instead of the half
const ON_TOP = 1_000_000;
/** Phones get one full-screen app at a time: no dragging, resizing or snapping. Matches the CSS breakpoint. */
export const PHONE = matchMedia('(max-width: 700px)');
/** Where a window can snap to, as parts of the desktop: [left, top, width, height]. */
export const ZONES = {
  left: [0, 0, 1 / 2, 1], right: [1 / 2, 0, 1 / 2, 1],
  'top-left': [0, 0, 1 / 2, 1 / 2], 'top-right': [1 / 2, 0, 1 / 2, 1 / 2], 'bottom-left': [0, 1 / 2, 1 / 2, 1 / 2], 'bottom-right': [1 / 2, 1 / 2, 1 / 2, 1 / 2],
  'third-1': [0, 0, 1 / 3, 1], 'third-2': [1 / 3, 0, 1 / 3, 1], 'third-3': [2 / 3, 0, 1 / 3, 1],
  'wide-left': [0, 0, 2 / 3, 1], 'wide-right': [1 / 3, 0, 2 / 3, 1],
};
/** A window in full screen: the browser's own, or covering the whole page where the browser refuses it. */
const isFull = (win) => document.fullscreenElement === win.el || win.el.classList.contains('fs-page');
/** A spring from ui.css (--spring, --spring-soft) for script animations. */
const spring = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || 'ease-out';

export class WindowManager extends Emitter {
  /**
   * @param {HTMLElement} layer element that holds the windows (position: absolute; inset: 0)
   * @param {(maximized?: boolean) => {top:number,left:number,right:number,bottom:number}} getBounds usable desktop area in layer pixels (for a maximized window it may be a little bigger)
   */
  constructor(layer, getBounds) {
    super();
    this.layer = layer;
    this.getBounds = getBounds;
    this.windows = new Map();
    this.z = 100;
    this.activeId = null;
    /** Set by the desktop: an app's taskbar button, where its minimized windows fly to and come back from. */
    this.buttonFor = () => null;
    this.shield = h('div', { class: 'wm-shield', hidden: true });
    this.preview = h('div', { class: 'wm-snap', hidden: true });
    layer.append(this.shield, this.preview);
    window.addEventListener('resize', () => this.refit());
    document.addEventListener('fullscreenchange', () => { for (const w of this.windows.values()) this.syncFull(w); });
    // Esc leaves the page-covering full screen too (the browser's own leaves by itself).
    document.addEventListener('keydown', (e) => { const w = e.key === 'Escape' && this.list.find((x) => x.el.classList.contains('fs-page')); if (w) this.fullscreen(w.id, false); });
  }

  get list() { return [...this.windows.values()]; }
  get active() { return this.windows.get(this.activeId) || null; }
  /** The windows on screen, the front one first. */
  get stack() { return this.list.filter((w) => !w.state.minimized).sort((a, b) => Number(b.el.style.zIndex) - Number(a.el.style.zIndex)); }
  byApp(appId) { return this.list.filter((w) => w.appId === appId); }

  // ----------------------------------------------------------------- lifecycle
  /**
   * @param {{appId:string, title:string, icon:string, img?:string, size?:[number,number], minSize?:[number,number], x?:number, y?:number, maximized?:boolean, resizable?:boolean, mount:(body:HTMLElement, ctx:object)=>object|void}} spec
   */
  open(spec) {
    const b = this.getBounds();
    const [w0, h0] = spec.size || [900, 600];
    const w = Math.min(w0, b.right - b.left - 24);
    const ht = Math.min(h0, b.bottom - b.top - 24);
    const n = this.windows.size;
    const win = {
      id: uid('w_'),
      appId: spec.appId,
      title: spec.title,
      icon: spec.icon,
      img: spec.img,
      resizable: spec.resizable !== false,
      minW: spec.minSize?.[0] || 360,
      minH: spec.minSize?.[1] || 240,
      state: {
        x: spec.x ?? clamp(b.left + (b.right - b.left - w) / 2 + (n % 6) * 28 - (n ? 60 : 0), b.left, Math.max(b.left, b.right - w)),
        y: spec.y ?? clamp(b.top + (b.bottom - b.top - ht) / 2 + (n % 6) * 24 - (n ? 40 : 0), b.top, Math.max(b.top, b.bottom - ht)),
        w,
        h: ht,
        maximized: false,
        minimized: false,
        snap: '', // a zone it keeps to, also when the desktop changes its size
        top: false, // stays above the others
      },
      restore: null, // its own free box, while it is maximized or snapped
      closers: [],
      app: null,
    };
    this.build(win);
    this.windows.set(win.id, win);
    this.layer.append(win.el);
    this.applyRect(win);
    const ctx = {
      id: win.id,
      win,
      setTitle: (t) => this.setTitle(win, t),
      close: () => this.close(win.id),
      focus: () => this.focus(win.id),
      onClose: (fn) => win.closers.push(fn),
      isActive: () => this.activeId === win.id,
      maximize: () => this.maximize(win.id, true),
    };
    try {
      win.app = spec.mount(win.body, ctx) || null;
    } catch (err) {
      console.error('App failed to start', err);
      win.body.replaceChildren(h('div', { class: 'notice err', style: { margin: '1rem' } }, icon('alert'), h('div', {}, `This app could not start: ${err.message}`)));
    }
    if (spec.maximized) this.maximize(win.id, true);
    this.focus(win.id);
    requestAnimationFrame(() => win.el.classList.add('shown'));
    this.emit('open', win);
    this.emit('change');
    return win;
  }

  build(win) {
    const title = h('span', { class: 'wm-title truncate', 'data-name': 'On top' }, win.title);
    const ico = h('span', { class: 'wm-icon' }, win.img ? h('img', { src: win.img, alt: '', width: 18, height: 18, draggable: 'false' }) : icon(win.icon));
    const btn = (cls, name, label, fn) => h('button', { class: `wm-btn ${cls}`, type: 'button', 'aria-label': label, 'data-tip': label, 'data-tip-pos': 'bottom', onclick: (e) => { e.stopPropagation(); fn(); }, onpointerdown: (e) => e.stopPropagation() }, icon(name));
    const max = btn('max', 'maximize', 'Maximize', () => this.maximize(win.id));
    const fs = btn('fs', 'fullscreen', 'Full screen', () => this.fullscreen(win.id));
    const bar = h('div', { class: 'wm-bar' }, ico, title, h('div', { class: 'wm-ctrls' }, win.resizable ? fs : null, btn('min', 'minus', 'Minimize', () => this.minimize(win.id)), win.resizable ? max : null, btn('close', 'x', 'Close', () => this.close(win.id))));
    const body = h('div', { class: 'wm-body' });
    // wm-edge: in full screen, the strip along the top that brings the title bar back (os-windows.css).
    const el = h('section', { class: 'wm-win', role: 'dialog', 'aria-label': win.title, tabindex: -1 }, h('div', { class: 'wm-edge' }), bar, body);
    if (win.resizable) for (const hd of HANDLES) el.append(h('div', { class: `wm-rs wm-rs-${hd}`, 'data-h': hd }));
    win.el = el;
    win.bar = bar;
    win.body = body;
    win.titleEl = title;
    win.iconEl = ico;
    win.maxBtn = max;
    win.fsBtn = fs;
    el.addEventListener('pointerdown', () => { if (this.activeId !== win.id) this.focus(win.id); }, true);
    bar.addEventListener('dblclick', (e) => { if (win.resizable && !isFull(win) && !e.target.closest('.wm-ctrls')) this.maximize(win.id); });
    bar.addEventListener('pointerdown', (e) => this.startDrag(win, e));
    bar.addEventListener('contextmenu', (e) => { e.preventDefault(); this.emit('menu', win, e.clientX, e.clientY); });
    el.addEventListener('pointerdown', (e) => { const hd = e.target.dataset?.h; if (hd) this.startResize(win, hd, e); });
  }

  setTitle(win, t) {
    win.title = t;
    win.titleEl.textContent = t;
    win.el.setAttribute('aria-label', t);
    this.emit('change');
  }

  close(id) {
    const win = this.windows.get(id);
    if (!win) return;
    if (document.fullscreenElement === win.el) document.exitFullscreen().catch(() => {});
    for (const fn of win.closers) { try { fn(); } catch (e) { console.error(e); } }
    try { win.app?.destroy?.(); } catch (e) { console.error(e); }
    win.el.getAnimations().forEach((a) => a.id && a.cancel()); // a restore or maximize spring still playing would hide the closing
    win.el.classList.remove('shown');
    win.el.classList.add('closing');
    setTimeout(() => win.el.remove(), motionOn() ? 300 : 160);
    this.windows.delete(id);
    if (this.activeId === id) {
      this.activeId = null;
      const next = this.stack[0];
      if (next) this.focus(next.id);
    }
    this.emit('close', win);
    this.emit('change');
  }

  // ----------------------------------------------------------------- state changes
  focus(id) {
    const win = this.windows.get(id);
    if (!win) return;
    if (win.state.minimized) this.restoreMin(id);
    win.el.style.zIndex = ++this.z + (win.state.top ? ON_TOP : 0);
    for (const w of this.windows.values()) w.el.classList.toggle('active', w === win);
    this.activeId = id;
    const held = document.activeElement?.closest?.('.wm-win'); // the keyboard comes along
    if (held && held !== win.el) win.el.focus({ preventScroll: true });
    try { win.app?.onFocus?.(); } catch { /* app hook */ }
    this.emit('focus', win);
    this.emit('change');
  }

  /** Keeps a window above the others, or no longer. */
  setOnTop(id, on) {
    const win = this.windows.get(id);
    if (!win) return;
    win.state.top = on;
    win.el.classList.toggle('on-top', on);
    this.focus(id);
  }

  minimize(id) {
    const win = this.windows.get(id);
    if (!win || win.state.minimized) return;
    if (isFull(win)) this.fullscreen(id, false);
    win.state.minimized = true;
    win.el.getAnimations().forEach((a) => a.id && a.cancel()); // as in close(); also so the aim below measures the real box, not a mid-spring one
    this.aimAtTaskbar(win);
    win.el.classList.add('minimizing');
    setTimeout(() => { if (win.state.minimized) { win.el.classList.add('min'); win.el.classList.remove('minimizing'); } }, motionOn() ? 440 : 180);
    this.emit('minimize', win);
    if (this.activeId === id) {
      this.activeId = null;
      for (const w of this.windows.values()) w.el.classList.remove('active');
      const next = this.stack[0];
      if (next) this.focus(next.id);
    }
    this.emit('change');
  }

  restoreMin(id) {
    const win = this.windows.get(id);
    if (!win) return;
    const away = win.el.classList.contains('min'); // all the way in the taskbar
    const flying = win.el.classList.contains('minimizing');
    const { transform, opacity } = getComputedStyle(win.el); // where one still flying there is now, so it turns back from there
    win.state.minimized = false;
    win.el.classList.remove('min', 'minimizing');
    if ((away || flying) && motionOn()) win.el.animate([away ? { transform: this.aimAtTaskbar(win), opacity: 0 } : { transform, opacity }, { transform: 'none', opacity: 1 }], { id: 'win-restore', duration: 520, easing: spring('--spring') });
    this.emit('change');
  }

  /** Points --to-x/--to-y (os-windows.css) from the window's middle to its taskbar button's. Returns that move as a transform. */
  aimAtTaskbar(win) {
    const b = this.buttonFor(win.appId)?.getBoundingClientRect();
    const r = win.el.getBoundingClientRect();
    const x = b ? b.left + b.width / 2 - (r.left + r.width / 2) : 0;
    const y = b ? b.top + b.height / 2 - (r.top + r.height / 2) : 46;
    win.el.style.setProperty('--to-x', `${x}px`);
    win.el.style.setProperty('--to-y', `${y}px`);
    return `translate(${x}px, ${y}px) scale(0.12)`;
  }

  /** Springs a window from its old box into its new one (maximize, restore, snap) by moving and scaling it, so its app is not re-laid out every frame. */
  springFrom(win, from) {
    const to = win.el.getBoundingClientRect();
    if (!motionOn() || !win.el.classList.contains('shown') || !to.width || !to.height) return;
    const start = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`;
    win.el.animate([{ transformOrigin: '0 0', transform: start }, { transformOrigin: '0 0', transform: 'none' }], { id: 'win-flip', duration: 480, easing: spring('--spring-soft') });
  }

  /** Dock click: focus, minimise when already active, or restore. */
  toggle(id) {
    const win = this.windows.get(id);
    if (!win) return;
    if (win.state.minimized) this.focus(id);
    else if (this.activeId === id) this.minimize(id);
    else this.focus(id);
  }

  /** Puts every window away, or brings back those the last call put away. */
  showDesktop() {
    const up = this.stack.reverse(); // so they come back one above the other as they were
    if (up.length) {
      this.put = up.map((w) => w.id);
      up.forEach((w) => this.minimize(w.id));
      return;
    }
    for (const id of this.put || []) if (this.windows.has(id)) this.focus(id);
    this.put = null;
  }

  /** Remembers a window's own free box before it is maximized or snapped. */
  keepFree(win) {
    const { x, y, w, h: ht, maximized, snap } = win.state;
    if (!maximized && !snap) win.restore = { x, y, w, h: ht };
  }

  maximize(id, force) {
    const win = this.windows.get(id);
    if (!win || !win.resizable) return;
    const on = force !== undefined ? force : !win.state.maximized;
    if (on === win.state.maximized) return;
    const from = win.el.getBoundingClientRect();
    if (on) this.keepFree(win);
    win.state.maximized = on;
    if (!on && !win.state.snap) Object.assign(win.state, win.restore);
    this.applyRect(win);
    this.springFrom(win, from);
    this.emit('change');
  }

  /** Snaps a window to a zone (ZONES), or with '' gives it back its own box. */
  snap(win, zone) {
    if (!win.resizable || PHONE.matches || (zone && !ZONES[zone])) return;
    const from = win.el.getBoundingClientRect();
    this.keepFree(win);
    win.state.maximized = false;
    win.state.snap = zone;
    if (!zone) Object.assign(win.state, win.restore);
    this.applyRect(win);
    this.springFrom(win, from);
    this.emit('snap', win, zone);
    this.emit('change');
  }

  /** Alt and an arrow key: halves, then quarters, maximized at the top, its own box again and at last minimized at the bottom. */
  step(win, arrow) {
    const s = win.state;
    if (arrow === 'left' || arrow === 'right') {
      const other = arrow === 'left' ? 'right' : 'left';
      const [row] = /^(?:top|bottom)/.exec(s.snap) || [''];
      if (s.snap === other || s.snap === `${row}-${other}`) return this.snap(win, row ? `${row}-${arrow}` : '');
      return this.snap(win, row ? `${row}-${arrow}` : arrow);
    }
    const [side] = /(?:left|right)$/.exec(s.snap) || [''];
    if (arrow === 'up') {
      if (s.snap === 'left' || s.snap === 'right') return this.snap(win, `top-${side}`);
      if (/^bottom-/.test(s.snap)) return this.snap(win, side);
      return this.maximize(win.id, true);
    }
    if (s.maximized) return this.maximize(win.id, false);
    if (s.snap === 'left' || s.snap === 'right') return this.snap(win, `bottom-${side}`);
    if (/^top-/.test(s.snap)) return this.snap(win, side);
    return s.snap ? this.snap(win, '') : this.minimize(win.id);
  }

  /**
   * Full screen, as on a game screen: the window fills the display and its title bar steps aside until the pointer reaches
   * the top edge. Where the browser refuses (iPhone, some managed devices) the window covers the whole page instead,
   * taskbar included. Esc leaves either kind.
   */
  async fullscreen(id, want) {
    const win = this.windows.get(id);
    if (!win) return;
    const on = want ?? !isFull(win);
    if (on === isFull(win)) return;
    if (on) {
      try { await win.el.requestFullscreen({ navigationUI: 'hide' }); } catch { win.el.classList.add('fs-page'); }
      if (win.bar.contains(document.activeElement)) win.el.focus({ preventScroll: true }); // a key press would bring the bar back (:focus-visible)
      win.el.classList.add('fs-reveal'); // the title bar shows a moment, so people see where it went
      setTimeout(() => win.el.classList.remove('fs-reveal'), 2000);
    } else {
      win.el.classList.remove('fs-page');
      if (document.fullscreenElement === win.el) await document.exitFullscreen().catch(() => {});
    }
    this.syncFull(win);
  }

  syncFull(win) {
    const on = isFull(win);
    const label = on ? 'Exit full screen' : 'Full screen';
    win.fsBtn?.replaceChildren(icon(on ? 'fullscreen-exit' : 'fullscreen'));
    win.fsBtn?.setAttribute('aria-label', label);
    if (win.fsBtn) win.fsBtn.dataset.tip = label;
    try { win.app?.onResize?.(); } catch { /* app hook */ }
  }

  /** A zone in layer pixels. */
  zoneBox(zone, b = this.getBounds()) {
    const [x, y, w, ht] = zone === 'max' ? [0, 0, 1, 1] : ZONES[zone];
    const [bw, bh] = [b.right - b.left, b.bottom - b.top];
    const left = Math.round(b.left + bw * x);
    const top = Math.round(b.top + bh * y);
    return { x: left, y: top, w: Math.round(b.left + bw * (x + w)) - left, h: Math.round(b.top + bh * (y + ht)) - top };
  }

  applyRect(win) {
    const s = win.state;
    const el = win.el;
    const full = s.maximized || PHONE.matches;
    const b = this.getBounds(full);
    el.classList.toggle('maximized', full);
    el.classList.toggle('snapped', Boolean(s.snap) && !full);
    win.maxBtn?.replaceChildren(icon(s.maximized ? 'restore' : 'maximize'));
    if (full) {
      el.style.cssText += `;left:${b.left}px;top:${b.top}px;width:${b.right - b.left}px;height:${b.bottom - b.top}px`;
    } else {
      if (s.snap) {
        const z = this.zoneBox(s.snap, b);
        s.w = Math.min(Math.max(z.w, win.minW), b.right - b.left); // an app may need more room than the zone has: it keeps to the zone's side
        s.h = Math.min(Math.max(z.h, win.minH), b.bottom - b.top);
        s.x = z.x + s.w > b.right ? b.right - s.w : z.x;
        s.y = z.y + s.h > b.bottom ? b.bottom - s.h : z.y;
      } else {
        s.w = clamp(s.w, win.minW, Math.max(win.minW, b.right - b.left));
        s.h = clamp(s.h, win.minH, Math.max(win.minH, b.bottom - b.top));
        s.x = clamp(s.x, b.left - s.w + 80, b.right - 80);
        s.y = clamp(s.y, b.top, b.bottom - 40);
      }
      el.style.left = `${s.x}px`;
      el.style.top = `${s.y}px`;
      el.style.width = `${s.w}px`;
      el.style.height = `${s.h}px`;
    }
    try { win.app?.onResize?.(); } catch { /* app hook */ }
  }

  refit() {
    for (const w of this.windows.values()) this.applyRect(w);
  }

  // ----------------------------------------------------------------- dragging
  startDrag(win, e) {
    if (e.button !== 0 || PHONE.matches || isFull(win) || e.target.closest('.wm-ctrls')) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const origin = { ...win.state };
    let moved = false;
    this.shield.hidden = false;
    win.bar.setPointerCapture(e.pointerId);
    const b = this.getBounds();
    let snapTo = null;

    const move = (ev) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      win.el.classList.add('dragging');
      if (win.state.maximized || win.state.snap) {
        // Pull a maximised or snapped window out so it follows the pointer, like a desktop OS.
        const r = win.restore || { w: 800, h: 560 };
        const box = win.state.maximized ? { x: b.left, w: b.right - b.left } : win.state;
        const ratio = clamp((ev.clientX - box.x) / box.w, 0, 1);
        Object.assign(win.state, { maximized: false, snap: '', w: r.w, h: r.h, x: ev.clientX - r.w * ratio, y: ev.clientY - 14 });
        origin.x = win.state.x; origin.y = win.state.y;
        this.applyRect(win);
        win.dragBase = { x: ev.clientX, y: ev.clientY };
        this.emit('change');
      }
      const base = win.dragBase || { x: startX, y: startY };
      win.state.x = origin.x + (ev.clientX - base.x);
      win.state.y = clamp(origin.y + (ev.clientY - base.y), b.top, b.bottom - 40);
      win.el.style.left = `${win.state.x}px`;
      win.el.style.top = `${win.state.y}px`;
      snapTo = win.resizable ? this.zoneAt(ev.clientX, ev.clientY, b) : null;
      this.showSnap(snapTo, b);
    };
    const up = () => {
      win.bar.removeEventListener('pointermove', move);
      win.bar.removeEventListener('pointerup', up);
      win.bar.removeEventListener('pointercancel', up);
      this.shield.hidden = true;
      win.el.classList.remove('dragging');
      this.showSnap(null, b);
      win.dragBase = null;
      if (snapTo === 'max') this.maximize(win.id, true);
      else if (snapTo) { this.snap(win, snapTo); this.emit('dropped', win, snapTo); }
      else if (moved) { this.applyRect(win); this.emit('change'); }
    };
    win.bar.addEventListener('pointermove', move);
    win.bar.addEventListener('pointerup', up);
    win.bar.addEventListener('pointercancel', up);
  }

  /** What a window dropped at this point takes: the whole desktop at the top edge, a half at the sides, a quarter near their ends. */
  zoneAt(x, y, b) {
    const side = x <= b.left + SNAP_EDGE ? 'left' : x >= b.right - SNAP_EDGE ? 'right' : '';
    if (side) return y <= b.top + CORNER ? `top-${side}` : y >= b.bottom - CORNER ? `bottom-${side}` : side;
    return y <= b.top + SNAP_EDGE ? 'max' : null;
  }

  showSnap(zone, b) {
    if (!zone) { this.preview.hidden = true; return; }
    const r = this.zoneBox(zone, b);
    Object.assign(this.preview.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    this.preview.hidden = false;
  }

  // ----------------------------------------------------------------- resizing
  startResize(win, handle, e) {
    if (e.button !== 0 || win.state.maximized || PHONE.matches) return;
    e.preventDefault();
    const start = { ...win.state, px: e.clientX, py: e.clientY };
    const b = this.getBounds();
    this.shield.hidden = false;
    const target = e.target;
    target.setPointerCapture(e.pointerId);
    let raf = 0;
    const move = (ev) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const dx = ev.clientX - start.px;
        const dy = ev.clientY - start.py;
        let { x, y, w, h: ht } = start;
        if (handle.includes('e')) w = start.w + dx;
        if (handle.includes('s')) ht = start.h + dy;
        if (handle.includes('w')) { w = start.w - dx; x = start.x + dx; }
        if (handle.includes('n')) { ht = start.h - dy; y = start.y + dy; }
        if (w < win.minW) { if (handle.includes('w')) x -= win.minW - w; w = win.minW; }
        if (ht < win.minH) { if (handle.includes('n')) y -= win.minH - ht; ht = win.minH; }
        y = Math.max(b.top, y);
        Object.assign(win.state, { x, y, w, h: ht, snap: '' });
        this.applyRect(win);
      });
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      this.shield.hidden = true;
      this.emit('change');
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }

  // ----------------------------------------------------------------- session
  snapshot() {
    return this.list
      .sort((a, b) => Number(a.el.style.zIndex) - Number(b.el.style.zIndex))
      .map((w) => {
        const s = w.state;
        const own = (s.maximized || s.snap) && w.restore ? w.restore : s; // the box it goes back to
        return { appId: w.appId, x: own.x, y: own.y, w: own.w, h: own.h, maximized: s.maximized, minimized: s.minimized, snap: s.snap, top: s.top, app: w.app?.getState?.() ?? null };
      });
  }
}
