/* The page that hosts one activity. */
import { h, mount } from '../core/dom.js';
import { bandById, subjectById } from './content.js';
import { activityById, loadActivity, bandsText } from './catalog.js';
import { store } from './store.js';
import { pageHead, notFoundPage } from './pages-browse.js';

export function playPage(id, params) {
  const a = activityById(id);
  if (!a) return notFoundPage();
  let band = params.get('band');
  if (!a.bands.includes(band)) band = a.bands.includes(store.learner.band) ? store.learner.band : a.bands[0];
  const host = h('div', { class: 'play-host' });
  let running = null;
  let dead = false;

  const ctx = { activity: a, id: a.id, band, record: (correct, total) => store.record(a.id, correct, total) };

  async function launch() {
    mount(host, h('div', { class: 'loading' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Getting ready...'));
    try {
      const mod = await loadActivity(a);
      if (dead) return;
      mount(host);
      running = mod.default(host, ctx) || null;
    } catch (err) {
      console.error(err);
      mount(host, h('div', { class: 'card notice' }, h('strong', {}, 'This activity could not start.'), h('p', { class: 'muted' }, 'Check your connection and try again.'), h('button', { class: 'btn btn-primary', type: 'button', onclick: launch }, 'Try again')));
    }
  }

  const chips = a.bands.length > 1
    ? h('div', { class: 'chip-row', role: 'group', 'aria-label': 'Grade band' }, h('strong', {}, 'Level:'), a.bands.map((b) => h('a', { class: `chip-btn ${b === band ? 'on' : ''}`, href: `#/play/${a.id}?band=${b}`, 'aria-current': b === band ? 'true' : null }, bandById(b).label)))
    : null;
  const p = store.progress[a.id];
  const el = h('div', { class: 'page play', 'data-subject': a.subject },
    pageHead(`${a.emoji} ${a.title}`, a.blurb, [['Home', '#/'], [subjectById(a.subject).label, `#/subject/${a.subject}`], [a.title]]),
    h('div', { class: 'play-meta' }, chips || h('span', { class: 'chip' }, bandsText(a)), p ? h('span', { class: 'chip' }, `Best: ${p.best}%`) : null),
    h('div', { class: 'card play-card' }, host));
  launch();
  return { title: a.title, el, destroy() { dead = true; try { running?.destroy?.(); } catch { /* ignore */ } } };
}
