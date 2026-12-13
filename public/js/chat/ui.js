/* The Messenger: conversation list on the left, the open conversation on the right. */
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/ui.js';
import { prefs } from '../core/prefs.js';
import { avatarEl } from '../ui/account.js';
import { ChatClient } from './client.js';
import './client-people.js';
import { CallManager } from './calls.js';
import { createThread } from './ui-thread.js';
import { createCallUI } from './ui-call.js';
import { newChatDialog } from './ui-dialogs.js';
import { clock } from './ui-message.js';

const preview = (c, me) => {
  const m = c.lastMessage;
  if (!m) return 'No messages yet';
  const who = m.senderId === me ? 'You: ' : c.type === 'group' ? '' : '';
  return `${who}${m.deleted ? 'Message deleted' : m.body || (m.attachment?.kind === 'voice' ? 'Voice message' : m.attachment ? `File: ${m.attachment.name}` : '')}`;
};

function blip() {
  try { const a = new (window.AudioContext || window.webkitAudioContext)(); const o = a.createOscillator(); const g = a.createGain(); o.frequency.value = 660; o.connect(g); g.connect(a.destination); g.gain.setValueAtTime(0.0001, a.currentTime); g.gain.exponentialRampToValueAtTime(0.12, a.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + 0.25); o.start(); o.stop(a.currentTime + 0.3); setTimeout(() => a.close(), 500); } catch { /* sound is optional */ }
}

/** @param {HTMLElement} root @param {{ me: object, onUnread?: (n:number)=>void, notify?: (o:object)=>void }} opts */
export async function createMessenger(root, { me, onUnread, notify }) {
  const chat = new ChatClient(me);
  const list = h('div', { class: 'conv-list', role: 'list' });
  const filter = h('input', { class: 'input', type: 'search', placeholder: 'Search conversations', 'aria-label': 'Search conversations', oninput: () => paintList() });
  const status = h('div', { class: 'msgr-status', hidden: true });
  let thread = null; let calls = null; let callUI = null;

  const openConv = async (id) => { el.classList.add('show-thread'); try { await chat.open(id); } catch (e) { toast('Could not open the conversation', { body: e.message, type: 'err' }); } };
  function paintList() {
    const q = filter.value.trim().toLowerCase();
    const items = chat.list.filter((c) => !q || c.name.toLowerCase().includes(q));
    mount(list, items.length ? items.map((c) => {
      const other = c.type === 'dm' ? c.members.find((m) => m.userId !== me.id) : null;
      return h('button', { class: `conv ${c.id === chat.activeId ? 'on' : ''}`, type: 'button', role: 'listitem', onclick: () => openConv(c.id) },
        avatarEl(other?.user || { displayName: c.name }, { size: '' }), other && chat.isOnline(other.userId) ? h('span', { class: 'dot ok conv-dot', title: 'Online' }) : null,
        h('div', { class: 'grow' }, h('div', { class: 'conv-top' }, h('strong', { class: 'truncate' }, c.name), h('span', { class: 'dim conv-time' }, c.lastMessage ? clock(c.lastMessage.createdAt) : '')),
          h('div', { class: 'conv-sub' }, h('span', { class: 'dim truncate' }, chat.typingIn(c.id).length ? 'typing...' : preview(c, me.id)), c.muted ? icon('bell-off') : null, c.unread && !c.muted ? h('span', { class: 'unread' }, c.unread > 99 ? '99+' : c.unread) : null)));
    }) : h('div', { class: 'pb-empty' }, icon('message'), h('p', {}, q ? 'No matching conversations.' : 'No conversations yet. Start one with the + button.')));
    status.hidden = chat.status === 'online';
    status.textContent = chat.status === 'offline' ? 'Reconnecting to the server...' : 'Connecting...';
    onUnread?.(chat.unread);
  }

  const el = h('div', { class: 'msgr' },
    h('aside', { class: 'msgr-side' },
      h('div', { class: 'msgr-head' }, h('strong', { class: 'grow' }, 'Messages'), h('button', { class: 'btn btn-icon btn-primary', type: 'button', 'aria-label': 'New conversation', 'data-tip': 'New conversation', onclick: async () => { const id = await newChatDialog(chat); if (id) openConv(id); } }, icon('plus'))),
      h('div', { class: 'msgr-search' }, filter), status, list));
  root.append(el);

  try { await chat.start(); } catch (e) { mount(root, h('div', { class: 'pb-empty' }, icon('wifi-off'), h('p', {}, `Messenger could not connect: ${e.message}`))); throw e; }
  calls = new CallManager(chat);
  thread = createThread(chat, calls, { onBack: () => { el.classList.remove('show-thread'); chat.activeId = null; chat.emit('change'); } });
  el.append(thread.el);
  callUI = createCallUI(chat, calls, el);
  chat.on('change', paintList);
  chat.on('status', paintList);
  chat.on('message', (m, { mine, viewing }) => {
    const c = chat.convs.get(m.conversationId);
    if (mine || viewing || c?.muted) return;
    if (prefs.get('chat.sounds')) blip();
    if (prefs.get('chat.notifications')) notify?.({ title: chat.nameOf(m.senderId), body: (m.body || 'Sent an attachment').slice(0, 120), appId: 'messenger', onClick: () => openConv(m.conversationId) });
  });
  calls.on('incoming', (d) => { if (prefs.get('chat.sounds')) blip(); notify?.({ title: `${d.from.displayName} is calling`, body: d.video ? 'Video call' : 'Voice call', appId: 'messenger', silent: Boolean(d.silent) }); });
  paintList();
  return {
    open: openConv, chat,
    destroy() { calls.leave?.(); callUI.destroy(); thread.destroy(); chat.stop(); el.remove(); },
  };
}
