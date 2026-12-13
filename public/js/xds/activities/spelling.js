/* Spelling Bee: hear the word, read the sentence, type the spelling (K-8). */
import { h } from '../../core/dom.js';
import { runRounds } from '../rounds.js';
import { canSpeak, sample, speak } from '../util.js';
import WORDS from '../spelling-words.js';

export default function mount(host, ctx) {
  const list = WORDS[ctx.band] || WORDS['35'];
  let deck = [];
  return runRounds(host, ctx, {
    total: 10,
    next(i) {
      if (i === 0) deck = sample(list, 10);
      const [word, sentence] = deck[i];
      const talk = canSpeak();
      const line = sentence.replace('___', '_____');
      return {
        prompt: talk ? 'Listen, then spell the word.' : 'Read the sentence, then spell the missing word.',
        speak: `${word}. ${sentence.replace('___', word)}`,
        visual: h('div', { class: 'spell-sentence' }, line),
        answer: word, inputMode: 'text', placeholder: 'Type the word',
        check: (v) => v.trim().toLowerCase() === word.toLowerCase(),
        hint: `It has ${word.length} letters and starts with "${word[0]}".`,
        explain: `${word[0].toUpperCase() + word.slice(1)} is spelled ${word.toUpperCase().split('').join('-')}.`,
      };
    },
  });
}
