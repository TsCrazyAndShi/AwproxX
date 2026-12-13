/* Calculator unit converter: pure conversion maths plus a small panel. Factors convert to a base unit. */
import { h } from '../../core/dom.js';

export const CATEGORIES = {
  Length: { base: 'm', units: { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 } },
  Mass: { base: 'kg', units: { mg: 1e-6, g: 0.001, kg: 1, t: 1000, oz: 0.028349523125, lb: 0.45359237 } },
  Volume: { base: 'L', units: { mL: 0.001, L: 1, tsp: 0.00492892159375, tbsp: 0.01478676478125, 'fl oz': 0.0295735295625, cup: 0.2365882365, qt: 0.946352946, gal: 3.785411784 } },
  Speed: { base: 'm/s', units: { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, 'ft/s': 0.3048, kn: 1852 / 3600 } },
  Area: { base: 'm²', units: { 'cm²': 1e-4, 'm²': 1, ha: 1e4, 'km²': 1e6, 'ft²': 0.09290304, acre: 4046.8564224, 'mi²': 2589988.110336 } },
  Time: { base: 's', units: { ms: 0.001, s: 1, min: 60, h: 3600, day: 86400, week: 604800 } },
  Data: { base: 'B', units: { B: 1, KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776 } },
  Temperature: { base: 'C', units: { '°C': 1, '°F': 1, K: 1 } },
};

const toCelsius = { '°C': (v) => v, '°F': (v) => (v - 32) * 5 / 9, K: (v) => v - 273.15 };
const fromCelsius = { '°C': (v) => v, '°F': (v) => v * 9 / 5 + 32, K: (v) => v + 273.15 };

/** Converts `value` between two units of one category. Throws for an unknown category or unit. */
export function convert(category, from, to, value) {
  const cat = CATEGORIES[category];
  if (!cat || !(from in cat.units) || !(to in cat.units)) throw new Error('Unknown unit');
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error('Enter a number');
  if (category === 'Temperature') return fromCelsius[to](toCelsius[from](n));
  return (n * cat.units[from]) / cat.units[to];
}

export function formatResult(n) {
  if (!Number.isFinite(n)) return '';
  if (n === 0) return '0';
  const abs = Math.abs(n);
  return abs >= 1e12 || abs < 1e-6 ? n.toExponential(6) : String(Number(n.toPrecision(10)));
}

/** The converter panel: category, value, from and to units, a swap button and the answer. */
export function unitConverter() {
  const names = Object.keys(CATEGORIES);
  const cat = h('select', { class: 'input', 'aria-label': 'Kind of unit', onchange: () => { fill(); update(); } }, names.map((n) => h('option', { value: n }, n)));
  const value = h('input', { class: 'input', type: 'text', inputmode: 'decimal', value: '1', 'aria-label': 'Amount', oninput: () => update() });
  const from = h('select', { class: 'input', 'aria-label': 'Convert from', onchange: () => update() });
  const to = h('select', { class: 'input', 'aria-label': 'Convert to', onchange: () => update() });
  const out = h('div', { class: 'calc-conv-out', 'aria-live': 'polite' });
  const swap = h('button', { class: 'calc-key mem', type: 'button', 'aria-label': 'Swap units', onclick: () => { const f = from.value; from.value = to.value; to.value = f; update(); } }, '⇄');

  function fill() {
    const units = Object.keys(CATEGORIES[cat.value].units);
    for (const sel of [from, to]) sel.replaceChildren(...units.map((u) => h('option', { value: u }, u)));
    from.value = units[Math.min(2, units.length - 1)];
    to.value = units[Math.min(3, units.length - 1)];
  }

  function update() {
    try { out.textContent = `${formatResult(convert(cat.value, from.value, to.value, value.value))} ${to.value}`; out.classList.remove('err'); } catch (e) { out.textContent = e.message; out.classList.add('err'); }
  }

  const el = h('div', { class: 'calc-conv' }, cat, h('div', { class: 'calc-conv-row' }, value, from), h('div', { class: 'calc-conv-row' }, swap, to), out);
  fill();
  update();
  return el;
}
