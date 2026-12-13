/* Cards for grade bands, subjects and activities. */
import { h } from '../core/dom.js';
import { subjectById } from './content.js';
import { activitiesFor, bandsText } from './catalog.js';
import { store } from './store.js';

export const miniStars = (n) => h('span', { class: 'mini-stars', role: 'img', 'aria-label': `${n} out of 3 stars` }, [1, 2, 3].map((k) => h('span', { class: k <= n ? 'on' : '', 'aria-hidden': 'true' }, '★')));

export function activityCard(a, band) {
  const p = store.progress[a.id];
  return h('a', { class: 'card act-card', href: `#/play/${a.id}${band ? `?band=${band}` : ''}`, 'data-subject': a.subject },
    h('span', { class: 'act-emoji', 'aria-hidden': 'true' }, a.emoji),
    h('span', { class: 'act-body' },
      h('strong', {}, a.title),
      h('span', { class: 'muted' }, a.blurb),
      h('span', { class: 'act-meta' }, h('span', { class: 'chip' }, subjectById(a.subject).label), h('span', { class: 'chip' }, bandsText(a)), p ? miniStars(p.stars) : null)));
}

export function bandCard(b) {
  return h('a', { class: 'card band-card', href: `#/grade/${b.id}`, 'data-band': b.id },
    h('span', { class: 'band-label' }, b.label),
    h('strong', {}, b.grades),
    h('span', { class: 'dim' }, b.ages),
    h('span', {}, b.blurb),
    h('span', { class: 'band-count' }, `${activitiesFor({ band: b.id }).length} activities`));
}

export function subjectCard(s) {
  return h('a', { class: 'card subject-card', href: `#/subject/${s.id}`, 'data-subject': s.id },
    h('span', { class: 'subject-emoji', 'aria-hidden': 'true' }, s.emoji),
    h('strong', {}, s.label),
    h('span', { class: 'muted' }, s.blurb),
    h('span', { class: 'band-count' }, `${activitiesFor({ subject: s.id }).length} activities`));
}

export const section = (title, lead, ...children) => h('section', { class: 'section' },
  h('div', { class: 'section-head' }, h('h2', {}, title), lead ? h('p', { class: 'lead' }, lead) : null), ...children);
