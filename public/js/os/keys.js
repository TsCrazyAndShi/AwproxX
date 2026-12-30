/* The keyboard: every shortcut of AWprox OS in one list, which is also what "Keyboard shortcuts" shows. */
import { h } from '../core/dom.js';
import { modal } from '../core/ui.js';

const PLACES = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
/** [keys to show, what it does, KeyboardEvent.code (with Alt), what to run(desktop, front window, event)] */
const LIST = [
  ['Desktop', [
    [['Alt', 'Space'], 'Start', 'Space', (d) => d.start.toggle()],
    [['Alt', '1 to 9'], 'Open or switch to an app of the taskbar', null],
    [['Alt', 'D'], 'Show the desktop', 'KeyD', (d) => d.wm.showDesktop()],
    [['Alt', 'A'], 'Quick settings', 'KeyA', (d) => d.openQuick()],
    [['Alt', 'N'], 'Notifications and calendar', 'KeyN', (d) => d.openNotifications()],
    [['Alt', 'L'], 'Lock', 'KeyL', (d) => d.os.lock()],
    [['Alt', '/'], 'This list', 'Slash', (d) => d.showKeys()],
  ]],
  ['Windows', [
    [['Alt', '`'], 'Switch windows (with Shift backwards)', 'Backquote', (d, w, e) => d.tools.switcher(e.shiftKey)],
    [['Alt', 'O'], 'All windows at a glance', 'KeyO', (d) => d.tools.overview()],
    [['Alt', 'arrows'], 'Snap to a half or a quarter, maximize, minimize', null],
    [['Alt', 'Z'], 'Snap layouts', 'KeyZ', (d, w) => w && d.tools.layouts(w, { focus: true })],
    [['Alt', 'F'], 'Maximize or restore', 'KeyF', (d, w) => w && d.wm.maximize(w.id)],
    [['Alt', 'M'], 'Minimize', 'KeyM', (d, w) => w && d.wm.minimize(w.id)],
    [['Alt', 'W'], 'Close', 'KeyW', (d, w) => w && d.wm.close(w.id)],
  ]],
  ['Browser', [
    [['Alt', 'T'], 'New tab', null],
    [['Alt', 'Shift', 'T'], 'Reopen the last closed tab', null],
    [['Alt', 'Shift', 'N'], 'New incognito tab', null],
    [['Alt', '1 to 9'], 'Go to a tab', null],
    [['Alt', 'Shift', 'A'], 'Search tabs', null],
    [['Ctrl', 'L'], 'Address bar', null],
    [['Ctrl', 'D'], 'Bookmark', null],
  ]],
  ['Files', [
    [['Ctrl', 'C / X / V'], 'Copy, cut, paste', null],
    [['F2'], 'Rename', null],
    [['Del'], 'Delete', null],
    [['Backspace'], 'Up one folder', null],
  ]],
];
const BY_CODE = new Map(LIST.flatMap(([, keys]) => keys).filter(([, , code]) => code).map(([, , code, run]) => [code, run]));

export function showKeys() {
  return modal(h('div', { class: 'os-keys' }, LIST.map(([title, keys]) => h('section', {}, h('h3', {}, title), keys.map(([combo, what]) => h('div', {}, h('span', {}, what), h('span', { style: { whiteSpace: 'nowrap' } }, combo.map((k) => h('kbd', {}, k)))))))), { title: 'Keyboard shortcuts', width: 'min(46rem, 100%)', actions: [{ label: 'Close', primary: true }] });
}

/** Option on a Mac writes characters (@ on a German keyboard, ł on a Polish one) and moves by words: in a text it belongs to the text. */
const writes = (e) => e.code !== 'Space' && /^(?:Mac|iP)/.test(navigator.platform) && e.target.closest?.('input, textarea, [contenteditable]');

/** Handles a key press for the desktop. True when it was one of ours. */
export function onKey(d, e) {
  if (!e.altKey || e.ctrlKey || e.metaKey || writes(e)) return false;
  const w = d.wm.active;
  const place = PLACES[e.code];
  const digit = /^Digit([1-9])$/.exec(e.code)?.[1];
  let run = null;
  if (place && w && !e.shiftKey) run = () => d.wm.step(w, place);
  else if (digit && !e.shiftKey) { const id = d.pinned()[Number(digit) - 1]; if (id) run = () => { const wins = d.wm.byApp(id); if (wins.length) d.wm.focus(wins.at(-1).id); else d.launch(id); }; }
  else if (BY_CODE.has(e.code) && (!e.shiftKey || e.code === 'Backquote')) run = () => BY_CODE.get(e.code)(d, w, e);
  if (!run) return false;
  e.preventDefault();
  run();
  return true;
}
