/* Tiny DOM helpers. No innerHTML anywhere: text is always inserted as text nodes. */

const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_TAGS = new Set(['svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'g', 'defs', 'linearGradient', 'radialGradient', 'stop', 'ellipse', 'text', 'filter', 'feTurbulence', 'feColorMatrix', 'clipPath', 'mask', 'use', 'pattern']);

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function applyProp(el, key, value) {
  if (value === undefined || value === null || value === false) return;
  if (key === 'class' || key === 'className') {
    el.setAttribute('class', Array.isArray(value) ? value.filter(Boolean).join(' ') : String(value));
  } else if (key === 'style') {
    if (typeof value === 'string') el.setAttribute('style', value);
    else for (const [k, v] of Object.entries(value)) {
      if (v === undefined || v === null) continue;
      if (k.startsWith('--')) el.style.setProperty(k, String(v));
      else el.style[k] = v;
    }
  } else if (key === 'dataset') {
    for (const [k, v] of Object.entries(value)) if (v !== undefined && v !== null) el.dataset[k] = String(v);
  } else if (key === 'ref') {
    value(el);
  } else if (key.startsWith('on') && typeof value === 'function') {
    el.addEventListener(key.slice(2).toLowerCase(), value);
  } else if (key === 'value' && 'value' in el) {
    el.value = value;
  } else if (key === 'checked' || key === 'disabled' || key === 'selected' || key === 'hidden' || key === 'readOnly' || key === 'multiple') {
    el[key] = Boolean(value);
    if (value === true && key !== 'checked' && key !== 'selected') el.setAttribute(key.toLowerCase(), '');
  } else if (value === true) {
    el.setAttribute(key, '');
  } else {
    el.setAttribute(key, String(value));
  }
}

function appendChildren(el, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false || child === true) continue;
    if (Array.isArray(child)) appendChildren(el, child);
    else if (child instanceof Node) el.appendChild(child);
    else el.appendChild(document.createTextNode(String(child)));
  }
}

/** Hyperscript: h('div', {class: 'x', onclick}, 'text', child) */
export function h(tag, props, ...children) {
  const el = SVG_TAGS.has(tag) ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
  if (props && typeof props === 'object' && !(props instanceof Node) && !Array.isArray(props)) {
    for (const [k, v] of Object.entries(props)) applyProp(el, k, v);
  } else if (props !== undefined && props !== null) {
    children.unshift(props);
  }
  appendChildren(el, children);
  return el;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

/** Replace the children of `el` with the given nodes. */
export function mount(el, ...nodes) {
  clear(el);
  appendChildren(el, nodes);
  return el;
}

/** This window and AWprox's own pages in frames inside it. Not websites, even on this address: those are asked by message (proxy/runtime.js). */
export function* windowsIn(win, depth = 0) {
  try { if (win.__awx || !win.document) return; } catch { return; /* another address */ }
  yield win;
  if (depth < 4) for (const f of win.document.querySelectorAll('iframe')) if (f.contentWindow) yield* windowsIn(f.contentWindow, depth + 1);
}

/** This window and AWprox's own pages around it, up to the tab. */
export function* windowsAround() {
  for (let w = window; ; w = w.parent) {
    try { if (!w.document) return; } catch { return; /* another address */ }
    yield w;
    if (w === w.parent) return;
  }
}

export function on(target, type, handler, options) {
  target.addEventListener(type, handler, options);
  return () => target.removeEventListener(type, handler, options);
}

export function debounce(fn, ms = 150) {
  let t;
  const wrapped = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  wrapped.flush = (...args) => { clearTimeout(t); fn(...args); };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}

export function throttle(fn, ms = 100) {
  let last = 0;
  let timer = null;
  return (...args) => {
    const now = performance.now();
    const wait = ms - (now - last);
    if (wait <= 0) {
      last = now;
      fn(...args);
    } else if (!timer) {
      timer = setTimeout(() => { timer = null; last = performance.now(); fn(...args); }, wait);
    }
  };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** False while AWprox shows no motion: the device asks for less, or Animations, Low power or Epilepsy mode says so (theme.js). */
export const motionOn = () => !document.documentElement.classList.contains('reduce-motion');

export function uid(prefix = '') {
  const a = new Uint8Array(9);
  crypto.getRandomValues(a);
  return prefix + Array.from(a, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 12);
}

export function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }

export function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${units[i]}`;
}

export function formatDuration(seconds) {
  seconds = Math.max(0, Math.round(seconds));
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

export function timeAgo(ts) {
  const diff = Math.max(0, Date.now() - ts) / 1000;
  const { lang, dataset } = document.documentElement;
  if (lang && lang !== 'en' && diff < 86400 * 7) {
    const [n, unit] = diff < 45 ? [0, 'second'] : diff < 3600 ? [diff / 60, 'minute'] : diff < 86400 ? [diff / 3600, 'hour'] : [diff / 86400, 'day'];
    return new Intl.RelativeTimeFormat(lang, { numeric: diff < 45 ? 'auto' : 'always', style: 'short' }).format(-Math.round(n), unit);
  }
  if (diff < 45) return 'just now';
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)} h ago`;
  if (diff < 86400 * 7) return `${Math.round(diff / 86400)} d ago`;
  return new Date(ts).toLocaleDateString(dataset.region || undefined);
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() || '').join('') || '?';
}

/** Deterministic hue from a string, for avatars and placeholder art. */
export function hueFrom(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(hash) % 360;
}

export function copyText(text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  const ta = h('textarea', { style: { position: 'fixed', opacity: 0 } });
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
  return Promise.resolve();
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
