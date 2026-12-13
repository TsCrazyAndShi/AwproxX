import { h } from '../../core/dom.js';
import { best, frame, listen, swipes, KEY_DIR, rand } from './common.js';

const ID = 'awx-2048';
const COLORS = { 0: '#1c1c26', 2: '#3b3b4f', 4: '#4b3f63', 8: '#9a3b52', 16: '#b73a52', 32: '#d1304a', 64: '#e11d48', 128: '#d97706', 256: '#ca8a04', 512: '#65a30d', 1024: '#0d9488', 2048: '#2563eb' };

export const game = {
  id: ID,
  name: '2048',
  desc: 'Slide the tiles, merge matching numbers and reach 2048. Arrow keys, WASD or swipe.',
  genres: ['Puzzle'],
  tags: ['single-player', 'keyboard', 'touch'],
  mount(container) {
    let grid;
    let score;
    let over;
    let won;
    const offs = [];
    const ui = frame({ title: '2048', onRestart: start });
    const board = h('div', { class: 'g2048' });
    ui.stage.append(board);
    container.append(ui.el);

    const empty = () => { const out = []; grid.forEach((row, y) => row.forEach((v, x) => { if (!v) out.push([x, y]); })); return out; };
    const spawn = () => { const e = empty(); if (!e.length) return; const [x, y] = e[rand(e.length)]; grid[y][x] = Math.random() < 0.9 ? 2 : 4; };

    function render() {
      board.replaceChildren(...grid.flat().map((v) => h('div', { class: 'g2048-tile', style: { background: COLORS[Math.min(v, 2048)] || '#7c3aed', fontSize: v >= 1024 ? '1.1rem' : v >= 128 ? '1.4rem' : '1.8rem' } }, v || '')));
      ui.setScore(score);
      ui.setBest(best.get(ID));
    }

    function slide(line) {
      const nums = line.filter(Boolean);
      const out = [];
      for (let i = 0; i < nums.length; i++) {
        if (nums[i] === nums[i + 1]) { out.push(nums[i] * 2); score += nums[i] * 2; i++; } else out.push(nums[i]);
      }
      while (out.length < 4) out.push(0);
      return out;
    }

    function move(dir) {
      if (over) return;
      const before = JSON.stringify(grid);
      const lines = dir === 'left' || dir === 'right' ? grid : grid[0].map((_, x) => grid.map((row) => row[x]));
      const moved = lines.map((l) => (dir === 'left' || dir === 'up' ? slide(l) : slide([...l].reverse()).reverse()));
      grid = dir === 'left' || dir === 'right' ? moved : moved[0].map((_, y) => moved.map((col) => col[y]));
      if (JSON.stringify(grid) === before) return;
      spawn();
      render();
      best.submit(ID, score);
      ui.setBest(best.get(ID));
      if (!won && grid.flat().includes(2048)) { won = true; ui.message('You made 2048!', 'Keep going for a higher score.'); setTimeout(() => ui.clearMessage(), 2200); }
      const stuck = !empty().length && !grid.some((row, y) => row.some((v, x) => v === row[x + 1] || (grid[y + 1] && v === grid[y + 1][x])));
      if (stuck) { over = true; ui.message('No moves left', `Score ${score}`); }
    }

    function start() {
      grid = Array.from({ length: 4 }, () => Array(4).fill(0));
      score = 0; over = false; won = false;
      spawn(); spawn();
      ui.clearMessage();
      render();
    }

    offs.push(listen(window, 'keydown', (e) => { const d = KEY_DIR[e.code]; if (d) { e.preventDefault(); move(d); } }));
    offs.push(...swipes(board, move));
    start();
    return { destroy: () => offs.forEach((o) => o()) };
  },
};
