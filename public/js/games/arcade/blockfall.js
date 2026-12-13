import { h } from '../../core/dom.js';
import { best, frame, listen, swipes, rand } from './common.js';

const ID = 'awx-blockfall';
const W = 10;
const H = 20;
const S = 28;
const COLORS = ['#22d3ee', '#3b82f6', '#f59e0b', '#fbbf24', '#34d399', '#a78bfa', '#e11d48'];
const SHAPES = [
  [[1, 1, 1, 1]],
  [[1, 0, 0], [1, 1, 1]],
  [[0, 0, 1], [1, 1, 1]],
  [[1, 1], [1, 1]],
  [[0, 1, 1], [1, 1, 0]],
  [[0, 1, 0], [1, 1, 1]],
  [[1, 1, 0], [0, 1, 1]],
];
const rotate = (m) => m[0].map((_, i) => m.map((r) => r[i]).reverse());

export const game = {
  id: ID,
  name: 'Blockfall',
  desc: 'Stack falling blocks into complete lines. Arrows move and rotate, Space drops, P pauses. Swipe on touch screens.',
  genres: ['Puzzle', 'Arcade'],
  tags: ['single-player', 'keyboard', 'touch'],
  mount(container) {
    const ui = frame({ title: 'Blockfall', onRestart: start });
    const canvas = h('canvas', { width: W * S, height: H * S, class: 'bg-canvas' });
    const next = h('canvas', { width: 4 * 20, height: 4 * 20, class: 'bg-canvas', style: { width: '80px', height: '80px' } });
    ui.stage.append(h('div', { class: 'bf' }, canvas, h('div', { class: 'bf-side' }, h('span', { class: 'dim' }, 'Next'), next)));
    container.append(ui.el);
    const ctx = canvas.getContext('2d');
    const nctx = next.getContext('2d');
    const offs = [];
    let board;
    let cur;
    let nextPiece;
    let score;
    let lines;
    let over;
    let paused;
    let timer;

    const piece = () => { const i = rand(7); return { m: SHAPES[i].map((r) => [...r]), c: COLORS[i], x: 0, y: 0 }; };
    const fits = (p, dx = 0, dy = 0, m = p.m) => m.every((row, y) => row.every((v, x) => { if (!v) return true; const nx = p.x + x + dx; const ny = p.y + y + dy; return nx >= 0 && nx < W && ny < H && (ny < 0 || !board[ny][nx]); }));

    function spawn() {
      cur = nextPiece || piece();
      nextPiece = piece();
      cur.x = Math.floor((W - cur.m[0].length) / 2); cur.y = 0;
      if (!fits(cur)) { over = true; clearInterval(timer); best.submit(ID, score); ui.setBest(best.get(ID)); ui.message('Game over', `Score ${score}`); }
    }

    function lock() {
      cur.m.forEach((row, y) => row.forEach((v, x) => { if (v && cur.y + y >= 0) board[cur.y + y][cur.x + x] = cur.c; }));
      let cleared = 0;
      for (let y = H - 1; y >= 0; y--) if (board[y].every(Boolean)) { board.splice(y, 1); board.unshift(Array(W).fill(0)); cleared++; y++; }
      if (cleared) { lines += cleared; score += [0, 100, 300, 500, 800][cleared] * (1 + Math.floor(lines / 10)); ui.setScore(score); schedule(); }
      spawn();
    }

    function drop() { if (over || paused) return; if (fits(cur, 0, 1)) cur.y++; else lock(); draw(); }
    function hardDrop() { if (over || paused) return; while (fits(cur, 0, 1)) { cur.y++; score += 2; } ui.setScore(score); lock(); draw(); }
    function move(dx) { if (!over && !paused && fits(cur, dx, 0)) { cur.x += dx; draw(); } }
    function spin() { if (over || paused) return; const m = rotate(cur.m); for (const k of [0, -1, 1, -2, 2]) if (fits(cur, k, 0, m)) { cur.m = m; cur.x += k; break; } draw(); }

    function cell(c, x, y, size, context) {
      context.fillStyle = c; context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
      context.fillStyle = 'rgba(255,255,255,.18)'; context.fillRect(x * size + 1, y * size + 1, size - 2, 4);
    }

    function draw() {
      ctx.fillStyle = '#0c0c12'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      board.forEach((row, y) => row.forEach((c, x) => { if (c) cell(c, x, y, S, ctx); }));
      if (cur && !over) {
        let gy = 0; while (fits(cur, 0, gy + 1)) gy++;
        cur.m.forEach((row, y) => row.forEach((v, x) => { if (v) { ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fillRect((cur.x + x) * S + 1, (cur.y + y + gy) * S + 1, S - 2, S - 2); } }));
        cur.m.forEach((row, y) => row.forEach((v, x) => { if (v) cell(cur.c, cur.x + x, cur.y + y, S, ctx); }));
      }
      nctx.fillStyle = '#0c0c12'; nctx.fillRect(0, 0, 80, 80);
      nextPiece?.m.forEach((row, y) => row.forEach((v, x) => { if (v) cell(nextPiece.c, x, y, 20, nctx); }));
    }

    function schedule() { clearInterval(timer); timer = setInterval(drop, Math.max(90, 650 - Math.floor(lines / 10) * 55)); }

    function start() {
      board = Array.from({ length: H }, () => Array(W).fill(0));
      score = 0; lines = 0; over = false; paused = false; nextPiece = null;
      ui.setScore(0); ui.setBest(best.get(ID)); ui.clearMessage();
      spawn(); schedule(); draw();
    }

    offs.push(listen(window, 'keydown', (e) => {
      const k = e.code;
      if (['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Space'].includes(k)) e.preventDefault();
      if (k === 'KeyP') { paused = !paused; if (paused) ui.message('Paused', 'Press P to resume'); else ui.clearMessage(); }
      else if (k === 'ArrowLeft' || k === 'KeyA') move(-1);
      else if (k === 'ArrowRight' || k === 'KeyD') move(1);
      else if (k === 'ArrowDown' || k === 'KeyS') drop();
      else if (k === 'ArrowUp' || k === 'KeyW') spin();
      else if (k === 'Space') hardDrop();
    }));
    offs.push(...swipes(canvas, (d) => (d === 'left' ? move(-1) : d === 'right' ? move(1) : d === 'up' ? spin() : hardDrop())));
    start();
    return { destroy: () => { clearInterval(timer); offs.forEach((o) => o()); } };
  },
};
