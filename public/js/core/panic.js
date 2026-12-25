/* Panic key: one keystroke that hides the screen, closes the tab, or leaves for a page you choose. The backup key covers
 * the screen with a Chromebook-style desktop instead. Both swap the real tab title and icon for neutral ones while
 * hidden. Cosmetic and local: it is not a security feature. */
import { prefs } from './prefs.js';
import { cloakConfig, setCloakOverride } from './cloak.js';
import { forgetView, isTop } from './views.js';
import { crosDesktop } from './cros-screen.js';
import { windowsAround, windowsIn } from './dom.js';

export const PANIC_ACTIONS = [
  { id: 'hide', label: 'Hide the screen', desc: 'Covers the page with a blank screen, silences media and swaps the tab title and icon. Press the key again to come back.' },
  { id: 'close', label: 'Close the tab', desc: 'Closes this tab. Browsers only let a page close a tab that a page opened (such as the about:blank or blob: tab); otherwise the tab is blanked instead.' },
  { id: 'leave', label: 'Go to another page', desc: 'Replaces this tab with the page you choose below.' },
];
export const DEFAULT_PANIC = Object.freeze({ on: false, combo: 'Alt+Shift+KeyX', action: 'hide', url: '', silence: true, backup: false, backupCombo: 'Alt+Shift+KeyC' });
export const panicRecording = { on: false }; // true while Settings is capturing a new shortcut

const MODS = ['Ctrl', 'Alt', 'Shift', 'Meta'];
const MOD_CODES = new Set(['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight']);
const BLANK_ICON = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>')}`;

const isFnKey = (code) => /^F([1-9]|1[0-2])$/.test(code);

/** A shortcut must include Ctrl, Alt or Meta (or be an F key), so it can never fire while you are typing. */
export function validCombo(combo) {
  if (typeof combo !== 'string') return false;
  const parts = combo.split('+');
  const key = parts.pop();
  if (!key || !/^[A-Za-z0-9]{1,12}$/.test(key) || parts.some((p) => !MODS.includes(p)) || new Set(parts).size !== parts.length) return false;
  return isFnKey(key) || parts.some((p) => p !== 'Shift');
}

export function comboFromEvent(e) {
  if (!e.code || MOD_CODES.has(e.code)) return null;
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta'].filter(Boolean);
  const combo = [...mods, e.code].join('+');
  return validCombo(combo) ? combo : null;
}

export const comboLabel = (combo) => String(combo).split('+').map((p) => p.replace(/^Key/, '').replace(/^Digit/, '')).join('+');

/** Only http(s) pages and about:blank may be used as the "go to" page. */
export const validLeaveUrl = (v) => typeof v === 'string' && (v.trim() === 'about:blank' || /^https?:[/][/][^\s]+$/i.test(v.trim()));

export function normalizePanic(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  return {
    on: Boolean(c.on),
    combo: validCombo(c.combo) ? c.combo : DEFAULT_PANIC.combo,
    action: PANIC_ACTIONS.some((a) => a.id === c.action) ? c.action : 'hide',
    url: validLeaveUrl(c.url) ? c.url.trim() : '',
    silence: c.silence !== false,
    backup: Boolean(c.backup),
    backupCombo: validCombo(c.backupCombo) ? c.backupCombo : DEFAULT_PANIC.backupCombo,
  };
}
export const panicConfig = () => normalizePanic(prefs.get('panic.config'));
/** The keys in use: a website's page passes these on instead of keeping them (proxy/runtime.js). */
export const panicKeys = () => { const c = panicConfig(); return [c.on && c.combo, c.backup && c.backupCombo].filter(Boolean); };

// ------------------------------------------------------------------ hiding the screen
let cover = null;
let paused = [];

/** Whether a panic screen covers this page: its own, or the one of a page around it. */
export const isHidden = () => [...windowsAround()].some((w) => w.document.getElementById('awx-panic'));

/** Covers the page: look 'blank' is a white screen, 'cros' the backup key's Chromebook-style desktop. */
export function hideScreen({ silence = true, look = 'blank' } = {}) {
  if (cover) { if (cover.dataset.look !== look) setLook(look); return; } // the other key's screen swaps in place, so the page never shows
  cover = document.createElement('div');
  cover.id = 'awx-panic';
  cover.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#fff;cursor:default';
  document.documentElement.appendChild(cover);
  setLook(look);
  if (document.body) document.body.inert = true;
  window.dispatchEvent(new CustomEvent('awx:panic', { detail: { hidden: true } })); // live events stop at once
  if (silence) {
    for (const w of windowsIn(window)) {
      for (const m of w.document.querySelectorAll('video, audio')) if (!m.paused) { paused.push(m); m.pause(); }
      w.__awxPages?.pause(); // websites (proxy/runtime.js)
    }
  }
  const c = cloakConfig();
  setCloakOverride({ title: (c.on && c.title) || 'New Tab', href: (c.on && c.href) || BLANK_ICON });
}

function setLook(look) {
  cover.dataset.look = look;
  if (look === 'cros') {
    cover.removeAttribute('aria-hidden'); // its launcher can be used
    cover.replaceChildren(crosDesktop());
    Promise.resolve(cover.requestFullscreen?.()).catch(() => {}); // hides the browser's bars, even over a full-screen game; refused without a key press
  } else {
    cover.setAttribute('aria-hidden', 'true');
    cover.replaceChildren();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); // full screen shows above any z-index
  }
}

export function showScreen() {
  if (!cover) return;
  cover.remove(); // leaves full screen too, when the cover had it
  cover = null;
  if (document.body) document.body.inert = false;
  window.dispatchEvent(new CustomEvent('awx:panic', { detail: { hidden: false } }));
  for (const m of paused) if (m.isConnected) { try { m.play()?.catch(() => {}); } catch { /* ignore */ } } // what left the page meanwhile, no key would find again
  paused = [];
  for (const w of windowsIn(window)) w.__awxPages?.play();
  setCloakOverride(null);
}

/** The key whose screen is up brings the page back; the other key swaps screens. */
const toggleScreen = (look, silence) => (cover?.dataset.look === look ? showScreen() : hideScreen({ silence, look }));

/** What a key ('panic' or 'backup') does. Runs in the page in charge of the tab; frames hand over to it. */
export function runPanic(key = 'panic') {
  const cfg = panicConfig();
  if (key === 'backup') { if (cfg.backup) toggleScreen('cros', cfg.silence); return; }
  if (!cfg.on) return;
  if (cfg.action === 'hide') { toggleScreen('blank', cfg.silence); return; }
  hideScreen({ silence: cfg.silence }); // blank the screen at once, whatever happens next
  forgetView(); // an OS opened in place at the XDS address must not come back if this tab returns there
  // Close or leave the tab itself: inside the about:blank or blob: tab cloak that is the page around this one.
  const tab = isTop ? window.top : window;
  if (cfg.action === 'close') {
    tab.close();
    setTimeout(() => { if (!tab.closed) tab.location.replace('about:blank'); }, 150);
  } else tab.location.replace(cfg.url || 'about:blank');
}

/** Called from any frame: the page in charge of the tab does the work, so the whole OS goes blank, not one app. */
export function triggerPanic(key) {
  for (let w = window; w !== w.parent;) {
    try { w = w.parent; if (typeof w.__awxPanic === 'function') { w.__awxPanic(key); return; } } catch { break; /* cross-origin parent */ }
  }
  runPanic(key);
}

/** Keydown handler. A website's page passes its keys on to it (proxy/runtime.js). */
export function panicKeyHandler(e) {
  if (panicRecording.on || e.repeat) return;
  const cfg = panicConfig();
  const combo = comboFromEvent(e);
  const key = cfg.on && combo === cfg.combo ? 'panic' : cfg.backup && combo === cfg.backupCombo ? 'backup' : null;
  if (!key) return;
  e.preventDefault();
  e.stopPropagation();
  triggerPanic(key);
}

let started = false;
export function initPanic() {
  if (started) return;
  started = true;
  if (isTop) window.__awxPanic = runPanic;
  window.addEventListener('keydown', panicKeyHandler, true);
}
