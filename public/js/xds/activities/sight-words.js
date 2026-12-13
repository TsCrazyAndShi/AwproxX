/* Sight Words: flashcards and a word-finding game (Pre-K, K-2). */
import { h, mount } from '../../core/dom.js';
import { runRounds, starsEl } from '../rounds.js';
import { canSpeak, sample, shuffle, speak } from '../util.js';

const PRE = 'a and away big blue can come down find for funny go help here I in is it jump little look make me my not one play red run said see the three to two up we where yellow you'.split(' ');
const PRIMER = 'all am are at ate be black brown but came did do eat four get good have he into like must new no now on our out please pretty ran ride saw say she so soon that there they this too under want was well went what white who will with yes'.split(' ');

export default function mountActivity(host, ctx) {
  const list = ctx.band === 'prek' ? PRE : [...PRE, ...PRIMER];
  let game = null;
  const body = h('div');
  const say = (w) => speak(w, { lang: 'en-US', rate: 0.8 });

  function cards() {
    game?.destroy(); game = null;
    const deck = sample(list, 10); const total = deck.length; let firstTime = 0; const seen = new Set();
    const paint = () => {
      if (!deck.length) {
        const res = ctx.record(firstTime, total);
        mount(body, h('div', { class: 'round-done' }, starsEl(res.stars), h('h2', {}, `${firstTime} of ${total} on the first look`), h('p', { class: 'muted' }, 'Words you practiced will come back next time.'),
          h('div', { class: 'row-wrap' }, h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: cards }, 'New cards'), h('a', { class: 'btn btn-lg', href: `#/grade/${ctx.band}` }, 'More activities'))));
        return;
      }
      const w = deck[0];
      mount(body, h('div', { class: 'flash' },
        h('p', { class: 'muted' }, `${total - deck.length} of ${total} learned`),
        h('div', { class: 'flash-word', lang: 'en' }, w),
        canSpeak() ? h('button', { class: 'btn', type: 'button', onclick: () => say(w) }, '🔊 Hear it') : h('p', { class: 'fine' }, 'Your browser cannot read aloud. Say the word out loud yourself.'),
        h('div', { class: 'row-wrap' },
          h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => { if (!seen.has(w)) firstTime++; deck.shift(); paint(); } }, 'I know it'),
          h('button', { class: 'btn btn-lg', type: 'button', onclick: () => { seen.add(w); deck.push(deck.shift()); paint(); } }, 'Practice again'))));
      if (canSpeak()) say(w);
    };
    paint();
  }
  function find() {
    game = runRounds(mount(body), ctx, { total: 10, next() {
      const [w, ...others] = sample(list, 4);
      return { prompt: `Tap the word "${w}"`, speak: w, choices: shuffle([w, ...others]).map((x) => ({ label: x, value: x })), answer: w, explain: `That word is "${w}".` };
    } });
  }
  const tab = (label, fn) => h('button', { class: 'btn', type: 'button', onclick: fn }, label);
  mount(host, h('div', { class: 'tool-row' }, tab('Flashcards', cards), tab('Find the word', find)), body);
  cards();
  return { destroy() { game?.destroy(); } };
}
