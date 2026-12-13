/* Math Workout: typed-answer practice with worked solutions (Grades 6-12). */
import { h, mount } from '../../core/dom.js';
import { runRounds } from '../rounds.js';
import { pick } from '../util.js';
import { parseAnswer, sameNumber, fmtNum } from '../util.js';
import { G68, TOPICS_68 } from '../math-gen-68.js';
import { G912, TOPICS_912 } from '../math-gen-912.js';

export default function mountActivity(host, ctx) {
  const young = ctx.band === '68';
  const gens = young ? G68 : G912;
  const topics = young ? TOPICS_68 : TOPICS_912;
  let topic = 'mixed';
  let game = null;
  const area = h('div');
  const start = () => {
    game?.destroy();
    game = runRounds(mount(area), ctx, { total: 10, next() {
      const g = gens[topic === 'mixed' ? pick(Object.keys(gens)) : topic]();
      return {
        prompt: g.text, answer: g.answer, answerLabel: fmtNum(g.answer), hint: g.hint, explain: g.explain,
        inputMode: 'text', placeholder: 'Type your answer',
        check: (v) => sameNumber(parseAnswer(v.replace(/−/g, '-')), g.answer),
      };
    } });
  };
  const sel = h('select', { id: 'mw-topic', onchange: (e) => { topic = e.target.value; start(); } }, h('option', { value: 'mixed' }, 'Mixed practice'), topics.map(([v, l]) => h('option', { value: v }, l)));
  mount(host, h('div', { class: 'tool-row' }, h('label', { for: 'mw-topic' }, 'Topic:'), sel), h('p', { class: 'fine center' }, 'Use - for negative numbers. Fractions like 1/2 and decimals like 0.5 both work.'), area);
  start();
  return { destroy() { game?.destroy(); } };
}
