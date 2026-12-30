/* What opens from the right end of the taskbar: quick settings, and notifications with a calendar. */
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { prefs } from '../core/prefs.js';
import { auth } from '../core/auth.js';
import { rangeInput } from '../core/ui.js';
import { formatTime, formatDate, locale } from '../core/theme.js';
import { avatarEl } from '../ui/account.js';
import { profiles, BUILTIN_ID } from '../proxy/profiles.js';
import { appTile } from './apps.js';
import { profile, keep } from './profile.js';

/** Quick settings. Every tile shows how things really are, and says why when it cannot be used. */
export function quickSettings(d) {
  const offs = [];
  const tiles = h('div', { class: 'os-q-tiles' });
  const tile = (label, ic, on, run, { sub = '', disabled = '' } = {}) => h('button', { class: 'os-q-tile', type: 'button', 'aria-pressed': String(Boolean(on)), disabled: Boolean(disabled), title: disabled || sub || label, onclick: run }, h('span', { class: 'os-q-pill' }, icon(ic)), h('span', { class: 'truncate' }, label));
  const flip = (id) => () => prefs.set(id, !prefs.get(id));
  const network = (p, name, ic) => {
    const on = profiles.activeId() === p.id;
    return tile(name, ic, on, () => profiles.setActive(on ? BUILTIN_ID : p.id), { sub: on ? `Every website goes through ${name}` : `Send every website through ${name}`, disabled: on || p.available ? '' : p.unavailableReason });
  };
  const paint = () => {
    const proxy = d.proxy();
    const at = [...tiles.children].indexOf(document.activeElement); // the keyboard stays on the tile it pressed
    mount(tiles,
      tile('Proxy', proxy.ready ? 'wifi' : 'wifi-off', proxy.ready, () => { d.closePopover(); d.launch('settings', { category: 'proxy' }); }, { sub: proxy.text }),
      network(profiles.tor(), 'Tor', 'onion'),
      network(profiles.i2p(), 'I2P', 'globe'),
      tile('Do not disturb', 'bell-off', d.dnd, () => d.setDnd(!d.dnd)),
      tile('Dark theme', 'moon', prefs.get('appearance.theme') !== 'light', () => prefs.set('appearance.theme', prefs.get('appearance.theme') === 'light' ? 'dark' : 'light')),
      tile('Full screen', document.fullscreenElement ? 'fullscreen-exit' : 'fullscreen', document.fullscreenElement === document.documentElement, () => d.fullScreen()),
      tile('Glass', 'layers', prefs.get('appearance.glass'), flip('appearance.glass')),
      tile('Animations', 'sparkles', prefs.get('appearance.animations'), flip('appearance.animations')),
      tile('Low power', 'zap', prefs.get('performance.lowPower'), flip('performance.lowPower')));
    tiles.children[at]?.focus({ preventScroll: true });
  };
  for (const id of ['appearance.theme', 'appearance.glass', 'appearance.animations', 'performance.lowPower', 'proxy.profile']) offs.push(prefs.on(`change:${id}`, paint));
  offs.push(profiles.on('change', paint), d.on('proxy', paint), d.on('dnd', paint));
  document.addEventListener('fullscreenchange', paint);
  offs.push(() => document.removeEventListener('fullscreenchange', paint));
  paint();
  profiles.loadInfo().then(paint);

  const slider = (id, name, ic, off, press) => {
    const button = h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button' });
    const range = rangeInput({ min: 0, max: id === 'sound.volume' ? 100 : 70, step: 1, value: prefs.get(id), label: name, onChange: (v) => prefs.set(id, v), onInput: (v) => { if (id !== 'sound.volume') prefs.set(id, v); } });
    const show = () => { button.replaceChildren(icon(off() ? 'volume-off' : ic)); button.setAttribute('aria-label', press.label()); button.dataset.tip = press.label(); };
    button.addEventListener('click', () => { press.run(); show(); });
    show();
    return h('div', { class: 'os-q-slider' }, button, range);
  };
  const user = auth.user;
  const name = user?.displayName || profile.data.displayName || 'Guest';
  const el = h('div', { class: 'os-quick' }, tiles,
    h('div', { class: 'os-q-sliders' },
      slider('sound.volume', 'Volume', 'volume', () => !prefs.get('sound.effects'), { label: () => (prefs.get('sound.effects') ? 'Turn system sounds off' : 'Turn system sounds on'), run: flip('sound.effects') }),
      slider('wallpaper.dim', 'Dim the wallpaper', 'sun', () => false, { label: () => 'Wallpaper settings', run: () => { d.closePopover(); d.launch('settings', { category: 'wallpaper' }); } })),
    h('div', { class: 'os-q-foot' },
      h('button', { class: 'os-l-user', type: 'button', 'aria-label': 'Account', onclick: () => { d.closePopover(); d.launch('settings', { category: 'account' }); } }, avatarEl(user || { displayName: name, avatarColor: profile.data.avatarColor }, { size: 'sm' }), h('span', { class: 'truncate', translate: keep(name) }, name)),
      h('span', { class: 'grow dim truncate', style: { textAlign: 'right', paddingRight: '0.4rem' } }, d.batteryText || ''),
      h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button', 'aria-label': 'Settings', 'data-tip': 'Settings', onclick: () => { d.closePopover(); d.launch('settings'); } }, icon('settings')),
      h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button', 'aria-label': 'Power', 'data-tip': 'Power', onclick: (e) => d.powerMenu(e.currentTarget) }, icon('power'))));
  el.destroy = () => offs.forEach((f) => f());
  return el;
}

function calendar() {
  let view = new Date();
  view.setDate(1);
  const box = h('div', {});
  const go = (by) => () => { view = new Date(view.getFullYear(), view.getMonth() + by, 1); paint(); };
  const paint = () => {
    const [year, month] = [view.getFullYear(), view.getMonth()];
    const today = new Date();
    const before = (new Date(year, month, 1).getDay() + 6) % 7;
    const names = [...Array(7)].map((_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(locale(), { weekday: 'narrow' }));
    const days = [...Array(42)].map((_, i) => new Date(year, month, 1 - before + i));
    const same = (a, b) => a.toDateString() === b.toDateString();
    mount(box,
      h('div', { class: 'os-cal-head' }, h('strong', {}, view.toLocaleDateString(locale(), { month: 'long', year: 'numeric' })),
        h('div', { class: 'row', style: { gap: '2px' } },
          month !== today.getMonth() || year !== today.getFullYear() ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => { view = new Date(); view.setDate(1); paint(); } }, 'Today') : null,
          h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button', 'aria-label': 'Previous month', onclick: go(-1) }, icon('chevron-left')),
          h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button', 'aria-label': 'Next month', onclick: go(1) }, icon('chevron-right')))),
      h('div', { class: 'os-cal-grid' }, names.map((n) => h('span', { class: 'dim' }, n)), days.map((day) => h('span', { class: `os-cal-d ${day.getMonth() === month ? '' : 'out'} ${same(day, today) ? 'today' : ''}`, 'aria-current': same(day, today) ? 'date' : null }, String(day.getDate())))));
  };
  paint();
  return box;
}

/** Notifications above, the date and a calendar below. */
export function notificationCenter(d) {
  const list = h('div', { class: 'os-pane os-notif' });
  const paint = () => {
    d.notifications.forEach((n) => { n.read = true; });
    d.renderStatusRight();
    const had = list.contains(document.activeElement);
    mount(list,
      h('div', { class: 'os-n-head' }, h('strong', { class: 'grow' }, 'Notifications'),
        h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button', 'aria-label': d.dnd ? 'Turn do not disturb off' : 'Turn do not disturb on', 'aria-pressed': String(d.dnd), 'data-tip': d.dnd ? 'Do not disturb is on' : 'Do not disturb', onclick: () => { d.setDnd(!d.dnd); paint(); } }, icon(d.dnd ? 'bell-off' : 'bell')),
        d.notifications.length ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { d.notifications = []; paint(); } }, 'Clear all') : null),
      d.notifications.length
        ? h('div', { class: 'os-n-list' }, d.notifications.slice(0, 30).map((n) => h('button', { class: 'os-n-item', type: 'button', onclick: () => { d.closePopover(); n.onClick?.(); } }, n.app ? appTile(n.app, 30) : icon('bell'), h('div', { class: 'grow' }, h('div', { class: 'os-n-title', translate: n.theirs.includes('title') ? 'no' : null }, n.title), n.body ? h('div', { class: 'muted os-n-body', translate: n.theirs.includes('body') ? 'no' : null }, n.body) : null), h('span', { class: 'dim' }, new Date(n.at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })))))
        : h('div', { class: 'os-n-none' }, 'You are all caught up.'));
    if (had) list.querySelector('button').focus({ preventScroll: true });
  };
  paint();
  const time = h('span', { class: 'os-cal-time' }, formatTime(new Date()));
  const timer = setInterval(() => { time.textContent = formatTime(new Date()); }, 1000);
  const off = d.on('notify', paint);
  const el = h('div', { class: 'split' }, list, h('div', { class: 'os-pane' }, h('div', { class: 'os-cal-big' }, time, h('span', { class: 'muted' }, formatDate(new Date()))), calendar()));
  el.destroy = () => { clearInterval(timer); off(); };
  return el;
}
