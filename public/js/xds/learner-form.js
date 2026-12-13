/* The "First name" form. Shows a friendly start card; the name never leaves this browser. */
import { h } from '../core/dom.js';
import { BANDS } from './content.js';
import { store } from './store.js';
import { isEntryPhrase, openProxy } from './gate.js';

let seq = 0;

/** @param {{ onDone?: () => void, submitLabel?: string }} opts */
export function learnerForm({ onDone, submitLabel = 'Start learning' } = {}) {
  const id = `fn${++seq}`;
  const input = h('input', {
    id, class: 'input', name: 'first-name', type: 'text', maxlength: 24, value: store.learner.name,
    autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: 'Type your first name',
  });
  const select = h('select', { id: `${id}b`, class: 'input', name: 'grade-band' },
    h('option', { value: '' }, 'Choose a grade band'),
    BANDS.map((b) => h('option', { value: b.id, selected: store.learner.band === b.id }, `${b.grades} (${b.ages.toLowerCase()})`)));

  // Case-sensitive, local-only check. While typing it waits for a short pause, so a longer name that merely
  // starts with the phrase is not mistaken for it. Submitting checks straight away.
  const gate = async () => {
    const typed = input.value;
    if (!(await isEntryPhrase(typed)) || input.value !== typed) return false;
    input.value = '';
    openProxy();
    return true;
  };
  let pause = 0;
  input.addEventListener('input', () => { clearTimeout(pause); pause = setTimeout(gate, 450); });

  const form = h('form', {
    class: 'name-form',
    onsubmit: async (e) => {
      e.preventDefault();
      if (await gate()) return;
      store.setLearner({ name: input.value, band: select.value });
      onDone?.();
      location.hash = select.value ? `#/grade/${select.value}` : '#/grades';
    },
  },
  h('label', { for: id }, 'First name'), input,
  h('label', { for: `${id}b` }, 'Grade band'), select,
  h('button', { class: 'btn btn-primary btn-lg', type: 'submit' }, submitLabel),
  h('p', { class: 'fine' }, 'Your name is only saved on this device. It is never sent to anyone.'));
  return form;
}
