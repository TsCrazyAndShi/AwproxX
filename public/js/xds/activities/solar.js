/* Solar System Explorer: planet facts and a quiz (K-8). */
import { h, mount } from '../../core/dom.js';
import { runRounds } from '../rounds.js';
import { sample, shuffle } from '../util.js';

// diameter in km, distance from the Sun in AU, rotation (one day), orbit (one year)
const P = [
  { n: 'Mercury', d: 4879, au: 0.39, day: '59 Earth days', year: '88 Earth days', type: 'Rocky', c: '#a8a29e', fact: 'The smallest planet and the closest to the Sun.' },
  { n: 'Venus', d: 12104, au: 0.72, day: '243 Earth days', year: '225 Earth days', type: 'Rocky', c: '#e9c46a', fact: 'The hottest planet, because its thick air traps heat.' },
  { n: 'Earth', d: 12742, au: 1.0, day: '24 hours', year: '365 days', type: 'Rocky', c: '#3b82f6', fact: 'The only planet known to have life.' },
  { n: 'Mars', d: 6779, au: 1.52, day: '24.6 hours', year: '687 Earth days', type: 'Rocky', c: '#e76f51', fact: 'Called the Red Planet because of its rusty dust.' },
  { n: 'Jupiter', d: 139820, au: 5.2, day: '9.9 hours', year: '11.9 Earth years', type: 'Gas giant', c: '#d9a066', fact: 'The biggest planet. Its Great Red Spot is a giant storm.' },
  { n: 'Saturn', d: 116460, au: 9.54, day: '10.7 hours', year: '29.4 Earth years', type: 'Gas giant', c: '#e5c07b', fact: 'Famous for its bright rings made of ice and rock.' },
  { n: 'Uranus', d: 50724, au: 19.2, day: '17.2 hours', year: '84 Earth years', type: 'Ice giant', c: '#7dd3fc', fact: 'Spins tilted on its side.' },
  { n: 'Neptune', d: 49244, au: 30.1, day: '16.1 hours', year: '165 Earth years', type: 'Ice giant', c: '#4f6bed', fact: 'The windiest planet and the farthest from the Sun.' },
];
const fmt = (n) => n.toLocaleString('en-US');

export default function mountActivity(host, ctx) {
  let game = null;
  const body = h('div');
  function explore() {
    game?.destroy(); game = null;
    const detail = h('div', { class: 'card planet-detail', 'aria-live': 'polite' });
    const show = (p) => mount(detail, h('h3', {}, p.n), h('p', {}, p.fact), h('dl', { class: 'planet-facts' },
      h('dt', {}, 'Type'), h('dd', {}, p.type), h('dt', {}, 'Width'), h('dd', {}, `${fmt(p.d)} km (Earth is ${fmt(12742)} km)`), h('dt', {}, 'Distance from Sun'), h('dd', {}, `${p.au} AU (Earth = 1 AU)`),
      h('dt', {}, 'One day'), h('dd', {}, p.day), h('dt', {}, 'One year'), h('dd', {}, p.year)));
    const row = h('div', { class: 'planet-row', role: 'list' }, P.map((p) => h('button', { class: 'planet', type: 'button', role: 'listitem', 'aria-label': p.n, onclick: () => show(p) },
      h('span', { class: 'planet-dot', style: { background: p.c, width: `${Math.max(14, Math.sqrt(p.d / 140820) * 90)}px`, height: `${Math.max(14, Math.sqrt(p.d / 140820) * 90)}px` } }), h('span', {}, p.n))));
    mount(body, h('p', { class: 'muted center' }, 'Tap a planet. Circle sizes show how wide each planet is (scaled so the small ones stay visible).'), row, detail);
    show(P[2]);
  }
  function quiz() {
    game = runRounds(mount(body), ctx, { total: 8, next() {
      const kind = Math.floor(Math.random() * 4);
      const names = P.map((p) => p.n);
      const opts = (right) => shuffle([right, ...sample(names.filter((x) => x !== right), 3)]).map((x) => ({ label: x, value: x }));
      if (kind === 0) return { prompt: 'Which planet is the biggest?', choices: opts('Jupiter'), answer: 'Jupiter', explain: 'Jupiter is about 11 times as wide as Earth.' };
      if (kind === 1) return { prompt: 'Which planet is closest to the Sun?', choices: opts('Mercury'), answer: 'Mercury', explain: 'Mercury is only 0.39 AU from the Sun.' };
      if (kind === 2) return { prompt: 'Which planet has famous bright rings?', choices: opts('Saturn'), answer: 'Saturn', explain: "Saturn's rings are made of ice and rock." };
      const p = sample(P, 1)[0];
      return { prompt: `Which planet is described this way? "${p.fact}"`, choices: opts(p.n), answer: p.n, explain: `That is ${p.n}.` };
    } });
  }
  const tab = (label, fn) => h('button', { class: 'btn', type: 'button', onclick: fn }, label);
  mount(host, h('div', { class: 'tool-row' }, tab('Explore', explore), tab('Quiz (8 questions)', quiz)), body);
  explore();
  return { destroy() { game?.destroy(); } };
}
