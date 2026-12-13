/* Round-based practice: multiple choice or typed answers, feedback after every question, stars at the end. */
import { h, mount } from '../core/dom.js';
import { speak, stopSpeaking, canSpeak } from './util.js';
import { store } from './store.js';

const CHEERS = ['Nice work!', 'You got it!', 'Great job!', 'Correct!', 'Well done!', 'Super!'];
const TRIES = ['Not quite.', 'Good try!', 'Almost!', 'Keep going!'];
const any = (a) => a[Math.floor(Math.random() * a.length)];

export const starsEl = (n) => h('span', { class: 'stars', role: 'img', 'aria-label': `${n} out of 3 stars` }, [1, 2, 3].map((k) => h('span', { class: `star ${k <= n ? 'on' : ''}`, 'aria-hidden': 'true' }, '★')));

/**
 * q = { prompt, visual?, choices?: [{label,value}|string], answer, answerLabel?, explain?, hint?, speak?,
 *       check?(text)=>bool, inputMode?, placeholder? }   (no choices = a typed answer)
 */
export function runRounds(host, ctx, { total = 10, next } = {}) {
  let i = 0; let correct = 0; let answered = false; let q = null; let dead = false;
  const root = h('div', { class: 'round' });
  mount(host, root);

  function show() {
    if (dead) return;
    if (i >= total) { finish(); return; }
    answered = false;
    q = next(i);
    const choices = q.choices?.map((c) => (typeof c === 'object' ? c : { label: String(c), value: c }));
    const fb = h('div', { class: 'round-fb', role: 'status', 'aria-live': 'polite' });
    const nextBtn = h('button', { class: 'btn btn-primary btn-lg', type: 'button', hidden: true, onclick: () => { i++; show(); } }, i + 1 === total ? 'See my results' : 'Next');
    const settle = (ok) => {
      answered = true;
      if (ok) correct++;
      mount(fb, h('strong', { class: ok ? 'ok' : 'no' }, ok ? any(CHEERS) : any(TRIES)), ok ? null : ` The answer is ${q.answerLabel ?? q.answer}.`, q.explain ? h('div', { class: 'round-why' }, q.explain) : null);
      nextBtn.hidden = false;
      nextBtn.focus();
      scoreEl.textContent = `${correct} correct`;
    };
    const scoreEl = h('span', { class: 'round-score' }, `${correct} correct`);
    const bar = h('div', { class: 'round-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': i }, h('span', { style: { width: `${(i / total) * 100}%` } }));
    let answerArea;
    if (choices) {
      answerArea = h('div', { class: `choices n${choices.length}` }, choices.map((c, k) => h('button', {
        class: 'choice', type: 'button', 'data-k': k + 1,
        onclick: (e) => {
          if (answered) return;
          const ok = c.value === q.answer;
          e.currentTarget.classList.add(ok ? 'right' : 'wrong');
          answerArea.querySelectorAll('.choice').forEach((b, bi) => { b.disabled = true; if (choices[bi].value === q.answer) b.classList.add('right'); });
          settle(ok);
        },
      }, h('span', { class: 'choice-key', 'aria-hidden': 'true' }, k + 1), h('span', { class: 'choice-label' }, c.label))));
    } else {
      const input = h('input', { class: 'answer-input', type: 'text', inputmode: q.inputMode || 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': 'Your answer', placeholder: q.placeholder || 'Type your answer' });
      answerArea = h('form', { class: 'answer-form', onsubmit: (e) => {
        e.preventDefault();
        const v = input.value.trim();
        if (answered || !v) return;
        input.disabled = true;
        settle(q.check ? q.check(v) : v.toLowerCase() === String(q.answer).toLowerCase());
      } }, input, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Check'));
      setTimeout(() => input.focus(), 30);
    }
    const hintEl = q.hint ? h('div', { class: 'round-hint' }, h('button', { class: 'btn btn-sm', type: 'button', onclick: (e) => { e.currentTarget.replaceWith(h('span', { class: 'hint-text' }, `Hint: ${q.hint}`)); } }, 'Need a hint?')) : null;
    const listen = (q.speak && canSpeak()) || (store.a11y.read && canSpeak())
      ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', 'aria-label': 'Read aloud', onclick: () => speak(q.speak || (typeof q.prompt === 'string' ? q.prompt : '')) }, '🔊 Hear it') : null;
    mount(root,
      h('div', { class: 'round-top' }, h('span', { class: 'round-count' }, `Question ${i + 1} of ${total}`), bar, scoreEl),
      h('div', { class: 'round-q' }, q.visual || null, h('div', { class: 'round-prompt' }, q.prompt), listen),
      answerArea, hintEl, fb, h('div', { class: 'round-nav' }, nextBtn));
    if (store.a11y.read && canSpeak()) speak(q.speak || (typeof q.prompt === 'string' ? q.prompt : ''));
  }

  function finish() {
    stopSpeaking();
    const res = ctx.record(correct, total);
    const line = res.score >= 95 ? 'Outstanding! That was nearly perfect.' : res.score >= 80 ? 'Great work! You really know this.' : res.score >= 60 ? 'Good effort. A little more practice will help.' : 'Every try helps you learn. Want another round?';
    mount(root, h('div', { class: 'round-done' }, starsEl(res.stars), h('h2', {}, `${correct} out of ${total}`), h('p', { class: 'muted' }, line), res.isBest ? h('p', { class: 'best' }, 'New best score!') : null,
      h('div', { class: 'row-wrap' }, h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => { i = 0; correct = 0; show(); } }, 'Play again'), h('a', { class: 'btn btn-lg', href: `#/grade/${ctx.band}` }, 'More activities'))));
  }

  const onKey = (e) => {
    if (answered || !q?.choices || e.altKey || e.ctrlKey || e.metaKey) return;
    const n = Number(e.key);
    if (n >= 1 && n <= q.choices.length) root.querySelector(`.choice[data-k="${n}"]`)?.click();
  };
  document.addEventListener('keydown', onKey);
  show();
  return { destroy() { dead = true; stopSpeaking(); document.removeEventListener('keydown', onKey); } };
}
