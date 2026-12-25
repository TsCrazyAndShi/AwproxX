/* Settings > Sound: for each of AWprox's own sounds another one from the board, the person's own, or none. */
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { prefs } from '../core/prefs.js';
import { modal } from '../core/ui.js';
import { SOUNDS, trySound } from '../os/sounds.js';
import { soundBoard } from './board.js';
import { LIBRARY } from './library.js';
import { ownSounds } from './player.js';

const pickOf = (id) => prefs.get('sound.picks')?.[id];
const pick = (id, sound) => { prefs.set('sound.picks', { ...prefs.get('sound.picks'), [id]: sound }); }; // undefined: the default

/** Opens the board for one of them; settles when it is closed. */
function change(id) {
  const board = soundBoard({ picked: pickOf(id), onPick: (s) => pick(id, s.id) });
  return modal(board.el, {
    title: `Sound: ${SOUNDS[id].label}`,
    width: 'min(48rem, 100%)',
    onClose: board.destroy,
    actions: [{ label: 'Default sound', onClick: () => pick(id) }, { label: 'No sound', onClick: () => pick(id, 'off') }, { label: 'Done', primary: true }],
  }).closed;
}

export function soundPicks(ctx) {
  const names = new Map(); // sound -> where the name of the one picked for it shows
  const paint = async () => {
    const all = new Map([...LIBRARY, ...(await ownSounds().catch(() => []))].map((s) => [s.id, s.name]));
    for (const [id, out] of names) out.textContent = pickOf(id) === 'off' ? 'Off' : all.get(pickOf(id)) || 'Default';
  };
  const rows = (on) => Object.entries(SOUNDS).filter(([, s]) => s.on === on).map(([id, s]) => {
    names.set(id, h('span', { class: 'dim truncate' }));
    return h('div', { class: 'sync-row' }, h('span', { class: 'grow' }, s.label), names.get(id),
      h('button', { class: 'btn btn-sm btn-icon', type: 'button', 'aria-label': `Play: ${s.label}`, onclick: () => trySound(id) }, icon('play')),
      h('button', { class: 'btn btn-sm', type: 'button', 'aria-label': `Change: ${s.label}`, onclick: () => change(id).then(paint) }, 'Change'));
  });
  ctx.offs.push(prefs.on('change:sound.picks', paint));
  const els = [h('h3', {}, 'AWprox OS'), rows('sound.effects'), h('h3', {}, 'Proxy browser'), rows('sound.proxy')];
  paint();
  return els;
}
