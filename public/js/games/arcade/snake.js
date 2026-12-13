import { h } from '../../core/dom.js';
import { best, frame, listen, swipes, KEY_DIR, rand } from './common.js';

const ID = 'awx-snake';
const N = 22;
const CELL = 22;

export const game = {
  id: ID,
  name: 'Serpent',
  desc: 'Eat, grow and do not hit yourself. Speed climbs with every bite. Arrow keys, WASD or swipe. Space pauses.',
  genres: ['Arcade'],
  tags: ['single-player', 'keyboard', 'touch'],
  mount(container) {
    const ui = frame({ title: 'Serpent', onRestart: start });
    const canvas = h('canvas', { width: N * CELL, height: N * CELL, class: 'bg-canvas' });
    ui.stage.append(canvas);
    container.append(ui.el);
    const ctx = canvas.getContext('2d');
    const offs = [];
    let snake;
    let dir;
    let queued;
    let food;
    let score;
    let over;
    let paused;
    let timer;

    const place = () => { do { food = { x: rand(N), y: rand(N) }; } while (snake.some((s) => s.x === food.x && s.y === food.y)); };
    const accent = () => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#e11d48';

    function draw() {
      ctx.fillStyle = '#0c0c12';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = 'rgba(255,255,255,.035)';
      for (let i = 1; i < N; i++) { ctx.beginPath(); ctx.moveTo(i * CELL, 0); ctx.lineTo(i * CELL, canvas.height); ctx.moveTo(0, i * CELL); ctx.lineTo(canvas.width, i * CELL); ctx.stroke(); }
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath(); ctx.arc(food.x * CELL + CELL / 2, food.y * CELL + CELL / 2, CELL * 0.36, 0, 7); ctx.fill();
      snake.forEach((s, i) => { ctx.fillStyle = i === 0 ? '#fff' : accent(); ctx.globalAlpha = i === 0 ? 1 : Math.max(0.45, 1 - i / (snake.length + 6)); ctx.fillRect(s.x * CELL + 1, s.y * CELL + 1, CELL - 2, CELL - 2); });
      ctx.globalAlpha = 1;
    }

    function tick() {
      if (over || paused) return;
      dir = queued;
      const step = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
      const head = { x: snake[0].x + step[0], y: snake[0].y + step[1] };
      if (head.x < 0 || head.y < 0 || head.x >= N || head.y >= N || snake.some((s) => s.x === head.x && s.y === head.y)) {
        over = true; best.submit(ID, score); ui.setBest(best.get(ID)); ui.message('Game over', `Score ${score}`); return;
      }
      snake.unshift(head);
      if (head.x === food.x && head.y === food.y) { score += 10; ui.setScore(score); place(); schedule(); } else snake.pop();
      draw();
    }

    function schedule() {
      clearInterval(timer);
      timer = setInterval(tick, Math.max(55, 130 - Math.floor(score / 30) * 8));
    }

    function turn(d) {
      const opposite = { up: 'down', down: 'up', left: 'right', right: 'left' };
      if (d !== opposite[dir]) queued = d;
    }

    function start() {
      snake = [{ x: 11, y: 11 }, { x: 10, y: 11 }, { x: 9, y: 11 }];
      dir = queued = 'right';
      score = 0; over = false; paused = false;
      place(); ui.setScore(0); ui.setBest(best.get(ID)); ui.clearMessage();
      schedule(); draw();
    }

    offs.push(listen(window, 'keydown', (e) => {
      if (e.code === 'Space') { e.preventDefault(); paused = !paused; if (paused) ui.message('Paused', 'Press Space to resume'); else ui.clearMessage(); return; }
      const d = KEY_DIR[e.code]; if (d) { e.preventDefault(); turn(d); }
    }));
    offs.push(...swipes(canvas, turn));
    start();
    return { destroy: () => { clearInterval(timer); offs.forEach((o) => o()); } };
  },
};
