/* Decorative hero picture: a globe with the subjects orbiting it. */
import { h } from '../core/dom.js';

const BADGES = ['🧮', '📖', '🔬', '🌍', '💻', '🎨'];

export function heroArt() {
  return h('div', { class: 'hero-art', 'aria-hidden': 'true' },
    h('div', { class: 'globe' },
      h('svg', { viewBox: '0 0 200 200' },
        h('defs', {}, h('radialGradient', { id: 'gl', cx: '35%', cy: '30%', r: '75%' }, h('stop', { offset: '0', 'stop-color': '#7fb0ff' }), h('stop', { offset: '1', 'stop-color': '#2c4fd6' }))),
        h('circle', { cx: 100, cy: 100, r: 92, fill: 'url(#gl)' }),
        h('g', { fill: 'none', stroke: '#fff', 'stroke-opacity': '0.45', 'stroke-width': 2 },
          h('ellipse', { cx: 100, cy: 100, rx: 36, ry: 92 }), h('ellipse', { cx: 100, cy: 100, rx: 70, ry: 92 }),
          h('line', { x1: 8, y1: 100, x2: 192, y2: 100 }), h('path', { d: 'M18 62 Q100 82 182 62' }), h('path', { d: 'M18 138 Q100 118 182 138' })),
        h('path', { d: 'M52 66 58 58 74 60 82 72 74 86 62 90 52 82Z M110 52 130 50 146 62 140 80 124 84 112 72Z M96 118 116 112 128 130 118 152 100 150Z', fill: '#fff', 'fill-opacity': '0.28' }))),
    h('div', { class: 'orbit' }, BADGES.map((b, i) => h('span', { class: 'orbit-badge', style: { '--a': `${i * 60}deg` } }, h('span', {}, b)))));
}
