/* Shared UI primitives: toasts, modals, prompts, context menus, tooltips. */
import { h, on, motionOn } from './dom.js';
import { icon } from './icons.js';
import { translate } from './i18n.js';

/** Where all of these go. In full screen only what is inside the full-screen element shows: a window, or the proxy browser. Never the panic screen. */
const place = () => { const full = document.fullscreenElement; return full?.matches('.wm-win, .pb') ? full : document.body; };

// ---------------------------------------------------------------- toasts
let toastHost = null;
function host() {
  toastHost ||= h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
  if (toastHost.parentNode !== place()) place().appendChild(toastHost);
  return toastHost;
}

const TOAST_ICON = { ok: 'check', err: 'alert', warn: 'alert', info: 'info' };

export function toast(title, { body = '', type = 'info', timeout = 4200 } = {}) {
  if (type === 'err') document.dispatchEvent(new CustomEvent('awx:error')); // AWprox OS plays its error sound (os/sounds.js)
  const el = h(
    'div',
    { class: `toast ${type}` },
    icon(TOAST_ICON[type] || 'info'),
    h('div', { class: 'grow' }, h('div', { class: 't-title' }, title), body ? h('div', { class: 't-body' }, body) : null),
  );
  host().appendChild(el);
  const remove = () => {
    el.style.transition = 'opacity 200ms ease-in 60ms, transform 280ms var(--anticipate)';
    el.style.opacity = '0';
    el.style.transform = 'translateY(14px) scale(0.9)';
    setTimeout(() => el.remove(), motionOn() ? 320 : 220);
  };
  if (timeout > 0) setTimeout(remove, timeout);
  el.addEventListener('click', remove);
  return remove;
}

// ---------------------------------------------------------------- modal
const openModals = [];

export function modal(content, { title = '', actions = [], onClose, dismissible = true, width } = {}) {
  const prevFocus = document.activeElement;
  const backdrop = h('div', { class: 'modal-backdrop', role: 'presentation' });
  const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog', style: width ? { width } : null });
  if (title) box.appendChild(h('h2', {}, title));
  box.appendChild(content instanceof Node ? content : h('p', { class: 'muted' }, content));
  const bar = h('div', { class: 'actions' });
  for (const a of actions) {
    const btn = h('button', { class: `btn ${a.primary ? 'btn-primary' : a.danger ? 'btn-danger' : ''}`, type: 'button' }, a.label);
    btn.addEventListener('click', async () => {
      if (a.onClick) {
        const keep = await a.onClick(api);
        if (keep === false) return;
      }
      api.close(a.value);
    });
    bar.appendChild(btn);
  }
  if (actions.length) box.appendChild(bar);
  backdrop.appendChild(box);

  let closed = false;
  const api = {
    el: box,
    close(value) {
      if (closed) return;
      closed = true;
      const i = openModals.indexOf(api);
      if (i >= 0) openModals.splice(i, 1);
      backdrop.remove();
      document.removeEventListener('keydown', onKey, true);
      try { prevFocus?.focus?.(); } catch { /* ignore */ }
      onClose?.(value);
      resolver?.(value);
    },
    closed: null,
  };
  let resolver;
  api.closed = new Promise((r) => { resolver = r; });
  const onKey = (e) => {
    if (openModals[openModals.length - 1] !== api) return;
    if (e.key === 'Escape' && dismissible) { e.stopPropagation(); api.close(undefined); }
    if (e.key === 'Tab') {
      const f = [...box.querySelectorAll('button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])')].filter((x) => !x.disabled && x.offsetParent !== null);
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  document.addEventListener('keydown', onKey, true);
  if (dismissible) backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) api.close(undefined); });
  place().appendChild(backdrop);
  openModals.push(api);
  setTimeout(() => (box.querySelector('[autofocus],input,textarea,select') || bar.querySelector('.btn-primary') || bar.querySelector('button'))?.focus(), 30);
  return api;
}

export function confirmDialog({ title = 'Are you sure?', body = '', confirmText = 'Confirm', cancelText = 'Cancel', danger = false } = {}) {
  return modal(typeof body === 'string' ? h('p', { class: 'muted' }, body) : body, {
    title,
    actions: [
      { label: cancelText, value: false },
      { label: confirmText, value: true, primary: !danger, danger },
    ],
  }).closed.then((v) => v === true);
}

export function alertDialog({ title = 'Notice', body = '', okText = 'OK' } = {}) {
  return modal(typeof body === 'string' ? h('p', { class: 'muted' }, body) : body, { title, actions: [{ label: okText, value: true, primary: true }] }).closed;
}

export function promptDialog({ title = 'Enter a value', label = '', value = '', placeholder = '', okText = 'OK', type = 'text', validate } = {}) {
  const input = h('input', { class: 'input', type, value, placeholder, autofocus: true });
  const err = h('div', { class: 'error-text', hidden: true });
  const body = h('div', { class: 'field' }, label ? h('label', {}, label) : null, input, err);
  const m = modal(body, {
    title,
    actions: [
      { label: 'Cancel', value: null },
      {
        label: okText,
        primary: true,
        onClick(api) {
          const v = input.value;
          const problem = validate ? validate(v) : null;
          if (problem) { err.textContent = problem; err.hidden = false; return false; }
          api.result = v;
          return true;
        },
        get value() { return input.value; },
      },
    ],
  });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault(); // else the same key press clicks the button that has the focus once this is closed
    m.el.querySelector('.btn-primary').click();
  });
  return m.closed.then((v) => (v === undefined ? null : v));
}

// ---------------------------------------------------------------- context menu
let activeMenu = null;

export function closeMenu() {
  if (activeMenu) {
    activeMenu.cleanup();
    activeMenu.el.remove();
    activeMenu = null;
  }
}

/** items: [{label, icon, hint, onClick, danger, disabled}] or {separator:true}. Anchored at x,y or an element. */
export function contextMenu(items, { x = 0, y = 0, anchor, align = 'left' } = {}) {
  closeMenu();
  const before = document.activeElement;
  const el = h('div', { class: 'menu', role: 'menu' });
  for (const it of items) {
    if (!it) continue;
    if (it.separator) { el.appendChild(h('div', { class: 'sep' })); continue; }
    const row = h(
      'button',
      { type: 'button', role: 'menuitem', class: it.danger ? 'danger' : '', disabled: it.disabled || false },
      it.icon ? icon(it.icon) : h('span', { style: { width: '1.25em' } }),
      h('span', {}, it.label),
      it.hint ? h('span', { class: 'kbd-hint' }, it.hint) : null,
    );
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      closeMenu();
      it.onClick?.();
    });
    el.appendChild(row);
  }
  place().appendChild(el);
  translate(el); // its size depends on the language
  const r = { width: el.offsetWidth, height: el.offsetHeight }; // its real size: a measured box would include the pop-in shrink, and the menu would not fit
  if (anchor) {
    const a = anchor.getBoundingClientRect();
    x = align === 'right' ? a.right - r.width : a.left;
    y = a.bottom + 6;
  }
  const left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8));
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
  el.style.transformOrigin = `${x - left}px ${y - top}px`; // springs out of the pointer, even when moved to fit
  const offs = [
    on(document, 'mousedown', (e) => { if (!el.contains(e.target)) closeMenu(); }, true),
    on(document, 'keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); before?.focus?.({ preventScroll: true }); return; } // only the menu closes, not what is below it
      const all = [...el.querySelectorAll('button:not([disabled])')];
      const i = all.indexOf(document.activeElement);
      const to = { ArrowDown: i + 1, ArrowUp: i < 0 ? -1 : i - 1, Home: 0, End: -1 }[e.key];
      if (to === undefined || !all.length) return;
      e.preventDefault(); e.stopPropagation();
      all.at(to % all.length).focus();
    }, true),
    on(window, 'blur', closeMenu),
    on(window, 'resize', closeMenu),
  ];
  activeMenu = { el, cleanup: () => offs.forEach((f) => f()) };
  el.querySelector('button:not([disabled])')?.focus();
  return el;
}

// ---------------------------------------------------------------- tooltips
let tipEl = null;
let tipTimer = null;

function hideTip() {
  clearTimeout(tipTimer);
  tipEl?.remove();
  tipEl = null;
}

export function enableTooltips() {
  if (enableTooltips.done) return;
  enableTooltips.done = true;
  const show = (target) => {
    const text = target.getAttribute('data-tip');
    if (!text) return;
    hideTip();
    tipTimer = setTimeout(() => {
      tipEl = h('div', { class: 'tooltip', role: 'tooltip' }, text);
      place().appendChild(tipEl);
      const a = target.getBoundingClientRect();
      const t = tipEl.getBoundingClientRect();
      const below = target.getAttribute('data-tip-pos') !== 'top';
      let top = below ? a.bottom + 8 : a.top - t.height - 8;
      if (top + t.height > window.innerHeight - 4) top = a.top - t.height - 8;
      if (top < 4) top = a.bottom + 8;
      tipEl.style.top = `${top}px`;
      tipEl.style.left = `${Math.max(6, Math.min(a.left + a.width / 2 - t.width / 2, window.innerWidth - t.width - 6))}px`;
    }, 350);
  };
  document.addEventListener('mouseover', (e) => { const t = e.target.closest?.('[data-tip]'); if (t) show(t); });
  document.addEventListener('focusin', (e) => { const t = e.target.closest?.('[data-tip]'); if (t) show(t); });
  document.addEventListener('mouseout', (e) => { if (e.target.closest?.('[data-tip]')) hideTip(); });
  document.addEventListener('focusout', hideTip);
  document.addEventListener('mousedown', hideTip, true);
}

// ---------------------------------------------------------------- form helpers
export function toggle({ checked = false, onChange, label, disabled = false } = {}) {
  const input = h('input', { type: 'checkbox', checked, disabled, 'aria-label': label || 'Toggle' });
  const el = h('span', { class: 'toggle' }, input, h('span', { class: 'track' }));
  input.addEventListener('change', () => onChange?.(input.checked));
  el.input = input;
  return el;
}

export function rangeInput({ min = 0, max = 100, step = 1, value = 0, onInput, onChange, label } = {}) {
  const input = h('input', { type: 'range', class: 'range', min, max, step, value, 'aria-label': label || 'Value' });
  const paint = () => input.style.setProperty('--fill', `${((input.value - min) / (max - min)) * 100}%`);
  paint();
  input.addEventListener('input', () => { paint(); onInput?.(Number(input.value)); });
  input.addEventListener('change', () => onChange?.(Number(input.value)));
  return input;
}

export function selectInput({ options = [], value, onChange, label } = {}) {
  const sel = h('select', { class: 'select', 'aria-label': label || 'Select' });
  for (const o of options) {
    const opt = typeof o === 'string' ? { value: o, label: o } : o;
    sel.appendChild(h('option', { value: opt.value, selected: opt.value === value }, opt.label));
  }
  sel.value = value;
  sel.addEventListener('change', () => onChange?.(sel.value));
  return sel;
}
