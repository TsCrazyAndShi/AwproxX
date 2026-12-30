/* The backup key's screen: a desktop in the style of a Chromebook (wallpaper, shelf, launcher, Quick Settings, calendar), drawn from
 * our own icons, colors and wallpapers, plus Chromium's own logo for the first app (BSD-3, see THIRD_PARTY_NOTICES.md). No Google
 * logos or artwork. Its apps, windows and settings are in ../cros/, fetched while the screen is already up. A tab has one such
 * screen: windows and settings are still there the next time the key is pressed. */
import { clamp, h } from './dom.js';
import { icon } from './icons.js';
import { local } from './storage.js';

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

// [name, icon, color, on the shelf (1: from the start, 2: the administrator keeps it there), the real website it opens, or '' when the
// administrator blocks it]. The others have a window (../cros/apps.js). Chromium has no color: its logo is the tile.
export const APPS = [
  ['Chromium', 'chromium', null, 2, 'https://www.google.com/'], ['Files', 'folder', '#0ea5a4', 2], ['Text', 'note', '#6366f1', 1], ['Mail', 'message', '#ef4444', 1, 'https://mail.google.com/'],
  ['Videos', 'play', '#f97316', 1, ''], ['Camera', 'camera', '#64748b', 1], ['Settings', 'settings', '#475569', 1],
  ['Docs', 'file-text', '#3b82f6', 0, 'https://docs.google.com/document/'], ['Slides', 'layers', '#ca8a04', 0, 'https://docs.google.com/presentation/'], ['Sheets', 'grid', '#16a34a', 0, 'https://docs.google.com/spreadsheets/'],
  ['Drive', 'drive', '#0891b2', 0, 'https://drive.google.com/'], ['Classroom', 'users', '#15803d', 0, 'https://classroom.google.com/'],
  ['Calculator', 'calculator', '#f59e0b', 0], ['Gallery', 'image', '#a855f7', 0], ['Canvas', 'palette', '#ec4899', 0], ['Store', 'store', '#22c55e', 0, ''],
  ['Clock', 'clock', '#0ea5e9', 0], ['Explore', 'compass', '#14b8a6', 0], ['Screencast', 'video', '#f43f5e', 0, ''], ['Terminal', 'terminal', '#334155', 0, ''],
];
export const WALLS = [
  ['Dusk', 'radial-gradient(55% 45% at 20% 105%,#ff9e7a,transparent 70%),radial-gradient(60% 55% at 82% 100%,#8b6cf0,transparent 70%),radial-gradient(85% 65% at 50% -15%,#86c8f7,transparent 70%),linear-gradient(#2a3d78,#141d3a)'],
  ['Meadow', 'radial-gradient(70% 50% at 15% 110%,#1f8a5b,transparent 70%),radial-gradient(70% 55% at 90% 105%,#7bc86c,transparent 70%),linear-gradient(#bfe3f5,#e9f3d2)'],
  ['Coral', 'radial-gradient(60% 60% at 85% 10%,#ffd9a0,transparent 70%),radial-gradient(70% 60% at 10% 100%,#d6457a,transparent 70%),linear-gradient(#ff9a76,#b8326b)'],
  ['Deep sea', 'radial-gradient(70% 60% at 80% 100%,#0f766e,transparent 70%),radial-gradient(60% 50% at 10% 0%,#1d4ed8,transparent 70%),linear-gradient(#0b2545,#061226)'],
  ['Sand', 'radial-gradient(80% 50% at 70% 110%,#c98f5a,transparent 70%),linear-gradient(#f7e8d0,#e6c79c)'],
  ['Slate', 'linear-gradient(135deg,#475569,#1e293b)'],
];
const MANAGED = 'This setting is managed by your administrator';

// ------------------------------------------------------------------ what the screen remembers
const kept = local.get('cros', {}) || {};
const DEFAULTS = {
  wifi: true, bluetooth: true, dnd: false, focus: 0, minutes: 25, focusDnd: true, hushed: false, volume: 60, mute: false, light: 80, night: false, warmth: 40, caption: false, theme: 'auto', wall: 0,
  h24: !new Intl.DateTimeFormat([], { hour: 'numeric' }).resolvedOptions().hour12, percent: false, saver: false, autohide: false, zoom: 100, invert: false, grey: false, magnify: false, cursor: false, ring: false,
  speak: false, reverse: false, camera: true, mirror: true, spell: true, restore: 'no', ...Object.fromEntries(APPS.map((a) => [`pin:${a[0]}`, a[3] > 0])),
};
const NIGHT = matchMedia('(prefers-color-scheme:dark)');
/** A setting's value. "pin:Files", "notes:Clock": an app's place on the shelf, and whether it may show notifications. "dark": how the theme looks now. */
export const get = (k) => (k === 'dark' ? (get('theme') === 'auto' ? NIGHT.matches : get('theme') === 'dark') : kept[k] ?? DEFAULTS[k] ?? true);
export function set(k, v) {
  if (k === 'dark') { set('theme', v ? 'dark' : 'light'); return; }
  kept[k] = v;
  local.set('cros', kept);
  os?.changed(k);
  refresh();
}

let battery; // the BatteryManager, once the browser hands it over; Firefox and Safari have none
const hm = (s) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`;
// Footer text of Quick Settings. Without data (no Battery API) or when full, it reads "Battery full".
export function batteryLabel({ level, charging, chargingTime, dischargingTime } = {}) {
  if (level == null || level >= 1) return 'Battery full';
  const t = charging ? chargingTime : dischargingTime;
  return `${Math.round(level * 100)}%${t > 0 && t < Infinity ? ` - ${hm(t)} ${charging ? 'until full' : 'left'}` : ''}`;
}
let LANGUAGE = navigator.language;
try { LANGUAGE = new Intl.DisplayNames([], { type: 'language', languageDisplay: 'standard', style: 'short' }).of(LANGUAGE); } catch { /* "en-US@posix" (some Linux) has no name */ }
const H24 = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const H12 = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit', hour12: true });
/** The time as the settings want it: "3:42 PM" or "15:42". */
export const clock = (at) => (get('h24') ? H24 : H12).format(at);
/** Words that follow the time, the battery or a setting. An element with data-say="time" always shows says.time(). ../cros/ adds more. */
export const says = {
  time: () => (get('h24') ? H24 : H12).formatToParts(new Date()).filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim(), // "3:42", no AM/PM
  date: () => new Date().toLocaleDateString([], { month: 'short', day: 'numeric' }),
  battery: () => batteryLabel(battery),
  percent: () => `${Math.round((battery?.level ?? 1) * 100)}%`,
  source: () => (battery?.charging === false ? 'Battery' : 'AC adapter'),
  wifi: () => (get('wifi') ? 'School Wi-Fi' : 'Off'),
  bluetooth: () => (get('bluetooth') ? 'On' : 'Off'),
  keyboard: () => LANGUAGE,
  focus: () => (get('focus') ? `${Math.max(1, Math.ceil((get('focus') - Date.now()) / 60000))} min left` : ''),
};

// ------------------------------------------------------------------ its look
const DARK = '--shelf:rgba(46,49,55,.9);--pill:rgba(92,95,94,.5);--text:#e3e3e3;--text2:#c4c7c5;--pri:#a8c7fa;--onpri:#041e49;--page:#000;--bar:#002238;--bar-off:#182c3a;--field:rgba(0,0,0,.4);--off:#5c5f5e;--knob:#c4c7c5;--card:#26272a;--line:rgba(227,227,227,.14);--hover:rgba(253,252,251,.1);--scroll:rgba(116,119,117,.6);color-scheme:dark'; // --scroll: css/ui.css paints all scrollbars with it
const LIGHT = '--shelf:rgba(226,234,246,.9);--pill:rgba(250,253,251,.6);--text:#1f1f1f;--text2:#444746;--pri:#0b57d0;--onpri:#fff;--page:#eff2ef;--bar:#c2e7ff;--bar-off:#d8e4e9;--field:#f2f2f2;--off:#c4c7c5;--knob:#fff;--card:#fdfcfb;--line:rgba(31,31,31,.14);--hover:rgba(31,31,31,.06);--scroll:rgba(142,145,143,.6);color-scheme:light';
const CURSOR = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="44" height="56"><path d="M3 3v40l10-9 7 17 8-3-7-17h14z" fill="#000" stroke="#fff" stroke-width="3"/></svg>')}") 3 3,default`;
// Our own rules for buttons sit under ".cros" so they beat the button reset. --z: "Display and text size", for each part by itself, so windows are dragged in real pixels.
const CSS = `
.cros{${DARK};position:absolute;inset:0;overflow:hidden;color:var(--text);font:13px/1.3 "Google Sans",Roboto,"Segoe UI",system-ui,sans-serif;-webkit-user-select:none;user-select:none;background:var(--wall)}
.cros[data-theme=light]{${LIGHT}}
@media (prefers-color-scheme:light){.cros:not([data-theme=dark]){${LIGHT}}}
.cros button{font:inherit;color:inherit;border:0;background:none;padding:0;margin:0;cursor:default;text-align:inherit}
.cros :is(p,h2){margin:0;font:inherit;letter-spacing:0;color:inherit}
.cros .icon{flex:none;width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.cros:focus{outline:none}
.cros :focus-visible:not(.cros-search){outline:2px solid var(--pri);outline-offset:2px}
.cros [hidden]{display:none!important}
.cros-windows,.cros-dim,.cros-warm,.cros-dark,.cros-modal{position:absolute;inset:0}
.cros-windows{z-index:0}
.cros-dim,.cros-warm{pointer-events:none;background:#000;opacity:var(--dim)}
.cros-warm{background:#ffb46b;mix-blend-mode:multiply;opacity:var(--warm)}
.cros-dark{background:#000;cursor:none}
.cros[data-cursor],.cros[data-cursor] *{cursor:${CURSOR}!important}
.cros[data-ring] :focus{outline:3px solid #ea8600!important;outline-offset:2px}
.cros[data-saver] *{-webkit-backdrop-filter:none!important;backdrop-filter:none!important;animation:none!important;transition:none!important}
.cros[data-magnify]{transform:scale(2);transform-origin:var(--at,50% 50%)}
.cros-shelf,.cros-bubble{zoom:var(--z)}
.cros-shelf{position:absolute;left:0;right:0;bottom:0;height:48px;display:grid;grid-template-columns:minmax(auto,1fr) minmax(0,max-content) minmax(auto,1fr);align-items:center;background:var(--shelf);-webkit-backdrop-filter:blur(30px);backdrop-filter:blur(30px);transition:transform .2s}
.cros[data-autohide] .cros-shelf:not(:hover,:focus-within){transform:translateY(45px)}
.cros[data-autohide]:has([data-panel]:not([hidden])) .cros-shelf{transform:none}
.cros .cros-launcher{width:36px;height:36px;margin:0 6px;border-radius:50%;display:grid;place-items:center}
.cros-launcher::before{content:"";box-sizing:border-box;width:14px;height:14px;border:1.5px solid var(--text);border-radius:50%}
.cros-launcher:hover,.cros-app:hover{background:var(--pill)}
.cros-apps{display:flex;flex-wrap:wrap;column-gap:8px;height:48px;overflow:hidden}
.cros .cros-apps .cros-app:focus-visible{outline-offset:-2px}
.cros-app{position:relative;width:48px;height:48px;border-radius:12px;display:grid;place-items:center}
.cros-ico{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;box-shadow:0 1px 3px rgba(0,0,0,.3)}
.cros-ico.logo{box-shadow:none}
.cros-ico img{width:36px;height:36px}
.cros .cros-ico .icon{color:#fff}
.cros-app.off .cros-ico{filter:grayscale(1);opacity:.7}
.cros-app.run::after{content:"";position:absolute;bottom:2px;left:calc(50% - 3px);width:6px;height:2px;border-radius:1px;background:var(--text2)}
.cros-app.front::after{left:calc(50% - 6px);width:12px;background:var(--pri)}
.cros-tray{justify-self:end;margin:0 6px;display:flex;gap:4px}
.cros .cros-pill{height:32px;padding:0 10px;display:flex;align-items:center;gap:6px;background:var(--pill);font-size:14px;font-weight:500;white-space:nowrap}
.cros .cros-date{border-radius:16px 4px 4px 16px}
.cros .cros-sys{border-radius:4px 16px 16px 4px}
.cros .cros-count{min-width:32px;justify-content:center;border-radius:16px}
.cros .cros-pill.on{background:#a8c7fa;color:#041e49}
.cros-pill svg:not(.icon){flex:none;width:16px;max-width:none;height:16px;fill:currentColor}
.cros-bubble{position:absolute;left:8px;bottom:56px;width:640px;max-width:calc(100% - 16px);height:min(688px,calc(100% - 72px));box-sizing:border-box;padding:0 16px;display:flex;flex-direction:column;border-radius:20px;background:var(--shelf);-webkit-backdrop-filter:blur(30px);backdrop-filter:blur(30px);box-shadow:0 12px 40px rgba(0,0,0,.4)}
@media (max-width:1199px){.cros-bubble{width:544px}}
.cros-sbox{flex:none;height:48px;margin:0;display:flex;align-items:center;gap:12px;border-bottom:1px solid var(--pill)}
.cros .cros-sbox .icon{color:var(--text2)}
.cros-search{flex:1;min-width:0;height:100%;border:0;padding:0;background:none;color:var(--text);font:inherit;font-size:14px;outline:none}
.cros-search::placeholder{color:var(--text2)}
.cros-grid{flex:1;min-height:0;overflow-y:auto;display:grid;grid-template-columns:repeat(5,minmax(0,96px));justify-content:space-between;align-content:start;gap:8px 0;padding:16px 0}
.cros-hits:not(:empty){flex:1 0 50%;min-height:0;overflow-y:auto;padding:8px 0;border-top:1px solid var(--pill)}
.cros-grid:not(:has(>:not([hidden]))){display:none}
.cros .cros-hit{display:flex;align-items:center;gap:12px;width:100%;box-sizing:border-box;height:40px;padding:0 12px;border-radius:12px}
.cros-hit:hover{background:var(--hover)}
.cros-hit span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.cros-hit .cros-sub{margin-left:auto;flex:none}
.cros-sub{color:var(--text2);font-size:12px}
.cros-grid .cros-app{width:100%;height:120px;border-radius:12px;padding:8px 0;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:8px}
.cros-grid .cros-ico,.cros-grid .cros-ico img{width:64px;height:64px}
.cros .cros-grid .cros-ico .icon{width:36px;height:36px}
.cros-name{font-size:13px;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.cros-bubble:is(.cros-qs,.cros-cal){left:auto;right:8px;width:400px;height:auto;max-height:calc(100% - 72px);overflow-y:auto;padding:16px;border-radius:24px}
.cros-bubble.cros-cal{padding:20px}
.cros-qs-main{display:flex;flex-direction:column;gap:8px}
.cros .cros-managed{align-self:flex-start;display:flex;align-items:center;gap:8px;height:32px;padding:0 12px 0 8px;border-radius:16px;background:var(--pill);font-size:12px;font-weight:500}
.cros .cros-managed .icon{width:16px;height:16px}
.cros-tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.cros .cros-tile{height:64px;box-sizing:border-box;min-width:0;padding:0 4px;border-radius:16px;background:var(--pill);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center}
.cros .cros-tile.wide{grid-column:span 2;flex-direction:row;gap:0;padding:0;text-align:left}
.cros .cros-tile[aria-pressed=true],.cros .cros-tile:has([aria-pressed=true]){background:#a8c7fa;color:#041e49}
.cros .cros-tile-ico{align-self:stretch;width:42px;padding-left:4px;box-sizing:border-box;display:grid;place-items:center;border-radius:16px 0 0 16px}
.cros .cros-tile-text{display:flex;align-items:center;min-width:0;flex:1;align-self:stretch;padding-right:12px;border-radius:0 16px 16px 0}
.cros-tile-text>span{display:flex;flex-direction:column;min-width:0;flex:1}
.cros-tile-label{font-size:12px;line-height:1.1;font-weight:500}
.cros-tile.wide .cros-tile-label{font-size:14px}
.cros-tile-sub{font-size:12px;opacity:.8;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.cros-tile-sub:empty{display:none}
.cros-slidewrap{flex:none;height:32px;display:flex;align-items:center;gap:8px}
.cros-slidebar{position:relative;flex:1;min-width:0;height:32px}
.cros-track{position:absolute;left:0;right:0;top:14px;height:4px;border-radius:2px;background:var(--pill)}
.cros-fill{position:absolute;left:0;top:0;height:32px;width:max(32px,var(--v));border-radius:16px;background:#a8c7fa}
.cros .cros-slidebar .icon{position:absolute;left:6px;top:6px;color:#041e49;pointer-events:none}
.cros-slider{-webkit-appearance:none;appearance:none;position:relative;display:block;width:100%;height:32px;margin:0;background:none;outline:none}
.cros-slider::-webkit-slider-runnable-track{height:32px;background:none}
.cros-slider::-webkit-slider-thumb{-webkit-appearance:none;width:0;height:32px}
.cros-slider::-moz-range-track{background:none}
.cros-slider::-moz-range-thumb{width:0;border:0}
.cros-qsfoot{flex:none;display:flex;align-items:center;gap:8px;margin-top:8px}
.cros .cros-power{border-radius:16px;padding:0 8px;gap:2px}
.cros .cros-power .icon:last-child{width:16px;height:16px}
.cros-battery{margin-left:auto;font-size:13px;color:var(--text2)}
.cros .cros-round{flex:none;width:32px;height:32px;border-radius:50%;background:var(--pill);display:grid;place-items:center}
.cros .cros-round[aria-pressed=true]{background:#a8c7fa;color:#041e49}
.cros .cros-round.bare{background:none}
.cros .cros-slidewrap .bare{width:20px}
.cros .cros-round.bare:hover{background:var(--hover)}
.cros-cal-head{display:flex;align-items:center;gap:8px;height:32px}
.cros-cal-title{flex:1;font-size:16px;font-weight:500}
.cros .cros-today{height:32px;padding:0 12px;border-radius:16px;background:var(--pill);font-size:13px;font-weight:500}
.cros-cal .cros-round.up .icon{transform:rotate(-90deg)}
.cros-cal .cros-round.down .icon{transform:rotate(90deg)}
.cros-week,.cros-days{display:grid;grid-template-columns:repeat(7,1fr);text-align:center}
.cros-week{margin-top:12px;color:var(--text2);font-size:12px;font-weight:500}
.cros-week span,.cros-days>*{height:40px;display:grid;place-items:center;font-size:14px}
.cros .cros-days .day{width:32px;height:32px;margin:4px auto;border-radius:50%;text-align:center}
.cros .cros-days .day:hover{background:var(--hover)}
.cros .cros-days .day[aria-pressed=true]{box-shadow:inset 0 0 0 2px var(--pri)}
.cros .cros-days .today{background:var(--pri);color:var(--onpri);font-weight:500}
.cros-day-info{margin-top:12px;padding-top:12px;border-top:1px solid var(--line);display:flex;align-items:center;gap:8px}
.cros-day-info>span{flex:1;display:flex;flex-direction:column}
.cros .cros-btn{height:32px;padding:0 16px;border-radius:16px;background:var(--pri);color:var(--onpri);font-weight:500;white-space:nowrap}
.cros .cros-btn.quiet{background:var(--pill);color:var(--text)}
.cros-menu{position:absolute;min-width:200px;padding:8px 0;border-radius:12px;background:var(--card);box-shadow:0 4px 16px rgba(0,0,0,.4);font-size:calc(13px*var(--z))}
.cros .cros-menu button{display:block;width:100%;box-sizing:border-box;padding:9px 16px}
.cros .cros-menu button:is(:hover,:focus-visible){background:var(--hover);outline-offset:-2px}
.cros-menu [data-managed]{opacity:.6}
.cros-tip{position:absolute;max-width:300px;padding:6px 10px;border-radius:8px;background:var(--text);color:var(--card);font-size:calc(12px*var(--z));box-shadow:0 2px 8px rgba(0,0,0,.3);pointer-events:none}
.cros-modal{display:grid;place-items:center;padding:16px;background:rgba(0,0,0,.4)}
.cros-modal>div{box-sizing:border-box;width:min(400px,100%);padding:24px;border-radius:20px;background:var(--card);display:grid;gap:12px;font-size:14px;color:var(--text2)}
.cros .cros-modal h2{font-size:20px;color:var(--text)}
.cros-modal .cros-btn{justify-self:end;margin-top:8px}
.cros-notes{position:absolute;right:0;bottom:48px;box-sizing:border-box;width:384px;max-width:100%;max-height:calc(100% - 56px);padding:16px 8px 8px 16px;overflow-y:auto;display:grid;gap:8px;zoom:var(--z);pointer-events:none}
.cros-notes>*{pointer-events:auto;border-radius:16px;background:var(--card);box-shadow:0 4px 16px rgba(0,0,0,.35)}
.cros-notes-head{display:flex;align-items:center;justify-content:space-between;padding:8px 8px 8px 16px;font-weight:500}
.cros-note{display:flex;align-items:center;gap:8px;padding:12px}
.cros .cros-note-text{flex:1;min-width:0;display:grid;overflow-wrap:anywhere}
.cros-note b{font-weight:500}
.cros-notes:not(:has(.cros-notes-head:not([hidden]))) .old,.cros:has(:is(.cros-qs,.cros-cal):not([hidden])) .cros-notes{display:none}
@media (prefers-reduced-motion:reduce){.cros *{transition:none!important}}
:root.reduce-motion .cros *{transition:none!important}`;
const HINTS = ['shortcuts', 'tabs', 'settings', 'images'];

export const appIcon = ([, glyph, color]) => h('span', { class: ['cros-ico', !color && 'logo'], style: color && { background: color } }, color ? icon(glyph) : h('img', { src: CHROMIUM_SRC, alt: '', width: 36, height: 36 }));
const app = (a, label = false) => h('button', { class: ['cros-app', a[4] === '' && 'off'], type: 'button', title: a[0], 'aria-label': a[0], 'data-go': `app/${a[0]}` }, appIcon(a), label && h('span', { class: 'cros-name' }, a[0]));

// Filled glyphs in the system tray's style: a Wi-Fi wedge and an upright battery.
const glyph = (d) => h('svg', { viewBox: '0 0 20 20', 'aria-hidden': 'true' }, h('path', { d }));
const WIFI = 'M10 17.5 1.2 7.4a13.5 13.5 0 0 1 17.6 0z';
const BATTERY = 'M8.5 2h3v1.5h1A1.5 1.5 0 0 1 14 5v11.5a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 6 16.5V5a1.5 1.5 0 0 1 1.5-1.5h1z';
/** Stroked glyphs in the house icon style, for the shapes icons.js lacks. */
export const line = (d) => h('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' }, h('path', { d }));
export const BLUETOOTH = 'm7 7 10 10-5 5V2l5 5L7 17';
export const CHEVRON = 'm9 6 6 6-6 6';
export const OFFICE = 'M4 20V5h9v15M13 10h7v10M2 20h20M7 8.5h3M7 12h3M7 15.5h3M16 13.5h1M16 16.5h1'; // the administrator's mark
const CAPTION = 'M4 5.5h16v13H4zM7 11.5h4M13.5 11.5H17M7 15h6M15.5 15H17';

// A Quick Settings tile. Small: a button that switches the setting `k`. Wide: opens the page `to` behind it, and with a `k` its icon switches that.
const label = (name, say) => h('span', {}, h('span', { class: 'cros-tile-label' }, name), say != null && h('span', { class: 'cros-tile-sub', 'data-say': say || null }));
const tile = (name, ico, k) => h('button', { class: 'cros-tile', type: 'button', 'data-k': k }, ico, h('span', { class: 'cros-tile-label' }, name));
const wide = (name, ico, say, to, k) => (k
  ? h('div', { class: 'cros-tile wide' }, h('button', { class: 'cros-tile-ico', type: 'button', 'data-k': k, 'aria-label': `Toggle ${name}` }, ico), h('button', { class: 'cros-tile-text', type: 'button', 'data-go': `qs/${to}` }, label(name, say), line(CHEVRON)))
  : h('button', { class: 'cros-tile wide', type: 'button', 'data-go': `qs/${to}` }, h('span', { class: 'cros-tile-ico' }, ico), h('span', { class: 'cros-tile-text' }, label(name, say), line(CHEVRON))));
/** A thick fill up to the value of the setting `k`, with the icon inside it, and a thin track for the rest. */
export const slider = (name, ico, k, min = 0, max = 100, step = 1) => h('div', { class: 'cros-slidebar' }, h('span', { class: 'cros-track' }), h('span', { class: 'cros-fill' }),
  h('input', { class: 'cros-slider', type: 'range', min, max, step, 'aria-label': name, 'data-k': k }), icon(ico));

// ------------------------------------------------------------------ the screen
let root = null;
let os = null; // ../cros/apps.js, once it is here
let loading = null;
const $ = (s) => root.querySelector(s);
const $$ = (s) => [...root.querySelectorAll(s)];
const load = () => (loading ||= import('../cros/apps.js').then((m) => { m.start(root); os = m; refresh(); }).catch((err) => { loading = null; throw err; }));

/** Opens a place: "app/Files", "settings/display", "qs/focus", "file/<id>", or a real website in a real tab. `toggle`: from the shelf, where a second press puts the window away. */
export function go(where, toggle = false) {
  const url = where.startsWith('app/') ? APPS.find((a) => a[0] === where.slice(4))?.[4] : /^https:/.test(where) ? where : undefined;
  if (url) window.open(url, '_blank', 'noopener,noreferrer');
  else if (url === '') ask(`${where.slice(4)} is blocked`, 'Your administrator has blocked this app. Contact your administrator for more info.');
  else if (os) os.go(where, toggle);
  else load().then(() => os.go(where, toggle), () => note('System', 'This could not be opened', 'Check the connection and try again.'));
}

/** Shows one of the panels ([data-panel]) or none. A button with data-opens toggles its panel. */
export function setPanel(name) {
  const panels = $$('[data-panel]');
  const held = panels.find((p) => p.dataset.panel !== name && p.contains(document.activeElement)); // focus inside a panel that is about to close
  for (const p of panels) p.hidden = p.dataset.panel !== name;
  for (const b of $$('[data-opens]')) { b.classList.toggle('on', b.dataset.opens === name); b.setAttribute('aria-expanded', String(b.dataset.opens === name)); }
  if (held) $(`[data-opens="${held.dataset.panel}"]`).focus({ preventScroll: true }); // as ChromeOS does; otherwise focus drops onto the inert page
  trayPage(null);
  if (name === 'cal') month(0); // it always opens on the current month
  if (name === 'launcher') $('.cros-search').focus();
  else if ($('.cros-search').value) { $('.cros-search').value = ''; search(); } // ChromeOS clears the search when the launcher closes
}
const isOpen = (name) => !$(`[data-panel="${name}"]`).hidden;

/** A page of Quick Settings behind one of its tiles, or none. */
export function trayPage(name, ...content) {
  const main = $('.cros-qs-main'); const page = $('.cros-qs-page');
  page.replaceChildren(...(name ? [h('div', { class: 'cros-qs-head' }, h('button', { class: 'cros-round bare', type: 'button', title: 'Back', 'aria-label': 'Back', onclick: () => { trayPage(null); $('.cros-qs button').focus(); } }, icon('arrow-left')), h('h2', {}, name)), ...content] : []));
  main.hidden = Boolean(name); page.hidden = !name;
  if (name) page.querySelector('button').focus();
}

/** Puts a small box at a point of the display, all of it above the shelf. */
function place(el, x, y) {
  const r = root.getBoundingClientRect(); const k = r.width / root.clientWidth; // k: the magnifier
  el.style.left = `${clamp((x - r.left) / k, 8, root.clientWidth - el.offsetWidth - 8)}px`;
  el.style.top = `${clamp((y - r.top) / k, 8, root.clientHeight - 56 - el.offsetHeight)}px`;
}
let tipTimer;
/** Says a word at an element for a moment. */
export function tip(el, text) {
  const r = el.getBoundingClientRect(); const box = $('.cros-tip');
  box.textContent = text; box.hidden = false;
  place(box, r.left + (r.width - box.offsetWidth) / 2, r.bottom + 4);
  clearTimeout(tipTimer); tipTimer = setTimeout(() => { box.hidden = true; }, 3000);
}
let menuFrom = null;
/** A menu at a point: [words, a place to go or what to do; nothing for what the administrator keeps]. */
function openMenu(x, y, items) {
  const menu = $('.cros-menu');
  menuFrom = document.activeElement;
  menu.replaceChildren(...items.map(([text, act]) => h('button', { type: 'button', role: 'menuitem', ...(typeof act === 'function' ? { onclick: act } : act ? { 'data-go': act } : { 'data-managed': true, 'aria-disabled': 'true' }) }, text)));
  menu.hidden = false;
  place(menu, x, y);
  menu.firstChild.focus();
}
function closeMenu(back = false) {
  const menu = $('.cros-menu');
  if (menu.hidden) return false;
  menu.hidden = true;
  if (back && menuFrom?.isConnected) menuFrom.focus({ preventScroll: true });
  return true;
}
const appMenu = (name) => [
  os?.running().includes(name) ? ['Close', () => os.close(name)] : ['Open', `app/${name}`],
  APPS.find((a) => a[0] === name)[3] === 2 ? ['Pinned by administrator'] : [get(`pin:${name}`) ? 'Unpin' : 'Pin to shelf', () => set(`pin:${name}`, !get(`pin:${name}`))],
  ['App info', `settings/app:${name}`],
];
const wallMenu = () => [[get('autohide') ? 'Always show shelf' : 'Autohide shelf', () => set('autohide', !get('autohide'))], ['Shelf position'], ['Set wallpaper & style', 'settings/style']];
const powerMenu = () => [['Shut down', () => dark()], ['Restart', () => dark(1800)], ['Sign out', () => dark(900)]];

/** A black display, for `ms` or until the next click or key. Its windows are closed then. */
function dark(ms = 0) {
  os?.closeAll();
  $('.cros-dark').hidden = false;
  if (ms) setTimeout(() => { $('.cros-dark').hidden = true; }, ms);
}

/** A message over everything, with one button. */
export function ask(title, text) {
  const from = document.activeElement;
  const box = h('div', { class: 'cros-modal' }, h('div', { role: 'alertdialog', 'aria-modal': 'true', 'aria-label': title }, h('h2', {}, title), h('p', {}, text), h('button', { class: 'cros-btn', type: 'button', onclick: () => shut() }, 'OK')));
  const shut = () => { box.remove(); for (const c of root.children) c.inert = false; if (from?.isConnected) from.focus({ preventScroll: true }); };
  box.shut = shut;
  $('.cros-modal')?.shut();
  for (const c of root.children) c.inert = true;
  root.append(box);
  box.querySelector('button').focus();
}

/** A notification: above the tray for a moment, then behind the counter in the shelf. `where`: what a press on it opens. */
export function note(from, title, text = '', where = '') {
  if (!get(`notes:${from}`)) return;
  const drop = () => { card.remove(); refresh(); };
  const words = [h('b', {}, title), h('span', { class: 'cros-sub' }, text)];
  const card = h('div', { class: ['cros-note', get('dnd') && 'old'] },
    where ? h('button', { class: 'cros-note-text', type: 'button', 'data-go': where, onclick: drop }, words) : h('div', { class: 'cros-note-text' }, words),
    h('button', { class: 'cros-round bare', type: 'button', title: 'Dismiss', 'aria-label': 'Dismiss', onclick: drop }, icon('x')));
  $('.cros-notes-head').after(card);
  $$('.cros-note').slice(20).forEach((n) => n.remove());
  setTimeout(() => card.classList.add('old'), 6000);
  refresh();
}

/** The launcher's search: apps in the grid, then settings, files and the web. */
function search() {
  const q = $('.cros-search').value.trim();
  const low = q.toLowerCase();
  for (const t of $$('.cros-grid .cros-app')) t.hidden = !t.title.toLowerCase().includes(low);
  const hits = q ? [...(os?.find(low) || []), ['search', `${q} - Google Search`, 'Web', `https://www.google.com/search?q=${encodeURIComponent(q)}`]] : [];
  $('.cros-hits').replaceChildren(...hits.map(([ico, text, kind, where]) => h('button', { class: 'cros-hit', type: 'button', 'data-go': where }, icon(ico), h('span', {}, text), h('span', { class: 'cros-sub' }, kind))));
}

let shown; // the first day of the month in the calendar
/** Moves the calendar by `step` months; 0 is this month. */
function month(step) {
  const now = new Date();
  shown = step ? new Date(shown.getFullYear(), shown.getMonth() + step, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
  const [year, m] = [shown.getFullYear(), shown.getMonth()];
  const info = $('.cros-day-info');
  info.hidden = true;
  const day = (_, i) => {
    const at = new Date(year, m, i + 1); const today = at.toDateString() === now.toDateString();
    return h('button', { class: ['day', today && 'today'], type: 'button', title: at.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }), 'aria-current': today && 'date', onclick: (e) => {
      for (const d of $$('.cros-days .day')) d.toggleAttribute('aria-pressed', false);
      e.currentTarget.setAttribute('aria-pressed', 'true');
      info.hidden = false;
      info.replaceChildren(h('span', {}, e.currentTarget.title, h('span', { class: 'cros-sub' }, 'Events: disabled by admin')), h('button', { class: 'cros-btn', type: 'button', 'data-go': `https://calendar.google.com/calendar/r/day/${year}/${m + 1}/${i + 1}` }, 'Open in Google Calendar'));
    } }, String(i + 1));
  };
  $('.cros-cal-title').textContent = shown.toLocaleDateString([], { month: 'long', year: 'numeric' });
  $('.cros-days').replaceChildren(...Array.from({ length: shown.getDay() }, () => h('span', { class: 'blank' })), ...Array.from({ length: new Date(year, m + 1, 0).getDate() }, day));
}

const put = (el, name, value) => { if (el.getAttribute(name) !== value) el.setAttribute(name, value); };
const buttons = {}; // the shelf's
let looks;
/** Makes everything on the screen show what is so now. Only what changed is touched. */
export function refresh() {
  if (!root) return;
  for (const el of $$('[data-say]')) { const text = says[el.dataset.say](); if (el.textContent !== text) el.textContent = text; }
  for (const el of $$('[data-k]')) {
    const v = get(el.dataset.k);
    if (el.matches('input,select')) {
      if (el.value !== String(v)) el.value = v;
      if (el.type === 'range') el.parentElement.style.setProperty('--v', `${((v - el.min) / (el.max - el.min)) * 100}%`);
    } else put(el, el.role === 'switch' || el.role === 'radio' ? 'aria-checked' : 'aria-pressed', String(el.dataset.v === undefined ? Boolean(v) : el.dataset.v === String(v)));
  }
  for (const el of $$('[data-when]')) { const [, not, k] = /^(!?)(.*)$/.exec(el.dataset.when); const hidden = Boolean(get(k)) === Boolean(not); if (el.hidden !== hidden) el.hidden = hidden; }
  for (const k of ['theme', 'autohide', 'cursor', 'ring', 'saver', 'magnify']) { const v = get(k); if (v) put(root, `data-${k}`, String(v)); else if (root.hasAttribute(`data-${k}`)) root.removeAttribute(`data-${k}`); }
  const filter = [get('invert') && 'invert(1)', get('grey') && 'grayscale(1)'].filter(Boolean).join(' ') || 'none';
  const now = `--wall:${(WALLS[get('wall')] || WALLS[0])[1]};--dim:${Math.max(0, 80 - get('light')) / 100};--warm:${get('night') ? get('warmth') / 100 : 0};--z:${get('zoom') / 100};filter:${filter}`;
  if (now !== looks) { looks = now; root.style.cssText = now; }
  // The shelf: what is pinned, and what runs. The browser always shows as open, as if its window were minimized.
  const running = os?.running() || []; const front = os?.front();
  const names = APPS.map((a) => a[0]).filter((n) => get(`pin:${n}`)); names.push(...running.filter((n) => !names.includes(n)));
  const box = $('.cros-apps');
  if ([...box.children].map((b) => b.title).join() !== names.join()) box.replaceChildren(...names.map((n) => (buttons[n] ||= app(APPS.find((a) => a[0] === n)))));
  for (const b of box.children) { const c = b.classList; if (c.contains('run') !== (b.title === 'Chromium' || running.includes(b.title))) c.toggle('run'); if (c.contains('front') !== (b.title === front)) c.toggle('front'); }
  const charge = `inset(${Math.round(100 - (battery?.level ?? 1) * 100)}% 0 0 0)`; const [body, level] = $$('.cros-sys svg:last-of-type path');
  if (level.style.clipPath !== charge) { body.setAttribute('opacity', '.4'); level.style.clipPath = charge; } // dim body, with a copy on top that is clipped to the charge level
  put($('.cros-sys svg'), 'opacity', get('wifi') ? '1' : '.4');
  const count = $$('.cros-note').length; const pill = $('.cros-count');
  if (pill.textContent !== String(count)) pill.textContent = String(count);
  if (pill.hidden !== !count) pill.hidden = !count;
}

function onClick(e) {
  const path = e.composedPath(); // a button may have taken itself off the screen by now
  const at = (s) => path.find((n) => n.matches?.(s));
  const opener = at('[data-opens]'); const el = at('[data-managed],[data-k],[data-go],[data-menu]');
  const inMenu = at('.cros-menu');
  if (el?.dataset.managed !== undefined) tip(el, MANAGED); // before a menu it is in goes away
  else $('.cros-tip').hidden = true;
  if (inMenu || !el?.dataset.menu) closeMenu();
  if (opener) setPanel(isOpen(opener.dataset.opens) ? null : opener.dataset.opens);
  else if (!at('[data-panel],.cros-notes,.cros-modal')) setPanel(null); // the wallpaper, a window or the shelf
  if (el?.dataset.menu) { const r = el.getBoundingClientRect(); openMenu(r.left, r.bottom, powerMenu()); }
  else if (el?.dataset.go) { if (at('[data-panel]') && !/^(?:qs|focus)\//.test(el.dataset.go)) setPanel(null); go(el.dataset.go, Boolean(at('.cros-apps'))); }
  else if (el?.dataset.k && !el.matches('input,select')) { const { k, v } = el.dataset; if (k === 'focus') go('focus/toggle'); else set(k, v === undefined ? !get(k) : /^\d+$/.test(v) ? Number(v) : v); }
  if (!document.fullscreenElement) Promise.resolve(root.parentElement?.requestFullscreen?.()).catch(() => {}); // a real tab ended it. Last: it uses up the click, which a new tab needs
}
function onValue(e) {
  const { k } = e.target.dataset;
  if (k && e.target.matches('input,select')) set(k, e.target.type === 'range' ? Number(e.target.value) : e.target.value);
}
function onContextMenu(e) {
  if (e.target.closest('input,textarea')) return; // the browser's own has copy and paste
  e.preventDefault();
  const of = e.target.closest('.cros-app');
  closeMenu();
  if (!e.target.closest('[data-panel],.cros-notes,.cros-modal')) setPanel(null);
  if (of) openMenu(e.clientX, e.clientY, appMenu(of.title));
  else if (e.target.matches('.cros,.cros-windows')) openMenu(e.clientX, e.clientY, wallMenu());
}

function build() {
  const WEEKDAY = new Intl.DateTimeFormat([], { weekday: 'narrow' });
  const step = (name, dir, n) => h('button', { class: ['cros-round', dir], type: 'button', title: name, 'aria-label': name, onclick: () => month(n) }, line(CHEVRON));
  const side = (name, ico, k) => h('button', { class: 'cros-round', type: 'button', title: name, 'aria-label': name, 'data-k': k }, ico);
  const more = (name, to) => h('button', { class: 'cros-round bare', type: 'button', title: name, 'aria-label': name, 'data-go': `qs/${to}` }, line(CHEVRON));
  const shelfBattery = glyph(BATTERY);
  shelfBattery.append(h('path', { d: BATTERY }));
  // tabindex: a click on the screen focuses it, so focus stays on the cover and not on the inert page behind.
  root = h('div', { class: 'cros', tabindex: '-1', onclick: onClick, oninput: onValue, onchange: onValue, oncontextmenu: onContextMenu },
    h('style', {}, CSS),
    h('div', { class: 'cros-windows' }),
    h('div', { class: 'cros-bubble', 'data-panel': 'launcher', hidden: true },
      h('form', { class: 'cros-sbox', onsubmit: (e) => { e.preventDefault(); if ($('.cros-search').value.trim()) $('.cros-grid .cros-app:not([hidden]), .cros-hit').click(); } }, icon('search'),
        h('input', { class: 'cros-search', placeholder: `Search your ${HINTS[Math.floor(Math.random() * HINTS.length)]}, files, apps, and more...`, 'aria-label': 'Search', spellcheck: 'false', autocomplete: 'off', oninput: search })),
      h('div', { class: 'cros-grid' }, APPS.map((a) => app(a, true))), h('div', { class: 'cros-hits' })),
    h('div', { class: 'cros-bubble cros-qs', 'data-panel': 'qs', hidden: true },
      h('div', { class: 'cros-qs-main' },
        h('button', { class: 'cros-managed', type: 'button', 'data-go': 'settings/managed' }, line(OFFICE), 'Managed by your administrator'),
        h('div', { class: 'cros-tiles' }, wide('Wi-Fi', icon('wifi'), 'wifi', 'internet', 'wifi'), h('button', { class: 'cros-tile', type: 'button', onclick: capture }, icon('camera'), h('span', { class: 'cros-tile-label' }, 'Screen capture')), tile('Do Not Disturb', icon('bell-off'), 'dnd'),
          wide('Bluetooth', line(BLUETOOTH), 'bluetooth', 'bluetooth', 'bluetooth'), wide('Cast screen', icon('cast'), null, 'cast'), wide('Focus', icon('moon'), 'focus', 'focus', 'focus'), wide('Keyboard', icon('keyboard'), 'keyboard', 'keyboard')),
        h('div', { class: 'cros-slidewrap' }, slider('Volume', 'volume', 'volume'), side('Live Caption', line(CAPTION), 'caption'), more('Audio settings', 'audio')),
        h('div', { class: 'cros-slidewrap' }, slider('Brightness', 'sun', 'light'), side('Night Light', icon('moon'), 'night'), more('Display settings', 'display')),
        h('div', { class: 'cros-qsfoot' },
          h('button', { class: 'cros-pill cros-power', type: 'button', title: 'Power', 'aria-label': 'Power', 'aria-haspopup': 'menu', 'data-menu': 'power' }, icon('power'), icon('chevron-down')),
          h('span', { class: 'cros-battery', 'data-say': 'battery' }),
          h('button', { class: 'cros-round', type: 'button', title: 'Settings', 'aria-label': 'Settings', 'data-go': 'app/Settings' }, icon('settings')))),
      h('div', { class: 'cros-qs-page', hidden: true })),
    h('div', { class: 'cros-bubble cros-cal', 'data-panel': 'cal', hidden: true },
      h('div', { class: 'cros-cal-head' }, h('span', { class: 'cros-cal-title' }), h('button', { class: 'cros-today', type: 'button', onclick: () => month(0) }, 'Today'), step('Previous month', 'up', -1), step('Next month', 'down', 1)),
      h('div', { class: 'cros-week' }, Array.from({ length: 7 }, (_, i) => h('span', {}, WEEKDAY.format(new Date(2023, 0, 1 + i))))), // 1 Jan 2023 is a Sunday
      h('div', { class: 'cros-days' }), h('div', { class: 'cros-day-info', hidden: true })),
    h('div', { class: 'cros-notes', 'aria-live': 'polite' }, h('div', { class: 'cros-notes-head', 'data-panel': 'notes', hidden: true }, 'Notifications', h('button', { class: 'cros-btn quiet', type: 'button', onclick: () => { for (const n of $$('.cros-note')) n.remove(); setPanel(null); refresh(); } }, 'Clear all'))),
    h('div', { class: 'cros-shelf' },
      h('button', { class: 'cros-launcher', 'data-opens': 'launcher', 'aria-expanded': 'false', type: 'button', title: 'Launcher', 'aria-label': 'Launcher' }),
      h('div', { class: 'cros-apps' }),
      h('div', { class: 'cros-tray' },
        h('button', { class: 'cros-pill cros-count', 'data-opens': 'notes', 'aria-expanded': 'false', type: 'button', title: 'Notifications', hidden: true }),
        h('button', { class: 'cros-pill cros-date', 'data-opens': 'cal', 'aria-expanded': 'false', type: 'button', 'data-say': 'date' }),
        h('button', { class: 'cros-pill cros-sys', 'data-opens': 'qs', 'aria-expanded': 'false', type: 'button' }, h('span', { class: 'cros-time', 'data-say': 'time' }), glyph(WIFI), shelfBattery, h('span', { 'data-say': 'percent', 'data-when': 'percent' })))),
    h('div', { class: 'cros-menu', role: 'menu', hidden: true }),
    h('div', { class: 'cros-tip', role: 'status', hidden: true }),
    h('div', { class: 'cros-warm' }), h('div', { class: 'cros-dim' }),
    h('div', { class: 'cros-dark', hidden: true, onclick: (e) => { e.currentTarget.hidden = true; } }));
  navigator.getBattery?.().then((b) => { battery = b; refresh(); }, () => {});
}
function capture() {
  setPanel(null);
  note('System', "Can't capture content", 'Administrator policy disables screen capture');
}

// ------------------------------------------------------------------ keys, while it is up
// Keys typed here must not reach the hidden page's own handlers. stopPropagation, not stopImmediatePropagation, so
// panic.js's chord listener (registered first on window) still hears the backup key.
const KEYS = ['keydown', 'keyup', 'keypress'];
let timer = 0;
function contain(e) {
  if (!root.isConnected) { release(); return; }
  e.stopPropagation();
  if (e.type !== 'keydown') return;
  if (!$('.cros-dark').hidden) { $('.cros-dark').hidden = true; e.preventDefault(); return; }
  if (e.key === 'Escape') {
    if (closeMenu(true)) return;
    if ($('.cros-modal')) { $('.cros-modal').shut(); return; }
    if ($$('[data-panel]').some((p) => !p.hidden)) { setPanel(null); return; }
  }
  const menu = $('.cros-menu');
  if (!menu.hidden && /^Arrow(?:Up|Down)$/.test(e.key)) {
    const all = [...menu.children]; const n = all.length;
    all[(all.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : n - 1) + n) % n].focus();
  } else if (e.altKey && !e.ctrlKey && /^Digit[1-9]$/.test(e.code) && !e.shiftKey) $$('.cros-apps .cros-app').at(e.code === 'Digit9' ? -1 : Number(e.code.at(-1)) - 1)?.click();
  else if (e.altKey && e.shiftKey && !e.ctrlKey && /^Key[SN]$/.test(e.code)) { const p = e.code === 'KeyS' ? 'qs' : 'notes'; setPanel(isOpen(p) ? null : p); } else { os?.key(e); return; }
  e.preventDefault();
}
// With Esc locked, a tap closes panels and holding it still leaves full screen. Chrome and Edge only; a refusal is fine.
const lockEsc = () => navigator.keyboard?.lock?.(['Escape'])?.catch(() => {});
const onFullscreen = () => { if (!root.isConnected) release(); else if (document.fullscreenElement) lockEsc(); };
/** The first event, tick or full screen change after the cover is gone undoes all of it. */
function release() {
  if (!timer) return;
  for (const k of KEYS) window.removeEventListener(k, contain, true);
  document.removeEventListener('fullscreenchange', onFullscreen);
  navigator.keyboard?.unlock?.();
  clearInterval(timer);
  timer = 0;
  os?.hide();
}

export function crosDesktop() {
  if (!root) build();
  release(); // the last time's, when nothing has happened since
  setPanel(null);
  closeMenu();
  $('.cros-modal')?.shut();
  $('.cros-dark').hidden = true;
  refresh();
  for (const k of KEYS) window.addEventListener(k, contain, true);
  document.addEventListener('fullscreenchange', onFullscreen);
  timer = setInterval(() => { if (!root.isConnected) release(); else { os?.tick(); refresh(); } }, 1000);
  lockEsc();
  load().catch(() => { /* asked for again when an app is opened */ });
  return root;
}
