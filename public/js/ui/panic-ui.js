/* Settings panel for the panic key: shortcut recorder, what it does, a safe way to try it, and the backup key. */
import { h } from '../core/dom.js';
import { prefs } from '../core/prefs.js';
import { toast, toggle } from '../core/ui.js';
import { PANIC_ACTIONS, panicConfig, normalizePanic, comboFromEvent, comboLabel, validLeaveUrl, panicRecording, hideScreen, showScreen, isHidden } from '../core/panic.js';
import { registerSettingRenderer } from './settings-panel.js';

const save = (patch) => prefs.set('panic.config', normalizePanic({ ...panicConfig(), ...patch }));

export function panicPanel() {
  const root = h('div', { class: 'stack-sm panic-panel' });
  const on = toggle({ checked: panicConfig().on, label: 'Enable the panic key', onChange: (v) => save({ on: v }) });
  const silence = toggle({ checked: panicConfig().silence, label: 'Pause media when hiding', onChange: (v) => save({ silence: v }) });
  const combo = h('button', { class: 'btn panic-combo', type: 'button', 'aria-label': 'Change the shortcut', onclick: () => record(combo, 'combo') });
  const backup = toggle({ checked: panicConfig().backup, label: 'Enable the backup key', onChange: (v) => save({ backup: v }) });
  const backupCombo = h('button', { class: 'btn panic-combo panic-backup-combo', type: 'button', 'aria-label': 'Change the backup shortcut', onclick: () => record(backupCombo, 'backupCombo') });
  const url = h('input', { class: 'input', placeholder: 'https://example.com', inputmode: 'url', autocapitalize: 'off', spellcheck: false, 'aria-label': 'Page to go to', value: panicConfig().url, onchange: () => {
    if (url.value.trim() && !validLeaveUrl(url.value)) { toast('That is not a web address', { body: 'Use an https:// address, or leave it empty for about:blank.', type: 'err' }); url.value = panicConfig().url; return; }
    save({ url: url.value.trim() });
  } });
  const urlField = h('div', { class: 'field' }, h('label', {}, 'Page to go to'), url, h('div', { class: 'hint' }, 'Leave empty to go to about:blank.'));
  const actions = h('div', { class: 'panic-actions', role: 'radiogroup', 'aria-label': 'What the panic key does' });
  const tryBtn = h('button', { class: 'btn', type: 'button', onclick: () => tryIt() }, 'Try it (hides for 3 seconds)');

  function record(btn, field) {
    panicRecording.on = true;
    btn.textContent = 'Press the keys... (Esc to cancel)';
    const done = () => { panicRecording.on = false; window.removeEventListener('keydown', onKey, true); paint(); };
    const onKey = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') return done();
      const c = comboFromEvent(e);
      if (c && c === panicConfig()[field === 'combo' ? 'backupCombo' : 'combo']) { toast('That shortcut is taken', { body: 'The panic key and the backup key need different shortcuts.', type: 'warn', timeout: 3200 }); return undefined; }
      if (c) { save({ [field]: c }); toast(`${field === 'combo' ? 'Panic' : 'Backup'} key set to ${comboLabel(c)}`, { type: 'ok', timeout: 1800 }); return done(); }
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) toast('Add Ctrl, Alt or Meta', { body: 'The shortcut needs one of those keys (or be an F key) so it never fires while you type.', type: 'warn', timeout: 3200 });
      return undefined;
    };
    window.addEventListener('keydown', onKey, true);
  }

  function tryIt() {
    if (isHidden()) return;
    hideScreen({ silence: panicConfig().silence });
    setTimeout(showScreen, 3000);
  }

  function paint() {
    const c = panicConfig();
    on.input.checked = c.on;
    silence.input.checked = c.silence;
    combo.textContent = comboLabel(c.combo);
    backup.input.checked = c.backup;
    backupCombo.textContent = comboLabel(c.backupCombo);
    urlField.hidden = c.action !== 'leave';
    tryBtn.hidden = c.action !== 'hide';
    actions.replaceChildren(...PANIC_ACTIONS.map((a) => h('label', { class: 'panic-action' }, h('input', { type: 'radio', name: 'panic-action', value: a.id, checked: c.action === a.id, onchange: () => save({ action: a.id }) }), h('span', {}, h('strong', {}, a.label), h('span', { class: 'dim' }, ` ${a.desc}`)))));
  }

  root.append(
    h('div', { class: 'row', style: { gap: '0.6rem' } }, on, h('strong', {}, 'Enable the panic key')),
    h('div', { class: 'field' }, h('label', {}, 'Shortcut'), h('div', { class: 'row', style: { gap: '0.6rem' } }, combo, h('span', { class: 'dim' }, 'Click, then press the keys you want.'))),
    h('div', { class: 'field' }, h('label', {}, 'When pressed'), actions),
    urlField,
    h('div', { class: 'row', style: { gap: '0.6rem' } }, silence, h('span', {}, 'Pause media when hiding')),
    tryBtn,
    h('div', { class: 'row', style: { gap: '0.6rem' } }, backup, h('strong', {}, 'Enable the backup key')),
    h('div', { class: 'field' }, h('label', {}, 'Backup shortcut'), h('div', { class: 'row', style: { gap: '0.6rem' } }, backupCombo, h('span', { class: 'dim' }, 'Covers the screen with a Chromebook-style desktop in full screen, with apps, windows and settings that work. Press it again to come back.'))),
    h('div', { class: 'notice' }, h('div', {}, 'The panic key only changes what is on your screen. It does not erase your history or hide your traffic from a school, workplace or network, and it cannot reach into pages from other sites that are not running through AWprox. Use Privacy settings to clear browsing data.')));
  paint();
  root._destroy = prefs.on('change:panic.config', paint);
  return root;
}

registerSettingRenderer('panic-key', () => panicPanel());
