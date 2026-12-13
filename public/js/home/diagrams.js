/* Two small SVG diagrams for the home page. Drawn in code so they follow the theme colors. */
import { h } from '../core/dom.js';

const box = (x, y, w, label, sub, accent) => [
  h('rect', { x, y, width: w, height: 84, rx: 16, fill: 'var(--bg-3)', stroke: accent ? 'var(--accent)' : 'var(--border-strong)', 'stroke-width': accent ? 2 : 1 }),
  h('text', { x: x + w / 2, y: y + 40, 'text-anchor': 'middle', fill: 'var(--text)', 'font-size': 17, 'font-weight': 700 }, label),
  h('text', { x: x + w / 2, y: y + 62, 'text-anchor': 'middle', fill: 'var(--text-2)', 'font-size': 12.5 }, sub),
];
const arrow = (x1, x2, y, label) => [
  h('line', { x1, y1: y, x2: x2 - 8, y2: y, stroke: 'var(--accent)', 'stroke-width': 2.5, 'stroke-linecap': 'round' }),
  h('polygon', { points: `${x2},${y} ${x2 - 10},${y - 6} ${x2 - 10},${y + 6}`, fill: 'var(--accent)' }),
  h('text', { x: (x1 + x2) / 2, y: y - 12, 'text-anchor': 'middle', fill: 'var(--text-3)', 'font-size': 12 }, label),
];

export function proxyDiagram() {
  return h('svg', { class: 'diagram', viewBox: '0 0 760 150', role: 'img', 'aria-label': 'You connect to a proxy server, and the proxy server connects to the website.' },
    box(10, 33, 190, 'You', 'your browser'), arrow(206, 290, 75, 'asks'), box(290, 33, 190, 'Proxy server', 'loads the page for you', true), arrow(486, 560, 75, 'fetches'), box(560, 33, 190, 'Website', "sees the server's address"));
}

export function stackDiagram() {
  const cols = [['Your browser', 'service worker'], ['Engine', 'Scramjet or Ultraviolet (Rammerhead works on the server)'], ['Transport', 'Epoxy, libcurl or Bare'], ['Server', 'Wisp or Bare'], ['Website', 'the real page']];
  const parts = [];
  cols.forEach(([a, b], i) => { const x = 8 + i * 188; parts.push(...box(x, 33, 160, a, b, i === 3)); if (i < cols.length - 1) parts.push(...arrow(x + 164, x + 186, 75, '')); });
  return h('svg', { class: 'diagram', viewBox: '0 0 950 150', role: 'img', 'aria-label': 'A page request goes from the browser, through the engine and a transport, to a Wisp or Bare server, then to the website.' }, parts);
}
