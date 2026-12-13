/* Message bubbles and the empty-state panel. */
import { h, copyText } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { renderMarkdown } from './markdown.js';

export const STARTERS = [
  'Explain how a web proxy works in simple terms.',
  'Help me plan a weekly study schedule.',
  'Write a short story about a robot learning to paint.',
  'Explain the difference between a VPN and a proxy.',
];

/** One chat bubble. `set(text)` re-renders Markdown, batched to one paint per frame while streaming. */
export function messageEl(role, text = '') {
  const body = h('div', { class: 'ai-body' });
  const tools = h('div', { class: 'ai-tools' });
  const el = h('article', { class: `ai-msg ${role}` }, h('div', { class: 'ai-who' }, role === 'user' ? 'You' : 'AI'), body, tools);
  let pending = 0;
  let current = text;
  const paint = () => { pending = 0; body.replaceChildren(role === 'user' ? document.createTextNode(current) : renderMarkdown(current)); };
  const api = {
    el,
    get text() { return current; },
    set(next) { current = next; if (!pending) pending = requestAnimationFrame(paint); },
    done() {
      cancelAnimationFrame(pending);
      paint();
      if (role === 'assistant' && current) {
        const btn = h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => { await copyText(current); btn.lastChild.textContent = 'Copied'; setTimeout(() => { btn.lastChild.textContent = 'Copy'; }, 1500); } }, icon('copy'), h('span', {}, 'Copy'));
        tools.replaceChildren(btn);
      }
    },
    note(message) {
      el.querySelector('.ai-switched')?.remove();
      el.insertBefore(h('p', { class: 'ai-switched dim' }, message), tools);
    },
    fail(message, retry) {
      cancelAnimationFrame(pending);
      paint();
      tools.replaceChildren(h('div', { class: 'ai-error', role: 'alert' }, icon('info'), h('span', {}, message), retry ? h('button', { class: 'btn btn-sm', type: 'button', onclick: retry }, 'Try again') : null));
    },
  };
  paint();
  return api;
}

export function emptyState(onPick) {
  return h('div', { class: 'ai-empty' },
    icon('sparkles'),
    h('h2', {}, 'Ask anything'),
    h('p', { class: 'muted' }, 'Free AI models through OpenRouter. Pick a model above, then type below.'),
    h('div', { class: 'ai-starters' }, ...STARTERS.map((s) => h('button', { class: 'btn', type: 'button', onclick: () => onPick(s) }, s))),
    h('details', { class: 'ai-note' }, h('summary', {}, 'AI, privacy and the proxy'),
      h('ul', {},
        h('li', {}, 'Your messages go from this page to the AWprox server, which sends them to OpenRouter and the company running the model. They do not go through the Scramjet or Ultraviolet proxy, so the proxy does not hide them from the server or from OpenRouter.'),
        h('li', {}, 'Free models may keep or learn from what you send. Do not type passwords, personal details or anything private.'),
        h('li', {}, 'Chats are saved only in this browser. AI answers can be wrong, so check anything important.'),
        h('li', {}, 'To use another AI website through the proxy, open it in the Browser and pick an engine there.'))));
}
