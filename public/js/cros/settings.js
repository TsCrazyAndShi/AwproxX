/* The settings of the backup key's Chromebook-style screen (../core/cros-screen.js): the pages of its Settings app (PAGES) and those
 * behind the tiles of Quick Settings (TRAY), in ChromeOS's own words. A row switches a setting that this screen really has, leads
 * somewhere, or tells what is true about this device. The rest is kept by "the administrator", as on a Chromebook from school. */
import { formatBytes, h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { APPS, BLUETOOTH, CHEVRON, OFFICE, WALLS, appIcon, clock, get, line, refresh, says, slider } from '../core/cros-screen.js';

export const CSS = `
.cros-set-bar{height:56px;box-sizing:border-box;display:flex;align-items:center;gap:12px;padding:0 24px}
.cros .cros-set-bar h2{width:260px;font-size:18px;font-weight:500}
.cros .cros-set-bar .cros-field{flex:1;max-width:680px;margin-inline:auto;height:40px;border-radius:20px;padding:0 20px;background:var(--card)}
.cros-set{display:flex;height:calc(100% - 56px);position:relative}
.cros-set-nav{flex:none;width:272px;box-sizing:border-box;overflow-y:auto;padding:0 8px 16px 16px;display:flex;flex-direction:column;gap:4px}
.cros .cros-set-nav button{flex:none;display:flex;align-items:center;gap:12px;min-height:60px;box-sizing:border-box;padding:4px 12px;border-radius:16px}
.cros .cros-set-nav .icon{color:var(--pri)}
.cros .cros-set-nav button:hover{background:var(--hover)}
.cros .cros-set-nav [aria-current]{background:var(--pri);color:var(--onpri)}
.cros .cros-set-nav [aria-current] :is(.icon,.cros-sub){color:inherit}
.cros-set-page{flex:1;min-width:0;overflow-y:auto;padding:0 24px 32px}
.cros .cros-set-page>*{max-width:680px;margin-inline:auto}
.cros-set-head{display:flex;align-items:center;gap:8px;min-height:48px}
.cros .cros-set-head h2{font-size:16px;font-weight:500}
.cros .cros-card-title{padding:16px 8px 8px;color:var(--pri);font-size:14px;font-weight:500}
.cros-card{border-radius:16px;background:var(--card);overflow:hidden}
.cros-card+.cros-card{margin-top:16px}
.cros .cros-row{display:flex;align-items:center;gap:16px;width:100%;box-sizing:border-box;min-height:56px;padding:8px 20px}
.cros .cros-row:not(:first-child){border-top:1px solid var(--line)}
.cros button:is(.cros-row,.cros-both>*):hover{background:var(--hover)}
.cros .cros-row:focus-visible{outline-offset:-2px}
.cros .cros-row>.icon,.cros-row .cros-row>.icon{color:var(--text2)}
.cros .cros-row .cros-ico,.cros .cros-row .cros-ico img{width:28px;height:28px}
.cros .cros-row .cros-ico .icon{width:16px;height:16px}
.cros-row-text{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;font-size:14px;overflow-wrap:anywhere}
.cros .cros-row[data-managed] .cros-row-text>:first-child{opacity:.7}
.cros .cros-both{padding:0;gap:0}
.cros .cros-both>.cros-row{border:0;flex:1;width:auto}
.cros .cros-both>[role=switch]{align-self:stretch;display:grid;place-items:center;padding:0 20px;border-left:1px solid var(--line)}
.cros-switch{flex:none;position:relative;width:32px;height:16px;border-radius:8px;background:var(--off);transition:background .15s}
.cros-switch::after{content:"";position:absolute;left:2px;top:2px;width:12px;height:12px;border-radius:50%;background:var(--knob);transition:transform .15s}
.cros :is([aria-checked=true]>.cros-switch,.cros-switch.on){background:var(--pri)}
.cros :is([aria-checked=true]>.cros-switch,.cros-switch.on)::after{transform:translateX(16px);background:var(--onpri)}
.cros [data-managed]>.cros-switch{opacity:.4}
.cros .cros-row>.cros-slidebar{flex:0 1 240px}
.cros .cros-row .cros-track{background:var(--off)}
.cros .cros-qs-page .cros-slidebar{flex:1}
.cros .cros-field{font:inherit;color:inherit;box-sizing:border-box;height:36px;padding:0 12px;border:0;border-radius:8px;background:var(--field)}
.cros [type=number]{-moz-appearance:textfield;appearance:textfield}
.cros [type=number]::-webkit-inner-spin-button{display:none}
.cros .cros-field option{background:var(--card)}
.cros-walls{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px;padding:16px}
.cros .cros-walls button{height:88px;border-radius:12px}
.cros .cros-walls [aria-checked=true],.cros .cros-themes [aria-checked=true]{box-shadow:0 0 0 2px var(--card),0 0 0 4px var(--pri)}
.cros-themes{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;padding:16px}
.cros .cros-themes button{height:72px;border-radius:12px;background:var(--page);display:grid;place-content:center;justify-items:center;gap:6px}
.cros-qs-page{display:flex;flex-direction:column;gap:8px}
.cros-qs-head{display:flex;align-items:center;gap:8px;height:32px}
.cros .cros-qs-head h2{font-size:16px;font-weight:500}
.cros-qs-page .cros-card+.cros-card{margin-top:0}
.cros .cros-qs-page .cros-card{background:var(--pill)}
.cros .cros-qs-page .cros-row{padding:8px 16px;min-height:48px}
.cros-focus{display:grid;justify-items:center;gap:4px;padding:16px}
.cros .cros-focus b{font-size:20px;font-weight:500}
.cros .cros-focus .cros-field{width:96px;height:56px;border-radius:12px;font-size:28px;text-align:center}
.cros-acts{display:flex;justify-content:center;gap:8px;margin-top:12px}
.cros .cros-set-menu{display:none}
@container (max-width:760px){
.cros .cros-set-bar h2{width:auto}
.cros .cros-set-menu{display:grid}
.cros .cros-set-nav{display:none;position:absolute;inset:0 auto 0 0;z-index:1;background:var(--page);box-shadow:8px 0 16px rgba(0,0,0,.3)}
.cros .cros-set-nav.open{display:flex}
.cros-set-page{padding:0 16px 24px}
}`;

// ------------------------------------------------------------------ rows
// Words as they are, or "@battery" for what says.battery() says at the moment.
const text = (t, cls) => (t[0] === '@' ? h('span', { class: cls, 'data-say': t.slice(1) }) : h('span', { class: cls }, t));
const words = (title, sub) => h('span', { class: 'cros-row-text' }, text(title), sub && text(sub, 'cros-sub'));
const row = (tag, props, ...inside) => h(tag, { class: 'cros-row', type: tag === 'button' && 'button', ...props }, ...inside);
const knob = (on) => h('span', { class: ['cros-switch', on && 'on'] });
/** Switches the setting `k`. `when`: shown only while this other setting is on ("!wifi": while it is off). */
const turns = (title, sub, k, when) => row('button', { role: 'switch', 'data-k': k, 'data-when': when }, words(title, sub), knob());
/** Leads to a page, an app or a real website. */
const leads = (title, sub, where, ico, when) => row('button', { 'data-go': where, 'data-when': when }, typeof ico === 'string' ? icon(ico) : ico, words(title, sub), where.startsWith('https:') ? icon('external') : line(CHEVRON));
/** Kept by the administrator. `on`: it is a switch, and stays like this. */
const kept = (title, sub, on, when) => row('button', { 'data-managed': true, 'aria-disabled': 'true', 'data-when': when }, words(title, sub), line(OFFICE), on !== undefined && knob(on));
const tells = (title, sub, when) => row('div', { 'data-when': when }, words(title, sub));
const slides = (title, sub, bar, when) => row('div', { 'data-when': when }, title && words(title, sub), bar);
const picks = (title, sub, k, options) => row('div', {}, words(title, sub), h('select', { class: 'cros-field', 'data-k': k, 'aria-label': title }, Object.entries(options).map(([v, t]) => h('option', { value: v }, t))));
const card = (title, ...rows) => [title && h('h2', { class: 'cros-card-title' }, title), h('div', { class: 'cros-card' }, rows)];
/** A choice of a few, side by side: [value, what the button shows, its name]. */
const choice = (cls, name, k, options, look) => h('div', { class: cls, role: 'radiogroup', 'aria-label': name }, options.map(([v, text, ...more]) => h('button', { type: 'button', role: 'radio', 'data-k': k, 'data-v': v, 'aria-label': text, title: text, ...look?.(...more) }, !look && [icon(...more), text])));

const brightness = () => slider('Brightness', 'sun', 'light');
const volume = () => slider('Volume', 'volume', 'volume');

let room = null; // what the browser says about its storage
const connection = navigator.connection;
Object.assign(says, {
  online: () => (navigator.onLine ? 'Connected' : 'Not connected'),
  camera: () => (get('camera') ? 'Camera access is allowed for apps, websites with the camera permission, and system services' : 'Camera access is blocked'),
  used: () => formatBytes(room?.usage),
  free: () => formatBytes(room ? room.quota - room.usage : NaN),
  screen: () => `Looks like ${Math.round((screen.width * 100) / get('zoom'))} x ${Math.round((screen.height * 100) / get('zoom'))}`,
  until: () => `Until ${clock(get('focus'))}`,
});
const BROWSER = /(?:Chrome|Firefox|Version)\/([\d.]+)/.exec(navigator.userAgent)?.[1] || '';
/** Apps that send notifications, and so have a switch for them. */
const SENDERS = ['System', 'Text', 'Canvas', 'Clock'];

// ------------------------------------------------------------------ the pages of Settings
const MENU = [
  ['internet', icon('wifi'), 'Internet', '@wifi'], ['bluetooth', line(BLUETOOTH), 'Bluetooth', '@bluetooth'], ['devices', icon('link'), 'Connected devices', 'Phone Hub, Nearby Share'], ['accounts', icon('user'), 'Accounts', '1 account'],
  ['device', icon('laptop'), 'Device', 'Keyboard, touchpad, print, display'], ['style', icon('palette'), 'Wallpaper and style', 'Dark theme, screen saver'], ['privacy', icon('shield'), 'Privacy and security', 'Lock screen, controls'], ['apps', icon('grid'), 'Apps', 'Notifications, Google Play'],
  ['access', line('M12 5.6a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2M4 8.5l6 1V14l-2 7.5M20 8.5l-6 1V14l2 7.5M10 14.5h4'), 'Accessibility', 'Screen reader, magnification'], ['system', icon('sliders'), 'System preferences', 'Storage, power, language'], ['about', icon('info'), 'About ChromeOS', 'Updates, help, developer options'],
];
/** Every page: its name, the page before it, and its cards. */
export const PAGES = {
  internet: ['Internet', '', () => [
    card('', h('div', { class: 'cros-row cros-both' }, leads('Wi-Fi', '@wifi', 'settings/wifi', 'wifi'), h('button', { type: 'button', role: 'switch', 'data-k': 'wifi', 'aria-label': 'Wi-Fi on or off' }, knob())),
      kept('Hotspot', 'Your administrator has turned hotspot off.', false), kept('VPN', 'Add built-in VPN...')),
    card('', kept('Add connection', 'Add connection is disabled by your administrator'))]],
  wifi: ['Wi-Fi', 'internet', () => [
    card('', turns('Wi-Fi', '@wifi', 'wifi')),
    card('Wi-Fi networks', leads('School Wi-Fi', '@online', 'settings/network', 'wifi', 'wifi'), kept('Guest', 'This network is disabled by your administrator.', undefined, 'wifi'), kept('Library', 'Connecting to this network is disabled by your administrator', undefined, 'wifi'), kept('Add Wi-Fi...'), kept('Known networks'))]],
  network: ['School Wi-Fi', 'wifi', () => [
    card('', tells('@online', 'Managed by your Administrator'), connection?.downlink && tells('Speed', `${connection.downlink} Mbps`), kept('Automatically connect to this network', '', true)),
    card('Network', kept('Configure IP address automatically', '', true), kept('Name servers', 'Automatic name servers'), kept('Proxy', 'Enforced by your administrator'))]],
  bluetooth: ['Bluetooth', '', () => [card('', turns('Bluetooth', '@bluetooth', 'bluetooth'), kept('Pair new device')), card('Previously connected', tells('No device connected'))]],
  devices: ['Connected devices', '', () => [card('', kept('Android phone', 'Connect your Chromebook with your phone.'), kept('Nearby Share', '', false))]],
  accounts: ['Accounts', '', () => [
    card('', tells('Student', 'This account is managed by your administrator'), leads('Google Account', 'Data, personal info and security', 'https://myaccount.google.com/', 'user')),
    card('', kept('Add Google Account', 'Your administrator doesn\u2019t allow additional Google Accounts.'), kept('Sync and Google services', 'Enforced by your administrator'))]],
  device: ['Device', '', () => [card('', leads('Mouse and touchpad', '', 'settings/mouse', 'mouse'), leads('Keyboard', '', 'settings/keyboard', 'keyboard'), leads('Printers and scanners', '', 'settings/print', 'file-text'), leads('Audio', '', 'settings/audio', 'volume'), leads('Display', '', 'settings/display', 'monitor'))]],
  mouse: ['Mouse and touchpad', 'device', () => [
    card('Mouse', turns('Reverse scrolling', 'Scroll up to move the page down', 'reverse'), kept('Swap primary mouse button', 'Left button'), kept('Cursor speed')),
    card('Built-in Touchpad', kept('Tap to click', 'To click, tap your touchpad instead of pressing it', true), kept('Touchpad speed'))]],
  keyboard: ['Keyboard', 'device', () => [card('', leads('View keyboard shortcuts', '', 'app/Explore/keys', 'keyboard'), leads('Languages and inputs', '', 'settings/language', 'globe'), kept('Press and hold to automatically repeat the key', '', true), kept('Treat top-row keys as function keys', '', false))]],
  print: ['Printers and scanners', 'device', () => [card('', kept('Add printer', 'Printer configuration is handled by the administrator.'), kept('Print jobs'), kept('Scan', 'Scan documents and images'))]],
  audio: ['Audio', 'device', () => [
    card('Output', tells('Speaker (internal)'), slides('Volume', '', volume()), turns('Mute sound', '', 'mute')),
    card('Input', kept('Microphone (internal)', 'Muted by your administrator', false), kept('Noise cancellation', '', false))]],
  display: ['Display', 'device', () => [
    card('Built-in display', slides('Display brightness', '', brightness()), slides('Display and text size', 'Make items on your screen, including text, smaller or larger', slider('Display and text size', 'search', 'zoom', 80, 130, 5)), kept('Resolution', '@screen'), kept('Orientation', '0° (Default)')),
    card('', turns('Night Light', 'Make it easier to look at your screen or read in dim light', 'night'), slides('Color temperature', 'Cooler to warmer', slider('Color temperature', 'moon', 'warmth', 10, 90), 'night'), kept('Schedule', 'Never'))]],
  style: ['Wallpaper and style', '', () => [
    card('Wallpaper', choice('cros-walls', 'Wallpaper', 'wall', WALLS.map(([name, paint], i) => [i, name, paint]), (paint) => ({ style: { background: paint } }))),
    card('Theme', choice('cros-themes', 'Theme', 'theme', [['light', 'Light', 'sun'], ['dark', 'Dark', 'moon'], ['auto', 'Auto', 'clock']])),
    card('', turns('Autohide shelf', '', 'autohide'), kept('Shelf position', 'Bottom'), kept('Screen saver', 'Off', false))]],
  privacy: ['Privacy and security', '', () => [card('', kept('Lock screen and sign-in', 'Enforced by your administrator'), leads('Manage other people', '', 'settings/people', 'users'), leads('Privacy controls', 'Camera, microphone, location', 'settings/controls', 'shield'))]],
  people: ['Manage other people', 'privacy', () => [card('', kept('Enable Guest browsing', '', false), kept('Show usernames and photos on the sign-in screen', '', false), kept('Restrict sign-in to the following users:', 'Users of your school', true))]],
  controls: ['Privacy controls', 'privacy', () => [card('', turns('Camera access', '@camera', 'camera'), kept('Microphone access', 'Microphone access is blocked', false), kept('Location access', 'Location access is blocked', false), kept('Send diagnostic and usage data', 'Enforced by your administrator', true))]],
  apps: ['Apps', '', () => [card('', leads('Manage your apps', '', 'settings/manage', 'grid'), leads('Notifications', '', 'settings/notes', 'bell'), kept('Google Play Store', 'Your organization has not enabled Google Play Store for your account.', false))]],
  manage: ['Manage your apps', 'apps', () => [card('', APPS.map((a) => leads(a[0], a[4] === '' && 'Blocked by your administrator', `settings/app:${a[0]}`, appIcon(a))))]],
  notes: ['Notifications', 'apps', () => [card('', turns('Do Not Disturb', '', 'dnd'), kept('App badging', '', false)), card('Allow notifications from the following', SENDERS.map((n) => turns(n, '', `notes:${n}`)))]],
  ...Object.fromEntries(APPS.map((a) => [`app:${a[0]}`, [a[0], 'manage', () => [
    card('', a[3] === 2 ? kept('Pin to shelf', 'Pinned by administrator', true) : turns('Pin to shelf', '', `pin:${a[0]}`), SENDERS.includes(a[0]) && turns('Notifications', '', `notes:${a[0]}`), leads('Open', '', `app/${a[0]}`, appIcon(a))),
    card('Permissions', a[0] === 'Camera' ? turns('Camera', '@camera', 'camera') : a[4] === '' ? kept('Access', 'To ask for access, contact the administrator of this device.') : tells('This app requires no special permissions.')),
    card('', kept('Uninstall'))]]])),
  access: ['Accessibility', '', () => [card('', leads('Text-to-Speech', 'ChromeVox screen reader and select-to-speak', 'settings/tts', 'message'), leads('Display and magnification', 'Color inversion, color correction, magnifier, and display settings', 'settings/seeing', 'search'), leads('Keyboard and text input', 'On-screen keyboard, dictation, highlight', 'settings/typing', 'keyboard'), leads('Cursor and touchpad', 'Cursor size, automatic clicks', 'settings/pointing', 'mouse'), leads('Audio and captions', 'Live Caption, mono audio', 'settings/hearing', 'volume'))]],
  tts: ['Text-to-Speech', 'access', () => [card('', turns('ChromeVox', 'Screen reader that reads what has the focus', 'speak'), kept('Select-to-speak', '', false))]],
  seeing: ['Display and magnification', 'access', () => [card('', turns('Color inversion', '', 'invert'), turns('Color correction', 'Grayscale', 'grey'), turns('Full-screen magnifier', 'Zoom in to make items on the screen bigger. The screen follows the cursor.', 'magnify'), kept('Docked magnifier', '', false)), card('', leads('Display settings', '', 'settings/display', 'monitor'))]],
  typing: ['Keyboard and text input', 'access', () => [card('', turns('Highlight item with keyboard focus', '', 'ring'), kept('On-screen keyboard', '', false), kept('Dictation', '', false), kept('Sticky keys', '', false))]],
  pointing: ['Cursor and touchpad', 'access', () => [card('', turns('Show large mouse cursor', '', 'cursor'), kept('Highlight the mouse cursor when it\'s moving', '', false), kept('Automatic clicks', '', false))]],
  hearing: ['Audio and captions', 'access', () => [card('', turns('Live Caption', 'Shows what this Chromebook says', 'caption'), kept('Mono audio', '', false))]],
  system: ['System preferences', '', () => [
    card('', leads('Date and time', '', 'settings/time', 'clock'), leads('Languages and inputs', '', 'settings/language', 'globe'), leads('Storage management', '', 'settings/storage', 'server'), leads('Power', '@source', 'settings/power', 'battery'), kept('Preferred search engine', 'Google')),
    card('Startup', picks('Welcome Recap', 'Open your previous windows and tabs to easily continue where you left off', 'restore', { always: 'Always open', ask: 'Ask every time', no: 'Off' }))]],
  time: ['Date and time', 'system', () => [card('', turns('Use 24-hour clock', '', 'h24'), kept('Time zone', new Intl.DateTimeFormat().resolvedOptions().timeZone))]],
  language: ['Languages and inputs', 'system', () => [card('', kept('Device language', '@keyboard'), kept('Input methods', 'Input methods are configured by your administrator.'), turns('Spell check', '', 'spell'))]],
  storage: ['Storage management', 'system', () => [card('', tells('In use', '@used'), tells('Available', '@free'), leads('My files', '@files', 'app/Files', 'folder'), kept('Browsing data'), kept('Offline storage'))]],
  power: ['Power', 'system', () => [
    card('', tells('Power source', '@source'), tells('Battery', '@battery'), turns('Show battery percentage', '', 'percent'), turns('Battery Saver', 'Turns off blur and motion', 'saver')),
    card('When idle', kept('While inactive and plugged in', 'Turn off display'), kept('While inactive and on battery', 'Sleep'), kept('Sleep when lid is closed', '', true), kept('Adaptive charging', '', true))]],
  about: ['About ChromeOS', '', () => [
    card('', tells('ChromeOS', `Version ${BROWSER} (Official Build) (64-bit)`), kept('Check for updates', 'Updates are managed by your administrator'), leads('See what\'s new', '', 'app/Explore', 'sparkles'), leads('Get help', '', 'https://support.google.com/chromebook/', 'help'), leads('Diagnostics', '', 'settings/diag', 'activity'), kept('Send feedback'), kept('Firmware updates', 'Firmware updates are disabled by your administrator.'), leads('Additional details', '', 'settings/details', 'info')),
    card('Developers', kept('Linux development environment', 'Run developer tools, IDEs, and editors.')),
    card('Reset settings', kept('Powerwash', 'Remove all user accounts and reset your Chromebook to be just like new.'))]],
  diag: ['Diagnostics', 'about', () => [card('', tells('CPU', `${navigator.hardwareConcurrency} cores`), navigator.deviceMemory && tells('Memory', `${navigator.deviceMemory} GB or more`), tells('Battery', '@battery'), tells('Display', '@screen'), tells('Network', '@online'))]],
  details: ['Additional details', 'about', () => [card('', kept('Change channel', 'Stable channel'), kept('Device name', 'Chromebook'), tells('Build details', navigator.userAgent), leads('Managed by your administrator', '', 'settings/managed', line(OFFICE)))]],
  managed: ['Managed by your administrator', '', () => [
    card('', row('div', {}, line(OFFICE), words('Your administrator has blocked some functionality for this device', 'Settings with this mark are chosen by your administrator and cannot be changed here.'))),
    card('Blocked settings', Object.entries(PAGES).filter(([id]) => !/^(?:managed$|app:)/.test(id)).flatMap(([id, [title]]) => build(id).flatMap((c) => [...c.querySelectorAll('[data-managed] .cros-row-text')]).map((t) => leads(t.firstChild.textContent, title, `settings/${id}`, line(OFFICE)))))]],
};
const build = (id) => PAGES[id][2]().flat().filter(Boolean);

let all = null;
/** Settings with these words in their name: [icon, name, the page it is on, where that is]. */
export function findSettings(low) {
  all ||= Object.entries(PAGES).filter(([id]) => id !== 'managed').flatMap(([id, [title, up]]) => [['settings', title, up ? PAGES[up][0] : 'Settings', `settings/${id}`],
    ...(id.startsWith('app:') ? [] : build(id).flatMap((c) => [...c.querySelectorAll('.cros-row:not([data-go]) > .cros-row-text')]).map((t) => ['settings', t.firstChild.textContent, title, `settings/${id}`]))]).filter(([, name, page]) => name && name !== page);
  return all.filter(([, name]) => name.toLowerCase().includes(low));
}

/** The Settings app. */
export function mountSettings(body, ctx, id) {
  const field = h('input', { class: 'cros-field', type: 'search', placeholder: 'Search settings', 'aria-label': 'Search settings', oninput: () => (field.value.trim() ? list() : show(now)) });
  const nav = h('nav', { class: 'cros-set-nav' }, MENU.map(([to, ico, title, sub]) => h('button', { type: 'button', 'data-go': `settings/${to}` }, ico, words(title, sub))));
  const page = h('div', { class: 'cros-set-page' });
  let now = 'internet';
  body.append(h('div', { class: 'cros-set-bar' }, h('button', { class: 'cros-round bare cros-set-menu', type: 'button', title: 'Main menu', 'aria-label': 'Main menu', onclick: () => nav.classList.toggle('open') }, icon('menu')), h('h2', {}, 'Settings'), field), h('div', { class: 'cros-set' }, nav, page));
  function list() {
    const hits = findSettings(field.value.trim().toLowerCase());
    page.replaceChildren(h('div', { class: 'cros-set-head' }, h('h2', {}, hits.length ? 'Search results' : 'No search results found')), h('div', { class: 'cros-card' }, hits.slice(0, 30).map(([, name, on, where]) => leads(name, on, where))));
  }
  function show(to) {
    now = PAGES[to] ? to : now;
    const [title, up] = PAGES[now];
    field.value = '';
    nav.classList.remove('open');
    let top = now;
    while (PAGES[top][1]) top = PAGES[top][1];
    MENU.forEach(([menu], i) => { if (menu === top) nav.children[i].setAttribute('aria-current', 'page'); else nav.children[i].removeAttribute('aria-current'); });
    const [at, box] = [nav.querySelector('[aria-current]') || nav, nav].map((e) => e.getBoundingClientRect());
    nav.scrollTop += Math.max(0, at.bottom - box.bottom) + Math.min(0, at.top - box.top);
    page.replaceChildren(h('div', { class: 'cros-set-head' }, up && h('button', { class: 'cros-round bare', type: 'button', title: 'Back', 'aria-label': 'Back', 'data-go': `settings/${up}` }, icon('arrow-left')), h('h2', {}, title)), ...build(now));
    page.scrollTop = 0;
    if (now === 'storage') navigator.storage?.estimate?.().then((e) => { room = e; refresh(); }, () => {});
    refresh();
  }
  show(id);
  return { show, getState: () => now };
}

// ------------------------------------------------------------------ the pages behind the tiles of Quick Settings
/** Every page: its name and its cards. */
export const TRAY = {
  internet: ['Internet', () => [card('', turns('Wi-Fi', '', 'wifi'), leads('School Wi-Fi', 'Managed by your Administrator', 'settings/network', 'wifi', 'wifi'), kept('Add Wi-Fi...')), card('', leads('Network settings', '', 'settings/internet', 'settings'))]],
  bluetooth: ['Bluetooth', () => [card('', turns('Bluetooth', '@bluetooth', 'bluetooth'), kept('Pair new device'), tells('No device connected')), card('', leads('Bluetooth settings', '', 'settings/bluetooth', 'settings'))]],
  cast: ['Cast screen', () => [card('', tells('Cast your screen from your Chromebook', 'Make sure your Chromebook is on the same Wi-Fi network as your Chromecast device.'), kept('Available devices', 'Disabled by your administrator'))]],
  keyboard: ['Keyboard', () => [card('', tells('@keyboard', 'Input methods are configured by your administrator'), leads('Keyboard settings', '', 'settings/keyboard', 'settings'))]],
  audio: ['Audio settings', () => [card('Output', tells('Speaker (internal)'), slides('', '', volume()), turns('Mute sound', '', 'mute'), turns('Live Caption', '', 'caption')), card('Input', kept('Microphone (internal)', 'Muted by your administrator', false))]],
  display: ['Display settings', () => [card('', slides('', '', brightness()), turns('Night Light', '', 'night'), turns('Dark theme', '', 'dark')), card('', leads('Show display settings', '', 'settings/display', 'settings'))]],
  focus: ['Focus', () => {
    const act = (name, what, quiet) => h('button', { class: ['cros-btn', quiet && 'quiet'], type: 'button', 'data-go': `focus/${what}` }, name);
    return [
      h('div', { class: 'cros-focus' }, ...(get('focus')
        ? [h('b', {}, 'Focus is on'), h('span', { class: 'cros-sub', 'data-say': 'until' }), h('span', { 'data-say': 'focus' }), h('div', { class: 'cros-acts' }, act('+10 min', 'more', true), act('Finish', 'toggle'))]
        : [h('input', { class: 'cros-field', type: 'number', min: 1, max: 300, 'data-k': 'minutes', 'aria-label': 'Minutes' }), h('span', { class: 'cros-sub' }, 'minutes'), h('div', { class: 'cros-acts' }, act('Start', 'toggle'))])),
      card('', turns('Do Not Disturb while in Focus', '', 'focusDnd'), kept('Focus sounds', 'Blocked by your administrator'))];
  }],
};
export const trayCards = (id) => TRAY[id][1]().flat(2).filter(Boolean);
