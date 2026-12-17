/* Shared building blocks for the home page: mode list, cards, sections, buttons and the nav bar. */
import { h } from '../core/dom.js';
import { logoEl } from '../core/brand.js';
import { icon } from '../core/icons.js';

export const MODES = [
  ['Open AWprox', '/awprox', 'globe', 'The proxy browser: tabs, bookmarks, server profiles and a connection test.', true],
  ['AWprox OS', 'os', 'monitor', 'A full desktop with Files, Notes, Calculator, Messenger, Terminal and the browser as an app.'],
  ['Cloud Gaming', '/cloud', 'cloud', 'Games from now.gg (Android and web), played on a screen through the proxy, with fullscreen.'],
  ['AWprox AI', '/ai', 'sparkles', 'Chat with free AI models through OpenRouter. Messages go to the server, not through the proxy.'],
];
const SECTIONS = [['what', 'Proxies'], ['how', 'How it works'], ['modes', 'Browser vs games'], ['privacy', 'Privacy'], ['setup', 'Setup'], ['limits', 'Limits'], ['faq', 'FAQ']];

export const card = ([t, p]) => h('div', { class: 'card hm-card' }, h('h3', {}, t), h('p', { class: 'muted' }, p));
export const section = (id, title, lead, ...body) => h('section', { class: 'hm-sec', id }, h('div', { class: 'hm-wrap' }, h('h2', {}, title), lead ? h('p', { class: 'hm-lead' }, lead) : null, ...body));
// Link attributes for a mode. The OS has no address of its own: its links point at "/" and open it there (core/views.js).
export const modeLink = (href) => (href === 'os' ? { href: '/', 'data-app': 'os' } : { href });
export const buttons = (extra = '') => h('div', { class: `hm-modes ${extra}` }, MODES.map(([label, href, ic, , primary]) => h('a', { class: `btn btn-lg ${primary ? 'btn-primary' : ''}`, ...modeLink(href) }, icon(ic), label)));
export const brand = (size) => h('a', { class: 'brand', href: '/home' }, logoEl(size), h('span', { class: 'brand-text' }, 'AWprox ', h('b', {}, 'X')));

export function nav() {
  const links = h('nav', { class: 'hm-links', id: 'hm-links', 'aria-label': 'Sections' }, SECTIONS.map(([id, label]) => h('a', { href: `#${id}` }, label)));
  const toggle = h('button', { class: 'btn btn-icon hm-menu', type: 'button', 'aria-label': 'Menu', 'aria-expanded': 'false', 'aria-controls': 'hm-links', onclick: (e) => { const on = links.classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', String(on)); } }, icon('menu'));
  links.addEventListener('click', (e) => { if (e.target.closest('a')) links.classList.remove('open'); });
  return h('header', { class: 'hm-nav' }, h('div', { class: 'hm-wrap hm-nav-in' }, brand(30), links,
    h('div', { class: 'hm-nav-cta' }, h('a', { class: 'btn btn-sm btn-primary', href: '/awprox' }, 'Open AWprox'), h('a', { class: 'btn btn-sm hide-sm', href: '/', 'data-app': 'os' }, 'AWprox OS'), h('a', { class: 'btn btn-sm hide-sm', href: '/cloud' }, 'Cloud Gaming')), toggle));
}
