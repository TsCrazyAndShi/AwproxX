/* The Messenger: conversation list on the left, the open conversation on the right. */
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/ui.js';
import { prefs } from '../core/prefs.js';
import { auth } from '../core/auth.js';
import { avatarEl, userTags } from '../ui/account.js';
import { ChatClient } from './client.js';
import './client-people.js';
import { CallManager } from './calls.js';
import { createThread } from './ui-thread.js';
import { createCallUI } from './ui-call.js';
import { newChatDialog } from './ui-dialogs.js';
import { clock } from './ui-message.js';

const theirs = (text) => h('span', { translate: 'no' }, text);
const preview = (c, me) => {
  const m = c.lastMessage;
  if (!m) return 'No messages yet';
  const said = m.deleted ? 'Message deleted' : m.body ? (m.type === 'system' ? m.body : theirs(m.body)) : m.attachment?.kind === 'voice' ? 'Voice message' : m.attachment ? ['File: ', theirs(m.attachment.name)] : '';
  return m.senderId === me ? ['You: ', said] : said;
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
  const online = h('div', { class: 'msgr-online', hidden: true });
  let thread = null; let calls = null; let callUI = null;

  const openConv = async (id) => { el.classList.add('show-thread'); try { await chat.open(id); } catch (e) { toast('Could not open the conversation', { body: e.message, type: 'err' }); } };
  // "invisible" makes the server report you as offline to everyone you chat with.
  const hideBtn = h('button', { class: 'btn btn-icon', type: 'button', 'aria-label': 'Appear offline', onclick: async () => {
    hideBtn.disabled = true;
    try { await auth.updateProfile({ status: auth.user?.status === 'invisible' ? 'online' : 'invisible' }); } catch (e) { toast('Could not change your status', { body: e.message, type: 'err' }); } finally { hideBtn.disabled = false; }
  } });
  const paintHide = () => {
    const off = auth.user?.status === 'invisible';
    hideBtn.setAttribute('aria-pressed', String(off));
    hideBtn.dataset.tip = off ? 'You appear offline. Click to show as online' : 'Appear offline';
    mount(hideBtn, icon(off ? 'eye-off' : 'eye'));
  };
  paintHide();

  /** Everyone you share a conversation with who is online now; clicking one opens your direct chat. */
  function paintOnline() {
    const people = new Map();
    for (const c of chat.list) for (const m of c.members) if (m.userId !== me.id && chat.isOnline(m.userId)) people.set(m.userId, m.user);
    online.hidden = !people.size;
    mount(online, people.size ? [h('div', { class: 'msgr-online-label dim' }, 'Online now'), h('div', { class: 'msgr-online-row' }, [...people].map(([id, u]) =>
      h('button', { class: 'online-person', type: 'button', title: `Message ${u?.displayName || 'them'}`, onclick: async () => { try { openConv(await chat.openDm(id)); } catch (e) { toast('Could not open the chat', { body: e.message, type: 'err' }); } } },
        avatarEl(u), h('span', { class: 'dot ok' }), h('span', { class: 'truncate' }, u?.displayName || 'Someone'))))] : null);
  }

  function paintList() {
    paintOnline();
    const q = filter.value.trim().toLowerCase();
    const items = chat.list.filter((c) => !q || c.name.toLowerCase().includes(q));
    mount(list, items.length ? items.map((c) => {
      const other = c.type === 'dm' ? c.members.find((m) => m.userId !== me.id) : null;
      return h('button', { class: `conv ${c.id === chat.activeId ? 'on' : ''}`, type: 'button', role: 'listitem', onclick: () => openConv(c.id) },
        avatarEl(other?.user || { displayName: c.name }, { size: '' }), other && chat.isOnline(other.userId) ? h('span', { class: 'dot ok conv-dot', title: 'Online' }) : null,
        h('div', { class: 'grow' }, h('div', { class: 'conv-top' }, h('strong', { class: 'truncate' }, c.name, userTags(other?.user)), h('span', { class: 'dim conv-time' }, c.lastMessage ? clock(c.lastMessage.createdAt) : '')),
          h('div', { class: 'conv-sub' }, h('span', { class: 'dim truncate' }, chat.typingIn(c.id).length ? 'typing...' : preview(c, me.id)), c.muted ? icon('bell-off') : null, c.unread && !c.muted ? h('span', { class: 'unread' }, c.unread > 99 ? '99+' : c.unread) : null)));
    }) : h('div', { class: 'pb-empty' }, icon('message'), h('p', {}, q ? 'No matching conversations.' : 'No conversations yet. Start one with the + button.')));
    status.hidden = chat.status === 'online';
    status.textContent = chat.status === 'offline' ? 'Reconnecting to the server...' : 'Connecting...';
    onUnread?.(chat.unread);
  }

  const el = h('div', { class: 'msgr' },
    h('aside', { class: 'msgr-side' },
      h('div', { class: 'msgr-head' }, h('strong', { class: 'grow' }, 'Messages'), hideBtn, h('button', { class: 'btn btn-icon btn-primary', type: 'button', 'aria-label': 'New conversation', 'data-tip': 'New conversation', onclick: async () => { const id = await newChatDialog(chat); if (id) openConv(id); } }, icon('plus'))),
      h('div', { class: 'msgr-search' }, filter), status, online, list));
  root.append(el);

  try { await chat.start(); } catch (e) { mount(root, h('div', { class: 'pb-empty' }, icon('wifi-off'), h('p', {}, `Messenger could not connect: ${e.message}`))); throw e; }
  const offAuth = auth.on('change', paintHide);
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
    if (prefs.get('chat.notifications')) notify?.({ title: chat.nameOf(m.senderId), body: (m.body || 'Sent an attachment').slice(0, 120), theirs: m.type === 'system' ? [] : m.body ? ['title', 'body'] : ['title'], appId: 'messenger', onClick: () => openConv(m.conversationId) });
  });
  calls.on('incoming', (d) => { if (prefs.get('chat.sounds')) blip(); notify?.({ title: `${d.from.displayName} is calling`, body: d.video ? 'Video call' : 'Voice call', appId: 'messenger', silent: Boolean(d.silent) }); });
  paintList();
  return {
    open: openConv, chat,
    destroy() { offAuth(); calls.leave?.(); callUI.destroy(); thread.destroy(); chat.stop(); el.remove(); },
  };
}
