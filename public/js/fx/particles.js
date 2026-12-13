/* Particle effects on a see-through canvas that never blocks clicks. Counts scale with the screen and pause in hidden tabs. */
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];
const COLORS = ['#63e5cf', '#fbbf24', '#f472b6', '#60a5fa', '#a78bfa', '#34d399', '#fb7185'];
const GLYPHS = 'アイウエオカキクケコサシスセソタチツテトナニヌネノ0123456789AWPROX';

const KINDS = {
  confetti: {
    n: (a) => Math.min(170, a / 9000),
    spawn: (W, H, s) => ({ x: rnd(0, W), y: s ? rnd(-H, 0) : -20, w: rnd(6, 12), h: rnd(4, 8), vx: rnd(-40, 40), vy: rnd(90, 210), r: rnd(0, 6), vr: rnd(-6, 6), c: pick(COLORS) }),
    draw(c, p) { c.save(); c.translate(p.x, p.y); c.rotate(p.r); c.fillStyle = p.c; c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 1.7))); c.restore(); },
  },
  snow: {
    n: (a) => Math.min(190, a / 7000),
    spawn: (W, H, s) => ({ x: rnd(0, W), y: s ? rnd(-H, H) : -10, s: rnd(1.2, 4), vx: rnd(-16, 16), vy: rnd(22, 70), a: rnd(0.4, 0.95), r: 0, vr: 0 }),
    draw(c, p) { c.globalAlpha = p.a; c.fillStyle = '#fff'; c.beginPath(); c.arc(p.x + Math.sin(p.y / 40) * 8, p.y, p.s, 0, 6.3); c.fill(); c.globalAlpha = 1; },
  },
  rain: {
    n: (a) => Math.min(240, a / 5000),
    spawn: (W, H, s) => ({ x: rnd(-40, W), y: s ? rnd(-H, H) : -30, l: rnd(12, 26), vx: 70, vy: rnd(620, 900), r: 0, vr: 0 }),
    draw(c, p) { c.strokeStyle = 'rgba(160,200,255,.55)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.l * 0.08, p.y - p.l); c.stroke(); },
  },
  meteors: {
    n: (a) => Math.min(16, a / 90000),
    spawn: (W, H, s) => ({ x: rnd(-W * 0.2, W), y: s ? rnd(-H, H * 0.5) : rnd(-160, -40), l: rnd(90, 190), vx: rnd(280, 460), vy: rnd(280, 460), r: 0, vr: 0 }),
    draw(c, p) { const k = p.l / Math.hypot(p.vx, p.vy); const g = c.createLinearGradient(p.x, p.y, p.x - p.vx * k, p.y - p.vy * k); g.addColorStop(0, '#fff'); g.addColorStop(0.3, '#fbbf24'); g.addColorStop(1, 'rgba(251,191,36,0)'); c.strokeStyle = g; c.lineWidth = 3; c.lineCap = 'round'; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.vx * k, p.y - p.vy * k); c.stroke(); },
  },
  bubbles: {
    n: (a) => Math.min(60, a / 24000),
    spawn: (W, H, s) => ({ x: rnd(0, W), y: s ? rnd(0, H * 1.3) : H + 40, s: rnd(8, 30), vx: rnd(-12, 12), vy: rnd(-90, -36), r: rnd(0, 6), vr: 0, up: true }),
    draw(c, p) { c.strokeStyle = 'rgba(140,235,220,.65)'; c.fillStyle = 'rgba(140,235,220,.09)'; c.lineWidth = 1.4; c.beginPath(); c.arc(p.x + Math.sin(p.y / 50 + p.r) * 12, p.y, p.s, 0, 6.3); c.fill(); c.stroke(); },
  },
  emoji: {
    n: (a) => Math.min(70, a / 20000),
    spawn: (W, H, s) => ({ x: rnd(0, W), y: s ? rnd(-H, 0) : -50, s: rnd(20, 44), vx: rnd(-24, 24), vy: rnd(90, 230), r: rnd(-0.5, 0.5), vr: rnd(-1.4, 1.4) }),
    draw(c, p, text) { c.save(); c.translate(p.x, p.y); c.rotate(p.r); c.font = `${p.s}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`; c.textAlign = 'center'; c.fillText(text, 0, 0); c.restore(); },
  },
};

/** Bursts of sparks; `palette` picks their colours. Shared with the holiday events. */
export function drawFireworks(c, W, H, state, dt, palette = COLORS) {
  state.next -= dt;
  if (state.next <= 0) {
    state.next = rnd(0.25, 0.7);
    const x = rnd(W * 0.12, W * 0.88); const y = rnd(H * 0.1, H * 0.55); const col = pick(palette); const count = Math.floor(rnd(36, 64));
    for (let i = 0; i < count; i++) { const a = (i / count) * 6.283; const v = rnd(60, 220); state.p.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rnd(0.8, 1.4), t: 0, c: col }); }
  }
  state.p = state.p.filter((p) => (p.t += dt) < p.life);
  for (const p of state.p) {
    p.vy += 95 * dt; p.vx *= 0.99; p.x += p.vx * dt; p.y += p.vy * dt;
    c.globalAlpha = 1 - p.t / p.life; c.fillStyle = p.c; c.beginPath(); c.arc(p.x, p.y, 2, 0, 6.3); c.fill();
  }
  c.globalAlpha = 1;
}

function matrix(c, W, H, state, dt) {
  const size = 16;
  const cols = Math.ceil(W / size);
  if (state.cols?.length !== cols) state.cols = Array.from({ length: cols }, () => rnd(-H, 0));
  state.acc = (state.acc || 0) + dt;
  if (state.acc < 0.05) return false; // keep the trail: nothing new this frame
  state.acc = 0;
  c.globalCompositeOperation = 'destination-out';
  c.fillStyle = 'rgba(0,0,0,.09)';
  c.fillRect(0, 0, W, H);
  c.globalCompositeOperation = 'source-over';
  c.font = `${size}px monospace`;
  c.fillStyle = '#34f5a0';
  state.cols.forEach((y, i) => {
    c.fillText(pick(GLYPHS), i * size, y);
    state.cols[i] = y > H && Math.random() > 0.96 ? 0 : y + size;
  });
  return false;
}

/** Starts one particle effect in `stage`. Returns a function that stops it. */
export function startParticles(stage, kind, text) {
  const canvas = document.createElement('canvas');
  stage.append(canvas);
  const c = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  let W = 0; let H = 0;
  const size = () => { W = innerWidth; H = innerHeight; canvas.width = W * dpr; canvas.height = H * dpr; c.setTransform(dpr, 0, 0, dpr, 0, 0); };
  size();
  addEventListener('resize', size);
  const def = KINDS[kind];
  const state = { next: 0, p: [] };
  let items = def ? Array.from({ length: Math.max(6, Math.floor(def.n(W * H))) }, () => def.spawn(W, H, true)) : [];
  let last = performance.now();
  let raf = requestAnimationFrame(function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (kind === 'fireworks') { c.clearRect(0, 0, W, H); drawFireworks(c, W, H, state, dt); }
    else if (kind === 'matrix') matrix(c, W, H, state, dt);
    else {
      c.clearRect(0, 0, W, H);
      items = items.map((p) => {
        p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
        const gone = p.up ? p.y < -60 : p.y > H + 60 || p.x > W + 200;
        const q = gone ? def.spawn(W, H, false) : p;
        def.draw(c, q, text);
        return q;
      });
    }
    raf = requestAnimationFrame(frame);
  });
  return () => { cancelAnimationFrame(raf); removeEventListener('resize', size); canvas.remove(); };
}

export const PARTICLE_KINDS = [...Object.keys(KINDS), 'fireworks', 'matrix'];
