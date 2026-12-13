/* Terminal: a small shell for AWprox OS (files, windows and apps). Output is always inserted as text. */
import { h } from '../../core/dom.js';
import { auth } from '../../core/auth.js';
import { vfs, ROOT } from '../vfs.js';
import { profile } from '../profile.js';
import { COMMANDS } from './terminal-cmds.js';
import { pathOf, resolve } from './terminal-fs.js';

/** Splits a command line into words, honouring "double" and 'single' quotes. */
export function words(line) {
  const out = []; let cur = ''; let q = ''; let any = false;
  for (const ch of line) {
    if (q) { if (ch === q) q = ''; else cur += ch; } else if (ch === '"' || ch === "'") { q = ch; any = true; } else if (/\s/.test(ch)) { if (cur || any) out.push(cur); cur = ''; any = false; } else cur += ch;
  }
  if (cur || any) out.push(cur);
  return out;
}

export function mount(body, ctx) {
  const out = h('div', { class: 'term-out', role: 'log', 'aria-live': 'polite' });
  const input = h('input', { class: 'term-input', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'aria-label': 'Command' });
  const prompt = h('span', { class: 'term-prompt' });
  const root = h('div', { class: 'term', onclick: () => { if (!getSelection()?.toString()) input.focus(); } }, out, h('div', { class: 'term-line' }, prompt, input));
  body.append(root);
  const sh = { os: ctx.os, cwd: ROOT, history: [], user: 'user', device: 'awprox', clear: () => { out.replaceChildren(); return ''; } };
  let hi = 0;

  const refresh = () => { sh.user = (auth.user?.username || profile.data.displayName || 'user').replace(/\s+/g, '_').toLowerCase(); sh.device = (profile.data.deviceName || 'awprox').toLowerCase(); prompt.textContent = `${sh.user}@${sh.device}:${pathOf(sh.cwd)}$`; };
  const print = (text, cls = '') => { if (text === '' || text == null) return; out.append(h('div', { class: `term-row ${cls}` }, String(text))); body.scrollTop = body.scrollHeight; root.scrollTop = root.scrollHeight; };

  async function run(line) {
    print(`${prompt.textContent} ${line}`, 'cmd');
    const [name, ...args] = words(line);
    if (!name) return;
    sh.history.push(line); hi = sh.history.length;
    const fn = COMMANDS[name];
    if (!fn) { print(`${name}: command not found. Type "help".`, 'err'); return; }
    try { print(await fn(args, sh)); } catch (e) { print(e.message, 'err'); }
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const v = input.value; input.value = ''; run(v).then(refresh); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(0, hi - 1); input.value = sh.history[hi] || ''; }
    else if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(sh.history.length, hi + 1); input.value = sh.history[hi] || ''; }
    else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); sh.clear(); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const parts = input.value.split(' '); const last = parts.pop(); const slash = last.lastIndexOf('/');
      const dir = resolve(slash >= 0 ? last.slice(0, slash) || '/' : '.', sh.cwd); const stem = last.slice(slash + 1).toLowerCase();
      const hits = dir?.type === 'dir' ? vfs.list(dir.id).filter((n) => n.name.toLowerCase().startsWith(stem)) : [];
      if (hits.length === 1) input.value = [...parts, `${last.slice(0, slash + 1)}${hits[0].name}${hits[0].type === 'dir' ? '/' : ''}`].join(' ');
      else if (hits.length > 1) print(hits.map((n) => n.name).join('   '));
    }
  });

  vfs.init().then(() => { refresh(); print('AWprox OS terminal. Type "help" for commands.', 'dim'); input.focus(); });
  return { onFocus() { input.focus(); }, destroy() {} };
}
