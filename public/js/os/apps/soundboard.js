/* Soundboard: over a thousand free sounds (CC0, no rights reserved) and your own, played at the volume of Settings > Sound.
 * Who made them is in public/sounds/CREDITS.txt. */
import { h } from '../../core/dom.js';
import { soundBoard } from '../../sound/board.js';

export function mount(body) {
  const board = soundBoard();
  body.append(h('div', { class: 'soundboard' }, board.el, h('p', { class: 'hint' }, 'Volume is in Settings > Sound. Free sounds (CC0) by Kenney, Wyzowl and people on OpenGameArt and Freesound.')));
  return { destroy: board.destroy };
}
