/* Grade band and subject pages. */
import { h } from '../core/dom.js';
import { BANDS, SUBJECTS, bandById, subjectById } from './content.js';
import { activitiesFor } from './catalog.js';
import { bandCard, subjectCard, activityCard, section } from './cards.js';

export const pageHead = (title, lead, crumbs) => h('header', { class: 'page-head' },
  crumbs ? h('nav', { class: 'crumbs', 'aria-label': 'Breadcrumb' }, crumbs.map(([t, href], i) => (href ? [h('a', { href }, t), i < crumbs.length - 1 ? ' / ' : ''] : h('span', { 'aria-current': 'page' }, t)))) : null,
  h('h1', {}, title), lead ? h('p', { class: 'lead' }, lead) : null);

export const notFoundPage = () => ({ title: 'Page not found', el: h('div', { class: 'page' }, pageHead('We could not find that page', 'The link may be old or mistyped.'), h('a', { class: 'btn btn-primary', href: '#/' }, 'Back to the home page')) });

export const gradesPage = () => ({ title: 'Grade bands', el: h('div', { class: 'page' }, pageHead('Grade bands', 'Pick the band that fits you. You can always visit another one.', [['Home', '#/'], ['Grade bands']]), h('div', { class: 'grid grid-5' }, BANDS.map(bandCard))) });

export function gradePage(id) {
  const b = bandById(id);
  if (!b) return notFoundPage();
  const groups = SUBJECTS.map((s) => [s, activitiesFor({ band: id, subject: s.id })]).filter(([, list]) => list.length);
  return { title: b.grades, el: h('div', { class: 'page', 'data-band': id },
    pageHead(`${b.grades}, ${b.ages.toLowerCase()}`, b.blurb, [['Home', '#/'], ['Grade bands', '#/grades'], [b.grades]]),
    groups.map(([s, list]) => section(`${s.emoji} ${s.label}`, null, h('div', { class: 'grid grid-3' }, list.map((a) => activityCard(a, id))))),
    h('nav', { class: 'band-switch', 'aria-label': 'Other grade bands' }, h('strong', {}, 'Other bands:'), BANDS.filter((x) => x.id !== id).map((x) => h('a', { class: 'chip-btn', href: `#/grade/${x.id}` }, x.label)))) };
}

export const subjectsPage = () => ({ title: 'Subjects', el: h('div', { class: 'page' }, pageHead('Subjects', 'Every subject has activities for several grade bands.', [['Home', '#/'], ['Subjects']]), h('div', { class: 'grid grid-3' }, SUBJECTS.map(subjectCard))) });

export function subjectPage(id) {
  const s = subjectById(id);
  if (!s) return notFoundPage();
  return { title: s.label, el: h('div', { class: 'page', 'data-subject': id },
    pageHead(`${s.emoji} ${s.label}`, s.blurb, [['Home', '#/'], ['Subjects', '#/subjects'], [s.label]]),
    BANDS.map((b) => [b, activitiesFor({ band: b.id, subject: id })]).filter(([, l]) => l.length).map(([b, list]) => section(b.grades, b.ages, h('div', { class: 'grid grid-3' }, list.map((a) => activityCard(a, b.id)))))) };
}
