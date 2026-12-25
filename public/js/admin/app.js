/* /admin: operator console. Works for signed-in administrators, or with the server's admin key (kept for this tab only). */
import { h, mount } from '../core/dom.js';
import { initTheme } from '../core/theme.js';
import { enableTooltips, toast } from '../core/ui.js';
import { auth } from '../core/auth.js';
import { api } from '../core/api.js';
import { openAuthDialog } from '../ui/account.js';
import { icon } from '../core/icons.js';
import { VIEWS } from './views.js';
import { PANELS, menuFor, canViewAs } from './menu.js';
import { viewUrl, inPlace, go } from '../core/views.js';

const here = viewUrl(); // the console may be open in place at the XDS address (core/views.js)
if (here.searchParams.has('embed')) document.documentElement.classList.add('embed');
initTheme();
enableTooltips();
const root = document.getElementById('app');
let tab = location.hash.slice(1) || 'overview';
const embedded = here.searchParams.has('embed');
let viewAs = here.searchParams.get('as') || ''; // the owner looking at a lower rank's panel
const REFRESHING = new Set(['overview', 'server']); // screens with forms are never re-drawn while someone is typing
let timer = 0; let state = 'checking';

const keyHeader = () => { const k = sessionStorage.getItem('awx.adminKey'); return k ? { 'x-admin-key': k } : {}; };
export const call = (path, opts = {}) => api(`/api/admin${path}`, { ...opts, headers: { ...keyHeader(), ...(opts.headers || {}) } });
export const done = (p, msg) => p.then(() => { toast(msg, { type: 'ok', timeout: 1800 }); render(); }).catch((e) => toast('Action failed', { body: e.message, type: 'err' }));

/** Opens the public update log: inside AWprox OS as its Updates window, otherwise in place of this console. */
export function openUpdateLog() {
  if (embedded && window.parent !== window) { window.parent.postMessage({ type: 'awx:open-app', app: 'updates' }, location.origin); return; }
  go('/updates');
}

/** Opens another staff panel or tool. Inside the OS it opens its own window; in a normal tab it switches this one. */
export function openPanel(as, view) {
  if (embedded && window.parent !== window) { window.parent.postMessage({ type: 'awx:open-staff', as, view }, location.origin); return; }
  viewAs = as || '';
  tab = view || 'overview';
  const q = new URLSearchParams(location.search);
  if (viewAs) q.set('as', viewAs); else q.delete('as');
  if (!inPlace()) history.replaceState(null, '', `${location.pathname}${q.toString() ? `?${q}` : ''}#${tab}`); // in place, the address stays the XDS one
  render();
}

async function render() {
  let you = null;
  let groups = [];
  let body;
  try {
    you = (await call('/overview')).you; // who is signed in decides which menu they get
    if (viewAs && !canViewAs(you.role, viewAs)) viewAs = '';
    groups = menuFor(viewAs || you.role);
    if (!groups.some((g) => g.items.some((i) => i.id === tab))) tab = 'overview';
    body = await VIEWS[tab](call, done, { you, viewAs, embedded, open: openPanel });
    state = 'ok';
  } catch (e) { state = e.status === 403 || e.status === 401 || e.code === 'key_locked' ? 'denied' : 'error'; body = deniedOrError(e); }
  if (!you) { mount(root, h('div', { class: 'adm' }, h('div', { class: 'adm-head' }, h('h1', {}, 'AWprox X staff')), body)); return; }
  const panel = PANELS[viewAs || you.role] || PANELS.admin;
  const current = groups.flatMap((g) => g.items).find((i) => i.id === tab);
  const nav = groups.map((g) => h('div', { class: 'adm-group' }, g.label ? h('div', { class: 'adm-group-label' }, g.label) : null,
    ...g.items.map((i) => h('button', { class: 'adm-nav', type: 'button', 'aria-current': i.id === tab ? 'page' : 'false', onclick: () => { tab = i.id; location.hash = i.id; render(); } }, icon(i.icon), h('span', {}, i.label)))));
  const tile = h('span', { class: 'adm-tile', style: { background: `linear-gradient(145deg, ${panel.colors[0]}, ${panel.colors[1]})` } }, icon('shield-check'));
  mount(root, h('div', { class: 'adm has-side', style: { '--panel': panel.colors[0] } },
    h('aside', { class: 'adm-side', 'aria-label': `${panel.title} menu` }, h('div', { class: 'adm-panel' }, tile, h('div', {}, h('strong', {}, panel.title), h('div', { class: 'dim' }, panel.blurb))), h('nav', { class: 'adm-nav-list' }, ...nav),
      h('div', { class: 'adm-side-foot' }, h('a', { href: '/', 'data-app': 'updates', onclick: (e) => { e.preventDefault(); openUpdateLog(); } }, 'Update log'), h('a', { class: 'adm-os-link', href: '/', 'data-app': 'os' }, 'AWprox OS'))),
    h('main', { class: 'adm-main' }, h('div', { class: 'adm-title' }, h('h1', {}, current?.label || 'Overview'), h('span', { class: 'chip' }, panel.tag)),
      viewAs ? h('div', { class: 'notice adm-viewas' }, icon('eye'), h('div', { class: 'grow' }, `You are looking at the ${panel.title}. You still have your ${PANELS[you.role].tag} permissions.`), h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openPanel('', 'apps') }, `Back to ${PANELS[you.role].title}`)) : null,
      body)));
}

function deniedOrError(e) {
  if (state !== 'denied') return h('div', { class: 'notice err' }, `Could not load this page: ${e.message}`);
  const key = h('input', { class: 'input', type: 'password', placeholder: 'Admin key', 'aria-label': 'Admin key', autocomplete: 'off', pattern: '[\\x20-\\xff]*', title: 'It has a character that no key can have. Copy it again.' });
  return h('div', { class: 'card stack-sm' }, h('h2', {}, 'Administrator access needed'), h('p', { class: 'muted' }, 'Sign in with an administrator account, or enter an admin key. The key is kept in this tab only.'),
    sessionStorage.getItem('awx.adminKey') ? h('div', { class: 'notice err', role: 'alert' }, e.message) : null,
    h('div', { class: 'row' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => { await openAuthDialog(); render(); } }, 'Sign in')),
    h('form', { class: 'adm-key', onsubmit: (ev) => { ev.preventDefault(); sessionStorage.setItem('awx.adminKey', key.value); render(); } }, key, h('button', { class: 'btn', type: 'submit' }, 'Use key')));
}

auth.refresh().finally(() => {
  render();
  timer = setInterval(() => { if (state === 'ok' && REFRESHING.has(tab) && !document.hidden && !document.querySelector('.modal')) render(); }, 6000);
});
window.addEventListener('beforeunload', () => clearInterval(timer));
