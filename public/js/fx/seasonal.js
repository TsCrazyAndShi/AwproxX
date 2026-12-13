/* Holiday events: themed particles, a soft colour glow and a short greeting. Nothing flashes: lights fade slowly, the
 * rainbow drifts and the glow breathes over seconds. Each starter returns a function that removes everything it added. */
import { drawFireworks } from './particles.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];
const EMOJI_FONT = '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
const RAINBOW = ['#e40303', '#ff8c00', '#ffed00', '#008026', '#24408e', '#732982'];
const BULBS = ['#f87171', '#fbbf24', '#34d399', '#60a5fa', '#f472b6'];
// The coming New Year in the second half of the year (an owner preview in November says next year), else this one.
const newYear = () => { const d = new Date(); return d.getMonth() >= 6 ? d.getFullYear() + 1 : d.getFullYear(); };

/** What each holiday shows. A layer is glyphs, confetti or dots that fall, rise or fly across; `n` is for a 1080p screen. */
const SEASONS = {
  newyear: { greet: () => `Happy New Year ${newYear()}!`, glow: '#fbbf24', fireworks: ['#fde68a', '#fbbf24', '#f59e0b', '#fff7d6'], layers: [{ glyphs: ['✨', '🎉', '🥳'], move: 'fall', n: 22, size: [18, 32] }] },
  valentine: { greet: () => "Happy Valentine's Day", glow: '#f472b6', layers: [{ glyphs: ['❤️', '💖', '💕', '💘', '💗'], move: 'rise', n: 46, size: [18, 44] }] },
  stpatrick: { greet: () => "Happy St. Patrick's Day", glow: '#22c55e', layers: [{ glyphs: ['☘️', '🍀'], move: 'fall', n: 40, size: [20, 42] }, { glyphs: ['🪙'], move: 'fall', n: 14, size: [16, 26] }] },
  pride: { greet: () => 'Happy Pride Month', glow: '#a855f7', rainbow: true, layers: [{ confetti: RAINBOW, move: 'fall', n: 110 }, { glyphs: ['❤️', '🧡', '💛', '💚', '💙', '💜'], move: 'rise', n: 30, size: [18, 38] }, { glyphs: ['🏳️‍🌈'], move: 'fall', n: 8, size: [26, 40] }] },
  july4: { greet: () => 'Happy Fourth of July', glow: '#60a5fa', fireworks: ['#ef4444', '#f8fafc', '#3b82f6'], layers: [{ glyphs: ['⭐'], move: 'fall', n: 16, size: [14, 26] }] },
  halloween: { greet: () => 'Happy Halloween', glow: '#f97316', dusk: true, layers: [{ glyphs: ['🦇'], move: 'fly', n: 9, size: [26, 46] }, { glyphs: ['🎃'], move: 'fall', n: 14, size: [24, 40] }, { glyphs: ['👻'], move: 'rise', n: 7, size: [26, 44] }] },
  thanksgiving: { greet: () => 'Happy Thanksgiving', glow: '#f59e0b', layers: [{ glyphs: ['🍂', '🍁'], move: 'fall', n: 46, size: [20, 40] }, { glyphs: ['🦃'], move: 'fly', n: 2, size: [42, 58] }] },
  winter: { greet: () => 'Happy holidays', glow: '#93c5fd', lights: true, layers: [{ dots: '#ffffff', move: 'fall', n: 140 }, { glyphs: ['❄️'], move: 'fall', n: 22, size: [14, 28] }, { glyphs: ['🎁', '🎄'], move: 'fall', n: 7, size: [24, 36] }] },
};
export const SEASONAL_KINDS = Object.keys(SEASONS);

// Each glyph is drawn once onto a small canvas and then stamped, which is far cheaper than drawing text every frame.
const sprites = new Map();
function sprite(glyph) {
  let s = sprites.get(glyph);
  if (!s) {
    s = document.createElement('canvas');
    s.width = 72; s.height = 72;
    const c = s.getContext('2d');
    c.font = `58px ${EMOJI_FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(glyph, 36, 40);
    sprites.set(glyph, s);
  }
  return s;
}

function spawn(layer, W, H, scatter) {
  const p = { layer, x: rnd(0, W), y: 0, vx: 0, vy: 0, r: rnd(-0.4, 0.4), vr: rnd(-0.8, 0.8), s: layer.size ? rnd(...layer.size) : 0, phase: rnd(0, 6.3) };
  if (layer.glyphs) p.g = pick(layer.glyphs);
  if (layer.confetti) Object.assign(p, { c: pick(layer.confetti), w: rnd(6, 11), h: rnd(4, 8), vr: rnd(-5, 5) });
  if (layer.dots) Object.assign(p, { s: rnd(1.2, 3.6), a: rnd(0.45, 0.95) });
  if (layer.move === 'fall') Object.assign(p, { y: scatter ? rnd(-H, H) : rnd(-80, -20), vy: layer.confetti ? rnd(90, 200) : layer.dots ? rnd(22, 70) : rnd(45, 120), vx: rnd(-18, 18) });
  else if (layer.move === 'rise') Object.assign(p, { y: scatter ? rnd(0, H * 1.4) : H + rnd(20, 80), vy: -rnd(40, 110), vx: rnd(-14, 14) });
  else {
    const right = Math.random() < 0.5;
    Object.assign(p, { x: scatter ? rnd(0, W) : right ? -60 : W + 60, y: rnd(H * 0.08, H * 0.7), vx: (right ? 1 : -1) * rnd(90, 170), r: 0, vr: 0 });
  }
  return p;
}

const gone = (p, W, H) => (p.layer.move === 'fall' ? p.y > H + 60 : p.layer.move === 'rise' ? p.y < -80 : p.vx > 0 ? p.x > W + 80 : p.x < -80);

function draw(c, p, t) {
  const L = p.layer;
  const sway = Math.sin(t * (L.move === 'fly' ? 2.2 : 1.3) + p.phase) * (L.move === 'fly' ? 14 : 10);
  const x = L.move === 'fly' ? p.x : p.x + sway;
  const y = L.move === 'fly' ? p.y + sway : p.y;
  if (L.dots) { c.globalAlpha = p.a; c.fillStyle = L.dots; c.beginPath(); c.arc(x, y, p.s, 0, 6.3); c.fill(); c.globalAlpha = 1; return; }
  c.save(); c.translate(x, y); c.rotate(p.r);
  if (L.confetti) { c.fillStyle = p.c; c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 1.7))); }
  else { if (L.move === 'fly' && p.vx > 0) c.scale(-1, 1); c.drawImage(sprite(p.g), -p.s / 2, -p.s / 2, p.s, p.s); } // fliers face the way they go
  c.restore();
}

/** Starts one holiday event in `stage`. Returns a function that stops it. */
export function startSeasonal(stage, kind) {
  const cfg = SEASONS[kind];
  if (!cfg) return () => {};
  const added = [];
  const add = (cls, tag = 'div') => { const el = document.createElement(tag); if (cls) el.className = cls; el.style.setProperty('--glow', cfg.glow); stage.append(el); added.push(el); return el; };
  if (cfg.dusk) add('awx-fx-dusk');
  add('awx-fx-glow');
  if (cfg.rainbow) { add('awx-fx-rainbow top'); add('awx-fx-rainbow bottom'); }
  if (cfg.lights) {
    const row = add('awx-fx-lights');
    for (let i = 0, n = Math.max(8, Math.round(innerWidth / 56)); i < n; i++) {
      const bulb = document.createElement('i');
      bulb.className = 'awx-fx-bulb';
      bulb.style.setProperty('--c', BULBS[i % BULBS.length]);
      bulb.style.animationDelay = `${-((i * 0.37) % 2.8)}s`; // out of step, so the row never blinks together
      row.append(bulb);
    }
  }
  add('awx-fx-greet').textContent = cfg.greet(); // always text, never HTML
  const canvas = add('', 'canvas');
  const c = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  let W = 0; let H = 0;
  const size = () => { W = innerWidth; H = innerHeight; canvas.width = W * dpr; canvas.height = H * dpr; c.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size();
  addEventListener('resize', size);
  const scale = Math.min(1.2, Math.max(0.35, (W * H) / (1920 * 1080)));
  let items = cfg.layers.flatMap((layer) => Array.from({ length: Math.max(1, Math.round(layer.n * scale)) }, () => spawn(layer, W, H, true)));
  const fw = { next: 0.4, p: [] };
  let last = performance.now();
  let raf = requestAnimationFrame(function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    c.clearRect(0, 0, W, H);
    if (cfg.fireworks) drawFireworks(c, W, H, fw, dt, cfg.fireworks);
    items = items.map((p) => {
      p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
      const q = gone(p, W, H) ? spawn(p.layer, W, H, false) : p;
      draw(c, q, now / 1000);
      return q;
    });
    raf = requestAnimationFrame(frame);
  });
  return () => { cancelAnimationFrame(raf); removeEventListener('resize', size); added.forEach((el) => el.remove()); };
}
