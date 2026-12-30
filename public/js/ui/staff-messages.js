/* The home screen message card: one note or photo from the staff at a time. Click it for another at random. */
import { h, timeAgo } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get } from '../core/api.js';
import { prefs } from '../core/prefs.js';

const ROLE = { owner: 'Owner', coowner: 'Co-owner', admin: 'Admin', team: 'Team' };
const HIDE_KEY = 'awx.sm.hidden';

function ensureCss() {
  if (document.querySelector('link[data-awx-sm]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = new URL('../../css/staff-messages.css', import.meta.url).href; l.dataset.awxSm = '1';
  document.head.append(l);
}
const sessionHidden = () => { try { return sessionStorage.getItem(HIDE_KEY) === '1'; } catch { return false; } };

/** @param {{variant?: 'float'|'inline'}} options  `float` for the desktop, `inline` for pages. */
export function staffMessageCard({ variant = 'inline' } = {}) {
  ensureCss();
  const main = h('button', { class: 'sm-main', type: 'button', 'aria-label': 'Show another staff message' });
  const close = h('button', { class: 'sm-close', type: 'button', 'aria-label': 'Hide staff messages for now', onclick: () => { try { sessionStorage.setItem(HIDE_KEY, '1'); } catch { /* storage blocked */ } el.hidden = true; } }, icon('x'));
  const el = h('section', { class: `sm-card ${variant}`, 'aria-label': 'Message from the staff', 'aria-live': 'polite', hidden: true }, main, close);
  let current = null;
  let count = 0;
  let busy = false;

  function paint(m) {
    current = m;
    el.dataset.role = m.by.role;
    const ours = m.by.role === 'team' ? 'yes' : null; // the tips AWprox comes with (server/home-messages.js), not what staff wrote
    const photo = m.photo ? h('img', { class: 'sm-photo', src: m.photo, alt: `Photo from ${m.by.name}`, decoding: 'async' }) : null;
    main.replaceChildren(
      h('span', { class: 'sm-head' }, h('span', { class: 'sm-role' }, ROLE[m.by.role] || 'Staff'), h('strong', { class: 'sm-name', translate: ours }, m.by.name), h('span', { class: 'sm-time' }, timeAgo(m.at))),
      ...(photo ? [photo] : []),
      ...(m.text ? [h('span', { class: 'sm-text', dir: 'auto', translate: ours }, m.text)] : []),
      h('span', { class: 'sm-next' }, icon('refresh'), count > 1 ? 'Click for another' : 'From the staff'),
    );
    main.classList.remove('sm-in');
    void main.offsetWidth; // restart the fade
    main.classList.add('sm-in');
    el.hidden = sessionHidden() || !prefs.get('events.messages');
  }

  async function next() {
    if (busy) return;
    busy = true;
    try {
      const r = await get(`/api/home/message${current ? `?not=${encodeURIComponent(current.id)}` : ''}`, { timeout: 8000 });
      count = r.count;
      if (!r.enabled || !r.message) { current = null; el.hidden = true; return; }
      if (r.message.photo) { const pre = new Image(); pre.src = r.message.photo; await pre.decode().catch(() => {}); }
      paint(r.message);
    } catch { /* the card is optional: the page carries on without it */ } finally { busy = false; }
  }

  main.addEventListener('click', next);
  const onLive = (e) => {
    const d = e.detail;
    if (d.type === 'new') { count++; if (prefs.get('events.messages') && !sessionHidden()) paint(d.message); }
    else if (d.type === 'gone') { count = Math.max(0, count - 1); if (current?.id === d.id) { current = null; next(); } }
  };
  const onSite = (e) => { if (e.detail?.messages === false) el.hidden = true; else if (e.detail?.messages && !current) next(); };
  const off = prefs.on('change:events.messages', () => { if (!prefs.get('events.messages')) el.hidden = true; else if (current) paint(current); else next(); });
  window.addEventListener('awx:message', onLive);
  window.addEventListener('awx:site', onSite);
  if (prefs.get('events.messages') && !sessionHidden()) next();
  return { el, next, destroy() { off?.(); window.removeEventListener('awx:message', onLive); window.removeEventListener('awx:site', onSite); } };
}
