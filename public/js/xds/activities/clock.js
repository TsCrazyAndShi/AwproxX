/* Clock Reader: read an analog clock (K-5). */
import { h } from '../../core/dom.js';
import { runRounds } from '../rounds.js';
import { between, pick, shuffle } from '../util.js';

const fmt = (hh, mm) => `${hh}:${String(mm).padStart(2, '0')}`;

export function clockSvg(hh, mm) {
  const ticks = [];
  for (let k = 0; k < 60; k++) {
    const a = (k * 6 * Math.PI) / 180; const major = k % 5 === 0;
    const r1 = major ? 80 : 86; const r2 = 92;
    ticks.push(h('line', { x1: 100 + r1 * Math.sin(a), y1: 100 - r1 * Math.cos(a), x2: 100 + r2 * Math.sin(a), y2: 100 - r2 * Math.cos(a), stroke: '#14213d', 'stroke-width': major ? 3 : 1 }));
  }
  const nums = Array.from({ length: 12 }, (_, k) => { const a = ((k + 1) * 30 * Math.PI) / 180; return h('text', { x: 100 + 68 * Math.sin(a), y: 100 - 68 * Math.cos(a), 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 17, 'font-weight': 800, fill: '#14213d' }, String(k + 1)); });
  const hand = (deg, len, w, color) => h('line', { x1: 100, y1: 100, x2: 100 + len * Math.sin((deg * Math.PI) / 180), y2: 100 - len * Math.cos((deg * Math.PI) / 180), stroke: color, 'stroke-width': w, 'stroke-linecap': 'round' });
  return h('svg', { viewBox: '0 0 200 200', role: 'img', 'aria-label': 'An analog clock' },
    h('circle', { cx: 100, cy: 100, r: 97, fill: '#fff', stroke: '#14213d', 'stroke-width': 4 }), ticks, nums,
    hand(((hh % 12) + mm / 60) * 30, 44, 7, '#14213d'), hand(mm * 6, 68, 4, '#2f5bff'), h('circle', { cx: 100, cy: 100, r: 5, fill: '#14213d' }));
}

export default function mount(host, ctx) {
  const young = ctx.band === 'k2';
  return runRounds(host, ctx, {
    total: 10,
    next(i) {
      const mins = young ? (i < 4 ? [0] : i < 7 ? [0, 30] : [0, 15, 30, 45]) : (i < 3 ? [0, 15, 30, 45] : i < 7 ? Array.from({ length: 12 }, (_, k) => k * 5) : null);
      const hh = between(1, 12);
      const mm = mins ? pick(mins) : between(1, 59);
      const answer = fmt(hh, mm);
      const wrong = new Set();
      const tries = [[hh % 12 + 1, mm], [hh === 1 ? 12 : hh - 1, mm], [hh, (mm + (mins?.length > 1 ? 15 : 30)) % 60], [hh, (mm + 45) % 60], [hh % 12 + 1, (mm + 30) % 60], [hh, (mm + 5) % 60]];
      for (const [a, b] of shuffle(tries)) { if (fmt(a, b) !== answer) wrong.add(fmt(a, b)); if (wrong.size === 3) break; }
      const say = mm === 0 ? `The short hand points to ${hh} and the long hand points straight up to 12, so it is ${hh} o'clock.` : `The short hand is near ${hh}. The long hand points to ${mm / 5 === Math.floor(mm / 5) ? mm / 5 : `about ${Math.round(mm / 5)}`}, which means ${mm} minutes past. So it is ${answer}.`;
      return { prompt: 'What time does the clock show?', visual: h('div', { class: 'big-visual clock-box' }, clockSvg(hh, mm)), choices: shuffle([answer, ...wrong]).map((t) => ({ label: t, value: t })), answer, explain: say, hint: 'The short hand shows the hour. The long hand shows the minutes.' };
    },
  });
}
