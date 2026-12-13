/* The XDS Global mark: a globe crossed by an X. */
import { h } from '../core/dom.js';

export function logo(size = 36) {
  return h('svg', { class: 'xds-logo', width: size, height: size, viewBox: '0 0 48 48', role: 'img', 'aria-label': 'XDS Global' },
    h('defs', {}, h('linearGradient', { id: 'xdsg', x1: 0, y1: 0, x2: 1, y2: 1 }, h('stop', { offset: '0', 'stop-color': '#3b6bff' }), h('stop', { offset: '1', 'stop-color': '#6a3df0' }))),
    h('rect', { width: 48, height: 48, rx: 13, fill: 'url(#xdsg)' }),
    h('circle', { cx: 24, cy: 24, r: 14, fill: 'none', stroke: '#fff', 'stroke-width': 2.2 }),
    h('ellipse', { cx: 24, cy: 24, rx: 6, ry: 14, fill: 'none', stroke: '#fff', 'stroke-width': 1.8, opacity: 0.8 }),
    h('line', { x1: 10, y1: 24, x2: 38, y2: 24, stroke: '#fff', 'stroke-width': 1.8, opacity: 0.8 }),
    h('path', { d: 'M17 17 31 31M31 17 17 31', stroke: '#ffc83d', 'stroke-width': 4.2, 'stroke-linecap': 'round', fill: 'none' }));
}
