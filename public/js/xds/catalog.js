/* The activity catalog and helpers. Each entry names the module in ./activities/ that runs it. */
import { bandById } from './content.js';
import { MATH_READING } from './activities-a.js';
import { OTHER } from './activities-b.js';

export const ACTIVITIES = [...MATH_READING, ...OTHER];

export const activityById = (id) => ACTIVITIES.find((a) => a.id === id) || null;
export const activitiesFor = ({ band, subject } = {}) => ACTIVITIES.filter((a) => (!band || a.bands.includes(band)) && (!subject || a.subject === subject));
export const bandsText = (a) => (a.bands.length === 5 ? 'All grades' : a.bands.map((b) => bandById(b).label).join(', '));
export const loadActivity = (a) => import(`./activities/${a.mod}.js`);

/** Everyone sees the same suggestion on the same day for the same grade band. */
export function dailyPick(band, date = new Date()) {
  const list = activitiesFor({ band });
  let n = 0;
  for (const ch of `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}-${band}`) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return list[n % list.length] || null;
}
