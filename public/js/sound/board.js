/* The board of sounds: a search, groups, a picture on every sound, and the person's own. The Soundboard app shows it, and
 * Settings > Sound to pick a sound (picks.js). */
import { h, mount, debounce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, modal, confirmDialog } from '../core/ui.js';
import { GROUPS } from './list.js';
import { search } from './library.js';
import { addOwn, keeps, ownSounds, play, removeOwn } from './player.js';

const PAGE = 120;

/** Asks for a sound file, a name and a picture; true when one was added. */
function addDialog() {
  const file = h('input', { class: 'input', type: 'file', accept: 'audio/*' });
  const name = h('input', { class: 'input', type: 'text', maxlength: 60, placeholder: 'The name of the file' });
  const picture = h('input', { class: 'input', type: 'file', accept: 'image/*' });
  const err = h('div', { class: 'error-text', role: 'alert', hidden: true });
  const field = (label, input) => h('label', { class: 'field' }, h('span', { class: 'label' }, label), input);
  const closed = new AbortController();
  let busy = false;
  const add = async () => {
    if (busy) return false;
    busy = true;
    try { await addOwn({ file: file.files[0], name: name.value, picture: picture.files[0], signal: closed.signal }); return true; } catch (e) { err.textContent = e.message; err.hidden = false; return false; } finally { busy = false; }
  };
  return modal(h('div', { class: 'col' }, field('Sound file (up to 10 MB)', file), field('Name', name), field('Picture (you can leave this out)', picture), err, h('p', { class: 'hint' }, keeps() ? 'It stays in this browser and is not uploaded.' : 'Your browser blocks saving, so it is here only until you close or reload this page. It is not uploaded.')), {
    title: 'Add your own sound', onClose: () => closed.abort(), actions: [{ label: 'Cancel' }, { label: 'Add', value: true, primary: true, onClick: add }],
  }).closed;
}

/** A click on a sound plays it. With `onPick` it also picks it; `picked` is the one picked now. */
export function soundBoard({ picked = '', onPick } = {}) {
  let own = [];
  let group = '';
  let shown = PAGE;

  const box = h('input', { class: 'input set-search', type: 'search', placeholder: 'Search sounds', 'aria-label': 'Search sounds', autocomplete: 'off' });
  const chips = [['', 'All'], ['own', 'My sounds'], ...GROUPS].map(([id, label]) => h('button', { class: 'chip', type: 'button', dataset: { group: id }, onclick: () => open(id) }, label));
  const count = h('span', { class: 'muted', role: 'status' });
  const grid = h('div', { class: 'snd-grid' });
  const more = h('button', { class: 'btn snd-more', type: 'button', onclick: () => { find.cancel(); const next = shown; shown += PAGE; paint(); (grid.children[next]?.firstChild || box).focus(); } }, 'Show more');
  const list = h('div', { class: 'snd-list' }, grid, more);
  const stop = () => { for (const audio of el.querySelectorAll('audio')) audio.remove(); };
  const el = h('div', { class: 'snd' },
    h('div', { class: 'row snd-bar' },
      h('div', { class: 'set-search-wrap grow' }, icon('search'), box),
      h('button', { class: 'btn', type: 'button', onclick: async () => { if (!(await addDialog())) return; await load(); box.value = ''; open('own'); } }, icon('plus'), 'Add your own'),
      h('button', { class: 'btn', type: 'button', onclick: stop }, icon('stop'), 'Stop all')),
    h('div', { class: 'snd-groups', role: 'group', 'aria-label': 'Groups' }, chips),
    count, list);

  const load = async () => { own = await ownSounds().catch(() => []); };
  const open = (id) => { group = id; shown = PAGE; paint(); list.scrollTop = 0; };

  async function click(s) {
    if (onPick) { picked = s.id; stop(); for (const pad of grid.querySelectorAll('.snd-pad')) pad.setAttribute('aria-pressed', String(pad.dataset.id === picked)); onPick(s); }
    if (!(await play(s.id, 1, el)) && el.isConnected) toast('This sound could not be played', { type: 'err' });
  }

  async function remove(s) {
    if (!(await confirmDialog({ title: `Remove "${s.name}"?`, body: 'The sound is deleted from this browser. This cannot be undone.', confirmText: 'Remove', danger: true }))) return;
    await removeOwn(s.id);
    await load();
    paint();
    box.focus();
  }

  const tile = (s) => h('div', { class: 'snd-tile' },
    h('button', { class: 'snd-pad', type: 'button', dataset: { id: s.id }, 'aria-pressed': onPick ? String(s.id === picked) : null, onclick: () => click(s) }, h('img', { src: s.picture, alt: '', loading: 'lazy', draggable: 'false' }), s.name),
    s.group === 'own' ? h('button', { class: 'snd-del', type: 'button', 'aria-label': `Remove ${s.name}`, onclick: () => remove(s) }, icon('x')) : null);

  function paint() {
    const found = search(box.value, group, own);
    for (const c of chips) c.setAttribute('aria-pressed', String(c.dataset.group === group));
    count.textContent = found.length ? `${found.length.toLocaleString('en')} sound${found.length === 1 ? '' : 's'}` : group === 'own' && !own.length ? 'You have not added a sound yet' : 'No sounds found';
    mount(grid, found.slice(0, shown).map(tile));
    more.hidden = found.length <= shown;
  }

  const find = debounce(() => open(group), 140);
  box.addEventListener('input', find);
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); find.flush(); grid.querySelector('.snd-pad')?.focus(); } }); // past the groups
  paint();
  load().then(() => { if (own.length) paint(); });
  return { el, destroy: stop };
}
