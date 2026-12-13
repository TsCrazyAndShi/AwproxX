/* Built-in browser games. These are original and run entirely in the page: they are the only titles labelled "Browser". */
export const BROWSER_GAME_LOADERS = {
  'awx-2048': () => import('./g2048.js'),
  'awx-snake': () => import('./snake.js'),
  'awx-minesweeper': () => import('./minesweeper.js'),
  'awx-blockfall': () => import('./blockfall.js'),
  'awx-breakout': () => import('./breakout.js'),
  'awx-memory': () => import('./memory.js'),
  'awx-pong': () => import('./pong.js'),
};

/** Static card data so the catalog can list them without loading their code. */
export const BROWSER_GAMES = [
  { id: 'awx-2048', name: '2048', desc: 'Slide the tiles, merge matching numbers and reach 2048. Arrow keys, WASD or swipe.', genres: ['Puzzle'], tags: ['single-player', 'keyboard', 'touch'], hue: 350 },
  { id: 'awx-snake', name: 'Serpent', desc: 'Eat, grow and do not hit yourself. Speed climbs with every bite. Arrow keys, WASD or swipe.', genres: ['Arcade'], tags: ['single-player', 'keyboard', 'touch'], hue: 150 },
  { id: 'awx-minesweeper', name: 'Minefield', desc: 'Classic mine clearing. Click to reveal, right click or long press to flag. Your first click is always safe.', genres: ['Puzzle', 'Strategy'], tags: ['single-player', 'mouse', 'touch'], hue: 210 },
  { id: 'awx-blockfall', name: 'Blockfall', desc: 'Stack falling blocks into complete lines. Arrows move and rotate, Space drops, P pauses.', genres: ['Puzzle', 'Arcade'], tags: ['single-player', 'keyboard', 'touch'], hue: 275 },
  { id: 'awx-breakout', name: 'Brickbreaker', desc: 'Bounce the ball, clear every brick and keep your lives. Mouse, touch or arrow keys.', genres: ['Arcade'], tags: ['single-player', 'mouse', 'keyboard', 'touch'], hue: 24 },
  { id: 'awx-memory', name: 'Pairs', desc: 'Flip two cards at a time and find every matching pair in as few moves as you can.', genres: ['Puzzle', 'Casual'], tags: ['single-player', 'mouse', 'touch'], hue: 45 },
  { id: 'awx-pong', name: 'Paddle Duel', desc: 'Pong against the computer. First to 7 wins. W/S, arrow keys, mouse or touch.', genres: ['Sports', 'Arcade'], tags: ['single-player', 'keyboard', 'mouse', 'touch'], hue: 190 },
];
