/* One chat message: bubble, attachment, status and actions. All text goes in as text nodes. */
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { formatBytes, formatDuration, copyText } from '../core/dom.js';
import { contextMenu, toast, confirmDialog, promptDialog } from '../core/ui.js';
import { locale } from '../core/theme.js';
import { reportDialog } from './ui-dialogs.js';
import { userTags } from '../ui/account.js';

export const clock = (ts) => new Date(ts).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
export const dayLabel = (ts) => { const d = new Date(ts); const t = new Date(); const y = new Date(t.getTime() - 864e5); const same = (a, b) => a.toDateString() === b.toDateString(); return same(d, t) ? 'Today' : same(d, y) ? 'Yesterday' : d.toLocaleDateString(locale(), { weekday: 'long', month: 'short', day: 'numeric' }); };

function attachmentEl(a) {
  if (!a) return null;
  if (a.kind === 'voice') return h('div', { class: 'msg-voice' }, h('audio', { controls: true, preload: 'none', src: a.url, 'aria-label': 'Voice message' }), h('span', { class: 'dim' }, formatDuration((a.durationMs || 0) / 1000)));
  if (/^image\/(png|jpe?g|gif|webp)$/.test(a.mime)) return h('a', { href: a.url, target: '_blank', rel: 'noopener', class: 'msg-img' }, h('img', { src: a.url, alt: a.name, loading: 'lazy' }));
  return h('a', { class: 'msg-file', href: a.url, download: a.name }, icon('file'), h('span', { class: 'grow truncate' }, a.name), h('span', { class: 'dim' }, formatBytes(a.size)));
}

/** @param {object} m message @param {object} ctx { chat, conv, seen: boolean, showName: boolean } */
export function messageEl(m, { chat, conv, seen, showName }) {
  const mine = m.senderId === chat.me.id;
  const deleted = m.deleted || m.type === 'deleted';
  const body = deleted ? h('em', { class: 'dim' }, 'This message was deleted') : [m.body ? h('div', { class: 'msg-text', translate: m.type === 'system' ? 'yes' : null }, m.body) : null, attachmentEl(m.attachment)];
  const el = h('div', { class: `msg ${mine ? 'mine' : ''}`, 'data-id': m.id },
    h('div', { class: 'bubble' }, showName && !mine && m.senderId ? h('div', { class: 'msg-name', translate: chat.userOf(m.senderId) ? 'no' : null }, chat.nameOf(m.senderId), userTags(chat.userOf(m.senderId))) : null, body,
      h('div', { class: 'msg-meta' }, clock(m.createdAt), m.editedAt && !deleted ? ' · edited' : '', mine && seen ? ' · Seen' : '')));
  if (!deleted) el.addEventListener('contextmenu', (e) => { e.preventDefault(); menu(e.clientX, e.clientY); });
  const more = h('button', { class: 'msg-more', type: 'button', 'aria-label': 'Message actions', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); menu(r.left, r.bottom); } }, icon('more-v'));
  if (!deleted) el.querySelector('.bubble').append(more);
  function menu(x, y) {
    contextMenu([
      m.body ? { label: 'Copy text', icon: 'copy', onClick: () => copyText(m.body).then(() => toast('Copied', { type: 'ok', timeout: 1500 })) } : null,
      mine && m.type === 'text' ? { label: 'Edit', icon: 'edit', onClick: async () => { const v = await promptDialog({ title: 'Edit message', value: m.body, okText: 'Save' }); if (v && v.trim() && v !== m.body) chat.edit(m.id, v.trim()).catch((e) => toast('Could not edit', { body: e.message, type: 'err' })); } } : null,
      mine ? { label: 'Delete', icon: 'trash', danger: true, onClick: async () => { if (await confirmDialog({ title: 'Delete this message?', body: 'It will be removed for everyone.', confirmText: 'Delete', danger: true })) chat.remove(m.id).catch((e) => toast('Could not delete', { body: e.message, type: 'err' })); } } : null,
      !mine ? { label: 'Report message', icon: 'flag', onClick: () => reportDialog(chat, { conversationId: conv.id, messageId: m.id, userId: m.senderId }) } : null,
    ].filter(Boolean), { x, y });
  }
  return el;
}
