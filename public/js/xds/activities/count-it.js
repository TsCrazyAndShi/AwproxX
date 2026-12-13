/* Count It! Count the objects and tap the number (Pre-K). */
import { h } from '../../core/dom.js';
import { runRounds } from '../rounds.js';
import { between, pick, range, sample, shuffle } from '../util.js';

const THINGS = ['🍎', '🐶', '⭐', '🚗', '🌸', '🐟', '🎈', '🍪', '🦋', '🐱'];

export default function mount(host, ctx) {
  return runRounds(host, ctx, {
    total: 10,
    next(i) {
      const n = between(1, i < 4 ? 5 : 10);
      const thing = pick(THINGS);
      const wrong = sample(range(1, Math.max(5, Math.min(10, n + 3))).filter((x) => x !== n), 3);
      return {
        prompt: 'How many do you see?',
        speak: 'How many do you see?',
        visual: h('div', { class: 'objects', role: 'img', 'aria-label': `${n} ${thing}` }, Array.from({ length: n }, () => h('span', {}, thing))),
        choices: shuffle([n, ...wrong]).map((v) => ({ label: String(v), value: v })),
        answer: n,
        explain: `Count them one at a time: ${range(1, n).join(', ')}.`,
      };
    },
  });
}
