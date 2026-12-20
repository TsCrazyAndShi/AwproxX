/* The backup key's screen: a desktop in the style of a Chromebook (wallpaper, shelf, launcher, date, clock, Wi-Fi and
 * battery), drawn from our own icons, colors and wallpaper, plus Chromium's own logo for the first app (BSD-3, see
 * THIRD_PARTY_NOTICES.md). No Google logos or artwork. It is made for a glance: the launcher opens and closes, the apps
 * do nothing. */
import { h } from './dom.js';
import { icon } from './icons.js';

/* chromium/src chrome/app/theme/chromium/product_logo.svg
 *
 * Copyright 2015 The Chromium Authors
 *
 * Redistribution and use in source and binary forms, with or without
 * modification, are permitted provided that the following conditions are
 * met:
 *
 *    * Redistributions of source code must retain the above copyright
 * notice, this list of conditions and the following disclaimer.
 *    * Redistributions in binary form must reproduce the above
 * copyright notice, this list of conditions and the following disclaimer
 * in the documentation and/or other materials provided with the
 * distribution.
 *    * Neither the name of Google LLC nor the names of its
 * contributors may be used to endorse or promote products derived from
 * this software without specific prior written permission.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
 * "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
 * LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
 * A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
 * OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
 * SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
 * LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
 * DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
 * THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
 * (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
const CHROMIUM_LOGO = '<svg viewBox="0 0 256 256" fill="none" xmlns="http://www.w3.org/2000/svg"><g clip-path="url(#a)"><path d="M128 191.995c35.346 0 64-28.654 64-64 0-35.347-28.654-64-64-64-35.346 0-64 28.654-64 64 0 35.346 28.654 64 64 64Z" fill="#fff"/><path d="M96.01 183.41a63.681 63.681 0 0 1-23.42-23.43l-.007.004-55.425-96a128.027 128.027 0 0 0 110.841 192.018l55.436-96.018a63.985 63.985 0 0 1-16.465 18.775 64.007 64.007 0 0 1-70.96 4.651Z" fill="#669DF6"/><path d="M191.991 127.984a63.683 63.683 0 0 1-8.581 31.996l.007.004-55.426 96a128.029 128.029 0 0 0 110.872-192H127.991a64 64 0 0 1 64 64Z" fill="#AECBFA"/><path d="M128 180c28.719 0 52-23.281 52-52s-23.281-52-52-52-52 23.281-52 52 23.281 52 52 52Z" fill="#1A73E8"/><path d="M95.99 72.59a63.684 63.684 0 0 1 32.001-8.566v-.008h110.851A128.035 128.035 0 0 0 127.991.026 128.028 128.028 0 0 0 17.13 63.999l55.436 96.018a64.003 64.003 0 0 1 4.65-70.961A64 64 0 0 1 95.991 72.59Z" fill="#1967D2"/></g><defs><clipPath id="a"><path fill="#fff" d="M0 0h256v256H0z"/></clipPath></defs></svg>';
const CHROMIUM_SRC = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(CHROMIUM_LOGO);

// [name, icon, color]. The first seven sit on the shelf; the launcher shows them all. Chromium has no color: its logo is the tile.
const APPS = [
  ['Chromium', 'chromium', null], ['Files', 'folder', '#0ea5a4'], ['Text', 'note', '#6366f1'], ['Mail', 'message', '#ef4444'],
  ['Videos', 'play', '#f97316'], ['Camera', 'camera', '#64748b'], ['Settings', 'settings', '#475569'],
  ['Calculator', 'calculator', '#f59e0b'], ['Gallery', 'image', '#a855f7'], ['Canvas', 'palette', '#ec4899'], ['Store', 'store', '#22c55e'],
  ['Clock', 'clock', '#0ea5e9'], ['Explore', 'compass', '#14b8a6'], ['Screencast', 'video', '#f43f5e'], ['Terminal', 'terminal', '#334155'],
];
const SHELF = 7;
const CLOCK = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' });

// Dark is the default; the light palette swaps the variables. Our own rules for pills sit under ".cros" so they beat the button reset.
const CSS = `
.cros{--shelf:rgba(46,49,55,.9);--pill:rgba(92,95,94,.5);--text:#e3e3e3;--text2:#c4c7c5;--today:#a8c7fa;--ontoday:#041e49;--focus:#a8c7fa;
  position:absolute;inset:0;overflow:hidden;color:var(--text);font:13px/1.3 "Google Sans",Roboto,"Segoe UI",system-ui,sans-serif;-webkit-user-select:none;user-select:none;
  background:radial-gradient(55% 45% at 20% 105%,#ff9e7a,transparent 70%),radial-gradient(60% 55% at 82% 100%,#8b6cf0,transparent 70%),radial-gradient(85% 65% at 50% -15%,#86c8f7,transparent 70%),linear-gradient(#2a3d78,#141d3a)}
@media (prefers-color-scheme:light){.cros{--shelf:rgba(226,234,246,.9);--pill:rgba(250,253,251,.6);--text:#1f1f1f;--text2:#444746;--today:#0b57d0;--ontoday:#fff;--focus:#0b57d0}}
.cros button{font:inherit;color:inherit;border:0;background:none;padding:0;margin:0;cursor:default}
.cros-shelf{position:absolute;left:0;right:0;bottom:0;height:48px;display:flex;align-items:center;background:var(--shelf);-webkit-backdrop-filter:blur(30px);backdrop-filter:blur(30px)}
.cros-launcher{width:36px;height:36px;margin-left:6px;border-radius:50%;display:grid;place-items:center}
.cros-launcher::before{content:"";box-sizing:border-box;width:14px;height:14px;border:1.5px solid var(--text);border-radius:50%}
.cros-launcher:hover,.cros-app:hover{background:var(--pill)}
.cros-apps{position:absolute;left:50%;transform:translateX(-50%);display:flex;gap:8px}
.cros-app{position:relative;width:48px;height:48px;border-radius:12px;display:grid;place-items:center}
.cros-ico{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;box-shadow:0 1px 3px rgba(0,0,0,.3)}
.cros-ico.logo{box-shadow:none}
.cros-ico img{width:36px;height:36px}
.cros-ico .icon{width:20px;height:20px;fill:none;stroke:#fff;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.cros-app.run::after{content:"";position:absolute;bottom:2px;left:calc(50% - 3px);width:6px;height:2px;border-radius:1px;background:var(--text2)}
.cros-tray{position:absolute;right:6px;display:flex;gap:4px}
.cros .cros-pill{height:32px;padding:0 10px;display:flex;align-items:center;gap:6px;background:var(--pill);font-size:14px;font-weight:500}
.cros .cros-date{border-radius:16px 4px 4px 16px}
.cros .cros-sys{border-radius:4px 16px 16px 4px}
.cros .cros-pill.on{background:#a8c7fa;color:#041e49}
.cros-pill svg{width:16px;height:16px;fill:currentColor}
.cros:focus{outline:none}
.cros :focus-visible:not(.cros-search){outline:2px solid var(--focus);outline-offset:2px}
.cros [hidden]{display:none!important}
.cros-bubble{position:absolute;left:8px;bottom:56px;width:640px;max-width:calc(100% - 16px);height:min(688px,calc(100% - 72px));box-sizing:border-box;padding:0 16px;display:flex;flex-direction:column;border-radius:20px;background:var(--shelf);-webkit-backdrop-filter:blur(30px);backdrop-filter:blur(30px);box-shadow:0 12px 40px rgba(0,0,0,.4)}
@media (max-width:1199px){.cros-bubble{width:544px}}
.cros-sbox{flex:none;height:48px;display:flex;align-items:center;gap:12px;border-bottom:1px solid var(--pill)}
.cros-sbox .icon{flex:none;width:20px;height:20px;fill:none;stroke:var(--text2);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.cros-search{flex:1;min-width:0;height:100%;border:0;padding:0;background:none;color:var(--text);font:inherit;font-size:14px;outline:none}
.cros-search::placeholder{color:var(--text2)}
.cros-grid{flex:1;min-height:0;overflow-y:auto;display:grid;grid-template-columns:repeat(5,minmax(0,96px));justify-content:space-between;align-content:start;gap:8px 0;padding:16px 0}
.cros-grid .cros-app{width:96px;height:120px;border-radius:12px;padding:8px 0;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:8px}
.cros-grid .cros-ico,.cros-grid .cros-ico img{width:64px;height:64px}
.cros-grid .cros-ico .icon{width:36px;height:36px}
.cros-name{font-size:13px;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.cros-bubble.cros-qs{left:auto;right:8px;width:400px;height:auto;max-height:calc(100% - 72px);overflow-y:auto;padding:16px;gap:8px;border-radius:24px}
.cros-tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.cros .cros-tile{height:64px;box-sizing:border-box;min-width:0;padding:0 4px;border-radius:16px;background:var(--pill);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center}
.cros .cros-tile.wide{grid-column:span 2;flex-direction:row;gap:10px;padding:0 12px;text-align:left}
.cros .cros-tile[aria-pressed=true]{background:#a8c7fa;color:#041e49}
.cros-tile-text{display:flex;flex-direction:column;min-width:0;flex:1}
.cros-tile:not(.wide) .cros-tile-text{flex:none}
.cros-tile-label{font-size:12px;line-height:1.1;font-weight:500}
.cros-tile.wide .cros-tile-label{font-size:14px}
.cros-tile-sub{font-size:12px;opacity:.8;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.cros-qs .icon,.cros-cal .icon{flex:none;width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.cros-slidewrap{flex:none;height:32px;display:flex;align-items:center;gap:8px}
.cros-slidewrap>.icon{width:16px;height:16px;color:var(--text2)}
.cros-slidebar{position:relative;flex:1;height:32px}
.cros-track{position:absolute;left:0;right:0;top:14px;height:4px;border-radius:2px;background:var(--pill)}
.cros-fill{position:absolute;left:0;top:0;height:32px;width:max(32px,var(--v));border-radius:16px;background:#a8c7fa}
.cros-slidebar .icon{position:absolute;left:6px;top:6px;stroke:#041e49;pointer-events:none}
.cros-slider{-webkit-appearance:none;appearance:none;position:relative;display:block;width:100%;height:32px;margin:0;background:none;outline:none}
.cros-slider::-webkit-slider-runnable-track{height:32px;background:none}
.cros-slider::-webkit-slider-thumb{-webkit-appearance:none;width:0;height:32px}
.cros-slider::-moz-range-track{background:none}
.cros-slider::-moz-range-thumb{width:0;border:0}
.cros-qsfoot{flex:none;display:flex;align-items:center;gap:8px;margin-top:8px}
.cros .cros-power{border-radius:16px;padding:0 8px;gap:2px}
.cros-power .icon:last-child{width:16px;height:16px}
.cros-battery{margin-left:auto;font-size:13px;color:var(--text2)}
.cros .cros-round{width:32px;height:32px;border-radius:50%;background:var(--pill);display:grid;place-items:center}
.cros-bubble.cros-cal{left:auto;right:8px;width:400px;height:auto;max-height:calc(100% - 72px);overflow-y:auto;padding:20px;border-radius:24px}
.cros-cal-head{display:flex;align-items:center;gap:8px;height:32px}
.cros-cal-title{flex:1;font-size:16px;font-weight:500}
.cros .cros-today{height:32px;padding:0 12px;border-radius:16px;background:var(--pill);font-size:13px;font-weight:500}
.cros-cal .cros-round.up .icon{transform:rotate(-90deg)}
.cros-cal .cros-round.down .icon{transform:rotate(90deg)}
.cros-week,.cros-days{display:grid;grid-template-columns:repeat(7,1fr);text-align:center}
.cros-week{margin-top:12px;color:var(--text2);font-size:12px;font-weight:500}
.cros-week span,.cros-days span{height:40px;display:grid;place-items:center;font-size:14px}
.cros-days .today{width:32px;height:32px;margin:4px auto;border-radius:50%;background:var(--today);color:var(--ontoday);font-weight:500}`;
const HINTS = ['shortcuts', 'tabs', 'settings', 'images'];

const app = ([name, glyph, color], label = false) => h('button', { class: 'cros-app', type: 'button', title: name, 'aria-label': name },
  h('span', { class: ['cros-ico', !color && 'logo'], style: color && { background: color } }, color ? icon(glyph) : h('img', { src: CHROMIUM_SRC, alt: '', width: 36, height: 36 })),
  label && h('span', { class: 'cros-name' }, name));

// Filled glyphs in the system tray's style: a Wi-Fi wedge and an upright battery.
const glyph = (d) => h('svg', { viewBox: '0 0 20 20', 'aria-hidden': 'true' }, h('path', { d }));
const WIFI = 'M10 17.5 1.2 7.4a13.5 13.5 0 0 1 17.6 0z';
// Stroked glyphs in the house icon style, for the two shapes icons.js lacks.
const line = (d) => h('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' }, h('path', { d }));
const BLUETOOTH = 'm7 7 10 10-5 5V2l5 5L7 17';
const CHEVRON = 'm9 6 6 6-6 6';
const BATTERY = 'M8.5 2h3v1.5h1A1.5 1.5 0 0 1 14 5v11.5a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 6 16.5V5a1.5 1.5 0 0 1 1.5-1.5h1z';

const hm = (s) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
// Footer text of Quick Settings. Without data (no Battery API) or when full, it reads "Battery full".
export function batteryLabel({ level, charging, chargingTime, dischargingTime } = {}) {
  if (level == null || level >= 1) return 'Battery full';
  const t = charging ? chargingTime : dischargingTime;
  return `${Math.round(level * 100)}%${t > 0 && t < Infinity ? ` - ${hm(t)} ${charging ? 'until full' : 'left'}` : ''}`;
}

// A Quick Settings tile. With a sublabel (even an empty one) it is wide and gets a drill-in chevron; a click toggles it, nothing else happens.
const tile = (label, ico, sub, on = false) => h('button', { class: ['cros-tile', sub != null && 'wide'], type: 'button', 'aria-pressed': String(on),
  onclick: (e) => { const b = e.currentTarget; b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); } },
  ico, h('span', { class: 'cros-tile-text' }, h('span', { class: 'cros-tile-label' }, label), sub && h('span', { class: 'cros-tile-sub' }, sub)), sub != null && line(CHEVRON));

// A thick fill to the value with the icon inside it, a thin track for the rest, then a decoy button and chevron like ChromeOS's.
const slider = (label, name, value, [sideIcon, sideLabel]) => {
  const input = h('input', { class: 'cros-slider', type: 'range', min: 0, max: 100, value, 'aria-label': label, oninput: () => bar.style.setProperty('--v', `${input.value}%`) });
  const bar = h('div', { class: 'cros-slidebar', style: { '--v': `${value}%` } }, h('span', { class: 'cros-track' }), h('span', { class: 'cros-fill' }), input, icon(name));
  return h('div', { class: 'cros-slidewrap' }, bar, h('button', { class: 'cros-round', type: 'button', title: sideLabel, 'aria-label': sideLabel }, icon(sideIcon)), line(CHEVRON));
};

export function crosDesktop() {
  const tiles = APPS.map((a) => app(a, true));
  const search = h('input', { class: 'cros-search', placeholder: `Search your ${HINTS[Math.floor(Math.random() * HINTS.length)]}, files, apps, and more...`, 'aria-label': 'Search', spellcheck: 'false', autocomplete: 'off',
    oninput: () => { const q = search.value.trim().toLowerCase(); tiles.forEach((t, i) => { t.hidden = !APPS[i][0].toLowerCase().includes(q); }); } });
  const bubble = h('div', { class: 'cros-bubble', 'data-panel': 'launcher', hidden: true }, h('div', { class: 'cros-sbox' }, icon('search'), search), h('div', { class: 'cros-grid' }, tiles));
  const batteryText = h('span', { class: 'cros-battery' }, batteryLabel());
  const shelfBattery = glyph(BATTERY); // dim body, with a copy on top that is clipped to the charge level
  shelfBattery.firstChild.setAttribute('opacity', '.4');
  const charge = h('path', { d: BATTERY });
  shelfBattery.append(charge);
  const qs = h('div', { class: 'cros-bubble cros-qs', 'data-panel': 'qs', hidden: true },
    h('div', { class: 'cros-tiles' }, tile('Wi-Fi', icon('wifi'), 'Strong', true), tile('Screen capture', icon('camera')), tile('Do Not Disturb', icon('bell-off')),
      tile('Bluetooth', line(BLUETOOTH), 'On', true), tile('Cast screen', icon('cast'), 'Devices available'), tile('Focus', icon('moon'), ''), tile('Keyboard', icon('keyboard'), 'US')),
    slider('Volume', 'volume', 60, ['sliders', 'Audio settings']), slider('Brightness', 'sun', 80, ['moon', 'Night Light']),
    h('div', { class: 'cros-qsfoot' },
      h('button', { class: 'cros-pill cros-power', type: 'button', title: 'Power', 'aria-label': 'Power' }, icon('power'), icon('chevron-down')),
      batteryText,
      h('button', { class: 'cros-round', type: 'button', title: 'Settings', 'aria-label': 'Settings' }, icon('settings'))));
  // The calendar: render() rebuilds the day cells for the month starting at the Date it is given.
  const calTitle = h('span', { class: 'cros-cal-title' });
  const days = h('div', { class: 'cros-days' });
  let month;
  const render = (m) => {
    month = m;
    calTitle.textContent = m.toLocaleDateString([], { month: 'long', year: 'numeric' });
    const now = new Date(), isNow = now.getFullYear() === m.getFullYear() && now.getMonth() === m.getMonth();
    const count = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
    days.replaceChildren(...Array.from({ length: m.getDay() }, () => h('span', { class: 'blank' })),
      ...Array.from({ length: count }, (_, i) => { const today = isNow && i + 1 === now.getDate(); return h('span', { class: ['day', today && 'today'], 'aria-current': today && 'date' }, String(i + 1)); }));
  };
  const step = (n) => () => render(new Date(month.getFullYear(), month.getMonth() + n, 1));
  const thisMonth = () => { const n = new Date(); render(new Date(n.getFullYear(), n.getMonth(), 1)); };
  const WEEKDAY = new Intl.DateTimeFormat([], { weekday: 'narrow' });
  const cal = h('div', { class: 'cros-bubble cros-cal', 'data-panel': 'cal', hidden: true },
    h('div', { class: 'cros-cal-head' }, calTitle, h('button', { class: 'cros-today', type: 'button', onclick: thisMonth }, 'Today'),
      h('button', { class: 'cros-round up', type: 'button', title: 'Previous month', 'aria-label': 'Previous month', onclick: step(-1) }, line(CHEVRON)),
      h('button', { class: 'cros-round down', type: 'button', title: 'Next month', 'aria-label': 'Next month', onclick: step(1) }, line(CHEVRON))),
    h('div', { class: 'cros-week' }, Array.from({ length: 7 }, (_, i) => h('span', {}, WEEKDAY.format(new Date(2023, 0, 1 + i))))), // 1 Jan 2023 is a Sunday
    days);
  const shelfApps = APPS.slice(0, SHELF).map((a) => app(a));
  shelfApps[0].classList.add('run'); // the browser shows as open, as if its window were minimized
  const time = h('span', { class: 'cros-time' });
  const date = h('button', { class: 'cros-pill cros-date', 'data-opens': 'cal', 'aria-expanded': 'false', type: 'button' });
  // tabindex: a click on the screen focuses it, so focus stays on the cover and not on the inert page behind.
  // Panels are the [data-panel] elements; a button with data-opens toggles its panel. One is open at a time.
  const root = h('div', { class: 'cros', tabindex: '-1', onclick: (e) => {
    const opener = e.target.closest('[data-opens]');
    if (opener) setPanel(root.querySelector(`[data-panel="${opener.dataset.opens}"]`).hidden ? opener.dataset.opens : null);
    else if (!e.target.closest('[data-panel]') || e.target.closest('.cros-grid .cros-app')) setPanel(null); // the wallpaper, or an app starting
  } },
  h('style', {}, CSS),
  bubble,
  qs,
  cal,
  h('div', { class: 'cros-shelf' },
    h('button', { class: 'cros-launcher', 'data-opens': 'launcher', 'aria-expanded': 'false', type: 'button', title: 'Launcher', 'aria-label': 'Launcher' }),
    h('div', { class: 'cros-apps' }, shelfApps),
    h('div', { class: 'cros-tray' }, date, h('button', { class: 'cros-pill cros-sys', 'data-opens': 'qs', 'aria-expanded': 'false', type: 'button' }, time, glyph(WIFI), shelfBattery))));

  const tick = () => {
    const now = new Date();
    time.textContent = CLOCK.formatToParts(now).filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim(); // "3:42", no AM/PM
    date.textContent = now.toLocaleDateString([], { month: 'short', day: 'numeric' });
    batteryText.textContent = batteryLabel(battery);
    charge.style.clipPath = `inset(${Math.round(100 - (battery?.level ?? 1) * 100)}% 0 0 0)`;
  };
  const setPanel = (name) => {
    const panels = [...root.querySelectorAll('[data-panel]')];
    const held = panels.find((p) => p.dataset.panel !== name && p.contains(document.activeElement)); // focus inside a panel that is about to close
    panels.forEach((p) => { p.hidden = p.dataset.panel !== name; });
    root.querySelectorAll('[data-opens]').forEach((b) => { b.classList.toggle('on', b.dataset.opens === name); b.setAttribute('aria-expanded', String(b.dataset.opens === name)); });
    if (held) root.querySelector(`[data-opens="${held.dataset.panel}"]`).focus({ preventScroll: true }); // as ChromeOS does; otherwise focus drops onto the inert page
    if (name === 'cal') thisMonth(); // it always opens on the current month
    if (name === 'launcher') search.focus();
    else { search.value = ''; tiles.forEach((t) => { t.hidden = false; }); } // ChromeOS clears the search when the launcher closes
  };
  let battery; // the BatteryManager, once the browser hands it over; Firefox and Safari have none
  navigator.getBattery?.().then((b) => { battery = b; tick(); }, () => {});
  tick();
  const timer = setInterval(() => (root.isConnected ? tick() : release()), 1000);

  // Keys typed here must not reach the hidden page's own handlers. stopPropagation, not stopImmediatePropagation, so
  // panic.js's chord listener (registered first on window) still hears the backup key.
  const KEYS = ['keydown', 'keyup', 'keypress'];
  const contain = (e) => {
    if (!root.isConnected) return release();
    e.stopPropagation();
    if (e.type === 'keydown' && e.key === 'Escape') setPanel(null);
  };
  // With Esc locked, a tap closes panels and holding it still leaves full screen. Chrome and Edge only; a refusal is fine.
  const lockEsc = () => navigator.keyboard?.lock?.(['Escape'])?.catch(() => {});
  const onFullscreen = () => { if (!root.isConnected) release(); else if (document.fullscreenElement) lockEsc(); };
  // The first event, tick or full screen change after the cover is gone undoes all of it.
  const release = () => {
    KEYS.forEach((k) => window.removeEventListener(k, contain, true));
    document.removeEventListener('fullscreenchange', onFullscreen);
    navigator.keyboard?.unlock?.();
    clearInterval(timer);
  };
  KEYS.forEach((k) => window.addEventListener(k, contain, true));
  document.addEventListener('fullscreenchange', onFullscreen);
  lockEsc();
  return root;
}
