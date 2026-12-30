/* The command line of the Terminal app and the startup console. Output is always inserted as text.
 * A line can pipe (a | b), write a file (a > f, a >> f) and chain (a && b runs b only if a worked; a ; b always).
 * A command gets (args, sh) and gives back text; or { from: 'browser' | 'server', text } when it matters who answers; or a list of those. */
import { h } from '../core/dom.js';
import { auth } from '../core/auth.js';
import { local } from '../core/storage.js';
import { vfs, ROOT } from './vfs.js';
import { profile } from './profile.js';
import { pathOf, resolve, writeTo } from './apps/terminal-fs.js';

const OPS = ['&&', '>>', '|', ';', '>'];
const KEEP = 200; // lines of history kept on this device
const HISTORY = 'os.term.history';
const FROM = { browser: 'This browser', server: 'Server' };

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

/**
 * @param {HTMLElement} host
 * @param {{os: object, commands: Record<string, Function>, greeting: string, hidden?: (name: string) => boolean}} o
 *   commands: a function may carry `hints(words)`, which gives what could come next, for Tab. hidden: names Tab must not give away
 */
export function createShell(host, { os, commands, greeting, hidden = () => false }) {
  const out = h('div', { class: 'term-out', role: 'log', 'aria-live': 'polite' });
  const input = h('input', { class: 'term-input', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'aria-label': 'Command' });
  const prompt = h('span', { class: 'term-prompt' });
  const line = h('div', { class: 'term-line' }, prompt, input);
  const root = h('div', { class: 'term', onclick: (e) => { if (!getSelection()?.toString() && !e.target.closest('textarea, button')) input.focus(); } }, out, line);
  host.append(root);
  const saved = local.get(HISTORY, []);
  const down = () => { root.scrollTop = root.scrollHeight; };
  const sh = {
    os, cwd: ROOT, history: Array.isArray(saved) ? saved.filter((s) => typeof s === 'string') : [], stdin: null, piped: false, user: 'user', device: 'awprox',
    clear: () => { out.replaceChildren(); return ''; },
    /** Puts something a person can use into the output (an editor); the command line waits until `done` is called. */
    show: (make) => new Promise((done) => { line.hidden = true; const el = make((answer) => { el.remove(); line.hidden = false; input.focus(); done(answer); }); out.append(el); el.querySelector('textarea, button')?.focus(); down(); }),
  };
  let hi = sh.history.length;
  let queue = Promise.resolve(); // one line at a time: commands share sh.stdin and sh.cwd

  const refresh = () => { sh.user = (auth.user?.username || profile.data.displayName || 'user').replace(/\s+/g, '_').toLowerCase(); sh.device = (profile.data.deviceName || 'awprox').toLowerCase(); prompt.textContent = `${sh.user}@${sh.device}:${pathOf(sh.cwd)}$`; };
  const print = (text, cls = '') => { if (text === '' || text == null) return; out.append(h('div', { class: `term-row ${cls}` }, String(text))); down(); };
  const printFrom = ({ from, text }) => { if (from && text) out.append(h('span', { class: `term-tag ${from}` }, FROM[from])); print(text); };
  /** What a command gave back, as a list of { from, text }. */
  const answers = (r) => [r].flat().filter((a) => a != null).map((a) => (typeof a === 'object' ? a : { text: String(a) }));
  /** Prints an answer nobody typed a command for. */
  const answer = async (r) => answers(await r).forEach(printFrom);

  /** Runs one step (a pipeline). Returns false when a command failed. */
  async function runStep({ cmds, to, append }) {
    let text = null;
    let from = '';
    try {
      for (const [k, [name, ...args]] of cmds.entries()) {
        if (!Object.hasOwn(commands, name)) throw new Error(`${name}: command not found. Type "help".`);
        sh.stdin = text; sh.piped = k < cmds.length - 1 || Boolean(to);
        const got = answers(await commands[name](args, sh));
        if (!sh.piped && got.length > 1) { got.forEach(printFrom); return true; }
        from = got[0]?.from || from;
        text = got.map((a) => a.text).join('\n');
      }
      if (to) await writeTo(to, text, append, sh); else printFrom({ from, text });
      return true;
    } catch (e) { if (e.from) out.append(h('span', { class: `term-tag ${e.from}` }, FROM[e.from])); print(e.message, 'err'); return false; } finally { sh.stdin = null; sh.piped = false; }
  }

  async function run(text) {
    print(`${prompt.textContent} ${text}`, 'cmd');
    if (text.includes('!!')) {
      if (!sh.history.length) { print('!!: no earlier command', 'err'); return; }
      text = text.replaceAll('!!', sh.history.at(-1)); print(text, 'dim');
    }
    if (!text.trim()) return;
    if (text !== sh.history.at(-1)) { sh.history.push(text); sh.history.splice(0, sh.history.length - KEEP); }
    try {
      let ok = true; let then = ';';
      for (const step of parse(words(text))) {
        if (then === ';' || ok) ok = await runStep(step); // after a failed "a && b", b and what is chained to it with && are skipped
        then = step.then;
      }
    } catch (e) { print(e.message, 'err'); }
    hi = sh.history.length; local.set(HISTORY, sh.history);
  }
  /** Runs a line after those before it. A failure must not stop later lines. */
  const enter = (text) => { queue = queue.then(() => run(text)).then(refresh).catch((err) => print(err.message, 'err')); return queue; };

  function complete() {
    const v = input.value; const seg = v.split(/\||;|&&/).pop().trimStart();
    const offer = (hits, typed) => { if (hits.length === 1) input.value = `${v.slice(0, v.length - typed.length)}${hits[0]}${/[/=]$/.test(hits[0]) ? '' : ' '}`; else if (hits.length > 1) print(hits.join('   ')); };
    if (!/\s/.test(seg)) { offer(Object.keys(commands).filter((n) => n.startsWith(seg) && !hidden(n)).sort(), seg); return; } // still on the command name
    const parts = v.split(' '); const last = parts.pop();
    const [name, ...before] = seg.split(/\s+/).slice(0, -1);
    const hints = Object.hasOwn(commands, name) && commands[name].hints?.(before);
    if (hints) { offer(hints.filter((s) => s.startsWith(last)), last); return; }
    const slash = last.lastIndexOf('/');
    const dir = resolve(slash >= 0 ? last.slice(0, slash) || '/' : '.', sh.cwd); const stem = last.slice(slash + 1).toLowerCase();
    const hits = dir?.type === 'dir' ? vfs.list(dir.id).filter((n) => n.name.toLowerCase().startsWith(stem)) : [];
    if (hits.length === 1) input.value = [...parts, `${last.slice(0, slash + 1)}${hits[0].name}${hits[0].type === 'dir' ? '/' : ''}`].join(' ');
    else if (hits.length > 1) print(hits.map((n) => n.name).join('   '));
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); /* or it would also press a key in what the command shows */ const v = input.value; input.value = ''; enter(v); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(0, hi - 1); input.value = sh.history[hi] || ''; }
    else if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(sh.history.length, hi + 1); input.value = sh.history[hi] || ''; }
    else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); sh.clear(); }
    else if (e.key?.toLowerCase() === 'c' && e.ctrlKey && input.selectionStart === input.selectionEnd) { e.preventDefault(); print(`${prompt.textContent} ${input.value}^C`, 'cmd'); input.value = ''; hi = sh.history.length; } // with a selection, Ctrl+C copies
    else if (e.key === 'Tab' && input.value && !e.shiftKey) { e.preventDefault(); complete(); } // on an empty line Tab goes on to the next control
  });

  const ready = vfs.init().catch(() => { /* files are only in memory; the boot steps said so */ }).then(() => { refresh(); print(greeting, 'dim'); input.focus({ preventScroll: true }); });
  return { sh, ready, enter, answer, focus: () => { if (!line.hidden) input.focus({ preventScroll: true }); } };
}
