/* Letters & Sounds: match capital and small letters, and find the first letter of a word (Pre-K, K-2). */
import { h } from '../../core/dom.js';
import { runRounds } from '../rounds.js';
import { pick, sample, shuffle } from '../util.js';

const WORDS = {
  A: ['apple', '🍎'], B: ['ball', '⚽'], C: ['cat', '🐱'], D: ['dog', '🐶'], E: ['egg', '🥚'], F: ['fish', '🐟'], G: ['goat', '🐐'], H: ['hat', '🎩'],
  I: ['ice cream', '🍦'], J: ['juice', '🧃'], K: ['kite', '🪁'], L: ['lion', '🦁'], M: ['moon', '🌙'], N: ['nose', '👃'], O: ['orange', '🍊'], P: ['pig', '🐷'],
  Q: ['queen', '👑'], R: ['rabbit', '🐰'], S: ['sun', '☀️'], T: ['tiger', '🐯'], U: ['umbrella', '☂️'], V: ['violin', '🎻'], W: ['watermelon', '🍉'],
  Y: ['yarn', '🧶'], Z: ['zebra', '🦓'],
};
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

export default function mount(host, ctx) {
  const easy = ctx.band === 'prek';
  return runRounds(host, ctx, {
    total: 10,
    next(i) {
      if (i % 2 === 0) {
        const L = pick(Object.keys(WORDS));
        const [word, emoji] = WORDS[L];
        const letters = easy ? 'ABCDEFGHIJKLMNOP'.split('') : LETTERS;
        return {
          prompt: `What letter does "${word}" start with?`, speak: `${word}. What letter does ${word} start with?`,
          visual: h('div', { class: 'big-visual' }, h('div', { class: 'objects', role: 'img', 'aria-label': word }, h('span', {}, emoji))),
          choices: shuffle([L, ...sample(letters.filter((x) => x !== L), 3)]).map((x) => ({ label: x, value: x })),
          answer: L,
          explain: `${word[0].toUpperCase() + word.slice(1)} starts with ${L}, the sound at the very beginning.`,
        };
      }
      const L = pick(LETTERS);
      const upperQ = Math.random() < 0.5;
      const ask = upperQ ? L : L.toLowerCase();
      const ans = upperQ ? L.toLowerCase() : L;
      return {
        prompt: upperQ ? `Find the small letter that matches ${ask}.` : `Find the capital letter that matches ${ask}.`,
        speak: `Find the ${upperQ ? 'small' : 'capital'} letter that matches ${L}.`,
        visual: h('div', { class: 'big-letter', 'aria-hidden': 'true' }, ask),
        choices: shuffle([ans, ...sample(LETTERS.filter((x) => x !== L).map((x) => (upperQ ? x.toLowerCase() : x)), 3)]).map((x) => ({ label: x, value: x })),
        answer: ans,
        explain: `${L} and ${L.toLowerCase()} are the same letter.`,
      };
    },
  });
}
