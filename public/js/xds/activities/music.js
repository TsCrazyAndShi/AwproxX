/* Music Keys: a playable piano and an echo game (all grades). */
import { h, mount } from '../../core/dom.js';
import { starsEl } from '../rounds.js';
import { pick, sleep } from '../util.js';

const WHITE = [['C', 261.63, 'a'], ['D', 293.66, 's'], ['E', 329.63, 'd'], ['F', 349.23, 'f'], ['G', 392.0, 'g'], ['A', 440.0, 'h'], ['B', 493.88, 'j'], ['C', 523.25, 'k']];
const BLACK = [['C♯', 277.18, 'w', 1], ['D♯', 311.13, 'e', 2], ['F♯', 369.99, 't', 4], ['G♯', 415.3, 'y', 5], ['A♯', 466.16, 'u', 6]];

export default function mountActivity(host, ctx) {
  const maxLen = { prek: 4, k2: 5, 35: 6, 68: 8, 912: 8 }[ctx.band] || 5;
  const useBlack = ctx.band === '68' || ctx.band === '912';
  let audio = null; let busy = false; let seq = []; let pos = 0; let best = 0; let echo = false; let gone = false;
  const keys = [...WHITE.map((k, i) => ({ name: k[0], f: k[1], key: k[2], idx: i, black: false })), ...(useBlack ? BLACK.map((k) => ({ name: k[0], f: k[1], key: k[2], idx: k[3], black: true })) : [])];
  const status = h('p', { class: 'round-fb', role: 'status', 'aria-live': 'polite' }, 'Press the keys to play. Use the keyboard letters A to K too.');
  const els = new Map();

  function tone(f) {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const o = audio.createOscillator(); const gain = audio.createGain();
    o.type = 'triangle'; o.frequency.value = f; o.connect(gain); gain.connect(audio.destination);
    const t = audio.currentTime; gain.gain.setValueAtTime(0.0001, t); gain.gain.exponentialRampToValueAtTime(0.4, t + 0.02); gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.start(t); o.stop(t + 0.75);
  }
  const lit = (k, on) => els.get(k)?.classList.toggle('lit', on);
  async function playKey(k, show = true) { tone(k.f); if (show) { lit(k, true); await sleep(220); lit(k, false); } }

  async function nextRound() {
    busy = true; pos = 0;
    seq.push(pick(keys));
    status.textContent = `Listen... (${seq.length} note${seq.length > 1 ? 's' : ''})`;
    await sleep(500);
    for (const k of seq) { if (gone) return; await playKey(k); await sleep(150); }
    status.textContent = 'Your turn! Play the notes back.'; busy = false;
  }
  function press(k) {
    if (busy) return;
    playKey(k);
    if (!echo) return;
    if (k === seq[pos]) {
      pos++;
      if (pos === seq.length) {
        best = Math.max(best, seq.length);
        if (seq.length >= maxLen) { finish(true); return; }
        status.textContent = 'Great! Get ready for a longer one...'; busy = true; setTimeout(() => !gone && nextRound(), 800);
      }
    } else finish(false);
  }
  function finish(won) {
    echo = false; busy = true;
    const res = ctx.record(best, maxLen);
    mount(result, h('div', { class: 'round-done' }, starsEl(res.stars), h('h2', {}, won ? 'You copied them all!' : `You remembered ${best} note${best === 1 ? '' : 's'}`), h('p', { class: 'muted' }, `The longest pattern in this level is ${maxLen} notes.`),
      h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => { mount(result); startEcho(); } }, 'Play again')));
    busy = false; status.textContent = 'Free play is on. Press any key.';
  }
  function startEcho() { echo = true; seq = []; best = 0; nextRound(); }

  const wrap = h('div', { class: 'piano', role: 'group', 'aria-label': 'Piano keys' });
  for (const k of keys) {
    const b = h('button', { type: 'button', class: `pkey ${k.black ? 'black' : 'white'}`, style: k.black ? { left: `calc(${(k.idx / 8) * 100}% - 1.4rem)` } : null, 'aria-label': `${k.name}`, onpointerdown: (e) => { e.preventDefault(); press(k); } }, h('span', {}, k.key.toUpperCase()));
    els.set(k, b); wrap.append(b);
  }
  const onKey = (e) => { if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return; const k = keys.find((x) => x.key === e.key.toLowerCase()); if (k) press(k); };
  document.addEventListener('keydown', onKey);
  const result = h('div');
  mount(host, h('div', { class: 'tool-row' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { mount(result); startEcho(); } }, 'Play the echo game'), h('span', { class: 'muted' }, `Copy up to ${maxLen} notes in a row.`)), wrap, status, result);
  return { destroy() { gone = true; document.removeEventListener('keydown', onKey); audio?.close?.(); } };
}
