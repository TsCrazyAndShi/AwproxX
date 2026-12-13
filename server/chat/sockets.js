'use strict';
/**
 * Realtime chat over Socket.IO namespace /chat (cookie authenticated, accounts only).
 *
 * Rooms:  user:<id>   every socket of one person       conv:<id>   everyone in a conversation
 *         call:<id>   participants of a call           call:<id>:<userId>  one participant (targeted signaling)
 * Presence is derived from live sockets, so it stays right across several server instances (via the adapter).
 * Call state (who is in which call) lives in this process: calls are single-instance for now.
 */
const { createLimiter } = require('../util/rate');
const { buildIceServers } = require('../util/ice');
const { timeId } = require('../util/ids');

const RING_MS = 45_000;

function createChatRealtime({ io, config, log, db, auth, service }) {
  const chat = io.of('/chat');
  const calls = new Map(); // callId -> call
  const callByConversation = new Map();
  const memberCache = new Map(); // `${conv}:${user}` -> { at }
  const typingLimiter = createLimiter({ windowMs: 5000, max: 25 });
  const eventLimiter = createLimiter({ windowMs: 1000, max: 40 });

  const isMember = async (convId, userId) => {
    const key = `${convId}:${userId}`;
    const hit = memberCache.get(key);
    if (hit && Date.now() - hit.at < 30_000) return hit.ok;
    let ok = true;
    try { await service.membership(convId, userId); } catch { ok = false; }
    memberCache.set(key, { at: Date.now(), ok });
    if (memberCache.size > 5000) memberCache.clear();
    return ok;
  };
  const forgetMember = (convId, userId) => memberCache.delete(`${convId}:${userId}`);

  // ------------------------------------------------------------------ presence
  async function presenceOf(ids) {
    const out = {};
    const users = ids.length ? await db.all(`SELECT id, status, last_seen_at FROM users WHERE id IN (${ids.map(() => '?').join(',')})`, ids) : [];
    for (const u of users) {
      const online = (await chat.in(`user:${u.id}`).fetchSockets()).length > 0;
      out[u.id] = { status: online && u.status !== 'invisible' ? (u.status === 'away' ? 'away' : 'online') : 'offline', lastSeenAt: u.status === 'invisible' && online ? 0 : u.last_seen_at };
    }
    return out;
  }

  async function broadcastPresence(userId, convIds) {
    const p = (await presenceOf([userId]))[userId];
    if (!p || !convIds.length) return;
    chat.to(convIds.map((id) => `conv:${id}`)).emit('presence', { userId, ...p });
  }

  async function convIdsOf(userId) {
    return (await db.all('SELECT conversation_id FROM members WHERE user_id = ?', [userId])).map((r) => r.conversation_id);
  }

  // ------------------------------------------------------------------ notify hooks used by REST routes
  const notify = {
    async conversationCreated(conversation, memberIds) {
      const ids = memberIds || conversation.members.map((m) => m.userId);
      for (const uid of ids) {
        chat.in(`user:${uid}`).socketsJoin(`conv:${conversation.id}`);
        chat.to(`user:${uid}`).emit('conversation:created', { conversationId: conversation.id });
      }
    },
    async conversationChanged(id) {
      chat.to(`conv:${id}`).emit('conversation:updated', { conversationId: id });
    },
    async membersChanged(id, { added = [] } = {}) {
      for (const uid of added) {
        forgetMember(id, uid);
        chat.in(`user:${uid}`).socketsJoin(`conv:${id}`);
        chat.to(`user:${uid}`).emit('conversation:created', { conversationId: id });
      }
      chat.to(`conv:${id}`).emit('conversation:updated', { conversationId: id });
    },
    async memberRemoved({ conversationId, removedId, deleted }) {
      forgetMember(conversationId, removedId);
      chat.to(`user:${removedId}`).emit('conversation:removed', { conversationId });
      chat.in(`user:${removedId}`).socketsLeave(`conv:${conversationId}`);
      const call = callByConversation.get(conversationId);
      if (call?.participants.has(removedId)) leaveCall(call, removedId, 'removed');
      if (!deleted) chat.to(`conv:${conversationId}`).emit('conversation:updated', { conversationId });
    },
    async messageCreated(message, { muted } = {}) {
      chat.to(`conv:${message.conversationId}`).emit('message:new', message);
      void muted;
    },
    async messageEdited(message) { chat.to(`conv:${message.conversationId}`).emit('message:edited', message); },
    async messageDeleted({ id, conversationId }) { chat.to(`conv:${conversationId}`).emit('message:deleted', { id, conversationId }); },
    async read({ conversationId, messageId }, userId) { chat.to(`conv:${conversationId}`).emit('read', { conversationId, userId, messageId, at: Date.now() }); },
    presenceOf,
  };

  // ------------------------------------------------------------------ calls
  const callView = (c) => ({ id: c.id, conversationId: c.conversationId, video: c.video, startedBy: c.startedBy, startedAt: c.startedAt, participants: [...c.participants].map(([userId, p]) => ({ userId, audio: p.audio, video: p.video })) });

  function endCall(call, reason) {
    clearTimeout(call.ringTimer);
    calls.delete(call.id);
    callByConversation.delete(call.conversationId);
    chat.to(`conv:${call.conversationId}`).emit('call:ended', { callId: call.id, conversationId: call.conversationId, reason });
    chat.in(`call:${call.id}`).socketsLeave(`call:${call.id}`);
  }

  function leaveCall(call, userId, reason = 'left') {
    if (!call.participants.delete(userId)) return;
    chat.in(`call:${call.id}:${userId}`).socketsLeave([`call:${call.id}`, `call:${call.id}:${userId}`]);
    chat.to(`call:${call.id}`).emit('call:left', { callId: call.id, userId, reason });
    if (call.participants.size === 0) endCall(call, 'everyone_left');
  }

  async function startCall(socket, { conversationId, video }) {
    const user = socket.data.user;
    const m = await service.membership(String(conversationId || ''), user.id);
    service.assertPerm(m, 'call');
    if (callByConversation.has(m.conversation_id)) return { ok: false, error: 'call_in_progress', callId: callByConversation.get(m.conversation_id).id };
    if ([...calls.values()].some((c) => c.participants.has(user.id))) return { ok: false, error: 'already_in_call' };
    if (m.type === 'dm') {
      const other = (await service.memberIds(m.conversation_id)).find((id) => id !== user.id);
      if (other && (await service.isBlockedEitherWay(user.id, other))) return { ok: false, error: 'blocked' };
    }
    const call = { id: timeId(), conversationId: m.conversation_id, startedBy: user.id, video: Boolean(video), startedAt: Date.now(), participants: new Map(), ringTimer: null };
    call.participants.set(user.id, { audio: true, video: Boolean(video), joinedAt: Date.now() });
    calls.set(call.id, call);
    callByConversation.set(call.conversationId, call);
    socket.join([`call:${call.id}`, `call:${call.id}:${user.id}`]);
    const from = auth.publicUser(await db.get('SELECT * FROM users WHERE id = ?', [user.id]));
    for (const uid of await service.memberIds(m.conversation_id)) {
      if (uid === user.id) continue;
      const muted = (await db.get('SELECT muted FROM members WHERE conversation_id = ? AND user_id = ?', [m.conversation_id, uid]))?.muted;
      chat.to(`user:${uid}`).emit('call:incoming', { callId: call.id, conversationId: call.conversationId, from, video: call.video, startedAt: call.startedAt, silent: Boolean(muted) });
    }
    call.ringTimer = setTimeout(() => { if (calls.get(call.id)?.participants.size === 1) endCall(call, 'no_answer'); }, RING_MS);
    call.ringTimer.unref?.();
    return { ok: true, call: callView(call), iceServers: buildIceServers(config, `c${user.id}`) };
  }

  async function joinCall(socket, { callId, video }) {
    const user = socket.data.user;
    const call = calls.get(String(callId || ''));
    if (!call) return { ok: false, error: 'call_ended' };
    const m = await service.membership(call.conversationId, user.id);
    service.assertPerm(m, 'call');
    if (call.participants.has(user.id)) {
      socket.join([`call:${call.id}`, `call:${call.id}:${user.id}`]);
      return { ok: true, call: callView(call), iceServers: buildIceServers(config, `c${user.id}`) };
    }
    if (call.participants.size >= config.chat.maxCallParticipants) return { ok: false, error: 'call_full' };
    for (const other of call.participants.keys()) if (await service.isBlockedEitherWay(user.id, other)) return { ok: false, error: 'blocked' };
    if ([...calls.values()].some((c) => c.participants.has(user.id))) return { ok: false, error: 'already_in_call' };
    const existing = callView(call).participants;
    call.participants.set(user.id, { audio: true, video: video !== false && call.video, joinedAt: Date.now() });
    clearTimeout(call.ringTimer);
    socket.join([`call:${call.id}`, `call:${call.id}:${user.id}`]);
    socket.to(`call:${call.id}`).emit('call:joined', { callId: call.id, userId: user.id, audio: true, video: call.participants.get(user.id).video });
    // The joiner creates the WebRTC offers to everyone who is already here.
    return { ok: true, call: callView(call), existing, iceServers: buildIceServers(config, `c${user.id}`) };
  }

  // ------------------------------------------------------------------ connection handling
  chat.use(async (socket, next) => {
    try {
      const origin = socket.handshake.headers.origin;
      if (origin) {
        let same = false;
        try { same = new URL(origin).host === socket.handshake.headers.host; } catch { /* invalid origin */ }
        if (!same && !config.allowedOrigins.has(origin)) return next(new Error('origin_not_allowed'));
      }
      const hit = await auth.fromCookieHeader(socket.handshake.headers.cookie);
      if (!hit) return next(new Error('unauthorized'));
      if (hit.user.is_guest) return next(new Error('account_required'));
      socket.data.user = { id: hit.user.id };
      return next();
    } catch {
      return next(new Error('auth_error'));
    }
  });

  chat.on('connection', async (socket) => {
    const userId = socket.data.user.id;
    const convIds = await convIdsOf(userId);
    socket.join([`user:${userId}`, ...convIds.map((id) => `conv:${id}`)]);
    const sockets = await chat.in(`user:${userId}`).fetchSockets();
    if (sockets.length === 1) broadcastPresence(userId, convIds).catch(() => {});
    socket.emit('ready', { conversationIds: convIds });

    const guard = (handler) => async (payload, cb) => {
      const reply = typeof cb === 'function' ? cb : () => {};
      try {
        if (!eventLimiter.hit(socket.id).ok) return reply({ ok: false, error: 'rate_limited' });
        return reply(await handler(payload || {}));
      } catch (err) {
        if (!err.status) log.error('[chat] socket handler', err);
        return reply({ ok: false, error: err.code || 'error', message: err.status ? err.message : 'Something went wrong.' });
      }
    };

    socket.on('typing', async ({ conversationId, typing } = {}) => {
      if (!typingLimiter.hit(socket.id).ok || typeof conversationId !== 'string') return;
      if (!(await isMember(conversationId, userId))) return;
      socket.to(`conv:${conversationId}`).emit('typing', { conversationId, userId, typing: Boolean(typing) });
    });

    socket.on('message:send', guard(async (p) => {
      const { message, muted } = await service.sendMessage(userId, String(p.conversationId || ''), { body: p.body, attachmentId: p.attachmentId, replyTo: p.replyTo });
      await notify.messageCreated(message, { muted });
      return { ok: true, message };
    }));

    socket.on('read', guard(async (p) => {
      const out = await service.markRead(userId, String(p.conversationId || ''), p.messageId);
      if (out && p.receipt !== false) await notify.read(out, userId);
      return { ok: true };
    }));

    socket.on('presence:query', guard(async (p) => ({ ok: true, presence: await presenceOf((Array.isArray(p.ids) ? p.ids : []).map(String).slice(0, 100)) })));

    // ---- calls
    socket.on('call:status', guard(async (p) => {
      const m = await service.membership(String(p.conversationId || ''), userId);
      const call = callByConversation.get(m.conversation_id);
      return { ok: true, call: call ? callView(call) : null };
    }));
    socket.on('call:start', guard((p) => startCall(socket, p)));
    socket.on('call:join', guard((p) => joinCall(socket, p)));
    socket.on('call:signal', guard(async (p) => {
      const call = calls.get(String(p.callId || ''));
      if (!call || !call.participants.has(userId) || !call.participants.has(String(p.to))) return { ok: false, error: 'not_in_call' };
      const data = p.data;
      if (!data || typeof data !== 'object' || JSON.stringify(data).length > 64 * 1024) return { ok: false, error: 'invalid_signal' };
      chat.to(`call:${call.id}:${p.to}`).emit('call:signal', { callId: call.id, from: userId, data });
      return { ok: true };
    }));
    socket.on('call:state', guard(async (p) => {
      const call = calls.get(String(p.callId || ''));
      const me = call?.participants.get(userId);
      if (!me) return { ok: false, error: 'not_in_call' };
      if (typeof p.audio === 'boolean') me.audio = p.audio;
      if (typeof p.video === 'boolean') me.video = p.video && call.video;
      chat.to(`call:${call.id}`).emit('call:state', { callId: call.id, userId, audio: me.audio, video: me.video });
      return { ok: true };
    }));
    socket.on('call:leave', guard(async (p) => {
      const call = calls.get(String(p.callId || ''));
      if (call) leaveCall(call, userId);
      return { ok: true };
    }));
    socket.on('call:decline', guard(async (p) => {
      const call = calls.get(String(p.callId || ''));
      if (call && (await isMember(call.conversationId, userId))) chat.to(`call:${call.id}`).emit('call:declined', { callId: call.id, userId });
      return { ok: true };
    }));

    socket.on('disconnect', async () => {
      typingLimiter.reset(socket.id);
      eventLimiter.reset(socket.id);
      try {
        const rest = await chat.in(`user:${userId}`).fetchSockets();
        if (rest.length) return;
        for (const call of [...calls.values()]) if (call.participants.has(userId)) leaveCall(call, userId, 'disconnected');
        await db.run('UPDATE users SET last_seen_at = ? WHERE id = ?', [Date.now(), userId]);
        await broadcastPresence(userId, await convIdsOf(userId));
      } catch (err) {
        // The server may be shutting down; presence is best effort.
        log.debug?.('[chat] disconnect cleanup skipped:', err.message);
      }
    });
  });

  // Keep the profile (display name, avatar, status) fresh for everyone in shared conversations.
  auth.events.on('profile', async (u) => {
    const ids = await convIdsOf(u.id);
    if (ids.length) chat.to(ids.map((id) => `conv:${id}`)).emit('profile', { user: auth.publicUser(u) });
    broadcastPresence(u.id, ids).catch(() => {});
  });

  return { notify, chat, calls };
}

module.exports = { createChatRealtime };
