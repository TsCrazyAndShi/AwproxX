/* Tab cloak: changes how THIS browser tab looks (title and icon) and can open the page in an about:blank or blob: tab.
 * It is cosmetic and local. It does not hide network traffic from anyone who can see it. */
import { prefs } from './prefs.js';
import { glyphIconSvg, svgDataUrl } from './brand.js';
import { viewUrl, inPlace } from './views.js';

export const CLOAK_ICONS = [
  { id: 'default', label: "Don't change" },
  { id: 'document', label: 'Document' },
  { id: 'notes', label: 'Notes' },
  { id: 'book', label: 'Book' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'chart', label: 'Chart' },
  { id: 'folder', label: 'Folder' },
  { id: 'mail', label: 'Mail' },
  { id: 'calculator', label: 'Calculator' },
  { id: 'globe', label: 'Globe' },
];
export const DEFAULT_CLOAK = Object.freeze({ on: false, title: '', icon: 'default', href: '' });
export const MAX_ICON_CHARS = 150000;

/** Only these may be used as a custom icon address. */
export const validIconHref = (v) => typeof v === 'string' && v.length <= MAX_ICON_CHARS && /^(data:image\/(png|jpeg|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon)[;,]|https?:\/\/|\/[^/])/i.test(v.trim());

/** Cleans a stored or edited config. The icon address is always derived: presets from the icon id, custom from href. */
export function normalizeCloak(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const icon = typeof c.icon === 'string' && (c.icon === 'custom' || CLOAK_ICONS.some((i) => i.id === c.icon)) ? c.icon : 'default';
  return {
    on: Boolean(c.on),
    title: typeof c.title === 'string' ? c.title.replace(new RegExp('\\s+', 'g'), ' ').trim().slice(0, 80) : '',
    icon,
    href: icon === 'default' ? '' : icon === 'custom' ? (validIconHref(c.href) ? c.href.trim() : '') : svgDataUrl(glyphIconSvg(icon)),
  };
}

export const cloakConfig = () => normalizeCloak(prefs.get('cloak.config'));
export const cloakActive = () => Boolean(override) || cloakConfig().on;

const iconLink = () => document.querySelector('link[rel~="icon"]');
let original = null;
let applying = false;
let override = null; // set by the panic key: shows this title and icon whatever the cloak settings say

function apply() {
  if (applying) return;
  applying = true;
  try {
    const c = override ? { on: true, title: override.title, href: override.href } : cloakConfig();
    const link = iconLink();
    if (!original) original = { title: document.title, href: link?.getAttribute('href') || '' };
    if (c.on) {
      if (c.title && document.title !== c.title) document.title = c.title;
      if (c.href) {
        const el = link || Object.assign(document.createElement('link'), { rel: 'icon' });
        if (!el.isConnected) document.head.appendChild(el);
        el.removeAttribute('type');
        if (el.getAttribute('href') !== c.href) el.setAttribute('href', c.href);
      }
    } else if (original) {
      // Turned off: put back what the page had when we started. A page that changes its own title will do so again.
      if (document.title !== original.title) document.title = original.title;
      if (link && original.href && link.getAttribute('href') !== original.href) link.setAttribute('href', original.href);
      original = null;
    }
  } finally { applying = false; }
}

/** Temporarily forces a title and icon on this tab ({ title, href }); pass null to go back to the normal cloak. */
export function setCloakOverride(next) {
  override = next ? { title: String(next.title || ''), href: String(next.href || '') } : null;
  apply();
}

let started = false;
/** Applies the cloak and keeps it applied when the page rewrites its own title or icon. */
export function initCloak() {
  if (started) return;
  started = true;
  const run = () => {
    // Remember what the page set itself while the cloak is off, so turning it off later restores the right title.
    if (!cloakActive()) { original = null; return; }
    apply();
  };
  prefs.watch('cloak.config', apply);
  const watch = () => {
    new MutationObserver(run).observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href', 'rel'] });
    run();
  };
  if (document.head) watch(); else document.addEventListener('DOMContentLoaded', watch, { once: true });
}

/** Opens this page (or `url`) inside a new about:blank tab, so the address bar shows about:blank, or with { blob: true }
 * inside a blob: tab (blob:<this site>/<random id>). Returns false if blocked. */
// An app open inside the XDS Global page comes back up in the frame the same way (the new tab gets a copy of this tab's
// memory of it); app addresses themselves are never loaded. Otherwise the page as it is.
export function openCloaked(url = inPlace() ? new URL('/?resume', location.href).href : viewUrl().href, { blob = false } = {}) {
  if (blob) {
    // The browser drops the blob when this tab closes or leaves: the new tab keeps working, but cannot be reloaded then.
    const d = document.implementation.createHTMLDocument('');
    fill(d, url);
    return Boolean(window.open(URL.createObjectURL(new Blob(['<!doctype html>' + d.documentElement.outerHTML], { type: 'text/html' })), '_blank'));
  }
  const w = window.open('about:blank', '_blank');
  if (!w) return false;
  fill(w.document, url);
  return true;
}

function fill(d, url) {
  const c = cloakConfig();
  d.title = c.on && c.title ? c.title : document.title;
  const href = c.on && c.href ? new URL(c.href, location.href).href : iconLink()?.href; // a blob: page cannot resolve relative addresses
  if (href) { const l = d.createElement('link'); l.rel = 'icon'; l.href = href; d.head.appendChild(l); }
  d.documentElement.style.cssText = 'height:100%;background:#08080c';
  d.body.style.cssText = 'margin:0;height:100%;overflow:hidden;background:#08080c';
  const frame = d.createElement('iframe');
  frame.src = url;
  frame.title = d.title;
  frame.setAttribute('allow', 'fullscreen; clipboard-write; autoplay; gamepad; microphone; camera');
  frame.style.cssText = 'border:0;width:100%;height:100%;display:block';
  d.body.appendChild(frame);
}
