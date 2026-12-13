/* Site header, footer and the two small dialogs (accessibility, personalize). */
import { h, mount } from '../core/dom.js';
import { store, applyA11y } from './store.js';
import { canSpeak } from './util.js';
import { logo } from './logo.js';
import { openDialog } from './dialog.js';
import { learnerForm } from './learner-form.js';
import { bandById } from './content.js';

const sw = (label, desc, checked, onChange) => h('label', { class: 'switch-row' },
  h('span', {}, h('strong', {}, label), h('small', {}, desc)),
  h('input', { type: 'checkbox', checked, onchange: (e) => onChange(e.target.checked) }));

export function openAccessibility() {
  const size = (v, label) => h('button', { type: 'button', class: `seg ${store.a11y.size === v ? 'on' : ''}`, 'aria-pressed': String(store.a11y.size === v), onclick: (e) => { store.setA11y({ size: v }); applyA11y(); e.currentTarget.parentNode.querySelectorAll('.seg').forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); }); e.currentTarget.classList.add('on'); e.currentTarget.setAttribute('aria-pressed', 'true'); } }, label);
  const set = (patch) => { store.setA11y(patch); applyA11y(); };
  openDialog('Accessibility',
    h('div', { class: 'field' }, h('strong', {}, 'Text size'), h('div', { class: 'seg-row', role: 'group', 'aria-label': 'Text size' }, size('md', 'Normal'), size('lg', 'Large'), size('xl', 'Extra large'))),
    sw('Wider spacing', 'More space between letters, words and lines.', store.a11y.spacing, (v) => set({ spacing: v })),
    sw('High contrast', 'Darker text and stronger outlines.', store.a11y.contrast, (v) => set({ contrast: v })),
    sw('Calm mode', 'Turns off movement and animation.', store.a11y.calm, (v) => set({ calm: v })),
    canSpeak() ? sw('Read questions aloud', 'Uses your device voice when a new question appears.', store.a11y.read, (v) => set({ read: v })) : h('p', { class: 'fine' }, 'Your browser does not offer read-aloud voices, so that option is hidden.'),
    h('p', { class: 'fine' }, 'These choices are saved on this device only.'));
}

export function openPersonalize() {
  const hasStuff = store.learner.name || store.learner.band || store.totalStars();
  const body = [
    h('p', { class: 'muted' }, 'Tell us your first name and grade band so we can greet you and show the right activities. This stays on your device.'),
    learnerForm({ submitLabel: 'Save', onDone: () => dlg.close() }),
    hasStuff ? h('button', { class: 'btn btn-sm btn-quiet', type: 'button', onclick: () => { if (confirm('Clear your name, grade band and all stars from this device?')) { store.resetAll(); dlg.close(); location.reload(); } } }, 'Clear my name and stars') : null,
  ];
  const dlg = openDialog('About you', ...body);
}

export function renderHeader(el, route) {
  const name = store.learner.name;
  const stars = store.totalStars();
  const link = (href, text, key) => h('a', { href, class: route.startsWith(key) ? 'cur' : '', 'aria-current': route.startsWith(key) ? 'page' : null }, text);
  const nav = h('nav', { class: 'site-nav', id: 'site-nav', 'aria-label': 'Main' },
    link('#/grades', 'Grades', '/grade'), link('#/subjects', 'Subjects', '/subject'), link('#/teachers', 'Teachers & families', '/teachers'), link('#/about', 'About', '/about'));
  const menuBtn = h('button', { class: 'btn btn-icon menu-btn', type: 'button', 'aria-label': 'Menu', 'aria-expanded': 'false', 'aria-controls': 'site-nav', onclick: (e) => { const open = nav.classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', String(open)); } }, '☰');
  mount(el,
    h('a', { class: 'brand', href: '#/' }, logo(36), h('span', {}, 'XDS ', h('b', {}, 'Global'))),
    nav,
    h('div', { class: 'site-tools' },
      stars ? h('span', { class: 'star-badge', title: 'Stars you have earned on this device' }, `★ ${stars}`) : null,
      h('button', { class: 'btn btn-sm', type: 'button', onclick: openAccessibility }, h('span', { 'aria-hidden': 'true' }, 'Aa '), 'Accessibility'),
      h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: openPersonalize }, name ? `Hi, ${name}` : 'Start here'),
      menuBtn));
  nav.addEventListener('click', (e) => { if (e.target.closest('a')) { nav.classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); } });
}

export function renderFooter(el) {
  const band = bandById(store.learner.band);
  mount(el,
    h('div', { class: 'foot-grid' },
      h('div', {}, h('a', { class: 'brand', href: '#/' }, logo(30), h('span', {}, 'XDS ', h('b', {}, 'Global'))), h('p', { class: 'muted' }, 'Free practice activities for Pre-K through Grade 12.')),
      h('div', {}, h('strong', {}, 'Learn'), h('a', { href: '#/grades' }, 'Grade bands'), h('a', { href: '#/subjects' }, 'Subjects'), band ? h('a', { href: `#/grade/${band.id}` }, `My band: ${band.grades}`) : null),
      h('div', {}, h('strong', {}, 'About'), h('a', { href: '#/teachers' }, 'Teachers & families'), h('a', { href: '#/about' }, 'About XDS Global'), h('a', { href: '#/privacy' }, 'Privacy'), h('a', { href: '#/accessibility' }, 'Accessibility'))),
    h('p', { class: 'fine center' }, `© ${new Date().getFullYear()} XDS Global. Your name and progress stay on your own device.`));
}
