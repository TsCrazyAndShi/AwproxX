/* Math Facts: quick addition, subtraction, multiplication and division (K-5). */
import { h, mount } from '../../core/dom.js';
import { runRounds } from '../rounds.js';
import { between, pick, range } from '../util.js';

const MODES = {
  k2: [['add10', 'Add within 10'], ['add20', 'Add within 20'], ['sub10', 'Subtract within 10'], ['sub20', 'Subtract within 20'], ['mix20', 'Mixed within 20']],
  35: [['times', 'Times tables'], ['div', 'Division facts'], ['mixmd', 'Multiply and divide'], ['addsub', 'Add and subtract within 1,000']],
};

function fact(mode, upTo) {
  if (mode === 'mix20') mode = pick(['add20', 'sub20']);
  if (mode === 'mixmd') mode = pick(['times', 'div']);
  let a; let b;
  switch (mode) {
    case 'add10': a = between(0, 10); b = between(0, 10 - a); return { text: `${a} + ${b} = ?`, answer: a + b, hint: `Start at ${Math.max(a, b)} and count up ${Math.min(a, b)} more.`, explain: `${a} + ${b} = ${a + b}.` };
    case 'add20': a = between(2, 19); b = between(1, 20 - a); return { text: `${a} + ${b} = ?`, answer: a + b, hint: `Start with the bigger number, ${Math.max(a, b)}, and count up.`, explain: `${a} + ${b} = ${a + b}.` };
    case 'sub10': a = between(1, 10); b = between(0, a); return { text: `${a} - ${b} = ?`, answer: a - b, hint: `Start at ${a} and count back ${b}.`, explain: `${a} - ${b} = ${a - b}.` };
    case 'sub20': a = between(5, 20); b = between(1, a); return { text: `${a} - ${b} = ?`, answer: a - b, hint: `Think: what do I add to ${b} to make ${a}?`, explain: `${a} - ${b} = ${a - b}.` };
    case 'times': a = between(2, upTo); b = between(2, 12); return { text: `${a} × ${b} = ?`, answer: a * b, hint: `Skip count by ${a}: ${range(1, Math.min(b, 5)).map((k) => a * k).join(', ')}...`, explain: `${a} × ${b} = ${a * b}.` };
    case 'div': a = between(2, upTo); b = between(2, 12); return { text: `${a * b} ÷ ${a} = ?`, answer: b, hint: `Think: ${a} × ? = ${a * b}.`, explain: `${a * b} ÷ ${a} = ${b} because ${a} × ${b} = ${a * b}.` };
    default: {
      a = between(100, 999); b = between(100, 999);
      if (Math.random() < 0.5) return { text: `${a} + ${b} = ?`, answer: a + b, hint: 'Add the ones, then the tens, then the hundreds.', explain: `${a} + ${b} = ${a + b}.` };
      [a, b] = a >= b ? [a, b] : [b, a];
      return { text: `${a} - ${b} = ?`, answer: a - b, hint: 'Subtract the ones first. Regroup when you need to.', explain: `${a} - ${b} = ${a - b}.` };
    }
  }
}

export default function mountActivity(host, ctx) {
  const modes = MODES[ctx.band] || MODES['35'];
  let game = null;
  let mode = modes[0][0];
  let upTo = 12;
  const area = h('div');
  const start = () => {
    game?.destroy();
    game = runRounds(mount(area), ctx, { total: 10, next() {
      const f = fact(mode, upTo);
      return { prompt: f.text, answer: f.answer, hint: f.hint, explain: f.explain, inputMode: 'numeric', placeholder: 'Type a number', check: (v) => Number(v.replace(/,/g, '')) === f.answer };
    } });
  };
  const modeSel = h('select', { id: 'mf-mode', onchange: (e) => { mode = e.target.value; start(); } }, modes.map(([v, l]) => h('option', { value: v }, l)));
  const tableSel = h('select', { id: 'mf-table', 'aria-label': 'Largest times table', onchange: (e) => { upTo = Number(e.target.value); start(); } }, [[5, 'up to × 5'], [9, 'up to × 9'], [12, 'up to × 12']].map(([v, l]) => h('option', { value: v, selected: v === 12 }, l)));
  mount(host, h('div', { class: 'tool-row' }, h('label', { for: 'mf-mode' }, 'Practice:'), modeSel, ctx.band === '35' ? tableSel : null), area);
  start();
  return { destroy() { game?.destroy(); } };
}
