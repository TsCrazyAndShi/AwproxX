/* Calculator: standard and scientific. Expressions are parsed with a small safe parser (no eval). */
import { h } from '../../core/dom.js';
import { local } from '../../core/storage.js';
import { unitConverter } from './calc-units.js';

const FUNCS = { sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, ln: Math.log, log: Math.log10, sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp, cbrt: Math.cbrt };
const TRIG = new Set(['sin', 'cos', 'tan']);
const ITRIG = new Set(['asin', 'acos', 'atan']);
const PREC = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 4, neg: 3 };

function tokenize(src) {
  const out = [];
  const s = src.replace(/\s+/g, '').replace(/[×]/g, '*').replace(/[÷]/g, '/').replace(/[−]/g, '-').replace(/π/g, 'pi');
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/[0-9.]/.test(c)) { let j = i; while (j < s.length && /[0-9.]/.test(s[j])) j++; const n = Number(s.slice(i, j)); if (!Number.isFinite(n)) throw new Error('Bad number'); out.push({ t: 'num', v: n }); i = j; }
    else if (/[a-z]/i.test(c)) { let j = i; while (j < s.length && /[a-z]/i.test(s[j])) j++; const w = s.slice(i, j).toLowerCase(); if (w === 'pi') out.push({ t: 'num', v: Math.PI }); else if (w === 'e') out.push({ t: 'num', v: Math.E }); else if (FUNCS[w]) out.push({ t: 'fn', v: w }); else throw new Error(`Unknown "${w}"`); i = j; }
    else if ('+-*/^'.includes(c)) { out.push({ t: 'op', v: c }); i++; }
    else if (c === '(' || c === ')') { out.push({ t: c }); i++; }
    else if (c === '!' || c === '%') { out.push({ t: 'post', v: c }); i++; }
    else throw new Error(`Unexpected "${c}"`);
  }
  return out;
}

function toRpn(tokens) {
  const out = [];
  const stack = [];
  let prev = null;
  for (const tk of tokens) {
    if (tk.t === 'num') out.push(tk);
    else if (tk.t === 'fn') stack.push(tk);
    else if (tk.t === 'post') out.push(tk);
    else if (tk.t === 'op') {
      let op = tk.v;
      if (op === '-' && (!prev || prev.t === 'op' || prev.t === '(' || prev.t === 'fn')) op = 'neg';
      else if (op === '+' && (!prev || prev.t === 'op' || prev.t === '(' || prev.t === 'fn')) { prev = tk; continue; }
      while (stack.length) {
        const top = stack[stack.length - 1];
        if (top.t === 'fn' || (top.t === 'op' && (PREC[top.v] > PREC[op] || (PREC[top.v] === PREC[op] && op !== '^' && op !== 'neg')))) out.push(stack.pop()); else break;
      }
      stack.push({ t: 'op', v: op });
    } else if (tk.t === '(') stack.push(tk);
    else if (tk.t === ')') {
      while (stack.length && stack[stack.length - 1].t !== '(') out.push(stack.pop());
      if (!stack.length) throw new Error('Unbalanced )');
      stack.pop();
      if (stack.length && stack[stack.length - 1].t === 'fn') out.push(stack.pop());
    }
    prev = tk;
  }
  while (stack.length) { const t = stack.pop(); if (t.t === '(') throw new Error('Unbalanced ('); out.push(t); }
  return out;
}

const fact = (n) => { if (n < 0 || !Number.isInteger(n) || n > 170) throw new Error('Invalid factorial'); let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };

export function evaluate(src, deg) {
  const st = [];
  for (const tk of toRpn(tokenize(src))) {
    if (tk.t === 'num') st.push(tk.v);
    else if (tk.t === 'post') { const a = st.pop(); if (a === undefined) throw new Error('Missing value'); st.push(tk.v === '%' ? a / 100 : fact(a)); }
    else if (tk.t === 'fn') {
      let a = st.pop(); if (a === undefined) throw new Error('Missing value');
      if (TRIG.has(tk.v) && deg) a = (a * Math.PI) / 180;
      let r = FUNCS[tk.v](a);
      if (ITRIG.has(tk.v) && deg) r = (r * 180) / Math.PI;
      st.push(r);
    } else if (tk.v === 'neg') { const a = st.pop(); if (a === undefined) throw new Error('Missing value'); st.push(-a); }
    else {
      const b = st.pop(); const a = st.pop();
      if (a === undefined || b === undefined) throw new Error('Missing value');
      st.push(tk.v === '+' ? a + b : tk.v === '-' ? a - b : tk.v === '*' ? a * b : tk.v === '/' ? (b === 0 ? NaN : a / b) : a ** b);
    }
  }
  if (st.length !== 1) throw new Error('Incomplete expression');
  if (!Number.isFinite(st[0])) throw new Error('Cannot compute that');
  return st[0];
}

export const fmt = (n) => { if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n); const s = Number(n.toPrecision(12)); return Math.abs(s) >= 1e15 || (Math.abs(s) < 1e-7 && s !== 0) ? s.toExponential(6) : String(s); };

export function mount(body) {
  let expr = '';
  let result = '';
  let deg = true;
  let sci = false;
  let memory = Number(local.get('calc.mem', 0)) || 0;
  let history = local.get('calc.history', []);
  let justEvaluated = false;
  const display = h('div', { class: 'calc-display', tabindex: 0, 'aria-live': 'polite' });
  const root = h('div', { class: 'calc' });
  body.append(root);

  function paint() {
    mount_(display, h('div', { class: 'calc-expr' }, expr || ' '), h('div', { class: 'calc-result' }, result || (expr ? '' : '0')));
    root.querySelectorAll('[data-mem]').forEach((b) => { b.classList.toggle('on', memory !== 0 && b.dataset.mem === 'MR'); });
  }
  const mount_ = (el, ...nodes) => { el.replaceChildren(...nodes); };

  function press(k) {
    if (k === 'C') { expr = ''; result = ''; }
    else if (k === 'CE') { expr = expr.slice(0, -1); result = ''; }
    else if (k === '=') {
      if (!expr) return;
      try { const v = evaluate(expr, deg); result = fmt(v); history = [{ e: expr, r: result }, ...history].slice(0, 25); local.set('calc.history', history); justEvaluated = true; }
      catch (err) { result = err.message; }
      return paint();
    } else if (k === 'M+') { try { memory += evaluate(expr || result || '0', deg); local.set('calc.mem', memory); } catch { /* ignore */ } }
    else if (k === 'M-') { try { memory -= evaluate(expr || result || '0', deg); local.set('calc.mem', memory); } catch { /* ignore */ } }
    else if (k === 'MR') { expr += fmt(memory); }
    else if (k === 'MC') { memory = 0; local.set('calc.mem', 0); }
    else if (k === 'Deg') { deg = !deg; }
    else if (k === '±') { expr = expr.startsWith('-') ? expr.slice(1) : `-${expr}`; }
    else if (k === 'ANS') { if (result && !Number.isNaN(Number(result))) expr += result; }
    else {
      if (justEvaluated) { if (/[0-9.(]|pi|e$/.test(k) || FUNCS[k.replace('(', '')]) expr = ''; else if (result && !Number.isNaN(Number(result))) expr = result; justEvaluated = false; }
      expr += k;
      result = '';
    }
    justEvaluated = k === '=' ? true : false;
    paint();
  }

  const key = (label, cls = '', k = label) => h('button', { class: `calc-key ${cls}`, type: 'button', 'data-mem': ['MR'].includes(k) ? k : null, onclick: () => press(k) }, label);
  function buildKeys() {
    const std = [['C', 'fn'], ['CE', 'fn', '⌫'], ['%', 'fn'], ['÷', 'op'], ['7'], ['8'], ['9'], ['×', 'op'], ['4'], ['5'], ['6'], ['-', 'op'], ['1'], ['2'], ['3'], ['+', 'op'], ['±', 'fn'], ['0'], ['.'], ['=', 'eq']];
    const sciKeys = [['sin(', 'fn'], ['cos(', 'fn'], ['tan(', 'fn'], ['ln(', 'fn'], ['log(', 'fn'], ['sqrt(', 'fn', '√'], ['^', 'fn'], ['!', 'fn'], ['(', 'fn'], [')', 'fn'], ['pi', 'fn', 'π'], ['e', 'fn']];
    mount_(keys, ...(sci ? [h('div', { class: 'calc-sci' }, sciKeys.map(([k, c, l]) => key(l || k, c, k)))] : []), h('div', { class: 'calc-grid' }, std.map(([k, c, l]) => key(l || k, c, k === '⌫' ? 'CE' : k))));
  }
  const keys = h('div', { class: 'calc-keys' });
  const tools = h('div', { class: 'calc-tools' },
    ...['MC', 'MR', 'M+', 'M-'].map((m) => key(m, 'mem', m)),
    h('button', { class: 'calc-key mem', type: 'button', onclick: () => { sci = !sci; buildKeys(); sciBtn.classList.toggle('on', sci); } }, 'f(x)'),
    h('button', { class: 'calc-key mem', type: 'button', onclick: (e) => { press('Deg'); e.currentTarget.textContent = deg ? 'DEG' : 'RAD'; } }, 'DEG'));
  const sciBtn = tools.children[4];
  const hist = h('div', { class: 'calc-hist' });
  const histBtn = h('button', { class: 'calc-key mem', type: 'button', onclick: () => { hist.hidden = !hist.hidden; paintHist(); } }, 'History');
  tools.append(histBtn);
  function paintHist() {
    hist.replaceChildren(...(history.length ? history.map((x) => h('button', { type: 'button', class: 'calc-h', onclick: () => { expr = x.e; result = x.r; hist.hidden = true; paint(); } }, h('span', { class: 'dim' }, x.e), h('strong', {}, x.r))) : [h('div', { class: 'dim', style: { padding: '1rem' } }, 'No calculations yet.')]), h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => { history = []; local.set('calc.history', []); paintHist(); } }, 'Clear history'));
  }
  hist.hidden = true;
  const conv = unitConverter();
  conv.hidden = true;
  const convBtn = h('button', { class: 'calc-key mem', type: 'button', onclick: () => {
    const on = conv.hidden; // opening the converter swaps the keypad for it
    conv.hidden = !on;
    for (const el of [display, keys]) el.hidden = on;
    if (on) hist.hidden = true;
    convBtn.textContent = on ? 'Calculator' : 'Convert';
    convBtn.classList.toggle('on', on);
  } }, 'Convert');
  tools.append(convBtn);
  root.append(display, tools, hist, conv, keys);
  buildKeys();
  paint();

  const onKey = (e) => {
    if (!root.closest('.wm-win.active') || !conv.hidden) return; // the converter has its own inputs
    const k = e.key;
    if (/^[0-9.]$/.test(k)) press(k);
    else if ('+-'.includes(k)) press(k);
    else if (k === '*') press('×');
    else if (k === '/') { e.preventDefault(); press('÷'); }
    else if (k === '^' || k === '(' || k === ')' || k === '!' || k === '%') press(k);
    else if (k === 'Enter' || k === '=') { e.preventDefault(); press('='); }
    else if (k === 'Backspace') press('CE');
    else if (k === 'Escape') press('C');
    else return;
  };
  document.addEventListener('keydown', onKey);
  // Another device changed the history or memory through account sync.
  const reload = () => { history = local.get('calc.history', []); memory = Number(local.get('calc.mem', 0)) || 0; paint(); paintHist(); };
  window.addEventListener('awx:calc-synced', reload);
  return { destroy: () => { document.removeEventListener('keydown', onKey); window.removeEventListener('awx:calc-synced', reload); } };
}
