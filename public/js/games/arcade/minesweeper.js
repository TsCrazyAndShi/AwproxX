import { h } from '../../core/dom.js';
import { best, frame, rand } from './common.js';

const ID = 'awx-minesweeper';
const LEVELS = { Easy: { w: 9, h: 9, m: 10 }, Medium: { w: 16, h: 12, m: 28 }, Hard: { w: 22, h: 14, m: 55 } };
const NUM_COLORS = ['', '#60a5fa', '#34d399', '#f87171', '#a78bfa', '#fbbf24', '#22d3ee', '#f472b6', '#e5e7eb'];

export const game = {
  id: ID,
  name: 'Minefield',
  desc: 'Classic mine clearing. Click to reveal, right click or long press to flag. Your first click is always safe.',
  genres: ['Puzzle', 'Strategy'],
  tags: ['single-player', 'mouse', 'touch'],
  mount(container) {
    let level = 'Easy';
    let cells;
    let started;
    let over;
    let flags;
    let revealed;
    let t0;
    let timer;
    const timeEl = h('span', { class: 'mono' }, '0s');
    const flagEl = h('span', { class: 'mono' }, '0');
    const select = h('select', { class: 'select', 'aria-label': 'Difficulty', style: { width: 'auto', minHeight: '1.9rem', padding: '0.2rem 1.8rem 0.2rem 0.6rem' }, onchange: (e) => { level = e.target.value; start(); } }, Object.keys(LEVELS).map((l) => h('option', { value: l }, l)));
    const ui = frame({ title: 'Minefield', onRestart: start, extra: h('span', { class: 'bg-stat' }, select, ' Flags ', flagEl, ' Time ', timeEl) });
    const board = h('div', { class: 'mines' });
    ui.stage.append(board);
    container.append(ui.el);

    const cfg = () => LEVELS[level];
    const at = (x, y) => (x >= 0 && y >= 0 && x < cfg().w && y < cfg().h ? cells[y * cfg().w + x] : null);
    const around = (x, y) => { const out = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) { const c = at(x + dx, y + dy); if (c) out.push(c); } return out; };

    function render() {
      const { w } = cfg();
      board.style.gridTemplateColumns = `repeat(${w}, 1fr)`;
      board.replaceChildren(...cells.map((c) => {
        const el = h('button', { class: `mine ${c.open ? 'open' : ''} ${c.flag ? 'flag' : ''}`, type: 'button', 'aria-label': c.open ? `${c.n} adjacent mines` : c.flag ? 'Flagged' : 'Hidden' });
        if (c.open) { if (c.mine) { el.textContent = '*'; el.classList.add('boom'); } else if (c.n) { el.textContent = c.n; el.style.color = NUM_COLORS[c.n]; } } else if (c.flag) el.textContent = 'F';
        el.addEventListener('click', () => reveal(c));
        el.addEventListener('contextmenu', (e) => { e.preventDefault(); flag(c); });
        let press;
        el.addEventListener('touchstart', () => { press = setTimeout(() => { press = null; flag(c); }, 450); }, { passive: true });
        el.addEventListener('touchend', (e) => { if (press === null) e.preventDefault(); clearTimeout(press); });
        return el;
      }));
      flagEl.textContent = `${flags}/${cfg().m}`;
    }

    function layMines(safe) {
      let placed = 0;
      while (placed < cfg().m) {
        const c = cells[rand(cells.length)];
        if (c.mine || (Math.abs(c.x - safe.x) <= 1 && Math.abs(c.y - safe.y) <= 1)) continue;
        c.mine = true; placed++;
      }
      cells.forEach((c) => { c.n = around(c.x, c.y).filter((a) => a.mine).length; });
    }

    function flag(c) { if (over || c.open) return; c.flag = !c.flag; flags += c.flag ? 1 : -1; render(); }

    function reveal(c) {
      if (over || c.flag || c.open) return;
      if (!started) { started = true; layMines(c); t0 = Date.now(); timer = setInterval(() => { timeEl.textContent = `${Math.floor((Date.now() - t0) / 1000)}s`; }, 500); }
      const stack = [c];
      while (stack.length) {
        const cur = stack.pop();
        if (cur.open || cur.flag) continue;
        cur.open = true; revealed++;
        if (cur.mine) return lose();
        if (cur.n === 0) stack.push(...around(cur.x, cur.y));
      }
      render();
      if (revealed === cells.length - cfg().m) win();
    }

    function lose() { over = true; clearInterval(timer); cells.forEach((c) => { if (c.mine) c.open = true; }); render(); ui.message('Boom', 'You hit a mine.'); }

    function win() {
      over = true; clearInterval(timer);
      const secs = Math.floor((Date.now() - t0) / 1000);
      const score = Math.max(1, Math.round((cfg().w * cfg().h * 100) / Math.max(secs, 1)));
      best.submit(ID, score); ui.setBest(best.get(ID)); ui.setScore(score);
      ui.message('Cleared', `${secs}s on ${level}. Score ${score}`);
    }

    function start() {
      clearInterval(timer);
      const { w, h: ht } = cfg();
      cells = Array.from({ length: w * ht }, (_, i) => ({ x: i % w, y: Math.floor(i / w), mine: false, open: false, flag: false, n: 0 }));
      started = false; over = false; flags = 0; revealed = 0;
      timeEl.textContent = '0s'; ui.setScore(0); ui.setBest(best.get(ID)); ui.clearMessage();
      render();
    }

    start();
    return { destroy: () => clearInterval(timer) };
  },
};
