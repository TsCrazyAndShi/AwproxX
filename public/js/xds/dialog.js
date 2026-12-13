/* Accessible modal dialogs built on the native <dialog> element (focus trap and Escape come for free). */
import { h } from '../core/dom.js';

export function openDialog(title, ...body) {
  const d = h('dialog', { class: 'xds-dialog', 'aria-label': title },
    h('div', { class: 'dlg-head' }, h('h2', {}, title), h('button', { class: 'btn btn-icon', type: 'button', 'aria-label': 'Close', onclick: () => d.close() }, '✕')),
    h('div', { class: 'dlg-body' }, ...body));
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  document.body.append(d);
  d.showModal();
  return d;
}
