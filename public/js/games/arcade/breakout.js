import { h } from '../../core/dom.js';
import { best, frame, listen } from './common.js';

const ID = 'awx-breakout';
const W = 560;
const H = 420;
const COLS = 10;
const ROWS = 6;
const BW = W / COLS;
const BH = 22;
const PALETTE = ['#e11d48', '#f97316', '#f59e0b', '#84cc16', '#14b8a6', '#6366f1'];

export const game = {
  id: ID,
  name: 'Brickbreaker',
  desc: 'Bounce the ball, clear every brick, keep your lives. Mouse, touch or arrow keys. Space launches.',
  genres: ['Arcade'],
  tags: ['single-player', 'mouse', 'keyboard', 'touch'],
  mount(container) {
    const ui = frame({ title: 'Brickbreaker', onRestart: start });
    const canvas = h('canvas', { width: W, height: H, class: 'bg-canvas', style: { maxWidth: '100%', height: 'auto' } });
    ui.stage.append(canvas);
    container.append(ui.el);
    const ctx = canvas.getContext('2d');
    const offs = [];
    const keys = new Set();
    let paddle;
    let ball;
    let bricks;
    let score;
    let lives;
    let level;
    let over;
    let raf;
    let last;

    const serve = () => { ball = { x: paddle.x + paddle.w / 2, y: H - 40, vx: 0, vy: 0, r: 7, stuck: true }; };

    function build() {
      bricks = [];
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) bricks.push({ x: c * BW + 2, y: 50 + r * (BH + 3), w: BW - 4, h: BH, c: PALETTE[r % PALETTE.length], hp: level > 2 && r < 2 ? 2 : 1 });
    }

    function start() {
      paddle = { x: W / 2 - 45, w: 90, h: 12 };
      score = 0; lives = 3; level = 1; over = false;
      build(); serve();
      ui.setScore(0); ui.setBest(best.get(ID)); ui.clearMessage();
      cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(loop);
    }

    function launch() { if (ball.stuck) { ball.stuck = false; ball.vx = (Math.random() - 0.5) * 220; ball.vy = -(300 + level * 25); } }

    function loop(now) {
      const dt = Math.min(0.033, (now - last) / 1000); last = now;
      if (!over) update(dt);
      draw();
      raf = requestAnimationFrame(loop);
    }

    function update(dt) {
      if (keys.has('ArrowLeft') || keys.has('KeyA')) paddle.x -= 480 * dt;
      if (keys.has('ArrowRight') || keys.has('KeyD')) paddle.x += 480 * dt;
      paddle.x = Math.max(0, Math.min(W - paddle.w, paddle.x));
      if (ball.stuck) { ball.x = paddle.x + paddle.w / 2; ball.y = H - 40; return; }
      ball.x += ball.vx * dt; ball.y += ball.vy * dt;
      if (ball.x < ball.r) { ball.x = ball.r; ball.vx *= -1; }
      if (ball.x > W - ball.r) { ball.x = W - ball.r; ball.vx *= -1; }
      if (ball.y < ball.r) { ball.y = ball.r; ball.vy *= -1; }
      if (ball.vy > 0 && ball.y + ball.r >= H - 28 && ball.y + ball.r <= H - 14 && ball.x > paddle.x - 4 && ball.x < paddle.x + paddle.w + 4) {
        const hit = (ball.x - (paddle.x + paddle.w / 2)) / (paddle.w / 2);
        const speed = Math.hypot(ball.vx, ball.vy) * 1.015;
        ball.vx = hit * speed * 0.8; ball.vy = -Math.sqrt(Math.max(speed * speed - ball.vx * ball.vx, 1)); ball.y = H - 29 - ball.r;
      }
      for (const b of bricks) {
        if (b.hp <= 0) continue;
        if (ball.x + ball.r > b.x && ball.x - ball.r < b.x + b.w && ball.y + ball.r > b.y && ball.y - ball.r < b.y + b.h) {
          const overlapX = Math.min(ball.x + ball.r - b.x, b.x + b.w - (ball.x - ball.r));
          const overlapY = Math.min(ball.y + ball.r - b.y, b.y + b.h - (ball.y - ball.r));
          if (overlapX < overlapY) ball.vx *= -1; else ball.vy *= -1;
          b.hp--; score += 10; ui.setScore(score); best.submit(ID, score);
          break;
        }
      }
      if (bricks.every((b) => b.hp <= 0)) { level++; build(); serve(); }
      if (ball.y > H + 20) { lives--; if (lives <= 0) { over = true; best.submit(ID, score); ui.setBest(best.get(ID)); ui.message('Game over', `Score ${score}`); } else serve(); }
    }

    function draw() {
      ctx.fillStyle = '#0c0c12'; ctx.fillRect(0, 0, W, H);
      for (const b of bricks) { if (b.hp <= 0) continue; ctx.fillStyle = b.hp > 1 ? '#e5e7eb' : b.c; ctx.fillRect(b.x, b.y, b.w, b.h); }
      ctx.fillStyle = '#fff'; ctx.fillRect(paddle.x, H - 28, paddle.w, paddle.h);
      ctx.beginPath(); ctx.arc(ball.x, ball.y, ball.r, 0, 7); ctx.fill();
      ctx.fillStyle = '#7f7f90'; ctx.font = '13px system-ui'; ctx.fillText(`Lives ${lives}   Level ${level}`, 10, 22);
      if (ball.stuck && !over) { ctx.textAlign = 'center'; ctx.fillText('Press Space or tap to launch', W / 2, H - 70); ctx.textAlign = 'left'; }
    }

    const pointer = (clientX) => { const r = canvas.getBoundingClientRect(); paddle.x = ((clientX - r.left) / r.width) * W - paddle.w / 2; };
    offs.push(listen(canvas, 'mousemove', (e) => pointer(e.clientX)));
    offs.push(listen(canvas, 'touchmove', (e) => { pointer(e.touches[0].clientX); e.preventDefault(); }, { passive: false }));
    offs.push(listen(canvas, 'click', launch));
    offs.push(listen(canvas, 'touchend', launch));
    offs.push(listen(window, 'keydown', (e) => { if (e.code === 'Space') { e.preventDefault(); launch(); } keys.add(e.code); }));
    offs.push(listen(window, 'keyup', (e) => keys.delete(e.code)));
    start();
    return { destroy: () => { cancelAnimationFrame(raf); offs.forEach((o) => o()); } };
  },
};
