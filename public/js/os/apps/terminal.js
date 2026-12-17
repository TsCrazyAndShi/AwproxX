/* Terminal: a small shell for AWprox OS (files, windows and apps). Output is always inserted as text.
 * A line can pipe (a | b), write a file (a > f, a >> f) and chain (a && b runs b only if a worked; a ; b always). */
import { h } from '../../core/dom.js';
import { auth } from '../../core/auth.js';
import { local } from '../../core/storage.js';
import { vfs, ROOT } from '../vfs.js';
import { profile } from '../profile.js';
import { COMMANDS } from './terminal-cmds.js';
import { pathOf, resolve, writeTo } from './terminal-fs.js';
import { isStaffUser } from './terminal-admin.js';

const OPS = ['&&', '>>', '|', ';', '>'];
const KEEP = 200; // lines of history kept on this device

/** Splits a command line into words, honouring "double" and 'single' quotes. Operators outside quotes come back as { op }. */
export function words(line) {
  const out = []; let cur = ''; let q = ''; let any = false;
  const end = () => { if (cur || any) out.push(cur); cur = ''; any = false; };
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]; const op = !q && OPS.find((o) => line.startsWith(o, i));
    if (q) { if (ch === q) q = ''; else cur += ch; } else if (ch === '"' || ch === "'") { q = ch; any = true; } else if (op) { end(); out.push({ op }); i += op.length - 1; } else if (/\s/.test(ch)) end(); else cur += ch;
  }
  end();
  return out;
}

/** Groups the words into steps: { cmds: [[name, ...args], ...] piped into each other, to: file, append, then: '&&' | ';' }. */
function parse(tokens) {
  const steps = [{ cmds: [[]] }];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]; const step = steps.at(-1);
    if (typeof t === 'string') step.cmds.at(-1).push(t);
    else if (t.op === '|') step.cmds.push([]);
    else if (t.op[0] === '>') { if (typeof tokens[i + 1] !== 'string') throw new Error(`syntax error near "${t.op}"`); step.to = tokens[++i]; step.append = t.op === '>>'; }
    else { step.then = t.op; steps.push({ cmds: [[]] }); }
  }
  if (steps.some((s) => s.cmds.some((c) => !c.length) && (s.cmds.length > 1 || s.to))) throw new Error('syntax error: a command is missing');
  return steps.filter((s) => s.cmds[0].length);
}

export function mount(body, ctx) {
  const out = h('div', { class: 'term-out', role: 'log', 'aria-live': 'polite' });
  const input = h('input', { class: 'term-input', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'aria-label': 'Command' });
  const prompt = h('span', { class: 'term-prompt' });
  const root = h('div', { class: 'term', onclick: () => { if (!getSelection()?.toString()) input.focus(); } }, out, h('div', { class: 'term-line' }, prompt, input));
  body.append(root);
  const saved = local.get('os.term.history', []);
  const sh = { os: ctx.os, cwd: ROOT, history: Array.isArray(saved) ? saved.filter((s) => typeof s === 'string') : [], stdin: null, piped: false, user: 'user', device: 'awprox', clear: () => { out.replaceChildren(); return ''; } };
  let hi = sh.history.length;
  let queue = Promise.resolve(); // one line at a time: commands share sh.stdin and sh.cwd

  const refresh = () => { sh.user = (auth.user?.username || profile.data.displayName || 'user').replace(/\s+/g, '_').toLowerCase(); sh.device = (profile.data.deviceName || 'awprox').toLowerCase(); prompt.textContent = `${sh.user}@${sh.device}:${pathOf(sh.cwd)}$`; };
  const print = (text, cls = '') => { if (text === '' || text == null) return; out.append(h('div', { class: `term-row ${cls}` }, String(text))); body.scrollTop = body.scrollHeight; root.scrollTop = root.scrollHeight; };

  /** Runs one step (a pipeline). Returns false when a command failed. */
  async function runStep({ cmds, to, append }) {
    let text = null;
    try {
      for (const [k, [name, ...args]] of cmds.entries()) {
        if (!Object.hasOwn(COMMANDS, name)) throw new Error(`${name}: command not found. Type "help".`);
        sh.stdin = text; sh.piped = k < cmds.length - 1 || Boolean(to);
        text = String((await COMMANDS[name](args, sh)) ?? '');
      }
      if (to) await writeTo(to, text, append, sh); else print(text);
      return true;
    } catch (e) { print(e.message, 'err'); return false; } finally { sh.stdin = null; sh.piped = false; }
  }

  async function run(line) {
    print(`${prompt.textContent} ${line}`, 'cmd');
    if (line.includes('!!')) {
      if (!sh.history.length) { print('!!: no earlier command', 'err'); return; }
      line = line.replaceAll('!!', sh.history.at(-1)); print(line, 'dim');
    }
    if (!line.trim()) return;
    if (line !== sh.history.at(-1)) { sh.history.push(line); sh.history.splice(0, sh.history.length - KEEP); }
    try {
      let ok = true; let then = ';';
      for (const step of parse(words(line))) {
        if (then === ';' || ok) ok = await runStep(step); // after a failed "a && b", b and what is chained to it with && are skipped
        then = step.then;
      }
    } catch (e) { print(e.message, 'err'); }
    hi = sh.history.length; local.set('os.term.history', sh.history);
  }

  function complete() {
    const v = input.value; const seg = v.split(/\||;|&&/).pop().trimStart();
    if (!/\s/.test(seg)) { // still on the command name
      const hits = Object.keys(COMMANDS).filter((n) => n.startsWith(seg) && (n !== 'admin' || isStaffUser())).sort();
      if (hits.length === 1) input.value = `${v.slice(0, v.length - seg.length)}${hits[0]} `;
      else if (hits.length > 1) print(hits.join('   '));
      return;
    }
    const parts = v.split(' '); const last = parts.pop(); const slash = last.lastIndexOf('/');
    const dir = resolve(slash >= 0 ? last.slice(0, slash) || '/' : '.', sh.cwd); const stem = last.slice(slash + 1).toLowerCase();
    const hits = dir?.type === 'dir' ? vfs.list(dir.id).filter((n) => n.name.toLowerCase().startsWith(stem)) : [];
    if (hits.length === 1) input.value = [...parts, `${last.slice(0, slash + 1)}${hits[0].name}${hits[0].type === 'dir' ? '/' : ''}`].join(' ');
    else if (hits.length > 1) print(hits.map((n) => n.name).join('   '));
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const v = input.value; input.value = ''; queue = queue.then(() => run(v)).then(refresh).catch((err) => print(err.message, 'err')); } // a failure must not stop later lines
    else if (e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(0, hi - 1); input.value = sh.history[hi] || ''; }
    else if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(sh.history.length, hi + 1); input.value = sh.history[hi] || ''; }
    else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); sh.clear(); }
    else if (e.key?.toLowerCase() === 'c' && e.ctrlKey && input.selectionStart === input.selectionEnd) { e.preventDefault(); print(`${prompt.textContent} ${input.value}^C`, 'cmd'); input.value = ''; hi = sh.history.length; } // with a selection, Ctrl+C copies
    else if (e.key === 'Tab') { e.preventDefault(); complete(); }
  });

  vfs.init().then(() => { refresh(); print('AWprox OS terminal. Type "help" for commands.', 'dim'); input.focus(); });
  return { onFocus() { input.focus(); }, destroy() {} };
}
