/* States of Matter: heat and cool water and watch the particles (Grades 3-8). */
import { h, mount } from '../../core/dom.js';
import { runRounds } from '../rounds.js';
import { shuffle } from '../util.js';

const W = 480; const H = 320; const N = 48;
const stateOf = (t) => (t <= 0 ? 'solid' : t < 100 ? 'liquid' : 'gas');
const NAMES = { solid: 'ice (solid)', liquid: 'liquid water', gas: 'steam (gas)' };

export default function mountActivity(host, ctx) {
  let temp = 25; let raf = 0; let game = null; let gone = false;
  const canvas = h('canvas', { width: W, height: H, class: 'matter-canvas', role: 'img', 'aria-label': 'Particles of water' });
  const g = canvas.getContext('2d');
  const label = h('div', { class: 'matter-label', 'aria-live': 'polite' });
  const slider = h('input', { id: 'mt-temp', type: 'range', min: -30, max: 130, step: 1, value: temp, oninput: (e) => { temp = Number(e.target.value); text(); } });
  const out = h('output');
  const cols = 8;
  const ps = Array.from({ length: N }, (_, i) => ({ x: Math.random() * W, y: H - Math.random() * 120, vx: Math.random() - 0.5, vy: Math.random() - 0.5, sx: 120 + (i % cols) * 34, sy: 180 + Math.floor(i / cols) * 30 }));

  function text() {
    const s = stateOf(temp);
    out.textContent = `${temp} °C`;
    label.textContent = `At ${temp} °C water is ${NAMES[s]}.${temp === 0 ? ' This is the melting and freezing point.' : temp === 100 ? ' This is the boiling point at sea level.' : ''}`;
  }
  function step() {
    if (gone) return;
    const s = stateOf(temp);
    g.fillStyle = '#f7f9ff'; g.fillRect(0, 0, W, H);
    for (const p of ps) {
      if (s === 'solid') {
        const j = 0.4 + Math.max(0, temp + 30) / 30;
        p.x += (p.sx - p.x) * 0.15 + (Math.random() - 0.5) * j; p.y += (p.sy - p.y) * 0.15 + (Math.random() - 0.5) * j;
      } else {
        const speed = s === 'liquid' ? 0.8 + temp / 40 : 3 + (temp - 100) / 12;
        p.vx += (Math.random() - 0.5) * 0.6; p.vy += (Math.random() - 0.5) * 0.6;
        const m = Math.hypot(p.vx, p.vy) || 1; p.vx = (p.vx / m) * speed; p.vy = (p.vy / m) * speed;
        p.x += p.vx; p.y += p.vy;
        const top = s === 'liquid' ? H * 0.5 : 8;
        if (p.x < 10 || p.x > W - 10) { p.vx *= -1; p.x = Math.min(W - 10, Math.max(10, p.x)); }
        if (p.y < top || p.y > H - 10) { p.vy *= -1; p.y = Math.min(H - 10, Math.max(top, p.y)); }
      }
      g.beginPath(); g.fillStyle = s === 'solid' ? '#3b82f6' : s === 'liquid' ? '#2f5bff' : '#e8456b'; g.arc(p.x, p.y, 9, 0, 7); g.fill();
    }
    raf = requestAnimationFrame(step);
  }
  function check() {
    game = runRounds(mount(area), ctx, { total: 6, next() {
      const t = shuffle([-20, -5, 10, 25, 60, 90, 105, 120, 150])[0];
      const s = stateOf(t); const L = { solid: 'A solid', liquid: 'A liquid', gas: 'A gas' };
      return { prompt: `Water is heated or cooled to ${t} °C. What state is it in?`, choices: ['A solid', 'A liquid', 'A gas'].map((c) => ({ label: c, value: c })), answer: L[s], explain: `Water freezes at 0 °C and boils at 100 °C, so at ${t} °C it is ${NAMES[s]}.`, hint: 'Water freezes at 0 °C and boils at 100 °C.' };
    } });
  }
  const area = h('div', { class: 'matter-quiz' });
  const checkBtn = h('button', { class: 'btn', type: 'button', onclick: () => { cancelAnimationFrame(raf); mount(sim); check(); } }, 'Check yourself (6 questions)');
  const sim = h('div', {});
  mount(sim, h('div', { class: 'panel-grid' }, canvas, h('div', {}, h('div', { class: 'slider-row' }, h('label', { for: 'mt-temp' }, 'Temperature'), out, slider), label, h('p', { class: 'fine' }, 'Particles in a solid vibrate in place. In a liquid they slide past each other. In a gas they fly far apart.'), checkBtn)));
  mount(host, sim, area);
  text(); step();
  return { destroy() { gone = true; cancelAnimationFrame(raf); game?.destroy(); } };
}
