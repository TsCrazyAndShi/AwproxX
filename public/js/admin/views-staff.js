/* Admin views for people, staff roles and the update log. Each takes (call, done) like the views in views.js. */
import { h, timeAgo } from '../core/dom.js';
import { modal, confirmDialog } from '../core/ui.js';
import { openUserTools } from './user-tools.js';
import { userTags } from '../ui/account.js';
import { openUpdateLog } from './app.js';

const LABEL = { user: 'Member', admin: 'Admin', coowner: 'Co-owner', owner: 'Owner' };
const KIND = { feature: 'New', improvement: 'Better', fix: 'Fix', security: 'Security', notice: 'Notice' };
const btn = (label, fn, cls = '') => h('button', { class: `btn btn-sm ${cls}`, type: 'button', onclick: fn }, label);
const table = (cols, rows, empty) => (rows.length
  ? h('div', { class: 'adm-table-wrap' }, h('table', { class: 'table' }, h('thead', {}, h('tr', {}, cols.map(([l]) => h('th', {}, l)))), h('tbody', {}, rows.map((r) => h('tr', {}, cols.map(([, fn]) => h('td', {}, fn(r))))))))
  : h('p', { class: 'dim' }, empty));
const section = (title, ...body) => h('section', { class: 'adm-section' }, h('h2', {}, title), ...body);

const roleChip = (role) => h('span', { class: `chip${role === 'owner' ? ' ok' : ''}` }, LABEL[role] || role);

/** A role picker for people the viewer outranks; a plain label for everyone else. */
function roleCell(u, you, call, done) {
  if (!you.canManageRoles || !u.manageable || u.isGuest) return roleChip(u.role);
  const choices = [...new Set([u.role, ...you.grantable])];
  const select = h('select', { class: 'input', 'aria-label': `Role for ${u.username}`, onchange: () => done(call(`/users/${u.id}/role`, { method: 'PUT', body: { role: select.value } }), `${u.username} is now ${LABEL[select.value]}`) },
    choices.map((r) => h('option', { value: r, selected: r === u.role }, LABEL[r])));
  return select;
}

const peopleRows = (users, you, call, done) => table([
  ['User', (u) => h('div', {}, h('strong', { translate: 'no' }, u.displayName || u.username), ...userTags({ tags: u.tags }), h('div', { class: 'dim' }, `@${u.username}${u.isGuest ? ' (guest)' : ''}`))],
  ['Email', (u) => (u.email ? u.email : h('span', { class: 'dim' }, 'none'))],
  ['Role', (u) => roleCell(u, you, call, done)],
  ['Status', (u) => (u.bannedUntil > Date.now() ? h('span', { class: 'chip err' }, 'Suspended') : Number(u.mutedUntil) > Date.now() ? h('span', { class: 'chip warn' }, 'Muted') : h('span', { class: 'chip ok' }, 'Active'))],
  ['', (u) => (!u.manageable ? btn(u.taggable ? 'Tags and notes' : 'Notes', () => openUserTools(u, you, call, done)) : h('div', { class: 'row-actions' }, btn('Manage', () => openUserTools(u, you, call, done)), u.bannedUntil > Date.now()
    ? btn('Unsuspend', () => done(call(`/users/${u.id}/ban`, { method: 'DELETE' }), 'Unsuspended'))
    : btn('Suspend 24h', () => done(call(`/users/${u.id}/ban`, { method: 'POST', body: { hours: 24, reason: 'Suspended by staff' } }), 'Suspended'), 'btn-danger')))],
], users, 'No accounts yet.');

function composer({ call, done, kinds, existing }) {
  const title = h('input', { class: 'input', maxlength: 100, value: existing?.title || '', placeholder: 'Short headline' });
  const kind = h('select', { class: 'input' }, kinds.map((k) => h('option', { value: k, selected: k === (existing?.kind || 'improvement') }, KIND[k] || k)));
  const version = h('input', { class: 'input', maxlength: 20, value: existing?.version || '', placeholder: 'Optional, e.g. 1.5' });
  const pinned = h('input', { type: 'checkbox', checked: Boolean(existing?.pinned) });
  const body = h('textarea', { class: 'input', rows: 7, maxlength: 4000, placeholder: 'What changed? Plain text; **bold**, `code` and - lists work.' });
  body.value = existing?.body || '';
  const err = h('div', { class: 'error-text', hidden: true });
  const field = (label, el) => h('div', { class: 'field' }, h('label', {}, label), el);
  modal(h('div', { class: 'stack-sm' }, field('Headline', title), h('div', { class: 'row', style: { gap: '0.6rem' } }, field('Type', kind), field('Version', version)), field('Details', body), h('label', { class: 'row', style: { gap: '0.4rem' } }, pinned, 'Pin to the top'), err), {
    title: existing ? 'Edit update' : 'New update',
    width: 'min(34rem, 94vw)',
    actions: [{ label: 'Cancel' }, { label: existing ? 'Save' : 'Publish', primary: true, async onClick() {
      try {
        const payload = { title: title.value, body: body.value, kind: kind.value, version: version.value, pinned: pinned.checked };
        await (existing ? call(`/updates/${existing.id}`, { method: 'PATCH', body: payload }) : call('/updates', { method: 'POST', body: payload }));
        done(Promise.resolve(), existing ? 'Update saved' : 'Update published');
        return true;
      } catch (e) { err.textContent = e.message; err.hidden = false; return false; }
    } }],
  });
}

export const staffViews = {
  async users(call, done) {
    const { you } = await call('/overview');
    const list = h('div', {});
    const paint = async (q = '') => { const { users } = await call(`/users${q ? `?q=${encodeURIComponent(q)}` : ''}`); list.replaceChildren(peopleRows(users, you, call, done)); };
    let timer = 0;
    const search = h('input', { class: 'input', type: 'search', placeholder: 'Search by username or email', 'aria-label': 'Search accounts', style: { maxWidth: '22rem', marginBottom: '.6rem' }, oninput: () => { clearTimeout(timer); timer = setTimeout(() => paint(search.value.trim()).catch(() => {}), 220); } });
    await paint();
    return section('Accounts', search, list);
  },
  async staff(call, done) {
    const [{ users }, { you }] = await Promise.all([call('/users?staff=1'), call('/overview')]);
    return h('div', {},
      section('Staff', peopleRows(users, you, call, done)),
      h('div', { class: 'card stack-sm' }, h('h3', {}, 'How roles work'),
        h('ul', { class: 'muted' },
          h('li', {}, 'Admin: suspends members, handles reports and writes updates.'),
          h('li', {}, 'Co-owner: everything an admin does, plus giving or removing the admin role, and editing any update.'),
          h('li', {}, 'Owner: everything, plus giving or removing the co-owner role.'),
          h('li', {}, 'Nobody can change or suspend someone of the same or higher rank, or their own role.'),
          h('li', {}, 'No email is needed. To make an owner, or a new staff account, run on the server: npm run set-role -- username owner'))));
  },
  async updates(call, done) {
    const { updates, kinds } = await call('/updates');
    return section('Update log', h('div', { class: 'row', style: { marginBottom: '0.6rem', gap: '0.6rem' } }, btn('New update', () => composer({ call, done, kinds }), 'btn-primary'), h('a', { class: 'btn btn-sm', href: '/', 'data-app': 'updates', onclick: (e) => { e.preventDefault(); openUpdateLog(); } }, 'View public page')),
      table([['When', (u) => timeAgo(u.createdAt)], ['Type', (u) => h('span', { class: 'chip' }, KIND[u.kind] || u.kind)],
        ['Update', (u) => h('div', {}, h('strong', {}, u.pinned ? 'Pinned: ' : '', h('span', { translate: 'no' }, u.title)), u.version ? h('span', { class: 'dim' }, ` v${u.version}`) : null)], ['By', (u) => h('span', { translate: 'no' }, u.authorName || '-')],
        ['', (u) => (u.canEdit ? h('div', { class: 'row-actions' }, btn('Edit', () => composer({ call, done, kinds, existing: u })), btn('Delete', async () => { if (await confirmDialog({ title: 'Delete this update?', body: h('p', { class: 'muted', translate: 'no' }, u.title), confirmText: 'Delete', danger: true })) done(call(`/updates/${u.id}`, { method: 'DELETE' }), 'Update deleted'); }, 'btn-danger')) : '')]], updates, 'Nothing posted yet.'));
  },
};
