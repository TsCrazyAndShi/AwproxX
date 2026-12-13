/* The home page. */
import { h, mount } from '../core/dom.js';
import { BANDS, SUBJECTS, bandById } from './content.js';
import { activityById, dailyPick, ACTIVITIES } from './catalog.js';
import { store } from './store.js';
import { learnerForm } from './learner-form.js';
import { heroArt } from './hero-art.js';
import { bandCard, subjectCard, activityCard, section, miniStars } from './cards.js';

const FEATURES = [
  ['🔓', 'No account needed', 'Open any activity and start. There is nothing to sign up for and nothing to pay.'],
  ['⭐', 'Instant feedback', 'Every answer is checked right away, with the correct answer and a short explanation.'],
  ['♿', 'Made for every learner', 'Bigger text, wider spacing, high contrast, calm mode and read-aloud are one tap away.'],
  ['🔒', 'Private by design', 'Your name, grade band and stars are saved only in your own browser.'],
];

const FAQ = [
  ['Which grades does XDS Global cover?', 'Pre-K through Grade 12, in five bands: Pre-K, K-2, 3-5, 6-8 and 9-12. Some activities, like Music Keys, work for every band.'],
  ['Do I need an account?', 'No. You can open any activity right away. If you type your first name we use it to say hello, and it stays on your device.'],
  ['Where is my progress saved?', 'In this browser, on this device. If you clear your browser data or use another device, your stars start fresh.'],
  ['Is this a full curriculum?', 'No. XDS Global is a practice site. It works well for warm-ups, review and extra practice next to what you are learning in class.'],
  ['Can teachers see what students do?', 'No. Nothing is reported to anyone, so progress is private to each student. Teachers can still share a direct link to any activity.'],
  ['Which devices work best?', 'Any computer, tablet or phone with an up-to-date browser. Reading aloud depends on the voices your device provides.'],
];

function todaysPick() {
  const box = h('div', { class: 'today card' });
  let band = store.learner.band || '35';
  const paint = () => {
    const a = dailyPick(band);
    mount(box,
      h('div', { class: 'today-copy' },
        h('p', { class: 'eyebrow' }, `Today's pick for ${bandById(band).grades}`),
        a ? [h('h3', {}, `${a.emoji} ${a.title}`), h('p', { class: 'muted' }, a.blurb), h('a', { class: 'btn btn-primary', href: `#/play/${a.id}?band=${band}` }, 'Try it now')] : null),
      h('div', { class: 'chip-row', role: 'group', 'aria-label': 'Grade band for today\'s pick' },
        BANDS.map((b) => h('button', { type: 'button', class: `chip-btn ${b.id === band ? 'on' : ''}`, 'aria-pressed': String(b.id === band), onclick: () => { band = b.id; paint(); } }, b.label))));
  };
  paint();
  return box;
}

function progressStrip() {
  const entries = Object.entries(store.progress).sort((a, b) => b[1].at - a[1].at).slice(0, 3);
  if (!entries.length) return null;
  return section('Pick up where you left off', `You have earned ${store.totalStars()} star${store.totalStars() === 1 ? '' : 's'} so far.`,
    h('div', { class: 'grid grid-3' }, entries.map(([id, p]) => { const a = activityById(id); return a ? h('div', { class: 'card resume' }, h('strong', {}, `${a.emoji} ${a.title}`), h('span', { class: 'muted' }, `Best score ${p.best}%`), miniStars(p.stars), h('a', { class: 'btn btn-sm', href: `#/play/${a.id}` }, 'Play again')) : null; })));
}

export function homePage() {
  const name = store.learner.name;
  return h('div', { class: 'home' },
    h('section', { class: 'hero' },
      h('div', { class: 'hero-copy' },
        h('p', { class: 'eyebrow' }, 'Pre-K through Grade 12'),
        h('h1', {}, name ? `Welcome back, ${name}!` : 'Practice that grows with you, from Pre-K to Grade 12.'),
        h('p', { class: 'lead' }, `Free activities in math, reading, science, world studies, computer science and the arts. ${ACTIVITIES.length} activities, no account needed.`),
        h('div', { class: 'row-wrap' }, h('a', { class: 'btn btn-primary btn-lg', href: '#/grades' }, 'Browse grade bands'), h('a', { class: 'btn btn-lg', href: '#/subjects' }, 'Explore subjects'))),
      h('div', { class: 'hero-side' }, heroArt(), h('div', { class: 'card hero-card' }, h('h2', {}, name ? 'Update your details' : 'Start here'), h('p', { class: 'muted' }, 'What is your first name, and which grade band are you in?'), learnerForm()))),
    progressStrip(),
    section('Choose your grade band', 'Each band has activities picked for that stage of learning.', h('div', { class: 'grid grid-5' }, BANDS.map(bandCard))),
    section('Something fresh each day', null, todaysPick()),
    section('Explore by subject', 'Jump straight to the subject you want to practice.', h('div', { class: 'grid grid-3' }, SUBJECTS.map(subjectCard))),
    section('A few favorites', null, h('div', { class: 'grid grid-3' }, ['math-facts', 'science-quiz', 'code-bee'].map((id) => activityCard(activityById(id))))),
    section('Why learners and families choose XDS Global', null, h('div', { class: 'grid grid-4' }, FEATURES.map(([e, t, d]) => h('div', { class: 'card feature' }, h('span', { class: 'feat-emoji', 'aria-hidden': 'true' }, e), h('strong', {}, t), h('span', { class: 'muted' }, d))))),
    section('Questions people ask', null, h('div', { class: 'faq' }, FAQ.map(([q, a]) => h('details', {}, h('summary', {}, q), h('p', {}, a))))));
}
