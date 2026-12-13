/* Shapes & Colors (Pre-K). */
import { h } from '../../core/dom.js';
import { runRounds } from '../rounds.js';
import { pick, sample, shuffle } from '../util.js';

const star = Array.from({ length: 10 }, (_, k) => { const r = k % 2 ? 18 : 42; const a = (Math.PI / 5) * k - Math.PI / 2; return `${(50 + r * Math.cos(a)).toFixed(1)},${(52 + r * Math.sin(a)).toFixed(1)}`; }).join(' ');
const SHAPES = {
  circle: (f) => h('circle', { cx: 50, cy: 50, r: 38, fill: f }),
  square: (f) => h('rect', { x: 14, y: 14, width: 72, height: 72, rx: 4, fill: f }),
  triangle: (f) => h('polygon', { points: '50,12 90,86 10,86', fill: f }),
  rectangle: (f) => h('rect', { x: 8, y: 26, width: 84, height: 48, rx: 4, fill: f }),
  star: (f) => h('polygon', { points: star, fill: f }),
  heart: (f) => h('path', { d: 'M50 85C20 62 8 42 8 28C8 14 20 8 30 8C40 8 47 14 50 22C53 14 60 8 70 8C80 8 92 14 92 28C92 42 80 62 50 85Z', fill: f }),
  diamond: (f) => h('polygon', { points: '50,8 88,50 50,92 12,50', fill: f }),
  oval: (f) => h('ellipse', { cx: 50, cy: 50, rx: 42, ry: 28, fill: f }),
};
const COLORS = { red: '#e63946', blue: '#1d6fe0', yellow: '#f4c20d', green: '#2a9d4b', orange: '#f77f00', purple: '#7b3fe4', pink: '#ff6fb5', brown: '#8b5a2b' };
const cap = (s) => s[0].toUpperCase() + s.slice(1);

export default function mount(host, ctx) {
  return runRounds(host, ctx, {
    total: 10,
    next(i) {
      if (i % 2 === 0) {
        const name = pick(Object.keys(SHAPES));
        const fill = COLORS[pick(Object.keys(COLORS))];
        return {
          prompt: 'What shape is this?', speak: 'What shape is this?',
          visual: h('div', { class: 'big-visual', role: 'img', 'aria-label': 'A shape' }, h('svg', { viewBox: '0 0 100 100' }, SHAPES[name](fill))),
          choices: shuffle([name, ...sample(Object.keys(SHAPES).filter((s) => s !== name), 3)]).map((s) => ({ label: cap(s), value: s })),
          answer: name, answerLabel: cap(name),
          explain: `This shape is a ${name}.`,
        };
      }
      const name = pick(Object.keys(COLORS));
      return {
        prompt: 'What color is this?', speak: 'What color is this?',
        visual: h('div', { class: 'big-visual', role: 'img', 'aria-label': 'A patch of color' }, h('svg', { viewBox: '0 0 100 100' }, h('circle', { cx: 50, cy: 50, r: 44, fill: COLORS[name] }))),
        choices: shuffle([name, ...sample(Object.keys(COLORS).filter((c) => c !== name), 3)]).map((c) => ({ label: cap(c), value: c })),
        answer: name, answerLabel: cap(name),
        explain: `This color is ${name}.`,
      };
    },
  });
}
