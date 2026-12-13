/* Fraction Lab: see fractions as pieces, then name, compare and match them (Grades 3-8). */
import { h } from '../../core/dom.js';
import { runRounds } from '../rounds.js';
import { between, gcd, pick, sample, shuffle } from '../util.js';

const COLORS = ['#2f5bff', '#e8456b'];
const fr = (n, d) => `${n}/${d}`;

function pie(n, d, color = COLORS[0]) {
  const wedges = Array.from({ length: d }, (_, k) => {
    const a1 = (k / d) * 2 * Math.PI - Math.PI / 2; const a2 = ((k + 1) / d) * 2 * Math.PI - Math.PI / 2;
    const p = (a) => `${(50 + 44 * Math.cos(a)).toFixed(2)} ${(50 + 44 * Math.sin(a)).toFixed(2)}`;
    const path = d === 1 ? 'M50 6a44 44 0 1 1 0 88a44 44 0 1 1 0-88Z' : `M50 50L${p(a1)}A44 44 0 ${a2 - a1 > Math.PI ? 1 : 0} 1 ${p(a2)}Z`;
    return h('path', { d: path, fill: k < n ? color : '#fff', stroke: '#14213d', 'stroke-width': 2 });
  });
  return h('svg', { viewBox: '0 0 100 100', role: 'img', 'aria-label': `${n} of ${d} equal parts shaded` }, wedges);
}
function bar(n, d, color = COLORS[0]) {
  return h('svg', { class: 'frac-bar', viewBox: '0 0 200 36', role: 'img', 'aria-label': `${n} of ${d} equal parts shaded` },
    Array.from({ length: d }, (_, k) => h('rect', { x: 2 + (196 / d) * k, y: 2, width: 196 / d, height: 32, fill: k < n ? color : '#fff', stroke: '#14213d', 'stroke-width': 2 })));
}

export default function mount(host, ctx) {
  const dens = ctx.band === '35' ? [2, 3, 4, 5, 6, 8] : [2, 3, 4, 5, 6, 8, 10, 12];
  // Wrong choices never equal the right one in value (for example 2/4 next to 1/2).
  const pairWith = (n, d) => { const set = new Set([fr(n, d)]); while (set.size < 4) { const dd = pick(dens); const nn = between(1, dd - 1); if (nn * d !== n * dd) set.add(fr(nn, dd)); } return [...set]; };
  return runRounds(host, ctx, {
    total: 10,
    next(i) {
      const kind = i < 4 ? 'name' : i < 7 ? 'compare' : (ctx.band === '35' ? pick(['name', 'compare']) : pick(['equiv', 'add', 'simplify']));
      if (kind === 'name') {
        const d = pick(dens); const n = between(1, d - 1); const useBar = Math.random() < 0.5;
        return { prompt: 'What fraction is shaded?', visual: h('div', { class: 'big-visual' }, useBar ? bar(n, d) : pie(n, d)), choices: shuffle(pairWith(n, d)).map((v) => ({ label: v, value: v })), answer: fr(n, d), explain: `${n} of the ${d} equal parts are shaded, so the fraction is ${n}/${d}.`, hint: 'The bottom number counts all the equal parts. The top number counts the shaded ones.' };
      }
      if (kind === 'compare') {
        const d1 = pick(dens); const d2 = ctx.band === '35' && i < 7 ? d1 : pick(dens);
        const n1 = between(1, d1 - 1); const n2 = between(1, d2 - 1);
        const v1 = n1 / d1; const v2 = n2 / d2; const ans = Math.abs(v1 - v2) < 1e-9 ? 'They are equal' : v1 > v2 ? fr(n1, d1) : fr(n2, d2);
        return { prompt: 'Which fraction is greater?', visual: h('div', { class: 'compare-bars' }, h('div', {}, h('strong', {}, fr(n1, d1)), bar(n1, d1, COLORS[0])), h('div', {}, h('strong', {}, fr(n2, d2)), bar(n2, d2, COLORS[1]))), choices: [...new Set([fr(n1, d1), fr(n2, d2), 'They are equal'])].map((v) => ({ label: v, value: v })), answer: ans, explain: `${fr(n1, d1)} is ${(v1 * 100).toFixed(0)}% of a whole and ${fr(n2, d2)} is ${(v2 * 100).toFixed(0)}% of a whole.`, hint: 'Compare how much of each bar is shaded.' };
      }
      if (kind === 'equiv') {
        const d = pick([2, 3, 4, 5, 6]); const n = between(1, d - 1); const k = between(2, 4);
        const wrong = sample([fr(n + 1, d * k), fr(n * k, d * k + 1), fr(n, d * k), fr(n * k + 1, d * k)].filter((x) => x !== fr(n * k, d * k)), 3);
        return { prompt: `Which fraction is equal to ${fr(n, d)}?`, choices: shuffle([fr(n * k, d * k), ...wrong]).map((v) => ({ label: v, value: v })), answer: fr(n * k, d * k), explain: `Multiply the top and bottom by ${k}: ${fr(n, d)} = ${fr(n * k, d * k)}.` };
      }
      if (kind === 'add') {
        const d = pick([4, 5, 6, 8, 10, 12]); const a = between(1, d - 2); const b = between(1, d - a - 1 || 1);
        const ans = fr(a + b, d);
        return { prompt: `${fr(a, d)} + ${fr(b, d)} = ?`, choices: shuffle([ans, fr(a + b, d * 2), fr(a * b, d), fr(a + b + 1, d)]).map((v) => ({ label: v, value: v })), answer: ans, explain: `The bottom numbers match, so add the tops: ${a} + ${b} = ${a + b}. The answer is ${ans}.`, hint: 'When the bottom numbers are the same, add the top numbers and keep the bottom.' };
      }
      const g = pick([2, 3, 4]); const d = pick([2, 3, 4, 5]); const n = pick([1, 2, 3, 4].filter((x) => x < d && gcd(x, d) === 1) .concat(1));
      const ans = fr(n, d);
      return { prompt: `Simplify ${fr(n * g, d * g)}.`, choices: shuffle([ans, fr(n * g, d), fr(n, d * g), fr(n + 1, d)].filter((v, k, a) => a.indexOf(v) === k)).map((v) => ({ label: v, value: v })), answer: ans, explain: `Divide the top and bottom by ${g}: ${fr(n * g, d * g)} = ${ans}.`, hint: 'Divide the top and bottom by the same number.' };
    },
  });
}
