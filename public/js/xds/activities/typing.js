/* Typing Lab: type a short passage and see your speed and accuracy (Grades 3-12). */
import { h, mount } from '../../core/dom.js';
import { starsEl } from '../rounds.js';
import { pick } from '../util.js';

const TEXTS = {
  35: ['The little robot rolled across the room and picked up a red ball.', 'Every morning the baker puts fresh bread in the window.', 'We planted seeds in the garden and watered them each day.', 'A friendly dolphin jumped out of the waves near our boat.'],
  68: ['Practice makes progress, so type slowly at first and let your speed grow naturally over time.', 'The museum opened a new exhibit about space, and visitors lined up to see the model of a rocket.', 'When you read carefully and check your work, you catch small mistakes before they become big ones.', 'A good team listens to every idea, shares the work fairly and celebrates progress together.'],
  912: ['Accuracy matters more than speed; a fast typist who makes many errors spends extra time correcting them.', 'The committee reviewed the proposal, weighed the evidence and decided to fund the project for two years.', 'Strong writers revise their drafts, cut unnecessary words and choose precise verbs to make each sentence clear.', 'Digital citizenship means protecting your privacy, respecting other people and thinking before you post.'],
};

export default function mountActivity(host, ctx) {
  const list = TEXTS[ctx.band] || TEXTS['35'];
  let target = ''; let started = 0; let finished = false;
  const view = h('div', { class: 'type-text', 'aria-hidden': 'true' });
  const input = h('textarea', { class: 'type-input', rows: 3, 'aria-label': 'Type the passage here', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: 'Start typing here. The timer starts with your first key.', onpaste: (e) => e.preventDefault() });
  const live = h('p', { class: 'fine center', 'aria-live': 'off' });
  const box = h('div');

  function paint() {
    const typed = input.value;
    view.replaceChildren(...[...target].map((ch, i) => h('span', { class: i < typed.length ? (typed[i] === ch ? 'ok' : 'bad') : i === typed.length ? 'cur' : '' }, ch)));
  }
  function stats() {
    const typed = input.value; let ok = 0;
    for (let i = 0; i < target.length; i++) if (typed[i] === target[i]) ok++;
    const min = Math.max((Date.now() - started) / 60000, 1 / 600);
    return { ok, wpm: Math.round(ok / 5 / min) };
  }
  function start() {
    target = pick(list); started = 0; finished = false; input.value = ''; input.disabled = false;
    mount(box, view, input, live); paint(); live.textContent = ''; input.focus();
  }
  input.addEventListener('input', () => {
    if (finished) return;
    if (!started) started = Date.now();
    if (input.value.length > target.length) input.value = input.value.slice(0, target.length);
    paint();
    const s = stats(); live.textContent = `${s.wpm} words per minute`;
    if (input.value.length >= target.length) {
      finished = true; input.disabled = true;
      const res = ctx.record(s.ok, target.length);
      mount(box, h('div', { class: 'round-done' }, starsEl(res.stars), h('h2', {}, `${s.wpm} words per minute`), h('p', { class: 'muted' }, `${Math.round((s.ok / target.length) * 100)}% accurate (${s.ok} of ${target.length} characters). Stars come from accuracy.`),
        h('div', { class: 'row-wrap' }, h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: start }, 'New passage'), h('a', { class: 'btn btn-lg', href: `#/grade/${ctx.band}` }, 'More activities'))));
    }
  });
  mount(host, box);
  start();
  return { destroy() {} };
}
