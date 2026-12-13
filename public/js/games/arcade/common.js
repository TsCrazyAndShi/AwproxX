/* Shared helpers for the built-in browser games. */
import { h } from '../../core/dom.js';
import { local } from '../../core/storage.js';

export const best = {
  get: (id) => local.get(`game.best.${id}`, 0),
  /** Saves a new best score if it beats the old one. Returns true when it did. */
  submit(id, score) {
    if (score > best.get(id)) { local.set(`game.best.${id}`, score); return true; }
    return false;
  },
};

/** Standard game frame: title bar with score, best and a restart button. */
export function frame({ title, onRestart, extra = null }) {
  const score = h('span', { class: 'bg-score mono' }, '0');
  const bestEl = h('span', { class: 'bg-best mono' }, '0');
  const stage = h('div', { class: 'bg-stage' });
  const msg = h('div', { class: 'bg-msg', hidden: true });
  const el = h(
    'div',
    { class: 'bg' },
    h('div', { class: 'bg-bar' }, h('strong', {}, title), h('span', { class: 'bg-stat' }, 'Score ', score), h('span', { class: 'bg-stat' }, 'Best ', bestEl), extra, h('button', { class: 'btn btn-sm', type: 'button', onclick: () => onRestart() }, 'Restart')),
    h('div', { class: 'bg-body' }, stage, msg),
  );
  return {
    el,
    stage,
    setScore(n) { score.textContent = String(n); },
    setBest(n) { bestEl.textContent = String(n); },
    message(text, sub = '') {
      msg.hidden = !text;
      msg.replaceChildren(h('div', { class: 'bg-msg-inner' }, h('strong', {}, text), sub ? h('span', { class: 'muted' }, sub) : null, h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => onRestart() }, 'Play again')));
    },
    clearMessage() { msg.hidden = true; },
  };
}

export function listen(target, type, fn, opts) {
  target.addEventListener(type, fn, opts);
  return () => target.removeEventListener(type, fn, opts);
}

/** Swipe detector for touch screens. */
export function swipes(el, cb) {
  let sx = 0;
  let sy = 0;
  const down = (e) => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; };
  const up = (e) => {
    const t = e.changedTouches[0];
    const dx = t.clientX - sx;
    const dy = t.clientY - sy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
    cb(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
  };
  return [listen(el, 'touchstart', down, { passive: true }), listen(el, 'touchend', up, { passive: true })];
}

export const KEY_DIR = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right' };

export function rand(n) { return Math.floor(Math.random() * n); }
