/* Admin views. Each takes (call, done) and returns an element; done(promise, message) runs an action and refreshes. */
import { h } from '../core/dom.js';
import { formatDuration, formatBytes, timeAgo } from '../core/dom.js';
import { staffViews } from './views-staff.js';
import { serverViews } from './views-server.js';
import { abuseView } from './views-abuse.js';
import { messagesView } from './views-messages.js';
import { broadcastView, auditView } from './views-tools.js';
import { siteView, tagsView, appsView } from './views-owner.js';
import { keysView } from './views-api.js';

const stat = (label, value, sub) => h('div', { class: 'card adm-stat' }, h('span', { class: 'dim' }, label), h('strong', {}, String(value ?? '-')), sub ? h('span', { class: 'dim' }, sub) : null);
const table = (cols, rows, empty) => (rows.length
  ? h('div', { class: 'adm-table-wrap' }, h('table', { class: 'table' }, h('thead', {}, h('tr', {}, cols.map(([l]) => h('th', {}, l)))), h('tbody', {}, rows.map((r) => h('tr', {}, cols.map(([, fn]) => h('td', {}, fn(r))))))))
  : h('p', { class: 'dim' }, empty));
const section = (title, ...body) => h('section', { class: 'adm-section' }, h('h2', {}, title), ...body);
const btn = (label, fn, cls = '') => h('button', { class: `btn btn-sm ${cls}`, type: 'button', onclick: fn }, label);
const dash = (v) => (v === undefined || v === null || v === '' ? '-' : String(v));
const short = (id) => dash(id).slice(0, 10);

export const VIEWS = {
  async overview(call, done) {
    const o = await call('/overview');
    return h('div', {},
      h('div', { class: 'adm-grid' }, stat('Accounts', o.users, `${o.guests} guest sessions`), stat('Open reports', o.openReports), stat('Uptime', formatDuration(o.server.uptimeSeconds)), stat('Memory', formatBytes(o.server.memoryMb * 1048576), `Node ${o.server.node}`), stat('Database', o.server.db)),
      h('p', { class: 'dim' }, `You are signed in as ${({ user: 'a member', admin: 'an admin', coowner: 'a co-owner', owner: 'the owner' })[o.you.role]}. ${o.you.role === 'admin' ? 'Manage people on Users' : 'Manage people on Users and Staff and roles'}, chat reports on Reports, and what is new on Updates${o.you.role === 'owner' ? '. Server shows how this server is running.' : '.'}`));
  },
  ...staffViews,
  ...serverViews,
  abuse: abuseView,
  messages: messagesView,
  broadcast: broadcastView,
  audit: auditView,
  site: siteView,
  tags: tagsView,
  keys: keysView,
  apps: appsView,
  async reports(call, done) {
    const { reports } = await call('/reports');
    const who = (u) => h('span', { translate: 'no' }, u ? u.displayName || u.username || 'user' : '-');
    return section('Open reports', table([['When', (r) => timeAgo(r.createdAt)], ['Reason', (r) => h('div', {}, h('strong', {}, r.reason), r.details ? h('div', { class: 'dim', translate: 'no' }, r.details) : null)], ['Reporter', (r) => who(r.reporter)], ['About', (r) => (r.messageId ? 'A message' : who(r.target))],
      ['', (r) => h('div', { class: 'row-actions' }, btn('Dismiss', () => done(call(`/reports/${r.id}/resolve`, { method: 'POST', body: { action: 'none', resolution: 'Dismissed' } }), 'Report closed')), r.messageId ? btn('Delete message', () => done(call(`/reports/${r.id}/resolve`, { method: 'POST', body: { action: 'delete_message', resolution: 'Message removed' } }), 'Message deleted'), 'btn-danger') : null, btn('Suspend user 24h', () => done(call(`/reports/${r.id}/resolve`, { method: 'POST', body: { action: 'ban_24h', resolution: 'User suspended' } }), 'User suspended'), 'btn-danger'))]], reports, 'No open reports.'));
  },
};
