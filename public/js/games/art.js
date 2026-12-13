/* A game's pictures: the small copies this server keeps (public/img/games), never loaded from now.gg directly.
 * Images are sized, decoded off the main thread and only fetched when they come near the screen. */
import { h } from '../core/dom.js';

const initials = (name) => name.split(/[\s:.-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
const tile = (g) => h('span', { class: 'art-fallback', style: { '--h': g.hue ?? 200 }, 'aria-hidden': 'true' }, initials(g.name));
const picture = (src, w, hgt, eager) => h('img', { src, alt: '', width: w, height: hgt, decoding: 'async', loading: eager ? 'eager' : 'lazy', fetchpriority: eager ? 'high' : 'auto', draggable: 'false' });

/** The square icon, or a coloured tile with the game's initials. @param {{size?:number, eager?:boolean}} [o] */
export function gameArt(g, { size = 128, eager = false } = {}) {
  if (!g.icon) return tile(g);
  const img = picture(g.icon, size, size, eager);
  img.addEventListener('error', () => img.replaceWith(tile(g)), { once: true });
  return img;
}

/** A portrait cover: now.gg's own cover when it has one, otherwise the icon on a blurred copy of itself (no extra download). */
export function gameCover(g, { eager = false } = {}) {
  const fromIcon = () => (g.icon ? h('span', { class: 'cover-icon', style: { '--art': `url("${g.icon}")` } }, gameArt(g, { eager })) : tile(g));
  if (!g.cover) return fromIcon();
  const img = picture(g.cover, 240, 336, eager);
  img.addEventListener('error', () => img.replaceWith(fromIcon()), { once: true });
  return img;
}
