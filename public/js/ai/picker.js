/* Model picker: a button that opens a searchable list with each model's size, image support and description. */
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';

const ctx = (n) => (n >= 1000000 ? `${+(n / 1000000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
const vendor = (id) => id.split('/')[0].replace(/-/g, ' ').replace(new RegExp('\\b[a-z]', 'g'), (c) => c.toUpperCase());

export function modelPicker({ models, value, onPick }) {
  let open = false;
  let shown = [];
  let cursor = 0;
  const current = () => models().find((m) => m.id === value()) || models()[0];
  const nameEl = h('span', { class: 'ai-pick-name' });
  const metaEl = h('span', { class: 'ai-pick-meta' });
  const btn = h('button', { class: 'ai-pick-btn', type: 'button', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', onclick: () => toggle(!open) }, icon('sparkles'), h('span', { class: 'ai-pick-text' }, nameEl, metaEl), icon('chevron-down'));
  const search = h('input', { class: 'ai-pick-search', type: 'search', placeholder: 'Search models', 'aria-label': 'Search models', autocomplete: 'off', oninput: () => { cursor = 0; paint(); } });
  const list = h('div', { class: 'ai-pick-list', role: 'listbox', 'aria-label': 'Models' });
  const count = h('div', { class: 'ai-pick-count' });
  const pop = h('div', { class: 'ai-pick-pop', hidden: true }, h('div', { class: 'ai-pick-top' }, icon('search'), search), list, count);
  const el = h('div', { class: 'ai-pick' }, btn, pop);

  function refresh() {
    const m = current();
    nameEl.textContent = m ? m.name : 'No model';
    metaEl.textContent = m ? `${vendor(m.id)}${m.context ? ` · ${ctx(m.context)} context` : ''}` : '';
  }

  function paint() {
    const q = search.value.trim().toLowerCase();
    shown = models().filter((m) => !q || `${m.name} ${m.id} ${m.description}`.toLowerCase().includes(q));
    cursor = Math.min(cursor, Math.max(0, shown.length - 1));
    list.replaceChildren(...(shown.length ? shown.map((m, i) => {
      const picked = m.id === value();
      return h('div', { class: `ai-pick-item${picked ? ' picked' : ''}${i === cursor ? ' cursor' : ''}`, role: 'option', 'aria-selected': String(picked), 'data-id': m.id, onclick: () => pick(m), onmousemove: () => { if (cursor !== i) { cursor = i; mark(); } } },
        h('div', { class: 'ai-pick-row' }, h('strong', {}, m.name), m.vision ? h('span', { class: 'ai-tag' }, 'images') : null, m.context ? h('span', { class: 'ai-tag' }, `${ctx(m.context)} context`) : null, picked ? icon('check') : null),
        h('div', { class: 'ai-pick-id' }, m.id),
        m.description ? h('div', { class: 'ai-pick-desc' }, m.description) : null);
    }) : [h('div', { class: 'ai-pick-none' }, 'No models match.')]));
    count.textContent = `${shown.length} of ${models().length} free models`;
  }

  function mark() { [...list.children].forEach((c, i) => c.classList.toggle('cursor', i === cursor)); list.children[cursor]?.scrollIntoView?.({ block: 'nearest' }); }

  function pick(m) { onPick(m); refresh(); toggle(false); btn.focus(); }

  function toggle(next) {
    open = next;
    pop.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (open) { search.value = ''; cursor = Math.max(0, models().findIndex((m) => m.id === value())); paint(); mark(); search.focus(); }
  }

  el.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); toggle(false); btn.focus(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); cursor = Math.max(0, Math.min(shown.length - 1, cursor + (e.key === 'ArrowDown' ? 1 : -1))); mark(); }
    else if (e.key === 'Enter' && shown[cursor]) { e.preventDefault(); pick(shown[cursor]); }
  });
  document.addEventListener('pointerdown', (e) => { if (open && !el.contains(e.target)) toggle(false); });
  refresh();
  return { el, refresh };
}
