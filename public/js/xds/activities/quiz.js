/* Generic multiple-choice quiz. The bank comes from ../banks/<name>.js and is keyed by grade band. */
import { h, mount } from '../../core/dom.js';
import { runRounds } from '../rounds.js';
import { sample, shuffle } from '../util.js';

/** Each entry: [question, correct answer, [wrong answers], explanation?] */
export default function mountQuiz(host, ctx) {
  let game = null;
  let gone = false;
  mount(host, h('div', { class: 'loading' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Getting your questions...'));
  import(`../banks/${ctx.activity.bank}.js`).then(({ default: bank }) => {
    if (gone) return;
    const pool = bank[ctx.band];
    if (!pool?.length) { mount(host, h('p', { class: 'muted center' }, 'There are no questions for this grade band yet.')); return; }
    let deck = [];
    game = runRounds(mount(host), ctx, {
      total: Math.min(10, pool.length),
      next(i) {
        if (i === 0) deck = sample(pool, Math.min(10, pool.length));
        const [question, right, wrongs, explain = ''] = deck[i];
        return { prompt: question, choices: shuffle([right, ...wrongs]).map((c) => ({ label: c, value: c })), answer: right, explain };
      },
    });
  }).catch((err) => { console.error(err); if (!gone) mount(host, h('p', { class: 'muted center' }, 'The questions could not be loaded. Please try again.')); });
  return { destroy() { gone = true; game?.destroy(); } };
}
