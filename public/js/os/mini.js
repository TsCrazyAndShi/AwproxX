/* A small live picture of the desktop, as it is set right now: wallpaper, theme, accent, taskbar and pinned apps. For setup and Settings. */
import { h, mount } from '../core/dom.js';
import { prefs } from '../core/prefs.js';
import { logoEl } from '../core/brand.js';
import { formatTime } from '../core/theme.js';
import { APP_BY_ID } from './apps.js';
import { wallpaperCss } from './wallpapers.js';

const WATCH = ['wallpaper.id', 'appearance.theme', 'appearance.clock24', 'appearance.locale', 'wallpaper.dim', 'dock.pinned', 'dock.style', 'dock.align', 'dock.size', 'dock.autohide', 'desktop.icons'];

export function miniDesktop() {
  const wall = h('div', { class: 'mini-wall' });
  const dim = h('div', { class: 'mini-dim' });
  const icons = h('div', { class: 'mini-icons' });
  const bar = h('div', { class: 'mini-bar' });
  const el = h('div', { class: 'mini', 'aria-hidden': 'true' }, wall, dim, icons,
    h('div', { class: 'mini-win' }, h('div', { class: 'mini-title' }, h('i'), h('i'), h('i')), h('div', { class: 'mini-page' }, h('div', { class: 'mini-side' }, h('i', { class: 'on' }), h('i'), h('i'), h('i')), h('div', { class: 'mini-text' }, h('i'), h('i'), h('i'), h('i'), h('b')))), bar);
  const pic = (id) => h('img', { src: APP_BY_ID.get(id).img, alt: '', decoding: 'async' });
  const paint = (wallpaper, theme, _24, _locale, dimmed, pinned, style, align, size, hide, desk) => {
    wallpaperCss(wallpaper, theme).then((css) => { wall.style.backgroundImage = css; });
    dim.style.opacity = String((dimmed / 100) * (theme === 'light' ? 0.3 : 1));
    mount(icons, desk ? ['files', 'browser', 'store', 'notes'].map(pic) : null);
    bar.className = `mini-bar ${style} ${align} ${size} ${hide ? 'hide' : ''}`;
    mount(bar, h('span', { class: 'mini-apps' }, logoEl(16), pinned.filter((id) => APP_BY_ID.has(id)).slice(0, 12).map(pic)), h('span', { class: 'mini-time' }, formatTime(new Date())));
  };
  el.destroy = prefs.watch(WATCH, paint);
  return el;
}
