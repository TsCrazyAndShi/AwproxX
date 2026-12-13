import { h } from '../../core/dom.js';
import { best, frame, listen } from './common.js';

const ID = 'awx-pong';
const W = 600;
const H = 380;
const PW = 10;
const PH = 70;

export const game = {
  id: ID,
  name: 'Paddle Duel',
  desc: 'Pong against the computer. First to 7 wins. Move with W/S, arrow keys, mouse or touch.',
  genres: ['Sports', 'Arcade'],
  tags: ['single-player', 'keyboard', 'mouse', 'touch'],
  mount(container) {
    const ui = frame({ title: 'Paddle Duel', onRestart: start });
    const canvas = h('canvas', { width: W, height: H, class: 'bg-canvas', style: { maxWidth: '100%', height: 'auto' } });
    ui.stage.append(canvas);
    container.append(ui.el);
    const ctx = canvas.getContext('2d');
    const offs = [];
    const keys = new Set();
    let me;
    let cpu;
    let ball;
    let a;
    let b;
    let over;
    let raf;
    let last;
    let streak;

    const serve = (dir) => { const ang = (Math.random() - 0.5) * 0.9; ball = { x: W / 2, y: H / 2, vx: Math.cos(ang) * 320 * dir, vy: Math.sin(ang) * 320, r: 7 }; };

    function start() { me = { y: H / 2 - PH / 2 }; cpu = { y: H / 2 - PH / 2 }; a = b = 0; streak = 0; over = false; serve(1); ui.setScore(0); ui.setBest(best.get(ID)); ui.clearMessage(); cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(loop); }

    function loop(now) { const dt = Math.min(0.033, (now - last) / 1000); last = now; if (!over) update(dt); draw(); raf = requestAnimationFrame(loop); }

    function update(dt) {
      if (keys.has('ArrowUp') || keys.has('KeyW')) me.y -= 420 * dt;
      if (keys.has('ArrowDown') || keys.has('KeyS')) me.y += 420 * dt;
      me.y = Math.max(0, Math.min(H - PH, me.y));
      const target = ball.y - PH / 2 + (ball.vx > 0 ? 0 : (H / 2 - ball.y) * 0.5);
      const speed = 250 + Math.min(120, a * 12);
      cpu.y += Math.max(-speed * dt, Math.min(speed * dt, target - cpu.y));
      cpu.y = Math.max(0, Math.min(H - PH, cpu.y));
      ball.x += ball.vx * dt; ball.y += ball.vy * dt;
      if (ball.y < ball.r || ball.y > H - ball.r) { ball.vy *= -1; ball.y = Math.max(ball.r, Math.min(H - ball.r, ball.y)); }
      const bounce = (p, x, dir) => {
        if (ball.y > p.y - 4 && ball.y < p.y + PH + 4 && ((dir < 0 && ball.x - ball.r < x + PW && ball.x > x) || (dir > 0 && ball.x + ball.r > x && ball.x < x + PW))) {
          const hit = (ball.y - (p.y + PH / 2)) / (PH / 2);
          const sp = Math.hypot(ball.vx, ball.vy) * 1.06;
          ball.vy = hit * sp * 0.7; ball.vx = Math.sqrt(Math.max(sp * sp - ball.vy * ball.vy, 1)) * -dir;
          ball.x = dir < 0 ? x + PW + ball.r : x - ball.r;
          return true;
        }
        return false;
      };
      if (bounce(me, 14, -1)) { streak++; }
      bounce(cpu, W - 14 - PW, 1);
      if (ball.x < -20) { b++; streak = 0; if (b >= 7) finish(false); else serve(1); }
      if (ball.x > W + 20) { a++; if (a >= 7) finish(true); else serve(-1); }
    }

    function finish(won) {
      over = true;
      const score = Math.max(0, a * 100 - b * 40 + streak * 5);
      best.submit(ID, score); ui.setScore(score); ui.setBest(best.get(ID));
      ui.message(won ? 'You win' : 'The computer wins', `${a} - ${b}`);
    }

    function draw() {
      ctx.fillStyle = '#0c0c12'; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.setLineDash([8, 10]); ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#fff'; ctx.fillRect(14, me.y, PW, PH); ctx.fillRect(W - 14 - PW, cpu.y, PW, PH);
      ctx.beginPath(); ctx.arc(ball.x, ball.y, ball.r, 0, 7); ctx.fill();
      ctx.font = '700 34px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#7f7f90'; ctx.fillText(String(a), W / 2 - 60, 50); ctx.fillText(String(b), W / 2 + 60, 50); ctx.textAlign = 'left';
    }

    const pointer = (clientY) => { const r = canvas.getBoundingClientRect(); me.y = ((clientY - r.top) / r.height) * H - PH / 2; };
    offs.push(listen(canvas, 'mousemove', (e) => pointer(e.clientY)));
    offs.push(listen(canvas, 'touchmove', (e) => { pointer(e.touches[0].clientY); e.preventDefault(); }, { passive: false }));
    offs.push(listen(window, 'keydown', (e) => { if (['ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); keys.add(e.code); }));
    offs.push(listen(window, 'keyup', (e) => keys.delete(e.code)));
    start();
    return { destroy: () => { cancelAnimationFrame(raf); offs.forEach((o) => o()); } };
  },
};
