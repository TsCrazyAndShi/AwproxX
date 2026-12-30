/* Wallpapers of layered silk: smooth folds, each lit along its crest. Drawn in code, so there are no image files to ship.
 * Those with a day and a night version follow the theme. */

const W = 1920;
const H = 1080;
const mix = (a, b, t) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('')}`;
/** A color from a list of colors, at t from 0 to 1. */
const along = (colors, t) => { const x = Math.min(0.9999, Math.max(0, t)) * (colors.length - 1); return mix(colors[Math.floor(x)], colors[Math.floor(x) + 1], x % 1); };

/** A smooth line through points (Catmull-Rom as Bezier curves). */
function curve(points) {
  let d = `M${points[0].map((n) => n.toFixed(0)).join(',')}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [points[i - 1] || points[i], points[i], points[i + 1], points[i + 2] || points[i + 1]];
    d += `C${[p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]].map((n) => n.toFixed(0)).join(',')}`;
  }
  return d;
}

/**
 * @param {{sky: string[], folds: string[], shade: string, glow?: [number, number, number, string, number], count?: number, top?: number, swing?: number, turn?: number, lit?: number}} o
 *   sky: background from top to bottom. folds: colors from the back to the front. shade: what each fold falls off into. glow: [x, y, radius, color, opacity]
 */
function silk({ sky, folds, shade, glow, count = 9, top = 0.3, swing = 1, turn = 0, lit = 0.5 }) {
  let defs = `<linearGradient id="sky" x1="0" y1="0" x2=".35" y2="1">${sky.map((c, i) => `<stop offset="${(i / (sky.length - 1)).toFixed(2)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
  let body = `<rect width="${W}" height="${H}" fill="url(#sky)"/>`;
  if (glow) {
    defs += `<radialGradient id="glow"><stop offset="0" stop-color="${glow[3]}" stop-opacity="${glow[4]}"/><stop offset="1" stop-color="${glow[3]}" stop-opacity="0"/></radialGradient>`;
    body += `<circle cx="${glow[0]}" cy="${glow[1]}" r="${glow[2]}" fill="url(#glow)"/>`;
  }
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const base = H * (top + (1.02 - top) * t ** 0.92);
    const phase = turn + i * 0.62;
    const points = [...Array(9)].map((_, k) => {
      const x = -80 + (k * (W + 160)) / 8;
      return [x, base + swing * (92 * Math.sin(x / 390 + phase) + 46 * Math.sin(x / 210 - phase * 1.35) - 70 * Math.sin((x / W) * Math.PI) * (1 - t))];
    });
    const color = along(folds, t);
    const [left, right] = [along(folds, t - 0.16), along(folds, t + 0.2)];
    defs += `<linearGradient id="f${i}" x1="0" y1="0" x2="1" y2=".22"><stop offset="0" stop-color="${mix(left, shade, 0.34)}"/><stop offset=".42" stop-color="${color}"/><stop offset="1" stop-color="${mix(right, shade, 0.2)}"/></linearGradient>
      <linearGradient id="d${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shade}" stop-opacity="0"/><stop offset=".55" stop-color="${shade}" stop-opacity=".62"/><stop offset="1" stop-color="${shade}" stop-opacity=".9"/></linearGradient>
      <linearGradient id="l${i}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="${(0.3 + 0.4 * ((i * 0.37) % 1)).toFixed(2)}" stop-color="#fff" stop-opacity="${lit}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`;
    const line = curve(points);
    const area = `${line}L${W + 80},${H + 80}L-80,${H + 80}Z`;
    body += `<path d="${area}" fill="url(#f${i})"/><path d="${area}" fill="url(#d${i})"/><path d="${line}" fill="none" stroke="url(#l${i})" stroke-width="1.6"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice"><defs>${defs}</defs>${body}</svg>`;
}

const TIDELINE = {
  dark: () => silk({ sky: ['#050a14', '#0a1a30', '#123a52'], folds: ['#134a63', '#1a7f8c', '#2aa79b', '#1f7f9e', '#1c4f8f', '#152c5e'], shade: '#040914', glow: [1330, 330, 640, '#63e5cf', 0.34], turn: 0.4 }),
  light: () => silk({ sky: ['#dcebf3', '#cfe9ea', '#bfe3df'], folds: ['#c4e8e4', '#9adbd3', '#79cfcb', '#8cc6e3', '#a9c4ee', '#c6cdf3'], shade: '#eaf3f8', glow: [1330, 300, 640, '#ffffff', 0.8], turn: 0.4, lit: 0.9 }),
};

export const SILK_ART = {
  tideline: (theme) => TIDELINE[theme === 'light' ? 'light' : 'dark'](),
  dusk: () => silk({ sky: ['#1a1036', '#4b1f5c', '#c2527a', '#f59e72'], folds: ['#b04a7c', '#7d3a86', '#54307f', '#38246a', '#221a4e', '#130f33'], shade: '#0b0820', glow: [980, 420, 560, '#ffc38a', 0.65], turn: 1.7, top: 0.44, count: 8 }),
  iris: () => silk({ sky: ['#0b0a1f', '#1b1546', '#3a2577'], folds: ['#3b2f8f', '#6246c9', '#9a5fdc', '#c06ad0', '#7443b8', '#332272'], shade: '#090717', glow: [560, 300, 620, '#a78bfa', 0.4], turn: 2.6 }),
  moss: () => silk({ sky: ['#07130f', '#0d2a22', '#1d4d3b'], folds: ['#1d5a46', '#2f7f5a', '#5a9e62', '#8bb46b', '#3c7a55', '#16392e'], shade: '#050e0b', glow: [1420, 260, 560, '#d9f99d', 0.22], turn: 3.4 }),
  graphite: () => silk({ sky: ['#0a0b0d', '#15171b', '#23262c'], folds: ['#2a2e35', '#3a3f48', '#4a505b', '#343943', '#23272e', '#16181d'], shade: '#070809', glow: [1250, 280, 620, '#94a3b8', 0.2], turn: 5.1, lit: 0.34 }),
  porcelain: () => silk({ sky: ['#f7f5f2', '#efeae4', '#e9e0d6'], folds: ['#f1e9df', '#ead9c8', '#e6c9b4', '#dcd3dd', '#cfd6e6', '#e4e8f0'], shade: '#f8f6f3', glow: [620, 260, 620, '#ffffff', 0.9], turn: 0.9, lit: 0.95 }),
};
export const SILK_LIST = [{ id: 'tideline', name: 'Tideline' }, { id: 'dusk', name: 'Dusk' }, { id: 'iris', name: 'Iris' }, { id: 'moss', name: 'Moss' }, { id: 'graphite', name: 'Graphite' }, { id: 'porcelain', name: 'Porcelain' }];
