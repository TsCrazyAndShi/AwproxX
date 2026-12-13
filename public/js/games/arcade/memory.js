import { h } from '../../core/dom.js';
import { best, frame } from './common.js';

const ID = 'awx-memory';
const SYMBOLS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M', 'N', 'P'];
const HUES = [350, 24, 45, 90, 160, 190, 215, 260, 290, 320, 10, 130, 200, 40];

export const game = {
  id: ID,
  name: 'Pairs',
  desc: 'Flip two cards at a time and find every matching pair in as few moves as you can.',
  genres: ['Puzzle', 'Casual'],
  tags: ['single-player', 'mouse', 'touch'],
  mount(container) {
    let size = 12;
    let cards;
    let open;
    let moves;
    let matched;
    let lock;
    let t0;
    const select = h('select', { class: 'select', 'aria-label': 'Board size', style: { width: 'auto', minHeight: '1.9rem', padding: '0.2rem 1.8rem 0.2rem 0.6rem' }, onchange: (e) => { size = Number(e.target.value); start(); } }, [[8, 'Small'], [12, 'Medium'], [16, 'Large']].map(([v, l]) => h('option', { value: v, selected: v === size }, l)));
    const movesEl = h('span', { class: 'mono' }, '0');
    const ui = frame({ title: 'Pairs', onRestart: start, extra: h('span', { class: 'bg-stat' }, select, ' Moves ', movesEl) });
    const board = h('div', { class: 'pairs' });
    ui.stage.append(board);
    container.append(ui.el);

    function render() {
      board.style.gridTemplateColumns = `repeat(${size === 16 ? 8 : 4}, 1fr)`;
      board.replaceChildren(...cards.map((c, i) => h('button', { class: `pair ${c.open || c.done ? 'up' : ''} ${c.done ? 'done' : ''}`, type: 'button', 'aria-label': c.open || c.done ? `Card ${c.sym}` : 'Hidden card', style: { '--h': HUES[c.k % HUES.length] }, onclick: () => flip(i) }, h('span', { class: 'pair-face' }, c.open || c.done ? c.sym : ''))));
      movesEl.textContent = String(moves);
    }

    function flip(i) {
      const c = cards[i];
      if (lock || c.open || c.done) return;
      if (!t0) t0 = Date.now();
      c.open = true; open.push(i); render();
      if (open.length < 2) return;
      moves++;
      const [a, b] = open;
      if (cards[a].k === cards[b].k) {
        cards[a].done = cards[b].done = true; cards[a].open = cards[b].open = false; open = []; matched++; render();
        if (matched === size / 2) {
          const secs = Math.max(1, Math.round((Date.now() - t0) / 1000));
          const score = Math.max(10, Math.round((size * 1000) / (moves + secs / 4)));
          best.submit(ID, score); ui.setBest(best.get(ID)); ui.setScore(score);
          ui.message('All pairs found', `${moves} moves in ${secs}s. Score ${score}`);
        }
      } else {
        lock = true;
        setTimeout(() => { cards[a].open = cards[b].open = false; open = []; lock = false; render(); }, 750);
      }
    }

    function start() {
      const ks = Array.from({ length: size / 2 }, (_, k) => k);
      const deck = [...ks, ...ks].map((k) => ({ k, sym: SYMBOLS[k], open: false, done: false }));
      for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
      cards = deck; open = []; moves = 0; matched = 0; lock = false; t0 = 0;
      ui.setScore(0); ui.setBest(best.get(ID)); ui.clearMessage(); render();
    }

    start();
    return { destroy() {} };
  },
};
