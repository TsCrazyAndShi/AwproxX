/* Graph Lab: explore y = mx + b, then match a hidden line (Grades 6-12). */
import { h, mount } from '../../core/dom.js';
import { starsEl } from '../rounds.js';
import { between, pick, fmtNum } from '../util.js';
import { drawGraph, equation } from '../graph-draw.js';

export default function mountActivity(host, ctx) {
  let m = 1; let b = 0; let target = null; let done = 0; let first = 0; let misses = 0; let gone = false;
  const canvas = h('canvas', { class: 'graph-canvas', width: 560, height: 560, role: 'img', 'aria-label': 'Graph of a line' });
  const eq = h('div', { class: 'graph-eq', 'aria-live': 'polite' });
  const facts = h('p', { class: 'muted' });
  const msg = h('div', { class: 'round-fb', role: 'status', 'aria-live': 'polite' });
  const mOut = h('output'); const bOut = h('output');
  const mIn = h('input', { id: 'gl-m', type: 'range', min: -5, max: 5, step: 0.5, value: m, oninput: (e) => { m = Number(e.target.value); update(); } });
  const bIn = h('input', { id: 'gl-b', type: 'range', min: -8, max: 8, step: 1, value: b, oninput: (e) => { b = Number(e.target.value); update(); } });
  const checkBtn = h('button', { class: 'btn btn-primary', type: 'button', hidden: true, onclick: () => check() }, 'Check my line');

  function update() {
    mOut.textContent = fmtNum(m); bOut.textContent = fmtNum(b); eq.textContent = equation(m, b);
    const xi = m === 0 ? (b === 0 ? 'every point on the x-axis' : 'never') : `x = ${fmtNum(-b / m)}`;
    facts.textContent = `Slope ${fmtNum(m)}: the line ${m > 0 ? 'rises' : m < 0 ? 'falls' : 'stays level'}${m ? ` ${fmtNum(Math.abs(m))} for every 1 step right` : ''}. It crosses the y-axis at ${fmtNum(b)} and the x-axis at ${xi}.`;
    drawGraph(canvas, m, b, target);
    canvas.setAttribute('aria-label', `Graph of ${equation(m, b)}`);
  }
  function newTarget() {
    target = { m: pick([-3, -2, -1, -0.5, 0.5, 1, 1.5, 2, 3]), b: between(-6, 6) };
    misses = 0; m = 0; b = 0; mIn.value = 0; bIn.value = 0; msg.textContent = ''; update();
  }
  function check() {
    if (m === target.m && b === target.b) {
      done++; if (!misses) first++;
      if (done >= 5) { finish(); return; }
      msg.textContent = `Yes! That is ${equation(target.m, target.b)}. ${done} of 5 done.`;
      setTimeout(() => { if (!gone) newTarget(); }, 1100);
    } else {
      misses++;
      const hint = m !== target.m ? (m < target.m ? 'The dashed line climbs more steeply than yours.' : 'The dashed line is less steep than yours.') : (b < target.b ? 'Move your line up.' : 'Move your line down.');
      msg.textContent = `Not yet. ${misses > 1 ? hint : 'Look at where the dashed line crosses the y-axis, and how steep it is.'}`;
    }
  }
  function setMode(mode) {
    done = 0; first = 0; target = null;
    host.querySelectorAll('[data-mode]').forEach((bt) => { const on = bt.dataset.mode === mode; bt.classList.toggle('on', on); bt.setAttribute('aria-pressed', String(on)); });
    if (mode === 'match') { checkBtn.hidden = false; newTarget(); } else { checkBtn.hidden = true; msg.textContent = ''; update(); }
  }
  function finish() {
    const res = ctx.record(first, 5);
    mount(host, h('div', { class: 'round-done' }, starsEl(res.stars), h('h2', {}, `${first} of 5 on the first try`), h('p', { class: 'muted' }, 'You matched all five lines.'),
      h('div', { class: 'row-wrap' }, h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => { build(); setMode('match'); } }, 'Play again'), h('a', { class: 'btn btn-lg', href: `#/grade/${ctx.band}` }, 'More activities'))));
  }
  function build() {
    const tab = (id, label, on) => h('button', { class: `chip-btn ${on ? 'on' : ''}`, type: 'button', 'data-mode': id, 'aria-pressed': String(on), onclick: () => setMode(id) }, label);
    mount(host, h('div', { class: 'tool-row' }, tab('explore', 'Explore', true), tab('match', 'Match the line (5 rounds)', false)),
      h('div', { class: 'panel-grid' }, h('div', {}, canvas),
        h('div', { class: 'graph-side' }, eq, h('div', { class: 'slider-row' }, h('label', { for: 'gl-m' }, 'Slope (m)'), mOut, mIn), h('div', { class: 'slider-row' }, h('label', { for: 'gl-b' }, 'Y-intercept (b)'), bOut, bIn), facts, checkBtn, msg)));
    update();
  }
  build();
  return { destroy() { gone = true; } };
}
