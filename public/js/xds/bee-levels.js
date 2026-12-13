/* Code the Bee levels. Grid rows run top to bottom. S = bee start, F = flower, # = rock. dir: N, E, S or W. */
export const LEVELS = [
  { dir: 'E', grid: ['.....', '.....', 'S...F', '.....', '.....'] },
  { dir: 'N', grid: ['F....', '.....', '.....', '.....', 'S....'] },
  { dir: 'E', grid: ['.....', '.....', '....F', '.....', 'S....'] },
  { dir: 'E', grid: ['...#F', '.#.#.', '.#...', '.###.', 'S....'] },
  { dir: 'S', grid: ['S.#..', '..#.F', '.##..', '.....', '.....'] },
  { dir: 'N', grid: ['....F', '...#.', '..#..', '.#...', 'S....'] },
];

const DX = { N: 0, E: 1, S: 0, W: -1 };
const DY = { N: -1, E: 0, S: 1, W: 0 };
const ORDER = ['N', 'E', 'S', 'W'];
export const turn = (d, step) => ORDER[(ORDER.indexOf(d) + step + 4) % 4];

export function parse(level) {
  const rocks = new Set(); let start; let goal;
  level.grid.forEach((row, y) => [...row].forEach((c, x) => { if (c === '#') rocks.add(`${x},${y}`); if (c === 'S') start = [x, y]; if (c === 'F') goal = [x, y]; }));
  return { size: level.grid.length, rocks, start, goal, dir: level.dir };
}

export const free = (lv, x, y) => x >= 0 && y >= 0 && x < lv.size && y < lv.size && !lv.rocks.has(`${x},${y}`);
export const ahead = (lv, x, y, d) => [x + DX[d], y + DY[d]];

/** Fewest forward/turn commands that reach the flower (breadth-first search), or null if impossible. */
export function par(level) {
  const lv = parse(level);
  const key = (x, y, d) => `${x},${y},${d}`;
  const seen = new Set([key(...lv.start, lv.dir)]);
  let frontier = [[...lv.start, lv.dir]];
  for (let steps = 0; frontier.length && steps < 60; steps++) {
    const next = [];
    for (const [x, y, d] of frontier) {
      if (x === lv.goal[0] && y === lv.goal[1]) return steps;
      const [nx, ny] = ahead(lv, x, y, d);
      for (const s of [free(lv, nx, ny) ? [nx, ny, d] : null, [x, y, turn(d, -1)], [x, y, turn(d, 1)]]) {
        if (s && !seen.has(key(...s))) { seen.add(key(...s)); next.push(s); }
      }
    }
    frontier = next;
  }
  return null;
}
