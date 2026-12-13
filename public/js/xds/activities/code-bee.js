/* Code the Bee: build a short program that guides the bee to the flower (K-8). */
import { h, mount } from '../../core/dom.js';
import { starsEl } from '../rounds.js';
import { sleep } from '../util.js';
import { LEVELS, parse, par, free, ahead, turn } from '../bee-levels.js';

const ARROW = { N: '⬆️', E: '➡️', S: '⬇️', W: '⬅️' };
const LABEL = { F: '⬆ Forward', L: '↺ Turn left', R: '↻ Turn right' };

export default function mountActivity(host, ctx) {
  const loops = ctx.band !== 'k2';
  let li = 0; let program = []; let target = null; let running = false; let gone = false; let efficient = 0;
  let lv = parse(LEVELS[0]); let bee = null;
  const msg = h('p', { class: 'round-fb', role: 'status', 'aria-live': 'polite' });
  const board = h('div', { class: 'bee-board', role: 'img', 'aria-label': 'Grid with a bee and a flower' });
  const progEl = h('div', { class: 'bee-prog', 'aria-label': 'Your program' });
  const count = (items) => items.reduce((n, it) => n + 1 + (it.body ? count(it.body) : 0), 0);
  const home = () => ({ x: lv.start[0], y: lv.start[1], d: lv.dir });

  function drawBoard() {
    board.style.setProperty('--n', lv.size);
    mount(board, ...Array.from({ length: lv.size * lv.size }, (_, i) => {
      const x = i % lv.size; const y = Math.floor(i / lv.size);
      const rock = lv.rocks.has(`${x},${y}`); const goal = x === lv.goal[0] && y === lv.goal[1]; const me = bee && bee.x === x && bee.y === y;
      return h('div', { class: 'bee-cell' }, me ? h('span', { class: 'bee-me' }, '🐝', h('small', {}, ARROW[bee.d])) : rock ? '🪨' : goal ? '🌸' : '');
    }));
  }
  function drawProgram() {
    const item = (it, list) => (it.body
      ? h('div', { class: `bee-block ${target === it ? 'active' : ''}` },
        h('button', { class: 'bee-chip', type: 'button', 'aria-label': `Repeat ${it.n} times block. Select to add commands inside.`, onclick: () => { target = target === it ? null : it; drawProgram(); } }, `🔁 Repeat ${it.n}×`),
        ...it.body.map((c) => item(c, it.body)),
        h('button', { class: 'bee-x', type: 'button', 'aria-label': 'Remove block', onclick: () => { list.splice(list.indexOf(it), 1); if (target === it) target = null; drawProgram(); } }, '✕'))
      : h('button', { class: 'bee-chip', type: 'button', 'aria-label': `${LABEL[it.op]}. Select to remove.`, onclick: () => { list.splice(list.indexOf(it), 1); drawProgram(); } }, LABEL[it.op]));
    mount(progEl, program.length ? program.map((it) => item(it, program)) : h('span', { class: 'dim' }, 'Add commands below to build your program.'));
  }
  const add = (it) => { if (!running) { (target?.body || program).push(it); drawProgram(); } };
  const flat = (items) => items.flatMap((it) => (it.body ? Array.from({ length: it.n }, () => flat(it.body)).flat() : [it.op]));

  function loadLevel() {
    lv = parse(LEVELS[li]); bee = home(); program = []; target = null; running = false;
    msg.textContent = `Level ${li + 1} of ${LEVELS.length}. Fewest commands possible: ${par(LEVELS[li])}.`;
    drawBoard(); drawProgram();
  }
  async function run() {
    if (running) return;
    if (!program.length) { msg.textContent = 'Add at least one command first.'; return; }
    running = true; bee = home(); drawBoard();
    for (const op of flat(program)) {
      await sleep(380); if (gone) return;
      if (op === 'L') bee.d = turn(bee.d, -1);
      else if (op === 'R') bee.d = turn(bee.d, 1);
      else {
        const [nx, ny] = ahead(lv, bee.x, bee.y, bee.d);
        if (!free(lv, nx, ny)) { drawBoard(); msg.textContent = 'Bump! The bee ran into a rock or the edge. Change your program and try again.'; running = false; return; }
        bee.x = nx; bee.y = ny;
      }
      drawBoard();
    }
    running = false;
    if (bee.x === lv.goal[0] && bee.y === lv.goal[1]) {
      const used = count(program);
      if (used <= par(LEVELS[li]) + 1) efficient++;
      msg.textContent = `You reached the flower with ${used} command${used === 1 ? '' : 's'}!`;
      await sleep(1100); if (gone) return;
      if (li + 1 < LEVELS.length) { li++; loadLevel(); } else finish();
    } else msg.textContent = 'The bee stopped before the flower. Add more commands or try a different path.';
  }
  function finish() {
    const res = ctx.record(efficient, LEVELS.length);
    mount(host, h('div', { class: 'round-done' }, starsEl(res.stars), h('h2', {}, 'All levels complete!'), h('p', { class: 'muted' }, `${efficient} of ${LEVELS.length} levels used close to the fewest commands.`),
      h('div', { class: 'row-wrap' }, h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => { li = 0; efficient = 0; build(); } }, 'Play again'), h('a', { class: 'btn btn-lg', href: `#/grade/${ctx.band}` }, 'More activities'))));
  }
  function build() {
    const cmd = (op) => h('button', { class: 'btn', type: 'button', onclick: () => add({ op }) }, LABEL[op]);
    const rep = (n) => h('button', { class: 'btn', type: 'button', onclick: () => { if (running) return; const it = { n, body: [] }; add(it); target = it; drawProgram(); } }, `🔁 Repeat ${n}×`);
    mount(host, h('div', { class: 'panel-grid' }, h('div', {}, board), h('div', { class: 'bee-side' },
      h('h3', {}, 'Your program'), progEl, h('div', { class: 'tool-row' }, cmd('F'), cmd('L'), cmd('R'), loops ? [2, 3, 4].map(rep) : null),
      h('div', { class: 'row-wrap' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: run }, '▶ Run'), h('button', { class: 'btn', type: 'button', onclick: () => { if (running) return; program = []; target = null; bee = home(); drawBoard(); drawProgram(); } }, 'Clear')), msg)));
    loadLevel();
  }
  build();
  return { destroy() { gone = true; } };
}
