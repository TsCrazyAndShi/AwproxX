/* The open conversation: header, message list, typing line and composer. */
import { h, mount, timeAgo } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { contextMenu, toast, confirmDialog } from '../core/ui.js';
import { createComposer } from './composer.js';
import { messageEl, dayLabel } from './ui-message.js';
import { groupDialog } from './ui-group.js';
import { reportDialog } from './ui-dialogs.js';
import { userTags } from '../ui/account.js';

export function createThread(chat, calls, { onBack }) {
  const composer = createComposer(chat, () => chat.convs.get(chat.activeId));
  const head = h('header', { class: 'thread-head' });
  const scroller = h('div', { class: 'thread-scroll', role: 'log', 'aria-label': 'Messages' });
  const typingEl = h('div', { class: 'typing-line', 'aria-live': 'polite' });
  const body = h('div', { class: 'thread-body' }, scroller, typingEl, composer.el);
  const empty = h('div', { class: 'pb-empty thread-empty' }, icon('message'), h('p', {}, 'Pick a conversation, or start a new one.'));
  const el = h('section', { class: 'thread' }, head, body, empty);
  let shownId = null;

  const startCall = (video) => calls.start(chat.activeId, video).catch((e) => toast('Could not start the call', { body: e.message, type: 'err' }));

  function menu(conv, anchor) {
    const other = conv.type === 'dm' ? conv.members.find((m) => m.userId !== chat.me.id) : null;
    const r = anchor.getBoundingClientRect();
    contextMenu([
      conv.type === 'group' ? { label: 'Group settings', icon: 'settings', onClick: () => groupDialog(chat, conv.id) } : null,
      { label: conv.muted ? 'Unmute' : 'Mute notifications', icon: conv.muted ? 'bell' : 'bell-off', onClick: () => chat.mute(conv.id, !conv.muted).catch((e) => toast('Could not change', { body: e.message, type: 'err' })) },
      other ? { label: 'Block this person', icon: 'ban', danger: true, onClick: async () => { if (await confirmDialog({ title: `Block ${other.user?.displayName || 'this person'}?`, body: 'They will not be able to message or call you.', confirmText: 'Block', danger: true })) { await chat.block(other.userId).catch((e) => toast('Could not block', { body: e.message, type: 'err' })); toast('Blocked', { type: 'ok' }); } } } : null,
      other ? { label: 'Report this person', icon: 'flag', onClick: () => reportDialog(chat, { conversationId: conv.id, userId: other.userId }) } : null,
    ].filter(Boolean), { x: r.right - 200, y: r.bottom + 4 });
  }

  function paintHead(conv) {
    const other = conv.type === 'dm' ? conv.members.find((m) => m.userId !== chat.me.id) : null;
    const typers = chat.typingIn(conv.id).filter((id) => id !== chat.me.id).map((id) => chat.nameOf(id));
    const sub = other ? (chat.isOnline(other.userId) ? 'Online' : chat.presence.get(other.userId)?.lastSeenAt ? `Last seen ${timeAgo(chat.presence.get(other.userId).lastSeenAt)}` : 'Offline') : `${conv.members.length} members`;
    const canCall = !calls.active && !(conv.perms?.call === 'admins' && conv.role === 'member');
    const infoBtn = h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'aria-label': 'Conversation options', onclick: (e) => menu(conv, e.currentTarget) }, icon('more-v'));
    mount(head, h('button', { class: 'btn btn-icon btn-ghost thread-back', type: 'button', 'aria-label': 'Back to conversations', onclick: onBack }, icon('arrow-left')),
      h('div', { class: 'grow' }, h('strong', { class: 'truncate' }, conv.name, userTags(other?.user)), h('div', { class: 'dim thread-sub' }, typers.length ? `${typers.join(', ')} typing...` : sub)),
      h('button', { class: 'btn btn-icon btn-ghost', type: 'button', disabled: !canCall, 'aria-label': 'Voice call', 'data-tip': 'Voice call', onclick: () => startCall(false) }, icon('phone')),
      h('button', { class: 'btn btn-icon btn-ghost', type: 'button', disabled: !canCall, 'aria-label': 'Video call', 'data-tip': 'Video call', onclick: () => startCall(true) }, icon('video')), infoBtn);
    typingEl.textContent = typers.length ? `${typers.join(', ')} ${typers.length > 1 ? 'are' : 'is'} typing...` : '';
  }

  function paint() {
    const conv = chat.convs.get(chat.activeId);
    empty.hidden = Boolean(conv); head.hidden = body.hidden = !conv;
    el.classList.toggle('has-conv', Boolean(conv));
    if (!conv) { shownId = null; return; }
    paintHead(conv);
    const msgs = chat.messages(conv.id);
    const nearBottom = shownId !== conv.id || scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
    const prevH = scroller.scrollHeight;
    const other = conv.type === 'dm' ? conv.members.find((m) => m.userId !== chat.me.id) : null;
    const lastMine = [...msgs].reverse().find((m) => m.senderId === chat.me.id);
    let day = '';
    const nodes = [];
    if (chat.more.get(conv.id)) nodes.push(h('button', { class: 'btn btn-sm center-btn', type: 'button', onclick: () => chat.loadMore(conv.id).catch(() => {}) }, 'Load earlier messages'));
    msgs.forEach((m, i) => {
      const d = dayLabel(m.createdAt);
      if (d !== day) { day = d; nodes.push(h('div', { class: 'day-sep' }, d)); }
      nodes.push(messageEl(m, { chat, conv, seen: Boolean(other && lastMine?.id === m.id && other.lastReadId && other.lastReadId >= m.id), showName: conv.type === 'group' && msgs[i - 1]?.senderId !== m.senderId }));
    });
    if (!msgs.length) nodes.push(h('p', { class: 'dim center' }, 'No messages yet. Say hello!'));
    mount(scroller, ...nodes);
    if (nearBottom) scroller.scrollTop = scroller.scrollHeight; else scroller.scrollTop += scroller.scrollHeight - prevH;
    if (shownId !== conv.id) { shownId = conv.id; composer.paint(); composer.focus(); }
  }

  const off = chat.on('change', paint);
  paint();
  return { el, paint, destroy() { off(); composer.cancel(); } };
}
