/* Effects with their own elements: the bouncing logo, giant shouted text and the flashlight. None of them block clicks. */
import { logoEl } from '../core/brand.js';

export function startDvd(stage) {
  const el = document.createElement('div');
  el.className = 'awx-fx-dvd';
  const label = document.createElement('strong');
  label.textContent = 'AWprox';
  el.append(logoEl(46), label);
  stage.append(el);
  let x = Math.random() * Math.max(1, innerWidth - 190);
  let y = Math.random() * Math.max(1, innerHeight - 90);
  let vx = 170; let vy = 130; let hue = 0;
  let last = performance.now();
  let raf = requestAnimationFrame(function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const w = el.offsetWidth; const h = el.offsetHeight;
    x += vx * dt; y += vy * dt;
    let hits = 0;
    if (x <= 0 || x + w >= innerWidth) { vx = -vx; x = Math.max(0, Math.min(x, innerWidth - w)); hits++; }
    if (y <= 0 || y + h >= innerHeight) { vy = -vy; y = Math.max(0, Math.min(y, innerHeight - h)); hits++; }
    if (hits) { hue = (hue + 67) % 360; el.style.filter = `hue-rotate(${hue}deg)`; }
    if (hits === 2) { el.classList.remove('corner'); void el.offsetWidth; el.classList.add('corner'); } // it finally hit the corner
    el.style.transform = `translate(${x}px, ${y}px)`;
    raf = requestAnimationFrame(frame);
  });
  return () => { cancelAnimationFrame(raf); el.remove(); };
}

export function startShout(stage, text, by) {
  const el = document.createElement('div');
  el.className = 'awx-fx-shout';
  const words = document.createElement('div');
  words.className = 'awx-fx-shout-text';
  words.textContent = text; // always text, never HTML
  const who = document.createElement('div');
  who.className = 'awx-fx-shout-by';
  who.textContent = by;
  el.append(words, who);
  stage.append(el);
  return () => el.remove();
}

export function startSpotlight(stage) {
  const el = document.createElement('div');
  el.className = 'awx-fx-spot';
  stage.append(el);
  let lastMove = 0;
  const place = (x, y) => { el.style.setProperty('--x', `${x}px`); el.style.setProperty('--y', `${y}px`); };
  const move = (e) => { lastMove = performance.now(); place(e.clientX, e.clientY); };
  addEventListener('pointermove', move, { passive: true });
  place(innerWidth / 2, innerHeight / 2);
  // The pointer cannot be seen over an embedded page, so the light wanders by itself until it moves again.
  let raf = requestAnimationFrame(function frame(now) {
    if (now - lastMove > 1500) place(innerWidth * (0.5 + Math.sin(now / 1900) * 0.36), innerHeight * (0.5 + Math.cos(now / 1400) * 0.32));
    raf = requestAnimationFrame(frame);
  });
  return () => { cancelAnimationFrame(raf); removeEventListener('pointermove', move); el.remove(); };
}
