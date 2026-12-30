/* Staff screens: Broadcast and the audit log. */
import { h, timeAgo, downloadBlob } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/ui.js';
import { locale } from '../core/i18n.js';

const ROLE = { owner: 'Owner', coowner: 'Co-owner', admin: 'Admin' };
const section = (title, ...body) => h('section', { class: 'adm-section' }, h('h2', {}, title), ...body);

export async function broadcastView(call, done) {
  const { announcement } = await call('/effects');
  const text = h('textarea', { class: 'input', rows: 2, maxlength: 200, placeholder: 'Shown at the top of every open page, right away.', 'aria-label': 'Announcement' });
  const tone = h('select', { class: 'select', 'aria-label': 'Style' }, [['info', 'Normal'], ['warn', 'Warning'], ['party', 'Party']].map(([v, l]) => h('option', { value: v }, l)));
  const minutes = h('select', { class: 'select', 'aria-label': 'How long' }, [[2, '2 minutes'], [10, '10 minutes'], [30, '30 minutes'], [60, '1 hour']].map(([v, l]) => h('option', { value: v, selected: v === 10 }, l)));
  const send = () => { if (!text.value.trim()) { toast('Write the announcement first', { type: 'warn', timeout: 2200 }); return; } done(call('/announce', { method: 'POST', body: { text: text.value.trim(), tone: tone.value, minutes: Number(minutes.value) } }), 'Announced to everyone'); };
  return h('div', {},
    announcement ? section('Live now', h('div', { class: 'card stack-sm' }, h('strong', { translate: 'no' }, announcement.text), h('span', { class: 'dim' }, `${ROLE[announcement.by.role] || ''} ${announcement.by.name} · ends ${new Date(announcement.endsAt).toLocaleTimeString(locale())}`), h('div', {}, h('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: () => done(call('/announce', { method: 'DELETE' }), 'Announcement removed') }, 'Take it down')))) : null,
    section('New announcement', h('div', { class: 'card stack-sm' }, text, h('div', { class: 'row', style: { gap: '.5rem', flexWrap: 'wrap' } }, tone, minutes, h('button', { class: 'btn btn-primary', type: 'button', onclick: send }, icon('send'), 'Send to everyone')))));
}

const ACTIONS = [['', 'Everything'], ['effect.start', 'Effects'], ['announce', 'Announcements'], ['message.post', 'Messages'], ['message.photo', 'Photos'], ['message.delete', 'Deleted messages'], ['user.suspend', 'Suspensions'], ['user.kick', 'Kicks'], ['user.warn', 'Warnings'], ['user.mute', 'Mutes'], ['user.role', 'Role changes'], ['user.reset_link', 'Reset links'], ['report.resolve', 'Reports'], ['update.post', 'Updates'], ['site.change', 'Site controls'], ['keys.create', 'New API keys']];

export async function auditView(call, _done, ctx) {
  const list = h('tbody', {});
  let last = 0;
  let filter = '';
  const more = h('button', { class: 'btn btn-sm', type: 'button', onclick: () => load(false).catch((e) => toast('Could not load', { body: e.message, type: 'err' })) }, 'Load more');
  const scopeEl = h('p', { class: 'dim' });
  async function load(reset) {
    if (reset) { last = 0; list.replaceChildren(); }
    const r = await call(`/audit?limit=60${last ? `&before=${last}` : ''}${filter ? `&action=${encodeURIComponent(filter)}` : ''}`);
    scopeEl.textContent = r.scope === 'mine' ? "Your own actions. Co-owners and owners can see everyone's." : 'Every staff action on this server.';
    for (const e of r.entries) list.append(h('tr', {}, h('td', { title: new Date(e.createdAt).toLocaleString(locale()) }, timeAgo(e.createdAt)), h('td', {}, h('strong', { translate: 'no' }, e.actorName), h('div', { class: 'dim' }, `${ROLE[e.actorRole] || e.actorRole}${e.viaKey ? ', API key' : ''}`)), h('td', {}, h('code', {}, e.action)), h('td', { translate: 'no' }, e.target || '-'), h('td', { class: 'adm-detail' }, e.detail || '-')));
    if (r.entries.length) last = r.entries[r.entries.length - 1].createdAt;
    more.hidden = r.entries.length < 60;
    if (reset && !r.entries.length) list.append(h('tr', {}, h('td', { colspan: 5, class: 'dim' }, 'Nothing here yet.')));
  }
  await load(true);
  const pick = h('select', { class: 'select', 'aria-label': 'Filter by action', onchange: () => { filter = pick.value; load(true).catch((e) => toast('Could not load', { body: e.message, type: 'err' })); } }, ACTIONS.map(([v, l]) => h('option', { value: v }, l)));
  const exportBtn = ctx.you.role === 'owner' ? h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => {
    try {
      const key = sessionStorage.getItem('awx.adminKey');
      const res = await fetch('/api/admin/audit.csv', { headers: key ? { 'x-admin-key': key } : {} });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      downloadBlob(await res.blob(), 'awprox-audit.csv');
    } catch (e) { toast('Could not export', { body: e.message, type: 'err' }); }
  } }, icon('download'), 'Export CSV') : null;
  return h('div', {}, h('div', { class: 'row', style: { gap: '.6rem', flexWrap: 'wrap', marginBottom: '.6rem' } }, pick, exportBtn), scopeEl,
    h('div', { class: 'adm-table-wrap' }, h('table', { class: 'table' }, h('thead', {}, h('tr', {}, ['When', 'Who', 'Action', 'On', 'Details'].map((x) => h('th', {}, x)))), list)), h('div', { style: { marginTop: '.6rem' } }, more));
}
