/* Small, safe Markdown renderer: builds DOM nodes (never innerHTML). Handles code fences, headings, lists, quotes, bold, italic, code, links. */
import { h, copyText } from '../core/dom.js';
import { icon } from '../core/icons.js';

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\s][^*\n]*\*)|(\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))/g;

export function inline(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const s = m[0];
    if (m[1]) out.push(h('code', {}, s.slice(1, -1)));
    else if (m[2]) out.push(h('strong', {}, s.slice(2, -2)));
    else if (m[3]) out.push(h('em', {}, s.slice(1, -1)));
    else {
      const close = s.indexOf('](');
      out.push(h('a', { href: s.slice(close + 2, -1), target: '_blank', rel: 'noopener noreferrer' }, s.slice(1, close)));
    }
    last = m.index + s.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function codeBlock(lang, code) {
  const btn = h('button', { class: 'btn btn-sm ai-copy', type: 'button', 'aria-label': 'Copy code', onclick: async () => { await copyText(code); btn.lastChild.textContent = 'Copied'; setTimeout(() => { btn.lastChild.textContent = 'Copy'; }, 1500); } }, icon('copy'), h('span', {}, 'Copy'));
  return h('div', { class: 'ai-code' }, h('div', { class: 'ai-code-bar' }, h('span', {}, lang || 'code'), btn), h('pre', {}, h('code', {}, code)));
}

/** Returns a DocumentFragment for the Markdown text. Unfinished fences (mid-stream) render as code so far. */
export function renderMarkdown(src) {
  const frag = document.createDocumentFragment();
  const lines = String(src).replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^\s*```\s*([\w+-]*)\s*$/);
    if (fence) {
      const body = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i++]);
      i++;
      frag.append(codeBlock(fence[1], body.join('\n')));
      continue;
    }
    const head = line.match(/^(#{1,4})\s+(.+)$/);
    if (head) { frag.append(h(`h${Math.min(6, head[1].length + 2)}`, {}, ...inline(head[2]))); i++; continue; }
    const li = line.match(/^\s*(?:([-*+])|(\d+)[.)])\s+/);
    if (li) {
      const ordered = Boolean(li[2]);
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/);
        if (!m) break;
        items.push(h('li', {}, ...inline(m[1])));
        i++;
      }
      frag.append(h(ordered ? 'ol' : 'ul', {}, ...items));
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quote = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^>\s?/, ''));
      frag.append(h('blockquote', {}, ...inline(quote.join(' '))));
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^\s*```/.test(lines[i]) && !/^(#{1,4}\s|>\s?|\s*(?:[-*+]|\d+[.)])\s)/.test(lines[i])) para.push(lines[i++]);
    const kids = [];
    para.forEach((p, n) => { if (n) kids.push(h('br')); kids.push(...inline(p)); });
    frag.append(h('p', {}, ...kids));
  }
  return frag;
}
