/* Whole-screen effects: motion and color applied to the page body. Each returns a function that undoes it.
 * Nothing here strobes: color changes are slow. People who turn on Epilepsy mode never get any of it. */

const body = () => document.body;
/** A looping animation that adds to whatever else is running, so several effects can stack. */
const loop = (frames, ms, easing = 'linear') => { const a = body().animate(frames, { duration: ms, iterations: Infinity, composite: 'add', easing }); return () => a.cancel(); };
const hold = (prop, value) => { const a = body().animate({ [prop]: [value, value] }, { duration: 1e9, fill: 'both', composite: 'add' }); return () => a.cancel(); };

// Several color effects can run at once, so they share one filter list.
const filters = new Map();
function setFilter(key, value) {
  if (value) filters.set(key, value); else filters.delete(key);
  body().style.filter = [...filters.values()].join(' ');
}
const tint = (key, value) => { setFilter(key, value); return () => setFilter(key, ''); };

function disto(stage) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.position = 'absolute';
  const filter = document.createElementNS(NS, 'filter');
  filter.id = 'awx-fx-disto';
  filter.setAttribute('x', '-5%'); filter.setAttribute('y', '-5%'); filter.setAttribute('width', '110%'); filter.setAttribute('height', '110%');
  const noise = document.createElementNS(NS, 'feTurbulence');
  noise.setAttribute('type', 'fractalNoise'); noise.setAttribute('numOctaves', '2'); noise.setAttribute('result', 'n');
  const warp = document.createElementNS(NS, 'feDisplacementMap');
  warp.setAttribute('in', 'SourceGraphic'); warp.setAttribute('in2', 'n'); warp.setAttribute('xChannelSelector', 'R'); warp.setAttribute('yChannelSelector', 'G');
  filter.append(noise, warp);
  svg.append(filter);
  stage.append(svg);
  let t = 0;
  const tick = () => {
    t += 0.09;
    noise.setAttribute('baseFrequency', `${(0.008 + Math.sin(t) * 0.004).toFixed(4)} ${(0.05 + Math.cos(t * 1.3) * 0.03).toFixed(4)}`);
    noise.setAttribute('seed', String(Math.floor(t * 3) % 40));
    warp.setAttribute('scale', String(Math.round(26 + Math.sin(t * 2) * 16)));
  };
  tick();
  const timer = setInterval(tick, 90);
  setFilter('disto', 'url(#awx-fx-disto)');
  return () => { clearInterval(timer); setFilter('disto', ''); svg.remove(); };
}

function disco() {
  let hue = 0;
  const step = () => { hue = (hue + 5) % 360; setFilter('disco', `hue-rotate(${hue}deg) saturate(1.5)`); };
  step();
  const timer = setInterval(step, 110); // about 8 seconds per full cycle: a slow drift, never a flash
  return () => { clearInterval(timer); setFilter('disco', ''); };
}

function retro(stage) {
  const lines = document.createElement('div');
  lines.className = 'awx-fx-scan';
  stage.append(lines);
  const off = tint('retro', 'sepia(.65) contrast(1.06) saturate(1.2)');
  return () => { off(); lines.remove(); };
}

/** Comic Sans, in this page and in every same-origin frame inside it. */
function comic() {
  const css = '*{font-family:"Comic Sans MS","Comic Sans","Chalkboard SE",cursive !important}';
  const added = [];
  const apply = (doc, depth = 0) => {
    try {
      const s = doc.createElement('style');
      s.textContent = css;
      (doc.head || doc.documentElement).append(s);
      added.push(s);
      if (depth < 3) for (const f of doc.querySelectorAll('iframe')) if (f.contentDocument) apply(f.contentDocument, depth + 1);
    } catch { /* a frame from another origin */ }
  };
  apply(document);
  return () => added.forEach((s) => s.remove());
}

export const SCREEN = {
  disto: { start: disto, motion: true },
  quake: { motion: true, start: () => loop([{ translate: '0 0' }, { translate: '-7px 4px' }, { translate: '6px -5px' }, { translate: '-5px -3px' }, { translate: '5px 5px' }, { translate: '0 0' }], 430) },
  drunk: { motion: true, start: () => { const a = loop([{ rotate: '-2.2deg', translate: '-10px 0' }, { rotate: '2.2deg', translate: '10px 4px' }, { rotate: '-2.2deg', translate: '-10px 0' }], 5200, 'ease-in-out'); const b = tint('drunk', 'blur(1.1px)'); return () => { a(); b(); }; } },
  spin: { motion: true, start: () => loop([{ rotate: '0deg' }, { rotate: '360deg' }], 14000) },
  flip: { motion: true, start: () => hold('rotate', '180deg') },
  mirror: { motion: true, start: () => hold('scale', '-1 1') },
  tiny: { motion: true, start: () => hold('scale', '.72') },
  zoom: { motion: true, start: () => loop([{ scale: '1' }, { scale: '1.07' }, { scale: '1' }], 3200, 'ease-in-out') },
  disco: { motion: true, start: disco },
  invert: { start: () => tint('invert', 'invert(1) hue-rotate(180deg)') },
  noir: { start: () => tint('noir', 'grayscale(1) contrast(1.15)') },
  retro: { start: retro },
  neon: { start: () => tint('neon', 'saturate(2.3) contrast(1.15) brightness(1.04)') },
  comic: { start: comic },
};

/** Keeps rotations and zooms centered on what is on screen, even on a scrolled page. */
export function centerOrigin() {
  body().style.transformOrigin = `50% ${Math.round(window.scrollY + window.innerHeight / 2)}px`;
}
