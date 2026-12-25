/* The sounds of the Soundboard and of Settings > Sound, and the search in them. scripts/build-sounds.js makes the list. */
import { GROUPS, KINDS, SOUNDS } from './list.js';

const LABELS = Object.fromEntries(GROUPS);

/** id: its address under /sounds/, or own_... for one of the person's own (player.js). words: more words to find it by. */
export const LIBRARY = SOUNDS.map(([id, name, kind]) => {
  const [picture, group, words] = KINDS[kind];
  return { id, name, group, picture: `/img/sounds/${picture}.webp`, words: `${words} ${LABELS[group]}` };
});

const split = (text) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** A word as one and as many: "horse" and "horses", "glass" and "glasses", "puppy" and "puppies". */
const alike = (w) => [w, `${w}s`, `${w}es`, w.replace(/y$/, 'ies'), w.replace(/s$/, ''), w.replace(/es$/, ''), w.replace(/ies$/, 'y')];
const joined = (text) => text.replace(/[-']/g, ''); // "Ta-da" is also found as "tada"

/** Sounds in which every word of the text is found, those with it in their name first. `own`: the person's own sounds, on top. */
export function search(text, group = '', own = []) {
  const from = group === 'own' ? own : [...(group ? [] : own), ...LIBRARY.filter((s) => !group || s.group === group)];
  const wanted = split(joined(text)).map((w) => [w, alike(w)]);
  if (!wanted.length) return from;
  return from.map((s) => {
    const name = split(`${s.name} ${joined(s.name)}`);
    const words = split(s.words);
    const place = ([w, same]) => [name.some((n) => same.includes(n)), name.some((n) => n.startsWith(w)), words.some((n) => same.includes(n)), words.some((n) => n.startsWith(w))].indexOf(true);
    const places = wanted.map(place);
    return [s, places.includes(-1) ? -1 : places.reduce((a, b) => a + b)];
  }).filter(([, n]) => n >= 0).sort((a, b) => a[1] - b[1]).map(([s]) => s);
}
