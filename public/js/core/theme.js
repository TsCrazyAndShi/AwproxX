/* Applies appearance, performance and locale preferences to the document. */
import { prefs } from './prefs.js';
import { glyphIconSvg, svgDataUrl, setFavicon } from './brand.js';
import { initCloak, cloakActive } from './cloak.js';
import { initPanic } from './panic.js';
import { registerCloakSync, registerSettingsSync } from './sync-data.js';
import { isTop } from './views.js';

let started = false;

export function locale() {
  const v = prefs.get('appearance.locale');
  if (v !== 'auto') return v;
  try { return Intl.getCanonicalLocales(navigator.language)[0]; } catch { return undefined; /* "en-US@posix", on some Linux: as the browser likes it */ }
}

export function formatTime(date = new Date(), { seconds = false } = {}) {
  return date.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit', second: seconds ? '2-digit' : undefined, hour12: !prefs.get('appearance.clock24') });
}

export function formatDate(date = new Date(), options = { weekday: 'long', month: 'long', day: 'numeric' }) {
  return date.toLocaleDateString(locale(), options);
}

export function initTheme() {
  if (started) return;
  started = true;
  const root = document.documentElement;
  const osReduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');

  prefs.watch(['appearance.theme', 'appearance.accent'], (theme, accent) => {
    root.dataset.theme = theme;
    root.dataset.accent = accent;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = theme === 'light' ? '#f4f5f9' : '#111923';
  });
  prefs.watch(['appearance.glass', 'performance.lowPower'], (glass, low) => {
    root.classList.toggle('no-glass', !glass || low);
  });
  const motion = () => {
    // AWprox's own switches (Animations, Low power, Epilepsy mode). The loading animations follow only these (motion-off):
    // the owner's own PC tells every page to reduce motion, and they still want to see things load.
    const appOff = !prefs.get('appearance.animations') || prefs.get('performance.lowPower') || prefs.get('events.epilepsy');
    root.classList.toggle('reduce-motion', Boolean(appOff || osReduce?.matches));
    root.classList.toggle('motion-off', Boolean(appOff));
  };
  prefs.watch(['appearance.animations', 'performance.lowPower', 'events.epilepsy'], motion);
  osReduce?.addEventListener?.('change', motion);
  prefs.watch('performance.lowPower', (v) => root.classList.toggle('low-power', v));
  prefs.watch('appearance.fontScale', (v) => root.style.setProperty('--font-scale', String(v / 100)));
  initCloak();
  initPanic();
  if (window.top === window) { registerCloakSync(); registerSettingsSync(); }
  // Live staff events: one connection per tab, opened when the page is idle so it never slows the proxy down.
  if (isTop) {
    const go = () => import('./live.js').then((m) => m.startLive()).catch(() => {});
    if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 2500 }); else setTimeout(go, 1200);
  }
  prefs.watch('appearance.locale', () => {
    root.lang = locale().split('-')[0];
  });
  prefs.watch('performance.fps', (on) => setFpsCounter(on));
}

// ------------------------------------------------------------------ tab appearance (title, icon)
let mirror = { title: '', icon: '' };

/** Keeps the browser tab title/icon in sync with settings. Call setMirror() from the browser UI. */
export function initTabAppearance({ defaultTitle = 'AWprox' } = {}) {
  const apply = () => {
    if (cloakActive()) return; // Tab cloak (Settings > Tab cloak) wins while it is on
    const mirrorOn = prefs.get('browser.tabMirror');
    if (mirrorOn && (mirror.title || mirror.icon)) {
      document.title = mirror.title || defaultTitle;
      if (mirror.icon) setFavicon(mirror.icon);
      return;
    }
    document.title = prefs.get('browser.tabTitle').trim() || defaultTitle;
    setFavicon(svgDataUrl(glyphIconSvg(prefs.get('browser.tabIcon'))));
  };
  prefs.watch(['browser.tabMirror', 'browser.tabTitle', 'browser.tabIcon', 'cloak.config'], apply);
  return {
    setMirror(title, icon) {
      mirror = { title: title || '', icon: icon || '' };
      apply();
    },
  };
}

// ------------------------------------------------------------------ fps counter
let fpsEl = null;
let fpsRaf = 0;

function setFpsCounter(on) {
  if (!on) {
    cancelAnimationFrame(fpsRaf);
    fpsEl?.remove();
    fpsEl = null;
    return;
  }
  if (fpsEl) return;
  fpsEl = document.createElement('div');
  fpsEl.setAttribute('aria-hidden', 'true');
  fpsEl.style.cssText = 'position:fixed;top:6px;right:8px;z-index:99999;padding:2px 7px;border-radius:6px;background:rgba(0,0,0,.7);color:#7dffb0;font:600 11px ui-monospace,monospace;pointer-events:none';
  document.body.appendChild(fpsEl);
  let frames = 0;
  let last = performance.now();
  const loop = (now) => {
    frames++;
    if (now - last >= 500) {
      fpsEl.textContent = `${Math.round((frames * 1000) / (now - last))} FPS`;
      frames = 0;
      last = now;
    }
    fpsRaf = requestAnimationFrame(loop);
  };
  fpsRaf = requestAnimationFrame(loop);
}
