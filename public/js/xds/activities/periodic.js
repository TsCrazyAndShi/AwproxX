/* Periodic Table Explorer: browse all 118 elements, then take a quiz (Grades 6-12). */
import { h, mount } from '../../core/dom.js';
import { runRounds } from '../rounds.js';
import { pick, sample, shuffle } from '../util.js';
import { ELEMENTS, CATEGORIES } from '../elements.js';

export default function mountActivity(host, ctx) {
  let game = null; let filter = '';
  const body = h('div');

  function explore() {
    game?.destroy(); game = null;
    const detail = h('div', { class: 'card el-detail', 'aria-live': 'polite' });
    const show = (e) => mount(detail, h('div', { class: `el-big cat-${e.cat}` }, h('small', {}, e.n), h('strong', {}, e.symbol)), h('div', {}, h('h3', {}, e.name),
      h('p', {}, `Atomic number ${e.n}. Atomic mass ${e.mass}${e.mass.startsWith('[') ? ' (mass number of its most stable isotope)' : ''}.`), h('p', { class: 'muted' }, CATEGORIES[e.cat])));
    const cells = ELEMENTS.map((e) => h('button', { class: `el cat-${e.cat}`, type: 'button', style: { gridRow: e.row, gridColumn: e.col }, 'aria-label': `${e.name}, atomic number ${e.n}`, onclick: () => show(e) }, h('small', {}, e.n), h('strong', {}, e.symbol)));
    const table = h('div', { class: 'ptable', role: 'group', 'aria-label': 'Periodic table' }, cells);
    const apply = () => cells.forEach((c, i) => c.classList.toggle('dimmed', Boolean(filter) && ELEMENTS[i].cat !== filter));
    const legend = h('div', { class: 'chip-row el-legend' }, Object.entries(CATEGORIES).map(([k, label]) => h('button', { type: 'button', class: `chip-btn cat-${k}`, 'aria-pressed': 'false', onclick: (e) => { filter = filter === k ? '' : k; legend.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', 'false')); if (filter) e.currentTarget.setAttribute('aria-pressed', 'true'); apply(); } }, label)));
    mount(body, legend, h('div', { class: 'ptable-wrap' }, table), detail);
    show(ELEMENTS[5]);
  }
  function quiz() {
    game = runRounds(mount(body), ctx, { total: 10, next() {
      const e = pick(ELEMENTS.filter((x) => x.n <= (ctx.band === '68' ? 54 : 92)));
      const others = (f) => sample(ELEMENTS.filter((x) => x.n !== e.n && x.n <= 92), 3).map(f);
      const kind = Math.floor(Math.random() * 4);
      if (kind === 0) return { prompt: `What is the symbol for ${e.name}?`, choices: shuffle([e.symbol, ...others((x) => x.symbol)]).map((v) => ({ label: v, value: v })), answer: e.symbol, explain: `${e.name} has the symbol ${e.symbol}.` };
      if (kind === 1) return { prompt: `Which element has the symbol ${e.symbol}?`, choices: shuffle([e.name, ...others((x) => x.name)]).map((v) => ({ label: v, value: v })), answer: e.name, explain: `${e.symbol} stands for ${e.name}.` };
      if (kind === 2) return { prompt: `What is the atomic number of ${e.name}?`, choices: shuffle([...new Set([String(e.n), ...others((x) => String(x.n))])]).map((v) => ({ label: v, value: v })), answer: String(e.n), explain: `${e.name} has ${e.n} protons, so its atomic number is ${e.n}.` };
      return { prompt: `${e.name} belongs to which group of elements?`, choices: shuffle([CATEGORIES[e.cat], ...sample(Object.values(CATEGORIES).filter((c) => c !== CATEGORIES[e.cat]), 3)]).map((v) => ({ label: v, value: v })), answer: CATEGORIES[e.cat], explain: `${e.name} is classed as: ${CATEGORIES[e.cat]}.` };
    } });
  }
  const tab = (label, fn) => h('button', { class: 'btn', type: 'button', onclick: fn }, label);
  mount(host, h('div', { class: 'tool-row' }, tab('Explore the table', explore), tab('Quiz', quiz)), body);
  explore();
  return { destroy() { game?.destroy(); } };
}
