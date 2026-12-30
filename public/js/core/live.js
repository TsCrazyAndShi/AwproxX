/* Connects this page to live staff events: effects, announcements, new home messages, site changes and personal notices.
 * It starts after the page is idle so it never slows the proxy down, and the app works normally if it cannot connect. */
import { connectNamespace } from './socket.js';
import { auth } from './auth.js';
import { h } from './dom.js';
import { modal, toast } from './ui.js';
import { viewUrl } from './views.js';

const ROLE = { owner: 'Owner', coowner: 'Co-owner', admin: 'Admin' };
const fx = () => import('../fx/engine.js');
let banner = null;
let socket = null;
let starting = null;

function ensureCss() {
  if (document.querySelector('link[data-awx-fx]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = new URL('../../css/fx.css', import.meta.url).href; l.dataset.awxFx = '1';
  document.head.append(l);
}

// The release this page runs, read from its own address (/v/<version>/js/...). Empty when versions are off.
const RELEASE = (import.meta.url.match(/\/v\/([^/]+)\/js\//) || [])[1] || '';

/** After an update the server runs a new release while this page still runs the old one, so offer a reload. */
function offerReload() {
  if (document.querySelector('.awx-update')) return;
  ensureCss();
  const el = h('div', { class: 'awx-banner info awx-update', role: 'status' },
    h('div', { class: 'awx-banner-text' }, 'AWprox X was updated. Reload to use the new version.'),
    h('button', { type: 'button', class: 'awx-banner-act', onclick: () => location.reload() }, 'Reload'),
    h('button', { type: 'button', 'aria-label': 'Close', onclick: () => el.remove() }, '×'));
  document.documentElement.append(el);
}

const dismissed = () => { try { return sessionStorage.getItem('awx.banner.closed') || ''; } catch { return ''; } };
function clearBanner() { clearTimeout(banner?.timer); banner?.el.remove(); banner = null; }
function showBanner(a) {
  if (!a || !(a.remainingMs > 0) || dismissed() === a.id) return;
  ensureCss();
  clearBanner();
  const el = h('div', { class: `awx-banner ${a.tone || 'info'}`, role: 'status' },
    h('div', { class: 'awx-banner-text' }, a.text, h('span', { class: 'awx-banner-by' }, `${ROLE[a.by?.role] || 'Staff'} ${a.by?.name || ''}`)),
    h('button', { type: 'button', 'aria-label': 'Close announcement', onclick: () => { try { sessionStorage.setItem('awx.banner.closed', a.id); } catch { /* storage blocked */ } clearBanner(); } }, '×'));
  document.documentElement.append(el);
  banner = { el, id: a.id, timer: setTimeout(clearBanner, a.remainingMs) };
}

function showWarning(w) {
  modal(h('div', { class: 'stack-sm' }, h('p', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }, translate: 'no' }, w.text), h('p', { class: 'dim' }, `From ${w.by}`)), {
    title: 'A message from staff',
    dismissible: false,
    actions: [{ label: 'OK', primary: true, onClick: () => { socket?.emit('warning:ack', w.id); } }],
  });
}

const announceMessage = (type, detail) => window.dispatchEvent(new CustomEvent('awx:message', { detail: { type, ...detail } }));

function onSite(site) {
  window.dispatchEvent(new CustomEvent('awx:site', { detail: site }));
  // Maintenance started: anyone who is not staff goes to the maintenance page.
  if (site.maintenance && !['owner', 'coowner', 'admin'].includes(auth.user?.role) && !viewUrl().pathname.startsWith('/admin')) location.reload();
}

/** Opens the connection once. Only the top page of a tab should call this, so an OS with many app windows uses one socket. */
export function startLive() {
  if (!starting) starting = open().catch((err) => { starting = null; throw err; });
  return starting;
}

async function open() {
  socket = await connectNamespace('/live', { reconnectionDelayMax: 15000 });
  socket.on('state', async (s) => {
    if (RELEASE && s.version && s.version !== RELEASE) offerReload();
    showBanner(s.announcement);
    if (s.site) window.dispatchEvent(new CustomEvent('awx:site', { detail: s.site }));
    if (s.effects?.length) { const m = await fx(); s.effects.forEach(m.play); }
  });
  socket.on('effect:start', async (e) => (await fx()).play(e));
  socket.on('effect:stop', async ({ id }) => (await fx()).stop(id));
  socket.on('announce', showBanner);
  socket.on('announce:clear', () => clearBanner());
  socket.on('message:new', (message) => announceMessage('new', { message }));
  socket.on('message:gone', ({ id }) => announceMessage('gone', { id }));
  socket.on('site', onSite);
  socket.on('warning', showWarning);
  socket.on('me', () => { auth.refresh().catch(() => {}); });
  socket.on('kick', (k) => {
    toast(k.suspended ? 'Your account was suspended' : 'You were signed out by staff', { body: `By ${k.by}`, type: 'warn', timeout: 2400 });
    setTimeout(() => location.reload(), 1600);
  });
  return socket;
}
