/* Read & Respond: a short passage, then questions about it (K-12). */
import { h, mount } from '../../core/dom.js';
import { runRounds } from '../rounds.js';
import { canSpeak, pick, shuffle, speak, stopSpeaking } from '../util.js';
import A from '../passages-a.js';
import B from '../passages-b.js';

const ALL = { ...A, ...B };

export default function mountActivity(host, ctx) {
  const list = ALL[ctx.band] || ALL['35'];
  const p = pick(list);
  const area = h('div');
  mount(host, h('article', { class: 'passage' }, h('h3', {}, p.title), h('p', {}, p.text),
    canSpeak() ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => speak(p.text) }, '🔊 Read it to me') : null), area);
  const game = runRounds(area, ctx, { total: p.qs.length, next(i) {
    const [question, right, wrongs, explain] = p.qs[i];
    return { prompt: question, choices: shuffle([right, ...wrongs]).map((c) => ({ label: c, value: c })), answer: right, explain };
  } });
  return { destroy() { stopSpeaking(); game.destroy(); } };
}
