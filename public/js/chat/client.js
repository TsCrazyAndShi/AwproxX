/* Messenger client: the realtime /chat socket plus a small local cache of conversations and messages. */
import { Emitter } from '../core/emitter.js';
import { get, post, patch, del } from '../core/api.js';
import { connectNamespace } from '../core/socket.js';
import { prefs } from '../core/prefs.js';

const byTime = (a, b) => (a.createdAt - b.createdAt) || (a.id < b.id ? -1 : 1);

export class ChatClient extends Emitter {
  constructor(me) {
    super();
    this.me = me; this.convs = new Map(); this.msgs = new Map(); this.more = new Map(); this.typing = new Map(); this.presence = new Map();
    this.socket = null; this.status = 'connecting'; this.activeId = null; this.lastTypingSent = 0;
  }

  get list() { return [...this.convs.values()].sort((a, b) => (b.lastMessageAt || b.createdAt) - (a.lastMessageAt || a.createdAt)); }
  get unread() { return [...this.convs.values()].reduce((n, c) => n + (c.muted ? 0 : c.unread), 0); }
  messages(id) { return this.msgs.get(id) || []; }
  userOf(id) { for (const c of this.convs.values()) { const m = c.members.find((x) => x.userId === id); if (m?.user) return m.user; } return null; }
  nameOf(id) { return id === this.me.id ? 'You' : this.userOf(id)?.displayName || 'Someone'; }
  isOnline(userId) { const s = this.presence.get(userId)?.status; return s === 'online' || s === 'away'; }

  async start() {
    await this.refresh();
    const s = (this.socket = await connectNamespace('/chat'));
    s.on('connect', () => { this.status = 'online'; this.emit('status'); this.refresh().catch(() => {}); });
    s.on('disconnect', () => { this.status = 'offline'; this.emit('status'); });
    s.on('connect_error', () => { this.status = 'offline'; this.emit('status'); });
    s.on('message:new', (m) => this.onMessage(m));
    s.on('message:edited', (m) => this.patchMessage(m));
    s.on('message:deleted', ({ id, conversationId }) => this.patchMessage({ id, conversationId, deleted: true, type: 'deleted', body: '', attachment: null }));
    s.on('read', ({ conversationId, userId, messageId }) => { const m = this.convs.get(conversationId)?.members.find((x) => x.userId === userId); if (m) { m.lastReadId = messageId; this.emit('change'); } });
    s.on('typing', ({ conversationId, userId, typing }) => this.onTyping(conversationId, userId, typing));
    s.on('presence', ({ userId, ...p }) => { this.presence.set(userId, p); this.emit('change'); });
    s.on('profile', ({ user }) => { for (const c of this.convs.values()) for (const m of c.members) if (m.userId === user.id) m.user = user; this.emit('change'); });
    for (const ev of ['conversation:created', 'conversation:updated', 'conversation:removed']) s.on(ev, () => this.refreshSoon());
  }

  stop() { this.socket?.disconnect(); this.socket = null; }
  refreshSoon() { clearTimeout(this._r); this._r = setTimeout(() => this.refresh().catch(() => {}), 150); }

  async refresh() {
    const { conversations } = await get('/api/chat/conversations');
    this.convs = new Map(conversations.map((c) => [c.id, c]));
    for (const c of conversations) if (c.lastMessage && !this.msgs.has(c.id)) this.msgs.set(c.id, [c.lastMessage]);
    if (this.activeId && !this.convs.has(this.activeId)) this.activeId = null;
    this.emit('change');
    this.loadPresence(conversations.flatMap((c) => c.members.map((m) => m.userId)).filter((id) => id !== this.me.id));
  }

  async loadPresence(ids) {
    const unique = [...new Set(ids)].slice(0, 100);
    if (!unique.length) return;
    try { const { presence } = await get(`/api/chat/presence?ids=${unique.join(',')}`); for (const [id, p] of Object.entries(presence)) this.presence.set(id, p); this.emit('change'); } catch { /* presence is optional */ }
  }

  async open(id) {
    this.activeId = id;
    if (!this.more.has(id)) await this.loadMore(id);
    this.markRead(id);
    this.emit('change');
  }

  async loadMore(id) {
    const cur = this.msgs.get(id) || [];
    const oldest = this.more.has(id) ? cur[0]?.id : undefined;
    const { messages, hasMore } = await get(`/api/chat/conversations/${id}/messages?limit=40${oldest ? `&before=${encodeURIComponent(oldest)}` : ''}`);
    this.msgs.set(id, [...new Map([...cur, ...messages].map((m) => [m.id, m])).values()].sort(byTime));
    this.more.set(id, hasMore);
    this.emit('change');
  }

  onMessage(m) {
    const list = this.msgs.get(m.conversationId) || [];
    if (!list.some((x) => x.id === m.id)) { list.push(m); list.sort(byTime); this.msgs.set(m.conversationId, list); }
    const c = this.convs.get(m.conversationId);
    if (!c) { this.refreshSoon(); return; }
    c.lastMessage = m; c.lastMessageAt = m.createdAt;
    const mine = m.senderId === this.me.id;
    const viewing = this.activeId === m.conversationId && document.visibilityState === 'visible';
    if (!mine && !viewing) c.unread++;
    if (!mine && viewing) this.markRead(m.conversationId);
    this.typing.delete(`${m.conversationId}:${m.senderId}`);
    this.emit('message', m, { mine, viewing });
    this.emit('change');
  }

  patchMessage(p) {
    const list = this.msgs.get(p.conversationId);
    const i = list ? list.findIndex((x) => x.id === p.id) : -1;
    if (i >= 0) list[i] = { ...list[i], ...p };
    const c = this.convs.get(p.conversationId);
    if (c?.lastMessage?.id === p.id) c.lastMessage = { ...c.lastMessage, ...p };
    this.emit('change');
  }

  async send(id, body, { attachmentId, replyTo } = {}) {
    const payload = { conversationId: id, body, attachmentId, replyTo };
    const ack = this.socket?.connected ? await new Promise((resolve) => { const t = setTimeout(() => resolve(null), 8000); this.socket.emit('message:send', payload, (r) => { clearTimeout(t); resolve(r); }); }) : null;
    if (ack?.ok) return ack.message;
    if (ack && !ack.ok) throw new Error(ack.message || ack.error || 'The message could not be sent.');
    const { message } = await post(`/api/chat/conversations/${id}/messages`, { body, attachmentId, replyTo });
    this.onMessage(message);
    return message;
  }

  edit(id, body) { return patch(`/api/chat/messages/${id}`, { body }); }
  remove(id) { return del(`/api/chat/messages/${id}`); }

  markRead(id) {
    const c = this.convs.get(id); const last = this.messages(id).at(-1);
    if (!c || !last) return;
    if (c.unread) { c.unread = 0; this.emit('change'); }
    this.socket?.emit('read', { conversationId: id, messageId: last.id, receipt: prefs.get('chat.readReceipts') !== false }, () => {});
  }

  sendTyping(id) {
    if (!prefs.get('chat.typing') || Date.now() - this.lastTypingSent < 2500) return;
    this.lastTypingSent = Date.now();
    this.socket?.emit('typing', { conversationId: id, typing: true });
  }

  onTyping(conversationId, userId, on) {
    const key = `${conversationId}:${userId}`;
    clearTimeout(this.typing.get(key));
    if (on) this.typing.set(key, setTimeout(() => { this.typing.delete(key); this.emit('change'); }, 4000)); else this.typing.delete(key);
    this.emit('change');
  }

  typingIn(id) { return [...this.typing.keys()].filter((k) => k.startsWith(`${id}:`)).map((k) => k.split(':')[1]); }
}
