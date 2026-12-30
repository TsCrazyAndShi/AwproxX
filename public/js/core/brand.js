/* AWprox X brand assets generated in code (no binary files). */
import { h } from './dom.js';

export const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none"><rect width="64" height="64" rx="18" fill="#111923"/><circle cx="32" cy="32" r="22" stroke="#63e5cf" stroke-opacity=".42" stroke-width="1.5"/><path d="M15 36h15l8-12 14-.2M40 17l12 6.4-7.1 11.8" stroke="#63e5cf" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="15" cy="36" r="3.7" fill="#63e5cf"/></svg>`;

const GLYPHS = {
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.6 5.2 3.6 8.5S14.400 18.100 12 20.500c-2.4-2.4-3.6-5.2-3.6-8.5S9.600 5.900 12 3.500z"/>',
  document: '<path d="M7 3.5h7l4 4v13H7z"/><path d="M14 3.5V8h4M9.500 13h6M9.500 16.500h6"/>',
  notes: '<path d="M5.500 4.500h13v10l-4.500 5H5.500z"/><path d="M14 19.500v-5h4.500M8.500 9h7M8.500 12h4"/>',
  calculator: '<rect x="5.500" y="3.500" width="13" height="17" rx="2"/><rect x="8.500" y="6.500" width="7" height="3" rx="0.800"/><path d="M9 13h.01M12 13h.01M15 13h.01M9 16.500h.01M12 16.500h.01M15 16.500h.01"/>',
  folder: '<path d="M3.5 7v10.5A1.5 1.5 0 0 0 5 19h14a1.5 1.5 0 0 0 1.5-1.5V9.5A1.5 1.5 0 0 0 19 8h-7l-2-2.5H5A1.5 1.5 0 0 0 3.5 7z"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8.5 3.500v4M15.500 3.500v4"/>',
  chart: '<path d="M5 19.500V5M5 19.500h14.500"/><path d="m8.500 15 3-4 3 2.500 4-6"/>',
  book: '<path d="M5 5.500A1.500 1.500 0 0 1 6.500 4H19v13.500H6.500A1.500 1.500 0 0 0 5 19z"/><path d="M5 19a1.500 1.500 0 0 0 1.500 1.500H19"/>',
  mail: '<rect x="3.500" y="5.500" width="17" height="13" rx="2"/><path d="m4 7 8 6 8-6"/>',
};

export function glyphIconSvg(kind) {
  if (kind === 'default' || !GLYPHS[kind]) return LOGO_SVG;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#1b1b24"/><g fill="none" stroke="#e8e8f0" stroke-width="1.600" stroke-linecap="round" stroke-linejoin="round" transform="translate(2.400 2.400) scale(.8)">${GLYPHS[kind]}</g></svg>`;
}

export function svgDataUrl(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Logo as a DOM element, parsed from our own constant string. */
export function logoEl(size = 28) {
  const doc = new DOMParser().parseFromString(LOGO_SVG, 'image/svg+xml');
  const svg = document.importNode(doc.documentElement, true);
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  return svg;
}

/** The logo for start screens, where its lines draw themselves (os-boot.css). */
export function bootMark(size = 84) {
  const svg = logoEl(size);
  svg.classList.add('boot-mark');
  svg.querySelectorAll('path, circle[stroke]').forEach((line) => line.setAttribute('pathLength', '1'));
  return svg;
}

export function wordmark({ size = 28, text = 'AWprox' } = {}) {
  return h('span', { class: 'brand' }, logoEl(size), h('span', { class: 'brand-text' }, text, h('b', {}, ' X')));
}

export function setFavicon(href) {
  let link = document.querySelector('link[rel~="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  if (link.getAttribute('href') !== href) link.setAttribute('href', href);
}
