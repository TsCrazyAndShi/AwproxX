/* Soundboard: buttons that play short sound effects. The recordings are CC0 (no rights reserved), from Freesound; who
 * made each one is in public/sounds/CREDITS.txt. They play at the volume set in Settings > Sound. */
import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { prefs } from '../../core/prefs.js';

const SOUNDS = [['applause', 'Applause'], ['drumroll', 'Drum roll'], ['rimshot', 'Ba dum tss'], ['airhorn', 'Air horn'], ['boing', 'Boing'], ['trombone', 'Sad trombone'], ['crickets', 'Crickets'], ['correct', 'Correct'], ['wrong', 'Wrong'], ['kaching', 'Ka-ching'], ['whoosh', 'Whoosh'], ['scratch', 'Record scratch'], ['laugh', 'Laughter'], ['tada', 'Ta-da'], ['explosion', 'Explosion']];

export function mount_(body) {
  const playing = new Set();
  const stopAll = () => { for (const a of playing) a.pause(); playing.clear(); };
  const play = (key) => {
    const a = new Audio(`/sounds/${key}.mp3`);
    a.volume = Math.min(1, Math.max(0, Number(prefs.get('sound.volume')) / 100));
    playing.add(a);
    a.addEventListener('ended', () => playing.delete(a));
    a.play().catch(() => playing.delete(a));
  };
  body.append(h('div', { class: 'soundboard' },
    h('div', { class: 'soundboard-grid' }, SOUNDS.map(([key, label], i) => h('button', { class: 'soundboard-pad', type: 'button', style: { '--hue': String(i * 24) }, onclick: () => play(key) }, label))),
    h('div', { class: 'soundboard-foot' },
      h('button', { class: 'btn', type: 'button', onclick: stopAll }, icon('stop'), 'Stop all'),
      h('span', { class: 'muted' }, 'Volume is in Settings > Sound. Sounds: CC0, from Freesound.'))));
  return { destroy: stopAll };
}

export { mount_ as mount };
