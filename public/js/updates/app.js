/* /updates: the public update log. Staff write the posts in /admin. */
import { initTheme } from '../core/theme.js';
import { h } from '../core/dom.js';
import { get } from '../core/api.js';
import { auth } from '../core/auth.js';
import { logoEl } from '../core/brand.js';
import { renderMarkdown } from '../ai/markdown.js';
import { viewUrl } from '../core/views.js';
import { locale } from '../core/i18n.js';

if (viewUrl().searchParams.has('embed')) document.documentElement.classList.add('embed');
initTheme();
const root = document.getElementById('app');
const KIND = { feature: 'New', improvement: 'Better', fix: 'Fix', security: 'Security', notice: 'Notice' };
const when = (ms) => new Date(ms).toLocaleDateString(locale(), { year: 'numeric', month: 'long', day: 'numeric' });
let all = [];
let filter = 'all';

function entry(u) {
  const body = h('div', { class: 'ai-body up-body' });
  body.append(renderMarkdown(u.body));
  return h('article', { class: `up-item kind-${u.kind}` },
    h('div', { class: 'up-meta' }, h('span', { class: `up-kind ${u.kind}` }, KIND[u.kind] || u.kind), u.version ? h('span', { class: 'up-ver' }, `v${u.version}`) : null, u.pinned ? h('span', { class: 'up-pin' }, 'Pinned') : null, h('time', { datetime: new Date(u.createdAt).toISOString() }, when(u.createdAt))),
    h('h2', {}, u.title), body,
    h('div', { class: 'up-by dim' }, `Posted by ${u.authorName || 'the team'}${u.updatedAt ? `, edited ${when(u.updatedAt)}` : ''}`));
}

function paint(kinds) {
  const counts = { all: all.length };
  for (const u of all) counts[u.kind] = (counts[u.kind] || 0) + 1;
  const chips = ['all', ...kinds].filter((k) => counts[k]).map((k) => h('button', { class: 'up-chip', type: 'button', 'aria-pressed': String(filter === k), onclick: () => { filter = k; paint(kinds); } }, `${k === 'all' ? 'Everything' : KIND[k]} (${counts[k]})`));
  const shown = all.filter((u) => filter === 'all' || u.kind === filter);
  const staff = auth.user && auth.user.role && auth.user.role !== 'user';
  root.replaceChildren(h('div', { class: 'up' },
    h('header', { class: 'up-head' }, h('div', { class: 'ai-brand' }, logoEl(28), h('strong', {}, 'AWprox X')),
      h('nav', { class: 'up-nav', 'aria-label': 'Modes' }, h('a', { href: '/home' }, 'Home'), h('a', { href: '/awprox' }, 'Browser'), h('a', { href: '/', 'data-app': 'os' }, 'OS'), h('a', { href: '/cloud' }, 'Games'), h('a', { href: '/ai' }, 'AI'))),
    h('main', { class: 'up-main' },
      h('h1', {}, 'Update log'),
      h('p', { class: 'muted' }, 'What changed in AWprox X, newest first.'),
      staff ? h('p', {}, h('a', { class: 'btn btn-sm btn-primary', href: '/admin#updates' }, 'Write an update')) : null,
      h('div', { class: 'up-chips', role: 'group', 'aria-label': 'Filter by type' }, ...chips),
      h('div', { class: 'up-list' }, ...(shown.length ? shown.map(entry) : [h('p', { class: 'dim' }, 'Nothing here yet.')])))));
}

(async () => {
  try {
    auth.refresh();
    const r = await get('/api/updates');
    all = r.updates;
    paint(r.kinds);
    auth.refresh().then(() => paint(r.kinds));
  } catch (err) {
    root.replaceChildren(h('div', { class: 'boot-fallback', style: { flexDirection: 'column', gap: '0.6rem' } }, h('strong', {}, 'The update log could not load'), h('span', { class: 'muted' }, err.message), h('button', { class: 'btn btn-primary', onclick: () => location.reload() }, 'Reload')));
  }
})();
