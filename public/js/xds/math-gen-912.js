/* Problem generators for grades 9-12. Each returns { text, answer, explain, hint }. */
import { between, pick, sample } from './util.js';

const neg = (n) => (n < 0 ? `−${-n}` : String(n));
const term = (n, v) => (n < 0 ? `− ${-n}${v}` : `+ ${n}${v}`);
const nz = (lo, hi) => { let n = 0; while (n === 0) n = between(lo, hi); return n; };
const usd = (n) => '$' + n;

export const TOPICS_912 = [
  ['linear', 'Linear equations'], ['system', 'Systems of equations'], ['quad', 'Quadratics'], ['slope', 'Slope'], ['expo', 'Exponent rules'],
  ['log', 'Logarithms'], ['func', 'Functions'], ['stats', 'Mean and median'], ['trig', 'Trig values'], ['seq', 'Sequences'], ['pchange', 'Percent change'],
];

export const G912 = {
  linear() {
    const x = nz(-8, 10); const a = between(3, 9); const c = between(1, a - 1); const b = between(-9, 9); const d = (a - c) * x - b;
    return { text: `${a}x ${b >= 0 ? '−' : '+'} ${Math.abs(b)} = ${c}x ${d >= 0 ? '+' : '−'} ${Math.abs(d)}.  Solve for x.`, answer: x, hint: 'Get all the x terms on one side first.', explain: `Subtract ${c}x from both sides: ${a - c}x ${b >= 0 ? '−' : '+'} ${Math.abs(b)} = ${neg(d)}. Then ${a - c}x = ${neg(d + b)}, so x = ${neg(x)}.` };
  },
  system() {
    const x = between(1, 12); const y = between(-4, 10); const s = x + y; const d = x - y; const askX = Math.random() < 0.5;
    return { text: `x + y = ${s}  and  x − y = ${neg(d)}.  What is ${askX ? 'x' : 'y'}?`, answer: askX ? x : y, hint: 'Try adding the two equations together.', explain: `Adding the equations gives 2x = ${s + d}, so x = ${x}. Then y = ${s} − ${x} = ${y}.` };
  },
  quad() {
    let r1 = between(-9, 8); let r2 = between(-9, 9); while (r2 <= r1) r2 = between(-9, 9);
    const b = -(r1 + r2); const c = r1 * r2;
    return { text: `Solve x² ${b === 0 ? '' : term(b, 'x')} ${c >= 0 ? '+' : '−'} ${Math.abs(c)} = 0.  What is the smaller solution?`, answer: r1, hint: 'Find two numbers that multiply to the last number and add to the middle number.', explain: `Factor: (x ${r1 <= 0 ? '+' : '−'} ${Math.abs(r1)})(x ${r2 <= 0 ? '+' : '−'} ${Math.abs(r2)}) = 0, so x = ${neg(r1)} or x = ${neg(r2)}. The smaller is ${neg(r1)}.` };
  },
  slope() {
    const m = pick([-3, -2, -1, 0.5, 1, 2, 3, 1.5, -0.5]); const dx = m % 1 ? 2 * between(1, 3) : between(1, 5);
    const x1 = between(-5, 4); const y1 = between(-6, 6); const x2 = x1 + dx; const y2 = y1 + m * dx;
    return { text: `Find the slope of the line through (${x1}, ${y1}) and (${x2}, ${y2}).`, answer: m, hint: 'Slope = rise ÷ run = (y₂ − y₁) ÷ (x₂ − x₁).', explain: `(${neg(y2)} − ${y1 < 0 ? `(${neg(y1)})` : y1}) ÷ (${x2} − ${x1 < 0 ? `(${neg(x1)})` : x1}) = ${neg(y2 - y1)} ÷ ${dx} = ${neg(m)}.` };
  },
  expo() {
    const k = pick(['mul', 'div', 'pow']); const a = between(2, 9);
    if (k === 'mul') { const b = between(2, 9); return { text: `Simplify x^${a} · x^${b}. What is the exponent of the result?`, answer: a + b, hint: 'When you multiply powers with the same base, add the exponents.', explain: `x^${a} · x^${b} = x^(${a}+${b}) = x^${a + b}.` }; }
    if (k === 'div') { const b = between(1, a - 1); return { text: `Simplify x^${a} ÷ x^${b}. What is the exponent of the result?`, answer: a - b, hint: 'When you divide powers with the same base, subtract the exponents.', explain: `x^${a} ÷ x^${b} = x^(${a}−${b}) = x^${a - b}.` }; }
    const b = between(2, 5); return { text: `Simplify (x^${a})^${b}. What is the exponent of the result?`, answer: a * b, hint: 'A power raised to a power: multiply the exponents.', explain: `(x^${a})^${b} = x^(${a}×${b}) = x^${a * b}.` };
  },
  log() {
    const [b, e] = pick([[2, 3], [2, 4], [2, 5], [2, 6], [3, 2], [3, 3], [3, 4], [5, 2], [5, 3], [10, 2], [10, 3], [10, 4]]);
    return { text: `log base ${b} of ${b ** e} = ?`, answer: e, hint: `Ask: ${b} to what power gives ${b ** e}?`, explain: `${b}^${e} = ${b ** e}, so log base ${b} of ${b ** e} is ${e}.` };
  },
  func() {
    const a = nz(-3, 4); const b = between(-5, 6); const c = between(-6, 8); const k = between(-3, 4);
    const sub = (v) => (v < 0 ? `(${neg(v)})` : String(v));
    return { text: `If f(x) = ${a === 1 ? '' : a === -1 ? '−' : a}x² ${b === 0 ? '' : term(b, 'x')} ${c >= 0 ? '+' : '−'} ${Math.abs(c)}, what is f(${neg(k)})?`, answer: a * k * k + b * k + c, hint: 'Replace every x with the number, then follow the order of operations.', explain: `f(${neg(k)}) = ${a}·${sub(k)}² + ${b}·${sub(k)} + ${c} = ${neg(a * k * k)} + ${neg(b * k)} + ${neg(c)} = ${neg(a * k * k + b * k + c)}.` };
  },
  stats() {
    if (Math.random() < 0.5) {
      const v = Array.from({ length: 4 }, () => between(2, 20)); const m = between(6, 16);
      v.push(Math.max(0, m * 5 - v.reduce((s, n) => s + n, 0)));
      const sum = v.reduce((s, n) => s + n, 0); const mean = sum / 5;
      return { text: `Find the mean of ${v.join(', ')}.`, answer: mean, hint: 'Add all the numbers, then divide by how many there are.', explain: `${v.join(' + ')} = ${sum}, and ${sum} ÷ 5 = ${mean}.` };
    }
    const v = sample(Array.from({ length: 30 }, (_, k) => k + 1), 7); const s = [...v].sort((p, q) => p - q);
    return { text: `Find the median of ${v.join(', ')}.`, answer: s[3], hint: 'Put the numbers in order. The median is the middle one.', explain: `In order: ${s.join(', ')}. The middle (4th) number is ${s[3]}.` };
  },
  trig() {
    const [t, v, why] = pick([['sin 30°', 0.5, 'In a 30-60-90 triangle the side opposite 30° is half the hypotenuse.'], ['cos 60°', 0.5, 'cos 60° is the same as sin 30°.'], ['sin 90°', 1, 'At 90° the point on the unit circle is (0, 1).'], ['cos 0°', 1, 'At 0° the point on the unit circle is (1, 0).'], ['tan 45°', 1, 'At 45° the opposite and adjacent sides are equal.'], ['cos 90°', 0, 'At 90° the point on the unit circle is (0, 1), so the x-value is 0.'], ['sin 0°', 0, 'At 0° the point on the unit circle is (1, 0), so the y-value is 0.']]);
    return { text: `What is ${t}? (decimals or fractions are fine)`, answer: v, hint: 'Think of the unit circle.', explain: `${t} = ${v}. ${why}` };
  },
  seq() {
    const a1 = between(1, 9); const d = between(2, 7); const n = between(8, 15);
    return { text: `Arithmetic sequence: ${a1}, ${a1 + d}, ${a1 + 2 * d}, ${a1 + 3 * d}, ...  What is term number ${n}?`, answer: a1 + (n - 1) * d, hint: 'Term n = first term + (n − 1) × common difference.', explain: `The common difference is ${d}. Term ${n} = ${a1} + (${n} − 1) × ${d} = ${a1 + (n - 1) * d}.` };
  },
  pchange() {
    const old = pick([20, 40, 50, 80, 200]); const p = pick([10, 25, 50, -20, -25, -50]); const now = (old * (100 + p)) / 100;
    return { text: `A price changes from ${usd(old)} to ${usd(now)}. What is the percent change? (use - for a decrease)`, answer: p, hint: 'Percent change = (new − old) ÷ old × 100.', explain: `(${now} − ${old}) ÷ ${old} × 100 = ${neg(p)}%.` };
  },
};
