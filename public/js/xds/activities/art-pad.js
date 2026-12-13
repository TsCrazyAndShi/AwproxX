/* Art Pad: draw with colors and brushes, undo, and save a picture (Pre-K to Grade 5). */
import { h, mount } from '../../core/dom.js';
import { downloadBlob } from '../../core/dom.js';

const COLORS = [['Black', '#14213d'], ['Red', '#e63946'], ['Orange', '#f77f00'], ['Yellow', '#f4c20d'], ['Green', '#2a9d4b'], ['Blue', '#1d6fe0'], ['Purple', '#7b3fe4'], ['Pink', '#ff6fb5'], ['Brown', '#8b5a2b']];

export default function mountActivity(host) {
  let color = COLORS[1][1]; let size = 10; let erase = false; let drawing = false; let last = null;
  const undo = [];
  const canvas = h('canvas', { class: 'art-canvas', width: 900, height: 560, role: 'img', 'aria-label': 'Drawing area. Draw with a mouse, finger or stylus.' });
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
  g.lineCap = 'round'; g.lineJoin = 'round';

  const at = (e) => { const r = canvas.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * canvas.width, ((e.clientY - r.top) / r.height) * canvas.height]; };
  const snapshot = () => { undo.push(g.getImageData(0, 0, canvas.width, canvas.height)); if (undo.length > 20) undo.shift(); };
  canvas.addEventListener('pointerdown', (e) => { snapshot(); drawing = true; last = at(e); canvas.setPointerCapture(e.pointerId); dot(last); });
  canvas.addEventListener('pointermove', (e) => { if (!drawing) return; const p = at(e); g.strokeStyle = erase ? '#fff' : color; g.lineWidth = size; g.beginPath(); g.moveTo(...last); g.lineTo(...p); g.stroke(); last = p; });
  const stop = () => { drawing = false; };
  canvas.addEventListener('pointerup', stop); canvas.addEventListener('pointercancel', stop);
  function dot([x, y]) { g.fillStyle = erase ? '#fff' : color; g.beginPath(); g.arc(x, y, size / 2, 0, 7); g.fill(); }

  const swatches = h('div', { class: 'swatches', role: 'group', 'aria-label': 'Colors' }, COLORS.map(([name, c]) => h('button', { type: 'button', class: `art-swatch ${c === color ? 'on' : ''}`, style: { background: c }, 'aria-label': name, 'aria-pressed': String(c === color), onclick: (e) => { color = c; erase = false; swatches.querySelectorAll('button').forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); }); e.currentTarget.classList.add('on'); e.currentTarget.setAttribute('aria-pressed', 'true'); eraser.classList.remove('on'); } })));
  const eraser = h('button', { class: 'chip-btn', type: 'button', onclick: (e) => { erase = !erase; e.currentTarget.classList.toggle('on', erase); } }, 'Eraser');
  const sizeSel = h('select', { 'aria-label': 'Brush size', onchange: (e) => { size = Number(e.target.value); } }, [[5, 'Thin'], [10, 'Medium'], [22, 'Thick'], [40, 'Huge']].map(([v, l]) => h('option', { value: v, selected: v === 10 }, l)));
  mount(host,
    h('div', { class: 'tool-row' }, swatches, eraser, h('label', {}, 'Brush: ', sizeSel),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { const s = undo.pop(); if (s) g.putImageData(s, 0, 0); } }, 'Undo'),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { snapshot(); g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); } }, 'Clear'),
      h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => canvas.toBlob((b) => b && downloadBlob(b, 'my-drawing.png')) }, 'Save picture')),
    canvas);
  return { destroy() {} };
}
