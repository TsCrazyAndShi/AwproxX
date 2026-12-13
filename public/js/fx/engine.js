/* Runs "admin abuse" events in this page. Every event ends by itself, the viewer can stop it, it never strobes, and the
 * panic key clears everything at once. Everyone gets events, even on devices that ask for less motion. Epilepsy mode is
 * the way out: it blocks every event on this device. */
import { prefs } from '../core/prefs.js';
import { SCREEN, centerOrigin } from './screen.js';
import { startParticles, PARTICLE_KINDS } from './particles.js';
import { startDvd, startShout, startSpotlight } from './extras.js';
import { startSeasonal, SEASONAL_KINDS } from './seasonal.js';
import { startSound, HAS_SOUND } from './sound.js';

const ROLE = { owner: 'Owner', coowner: 'Co-owner', admin: 'Admin' };
const running = new Map(); // id -> { fx, endsAt, timer, stop }
let stage = null;
let pill = null;
let ticker = 0;
let paused = false;

function ensureCss() {
  if (document.querySelector('link[data-awx-fx]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = new URL('../../css/fx.css', import.meta.url).href; l.dataset.awxFx = '1';
  document.head.append(l);
}
function ensureStage() {
  if (stage?.isConnected) return stage;
  stage = document.createElement('div');
  stage.className = 'awx-fx-stage';
  stage.setAttribute('aria-hidden', 'true');
  document.documentElement.append(stage); // outside <body>, so a flipped or filtered page never moves it
  return stage;
}

function launch(fx) {
  const s = ensureStage();
  let off;
  if (SCREEN[fx.type]) { centerOrigin(); off = SCREEN[fx.type].start(s); }
  else if (PARTICLE_KINDS.includes(fx.type)) off = startParticles(s, fx.type, fx.text);
  else if (fx.type === 'dvd') off = startDvd(s);
  else if (fx.type === 'shout') off = startShout(s, fx.text, `${ROLE[fx.by.role] || 'Staff'} ${fx.by.name}`);
  else if (fx.type === 'spotlight') off = startSpotlight(s);
  else if (SEASONAL_KINDS.includes(fx.type)) off = startSeasonal(s, fx.type);
  else return () => {};
  const quiet = prefs.get('events.sound') && HAS_SOUND.has(fx.type) ? startSound(fx.type) : null;
  return () => { try { off?.(); } finally { quiet?.(); } };
}

function show(entry) {
  if (entry.stop || paused) return;
  try { entry.stop = launch(entry.fx); } catch (err) { console.warn('Event could not start', err); }
}
function hide(entry) { try { entry.stop?.(); } catch { /* keep going */ } entry.stop = null; }

function paintPill() {
  const list = [...running.values()];
  if (!list.length || paused) { pill?.remove(); pill = null; clearInterval(ticker); ticker = 0; return; }
  if (!pill) {
    pill = document.createElement('div');
    pill.className = 'awx-fx-pill';
    pill.setAttribute('role', 'status');
    const text = document.createElement('span');
    const stopBtn = document.createElement('button');
    stopBtn.type = 'button'; stopBtn.textContent = 'Stop'; stopBtn.title = 'Stop this for me';
    stopBtn.onclick = () => stopAll();
    const safe = document.createElement('button');
    safe.type = 'button'; safe.textContent = 'Epilepsy mode'; safe.title = 'Turn on Epilepsy mode: no admin events on this device, and a calmer site (change it in Settings)';
    safe.onclick = () => prefs.set('events.epilepsy', true);
    pill.append(text, stopBtn, safe);
    document.documentElement.append(pill);
    ticker = setInterval(paintPill, 1000);
  }
  const first = list[list.length - 1];
  const secs = Math.max(0, Math.ceil((first.endsAt - Date.now()) / 1000));
  const span = pill.firstChild;
  span.replaceChildren();
  const b = document.createElement('b');
  b.textContent = first.fx.label;
  span.append(`${ROLE[first.fx.by.role] || 'Staff'} ${first.fx.by.name} used `, b, ` · ${secs}s${list.length > 1 ? ` · +${list.length - 1} more` : ''}`);
}

/** Starts an event sent by the server. */
export function play(fx) {
  if (prefs.get('events.epilepsy') || running.has(fx.id) || !(fx.remainingMs > 0)) return;
  ensureCss();
  const entry = { fx, endsAt: Date.now() + fx.remainingMs, stop: null };
  entry.timer = setTimeout(() => stop(fx.id), fx.remainingMs);
  running.set(fx.id, entry);
  show(entry);
  paintPill();
}

export function stop(id) {
  const entry = running.get(id);
  if (!entry) return;
  clearTimeout(entry.timer);
  hide(entry);
  running.delete(id);
  paintPill();
  if (!running.size) { document.body.style.transformOrigin = ''; stage?.remove(); stage = null; }
}
export function stopAll() { for (const id of [...running.keys()]) stop(id); }
export const activeCount = () => running.size;

// The panic key must leave nothing on screen, and nothing playing.
window.addEventListener('awx:panic', (e) => {
  paused = Boolean(e.detail?.hidden);
  for (const entry of running.values()) { if (paused) hide(entry); else show(entry); }
  paintPill();
});
prefs.on('change:events.epilepsy', (on) => { if (on) stopAll(); });
