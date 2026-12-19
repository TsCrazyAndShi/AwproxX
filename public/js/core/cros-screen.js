/* The backup key's screen: a desktop in the style of a Chromebook (wallpaper, shelf, launcher, date, clock, Wi-Fi and
 * battery), drawn from our own icons, colors and wallpaper. No Google logos or artwork. It is made for a glance: the
 * launcher opens and closes, the apps do nothing. */
import { h } from './dom.js';
import { icon } from './icons.js';

// [name, icon, color]. The first seven sit on the shelf; the launcher shows them all.
const APPS = [
  ['Browser', 'globe', '#3b82f6'], ['Files', 'folder', '#0ea5a4'], ['Text', 'note', '#6366f1'], ['Mail', 'message', '#ef4444'],
  ['Videos', 'play', '#f97316'], ['Camera', 'camera', '#64748b'], ['Settings', 'settings', '#475569'],
  ['Calculator', 'calculator', '#f59e0b'], ['Gallery', 'image', '#a855f7'], ['Canvas', 'palette', '#ec4899'], ['Store', 'store', '#22c55e'],
  ['Clock', 'clock', '#0ea5e9'], ['Explore', 'compass', '#14b8a6'], ['Screencast', 'video', '#f43f5e'], ['Terminal', 'terminal', '#334155'],
];
const SHELF = 7;
const CLOCK = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' });

const CSS = `
.cros{position:absolute;inset:0;overflow:hidden;color:#fff;font:13px/1.3 "Google Sans",Roboto,"Segoe UI",system-ui,sans-serif;-webkit-user-select:none;user-select:none;
  background:radial-gradient(55% 45% at 20% 105%,#ff9e7a,transparent 70%),radial-gradient(60% 55% at 82% 100%,#8b6cf0,transparent 70%),radial-gradient(85% 65% at 50% -15%,#86c8f7,transparent 70%),linear-gradient(#2a3d78,#141d3a)}
.cros button{font:inherit;color:inherit;border:0;background:none;padding:0;margin:0;cursor:default}
.cros-shelf{position:absolute;left:0;right:0;bottom:0;height:48px;display:flex;align-items:center;padding:0 8px;background:rgba(18,20,28,.5);-webkit-backdrop-filter:blur(24px);backdrop-filter:blur(24px)}
.cros-launcher{width:40px;height:40px;border-radius:50%;display:grid;place-items:center}
.cros-launcher::before{content:"";width:12px;height:12px;border:2px solid #fff;border-radius:50%}
.cros-launcher:hover,.cros-app:hover{background:rgba(255,255,255,.1)}
.cros-apps{position:absolute;left:50%;transform:translateX(-50%);display:flex;gap:2px}
.cros-app{position:relative;width:44px;height:44px;border-radius:50%;display:grid;place-items:center}
.cros-ico{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;box-shadow:0 1px 3px rgba(0,0,0,.3)}
.cros-ico .icon{width:20px;height:20px;fill:none;stroke:#fff;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.cros-app.run::after{content:"";position:absolute;bottom:1px;left:calc(50% - 2px);width:4px;height:4px;border-radius:50%;background:#fff}
.cros-tray{margin-left:auto;display:flex;gap:6px}
.cros-pill{height:32px;padding:0 12px;border-radius:16px;display:flex;align-items:center;gap:8px;background:rgba(255,255,255,.1);font-weight:500}
.cros-pill svg{width:16px;height:16px;fill:#fff}
.cros-bubble{position:absolute;left:8px;bottom:56px;width:min(474px,calc(100% - 16px));box-sizing:border-box;padding:16px;border-radius:20px;background:rgba(30,32,40,.85);-webkit-backdrop-filter:blur(30px);backdrop-filter:blur(30px);box-shadow:0 12px 40px rgba(0,0,0,.4)}
.cros-search{display:block;width:100%;box-sizing:border-box;height:40px;border:0;border-radius:20px;padding:0 16px;background:rgba(255,255,255,.1);color:#fff;font:inherit;outline:none}
.cros-search::placeholder{color:rgba(255,255,255,.65)}
.cros-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:12px 4px;margin-top:20px}
.cros-grid .cros-app{width:auto;height:auto;border-radius:12px;padding:8px 2px;display:flex;flex-direction:column;align-items:center;gap:6px}
.cros-name{font-size:12px;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}`;

const app = ([name, glyph, color], label = false) => h('button', { class: 'cros-app', type: 'button', title: name, 'aria-label': name },
  h('span', { class: 'cros-ico', style: { background: color } }, icon(glyph)), label && h('span', { class: 'cros-name' }, name));

// Filled glyphs in the system tray's style: a Wi-Fi wedge and an upright battery.
const glyph = (d) => h('svg', { viewBox: '0 0 20 20', 'aria-hidden': 'true' }, h('path', { d }));
const WIFI = 'M10 17.5 1.2 7.4a13.5 13.5 0 0 1 17.6 0z';
const BATTERY = 'M8.5 2h3v1.5h1A1.5 1.5 0 0 1 14 5v11.5a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 6 16.5V5a1.5 1.5 0 0 1 1.5-1.5h1z';

export function crosDesktop() {
  const search = h('input', { class: 'cros-search', placeholder: 'Search your device, apps, settings, web...', 'aria-label': 'Search', spellcheck: 'false', autocomplete: 'off' });
  const bubble = h('div', { class: 'cros-bubble', hidden: true }, search, h('div', { class: 'cros-grid' }, APPS.map((a) => app(a, true))));
  const shelfApps = APPS.slice(0, SHELF).map((a) => app(a));
  shelfApps[0].classList.add('run'); // the browser shows as open, as if its window were minimized
  const time = h('span', { class: 'cros-time' });
  const date = h('span', { class: 'cros-pill cros-date' });
  const root = h('div', { class: 'cros', onclick: (e) => {
    if (e.target.closest('.cros-launcher')) { bubble.hidden = !bubble.hidden; if (!bubble.hidden) search.focus(); } else if (!bubble.contains(e.target)) bubble.hidden = true;
  } },
  h('style', {}, CSS),
  bubble,
  h('div', { class: 'cros-shelf' },
    h('button', { class: 'cros-launcher', type: 'button', title: 'Launcher', 'aria-label': 'Launcher' }),
    h('div', { class: 'cros-apps' }, shelfApps),
    h('div', { class: 'cros-tray' }, date, h('span', { class: 'cros-pill' }, time, glyph(WIFI), glyph(BATTERY)))));

  const tick = () => {
    const now = new Date();
    time.textContent = CLOCK.formatToParts(now).filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim(); // "3:42", no AM/PM
    date.textContent = now.toLocaleDateString([], { month: 'short', day: 'numeric' });
  };
  tick();
  const timer = setInterval(() => (root.isConnected ? tick() : clearInterval(timer)), 1000);
  return root;
}
