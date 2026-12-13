/* Cover art for a game: the official image when there is one, otherwise a generated tile. */
import { h } from '../core/dom.js';

export function coverArt(game, which = 'cover') {
  const url = which === 'header' ? game.header || game.cover : game.cover || game.header;
  const fallback = () => h('div', { class: 'art-fallback', style: { '--h': game.hue ?? 350 } }, h('span', {}, game.name.slice(0, 2).toUpperCase()));
  if (!url) return fallback();
  const img = h('img', { src: url, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.replaceWith(fallback()), { once: true });
  return img;
}
