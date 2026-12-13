'use strict';
const { RANK } = require('./roles');
/** The "admin abuse" events staff can run on everyone's screen. The browser side lives in public/js/fx/. */
const EFFECTS = [
  { id: 'disto', label: 'Disto', group: 'Screen', blurb: 'Warps the whole screen like a broken signal.' },
  { id: 'quake', label: 'Earthquake', group: 'Screen', blurb: 'Shakes everything.' },
  { id: 'drunk', label: 'Dizzy', group: 'Screen', blurb: 'Slow sway and blur.' },
  { id: 'spin', label: 'Spin', group: 'Screen', blurb: 'The screen slowly turns all the way round.' },
  { id: 'flip', label: 'Upside down', group: 'Screen', blurb: 'Turns the screen over.' },
  { id: 'mirror', label: 'Mirror', group: 'Screen', blurb: 'Everything is backwards.' },
  { id: 'tiny', label: 'Shrink ray', group: 'Screen', blurb: 'Shrinks the whole site.' },
  { id: 'zoom', label: 'Zoom pulse', group: 'Screen', blurb: 'The page gently breathes in and out.' },
  { id: 'disco', label: 'Disco', group: 'Color', blurb: 'Colors slowly cycle.' },
  { id: 'invert', label: 'Negative', group: 'Color', blurb: 'Inverts the colors.' },
  { id: 'noir', label: 'Noir', group: 'Color', blurb: 'Black and white.' },
  { id: 'retro', label: 'Retro TV', group: 'Color', blurb: 'Sepia with scanlines.' },
  { id: 'neon', label: 'Neon', group: 'Color', blurb: 'Saturated and glowing.' },
  { id: 'spotlight', label: 'Spotlight', group: 'Color', blurb: 'Lights out. Your cursor is the flashlight.' },
  { id: 'confetti', label: 'Confetti', group: 'Particles', blurb: 'Party on every screen.' },
  { id: 'snow', label: 'Snow', group: 'Particles', blurb: 'Soft snowfall.' },
  { id: 'rain', label: 'Rain', group: 'Particles', blurb: 'A rainstorm.' },
  { id: 'meteors', label: 'Meteors', group: 'Particles', blurb: 'A meteor shower.' },
  { id: 'matrix', label: 'Matrix', group: 'Particles', blurb: 'Falling green code.' },
  { id: 'fireworks', label: 'Fireworks', group: 'Particles', blurb: 'A fireworks show.' },
  { id: 'bubbles', label: 'Bubbles', group: 'Particles', blurb: 'Bubbles float up.' },
  { id: 'emoji', label: 'Emoji rain', group: 'Particles', blurb: 'Rains whatever emoji you choose.', input: 'emoji' },
  { id: 'dvd', label: 'DVD logo', group: 'Fun', blurb: 'The bouncing logo. Will it hit the corner?' },
  { id: 'shout', label: 'Shout', group: 'Fun', blurb: 'Your words, huge, across every screen.', input: 'text' },
  { id: 'comic', label: 'Comic Sans', group: 'Fun', blurb: 'The ultimate abuse of power.' },
  // Holiday events: every staff rank can run one during its season, and the owner can run them all year.
  { id: 'newyear', label: 'New Year', group: 'Seasonal', blurb: 'Gold fireworks, sparkles and a Happy New Year.', season: { from: [12, 31], to: [1, 2] } },
  { id: 'valentine', label: "Valentine's Day", group: 'Seasonal', blurb: 'Hearts float up the screen in a soft pink glow.', season: { from: [2, 7], to: [2, 14] } },
  { id: 'stpatrick', label: "St. Patrick's Day", group: 'Seasonal', blurb: 'Shamrocks and gold coins fall.', season: { from: [3, 14], to: [3, 17] } },
  { id: 'pride', label: 'Pride Month', group: 'Seasonal', blurb: 'Rainbow confetti, rainbow hearts and a rainbow glow.', season: { from: [6, 1], to: [6, 30] } },
  { id: 'july4', label: 'Fourth of July', group: 'Seasonal', blurb: 'Red, white and blue fireworks and stars.', season: { from: [7, 1], to: [7, 4] } },
  { id: 'halloween', label: 'Halloween', group: 'Seasonal', blurb: 'Bats fly past, pumpkins fall and ghosts float up.', season: { from: [10, 24], to: [10, 31] } },
  { id: 'thanksgiving', label: 'Thanksgiving', group: 'Seasonal', blurb: 'Autumn leaves fall and a turkey wanders by.', season: { rule: 'thanksgiving' } },
  { id: 'winter', label: 'Winter holidays', group: 'Seasonal', blurb: 'Snow, slowly twinkling lights and gifts.', season: { from: [12, 1], to: [12, 30] } },
];

// How far each rank can push it. The server enforces these.
const LIMITS = {
  admin: { maxSeconds: 30, cooldownMs: 15_000, maxActive: 1 },
  coowner: { maxSeconds: 90, cooldownMs: 5_000, maxActive: 2 },
  owner: { maxSeconds: 300, cooldownMs: 0, maxActive: 4 },
};

/** The week that ends on Thanksgiving (US: the fourth Thursday of November). */
function thanksgivingWeek(year) {
  const first = new Date(year, 10, 1);
  const thursday = 1 + ((4 - first.getDay() + 7) % 7) + 21;
  return { start: new Date(year, 10, thursday - 6), end: new Date(year, 10, thursday) };
}

function windowIn(season, year) {
  if (season.rule === 'thanksgiving') return thanksgivingWeek(year);
  const wraps = season.to[0] < season.from[0]; // New Year runs from Dec 31 into January
  return { start: new Date(year, season.from[0] - 1, season.from[1]), end: new Date(year + (wraps ? 1 : 0), season.to[0] - 1, season.to[1]) };
}

/** Whether a holiday event is in season at `now` (server time, whole days), with its current or next window. Null for other events. */
function seasonOf(def, now = new Date()) {
  if (!def.season) return null;
  const year = now.getFullYear();
  for (const y of [year - 1, year]) {
    const w = windowIn(def.season, y);
    if (now >= w.start && now < new Date(w.end.getFullYear(), w.end.getMonth(), w.end.getDate() + 1)) return { open: true, ...w };
  }
  for (const y of [year, year + 1]) {
    const w = windowIn(def.season, y);
    if (w.start > now) return { open: false, ...w };
  }
  return { open: false, ...windowIn(def.season, year + 1) };
}

const day = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** Why this rank cannot start a holiday event right now, or '' when it can. */
function outOfSeason(def, rank, now = new Date()) {
  const s = seasonOf(def, now);
  if (!s || s.open || rank >= RANK.owner) return '';
  return `${def.label} is only available ${day(s.start)} to ${day(s.end)}.`;
}

/** The catalog as one staff member sees it today: holiday events say when they run and whether this rank can use them now. */
function catalogFor(rank, now = new Date()) {
  return EFFECTS.map(({ season, ...def }) => {
    const s = seasonOf({ season }, now);
    if (!s) return def;
    const owner = rank >= RANK.owner;
    const note = s.open ? `In season until ${day(s.end)}` : owner ? `Owner preview. In season ${day(s.start)} to ${day(s.end)}` : `Back ${day(s.start)}`;
    return { ...def, available: s.open || owner, note };
  });
}

module.exports = { EFFECTS, LIMITS, seasonOf, outOfSeason, catalogFor };
