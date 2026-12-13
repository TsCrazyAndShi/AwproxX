/* Problem generators for grades 6-8. Each returns { text, answer, explain, hint }. */
import { between, pick, range } from './util.js';

const neg = (n) => (n < 0 ? `−${-n}` : String(n));
const par = (n) => (n < 0 ? `(−${-n})` : String(n));
const nz = (lo, hi) => { let n = 0; while (n === 0) n = between(lo, hi); return n; };
const plus = (n) => (n < 0 ? `− ${-n}` : `+ ${n}`);
const usd = (n) => '$' + n;

export const TOPICS_68 = [
  ['integers', 'Integers'], ['percent', 'Percents'], ['rates', 'Ratios and rates'], ['onestep', 'One-step equations'],
  ['twostep', 'Two-step equations'], ['exponents', 'Exponents and roots'], ['order', 'Order of operations'], ['area', 'Area'],
];

export const G68 = {
  integers() {
    const op = pick(['+', '−', '×', '÷']);
    if (op === '÷') { const b = nz(-9, 9); const q = nz(-12, 12); const a = b * q; return { text: `${neg(a)} ÷ ${par(b)} = ?`, answer: q, hint: 'Same signs give a positive answer. Different signs give a negative answer.', explain: `${neg(a)} ÷ ${par(b)} = ${neg(q)}.` }; }
    const a = nz(-12, 12); const b = nz(-12, 12);
    if (op === '+') return { text: `${neg(a)} + ${par(b)} = ?`, answer: a + b, hint: 'Picture the number line. Adding a negative number moves left.', explain: `${neg(a)} + ${par(b)} = ${neg(a + b)}.` };
    if (op === '−') return { text: `${neg(a)} − ${par(b)} = ?`, answer: a - b, hint: 'Subtracting a number is the same as adding its opposite.', explain: `${neg(a)} − ${par(b)} = ${neg(a)} + ${par(-b)} = ${neg(a - b)}.` };
    return { text: `${par(a)} × ${par(b)} = ?`, answer: a * b, hint: 'Same signs give a positive product. Different signs give a negative product.', explain: `${par(a)} × ${par(b)} = ${neg(a * b)}.` };
  },
  percent() {
    const p = pick([5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 80, 90]); const n = 20 * between(1, 20); const ans = (p * n) / 100;
    return { text: `What is ${p}% of ${n}?`, answer: ans, hint: `${p}% means ${p} out of 100. Try finding 10% first.`, explain: `${p}% = ${p}/100, and ${p}/100 × ${n} = ${ans}.` };
  },
  rates() {
    if (Math.random() < 0.5) { const t = between(2, 8); const r = 5 * between(2, 12); return { text: `A car travels ${r * t} miles in ${t} hours. How many miles per hour is that?`, answer: r, hint: 'Divide the distance by the time.', explain: `${r * t} ÷ ${t} = ${r} miles per hour.` }; }
    const n = between(3, 9); const price = between(2, 9);
    return { text: `${n} notebooks cost ${usd(n * price)}. How many dollars does one notebook cost?`, answer: price, hint: 'Divide the total cost by the number of notebooks.', explain: `${n * price} ÷ ${n} = ${price} dollars each.` };
  },
  onestep() {
    const x = between(-8, 20); const a = between(2, 12);
    const k = pick(['add', 'sub', 'mul', 'div']);
    if (k === 'add') return { text: `x + ${a} = ${x + a}.  What is x?`, answer: x, hint: 'Do the opposite operation to both sides.', explain: `Subtract ${a} from both sides: x = ${x + a} − ${a} = ${x}.` };
    if (k === 'sub') return { text: `x − ${a} = ${x - a}.  What is x?`, answer: x, hint: 'Do the opposite operation to both sides.', explain: `Add ${a} to both sides: x = ${x - a} + ${a} = ${x}.` };
    if (k === 'mul') return { text: `${a}x = ${a * x}.  What is x?`, answer: x, hint: 'Divide both sides by the number next to x.', explain: `Divide both sides by ${a}: x = ${a * x} ÷ ${a} = ${x}.` };
    return { text: `x ÷ ${a} = ${x}.  What is x?`, answer: a * x, hint: 'Multiply both sides by the number you divide by.', explain: `Multiply both sides by ${a}: x = ${x} × ${a} = ${a * x}.` };
  },
  twostep() {
    const x = between(-6, 12); const a = between(2, 9); const b = nz(-9, 12);
    return { text: `${a}x ${plus(b)} = ${neg(a * x + b)}.  What is x?`, answer: x, hint: 'Undo the adding or subtracting first, then undo the multiplying.', explain: `Move the ${b < 0 ? `−${-b}` : b}: ${a}x = ${neg(a * x)}. Then divide by ${a}: x = ${neg(x)}.` };
  },
  exponents() {
    const k = pick(['sq', 'cube', 'pow', 'root']);
    if (k === 'sq') { const b = between(2, 15); return { text: `${b}² = ?`, answer: b * b, hint: `${b}² means ${b} × ${b}.`, explain: `${b} × ${b} = ${b * b}.` }; }
    if (k === 'cube') { const b = between(2, 6); return { text: `${b}³ = ?`, answer: b ** 3, hint: `${b}³ means ${b} × ${b} × ${b}.`, explain: `${b} × ${b} × ${b} = ${b ** 3}.` }; }
    if (k === 'pow') { const [b, e] = pick([[2, 4], [2, 5], [2, 6], [3, 4], [5, 3], [10, 4]]); return { text: `${b}^${e} = ?`, answer: b ** e, hint: `Multiply ${b} by itself ${e} times.`, explain: `${range(1, e).map(() => b).join(' × ')} = ${b ** e}.` }; }
    const n = between(2, 15); return { text: `√${n * n} = ?`, answer: n, hint: 'What number times itself makes this number?', explain: `${n} × ${n} = ${n * n}, so √${n * n} = ${n}.` };
  },
  order() {
    const a = between(2, 9); const b = between(2, 9); const c = between(2, 9); const d = between(1, 9);
    if (Math.random() < 0.5) return { text: `${a} + ${b} × ${c} − ${d} = ?`, answer: a + b * c - d, hint: 'Multiply before you add or subtract.', explain: `${b} × ${c} = ${b * c} first. Then ${a} + ${b * c} − ${d} = ${a + b * c - d}.` };
    return { text: `(${a} + ${b}) × ${c} − ${d} = ?`, answer: (a + b) * c - d, hint: 'Brackets come first.', explain: `(${a} + ${b}) = ${a + b}. Then ${a + b} × ${c} = ${(a + b) * c}, and ${(a + b) * c} − ${d} = ${(a + b) * c - d}.` };
  },
  area() {
    if (Math.random() < 0.5) { const l = between(3, 15); const w = between(2, 12); return { text: `A rectangle is ${l} units long and ${w} units wide. What is its area?`, answer: l * w, hint: 'Area of a rectangle = length × width.', explain: `${l} × ${w} = ${l * w} square units.` }; }
    const b = 2 * between(2, 9); const ht = between(3, 12);
    return { text: `A triangle has a base of ${b} and a height of ${ht}. What is its area?`, answer: (b * ht) / 2, hint: 'Area of a triangle = ½ × base × height.', explain: `½ × ${b} × ${ht} = ${(b * ht) / 2} square units.` };
  },
};
