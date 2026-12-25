'use strict';
/**
 * Chat rules and data access. Transport-agnostic: REST routes and the realtime layer both call these functions.
 * Everything is authorized through conversation membership. Someone who is not a member gets "not found".
 */
const { HttpError, cleanText } = require('../util/validate');
const { timeId } = require('../util/ids');
const { isStaff, rankOf } = require('../roles');
const { createLimiter } = require('../util/rate');

const DEFAULT_PERMS = { send: 'all', add: 'admins', call: 'all', rename: 'admins' };
const ROLE_RANK = { member: 0, admin: 1, owner: 2 };
const EDIT_WINDOW_MS = 15 * 60_000;

function createChatService({ db, config, auth }) {
  const bannedWords = config.chat.bannedWords.map((w) => w.toLowerCase());
  const sendLimiter = createLimiter({ windowMs: 60_000, max: config.chat.messagesPerMinute });

  const parsePerms = (json) => {
    try {
      return { ...DEFAULT_PERMS, ...JSON.parse(json || '{}') };
    } catch {
      return { ...DEFAULT_PERMS };
    }
  };

  // ------------------------------------------------------------------ membership
  async function membership(conversationId, userId) {
    const row = await db.get(
      `SELECT m.*, c.type, c.name, c.perms_json, c.created_by FROM members m JOIN conversations c ON c.id = m.conversation_id
       WHERE m.conversation_id = ? AND m.user_id = ?`,
      [String(conversationId).slice(0, 64), userId],
    );
    if (!row) throw new HttpError(404, 'not_found', 'That conversation does not exist.');
    return { ...row, perms: parsePerms(row.perms_json) };
  }

  const isAdmin = (m) => ROLE_RANK[m.role] >= ROLE_RANK.admin;

  function assertPerm(m, key) {
    if (m.type !== 'group') return;
    if (m.perms[key] === 'admins' && !isAdmin(m)) throw new HttpError(403, 'forbidden', 'Only group admins can do that.');
  }

  async function memberIds(conversationId) {
    return (await db.all('SELECT user_id FROM members WHERE conversation_id = ?', [conversationId])).map((r) => r.user_id);
  }

  async function isBlockedEitherWay(a, b) {
    const row = await db.get('SELECT 1 AS x FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)', [a, b, b, a]);
    return Boolean(row);
  }

  // ------------------------------------------------------------------ serialization
  const attachmentView = (a) => (a ? { id: a.id, name: a.name, mime: a.mime, size: Number(a.size), kind: a.kind, durationMs: a.duration_ms, url: `/api/chat/files/${a.id}` } : null);

  function messageView(m, attachment = null) {
    const deleted = Boolean(m.deleted_at);
    return {
      id: m.id,
      conversationId: m.conversation_id,
      senderId: m.sender_id,
      type: deleted ? 'deleted' : m.type,
      body: deleted ? '' : m.body,
      createdAt: m.created_at,
      editedAt: m.edited_at || 0,
      deleted,
      replyTo: m.reply_to || null,
      attachment: deleted ? null : attachmentView(attachment),
    };
  }

  async function hydrateMessages(rows) {
    const ids = rows.filter((r) => r.attachment_id).map((r) => r.attachment_id);
    const atts = new Map();
    if (ids.length) {
      const marks = ids.map(() => '?').join(',');
      for (const a of await db.all(`SELECT * FROM attachments WHERE id IN (${marks})`, ids)) atts.set(a.id, a);
    }
    return rows.map((r) => messageView(r, atts.get(r.attachment_id)));
  }

  async function userCards(ids) {
    if (!ids.length) return new Map();
    const marks = ids.map(() => '?').join(',');
    const rows = await db.all(`SELECT * FROM users WHERE id IN (${marks})`, ids);
    return new Map(rows.map((u) => [u.id, auth.publicUser(u)]));
  }

  // ------------------------------------------------------------------ conversations
  async function listConversations(userId) {
    const rows = await db.all(
      `SELECT c.id, c.type, c.name, c.created_at, c.last_message_at, c.perms_json, m.role, m.muted, m.last_read_id
       FROM members m JOIN conversations c ON c.id = m.conversation_id WHERE m.user_id = ? ORDER BY c.last_message_at DESC, c.created_at DESC LIMIT 300`,
      [userId],
    );
    if (!rows.length) return [];
    const out = [];
    const peerIds = new Set();
    for (const c of rows) {
      const members = await db.all('SELECT user_id, role, last_read_id FROM members WHERE conversation_id = ? ORDER BY joined_at LIMIT 60', [c.id]);
      const last = await db.get('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1', [c.id]);
      const unread = await db.get('SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND id > ? AND sender_id <> ? AND deleted_at = 0', [c.id, c.last_read_id || '', userId]);
      members.forEach((m) => peerIds.add(m.user_id));
      out.push({ c, members, last, unread: Number(unread.n) });
    }
    const cards = await userCards([...peerIds]);
    const lastViews = await hydrateMessages(out.filter((o) => o.last).map((o) => o.last));
    const lastById = new Map(lastViews.map((v) => [v.conversationId, v]));
    return out.map(({ c, members, unread }) => {
      const other = c.type === 'dm' ? members.find((m) => m.user_id !== userId) : null;
      return {
        id: c.id,
        type: c.type,
        name: c.type === 'dm' ? cards.get(other?.user_id)?.displayName || 'Deleted user' : c.name,
        createdAt: c.created_at,
        lastMessageAt: c.last_message_at,
        lastMessage: lastById.get(c.id) || null,
        unread,
        muted: Boolean(c.muted),
        role: c.role,
        perms: c.type === 'group' ? parsePerms(c.perms_json) : null,
        otherUserId: other?.user_id || null,
        members: members.map((m) => ({ userId: m.user_id, role: m.role, lastReadId: m.last_read_id || '', user: cards.get(m.user_id) || null })),
      };
    });
  }

  async function getConversation(conversationId, userId) {
    const m = await membership(conversationId, userId);
    const all = await listConversations(userId);
    const conv = all.find((c) => c.id === m.conversation_id);
    if (!conv) throw new HttpError(404, 'not_found', 'That conversation does not exist.');
    return conv;
  }

  async function openDm(userId, otherId) {
    if (userId === otherId) throw new HttpError(400, 'invalid_input', 'You cannot message yourself.');
    const other = await db.get('SELECT * FROM users WHERE id = ? AND is_guest = 0', [otherId]);
    if (!other) throw new HttpError(404, 'not_found', 'That person was not found.');
    if (await isBlockedEitherWay(userId, otherId)) throw new HttpError(403, 'blocked', 'You cannot message this person.');
    const key = [userId, otherId].sort().join(':');
    let conv = await db.get('SELECT * FROM conversations WHERE dm_key = ?', [key]);
    let created = false;
    if (!conv) {
      const id = timeId();
      const now = Date.now();
      try {
        await db.tx(async (t) => {
          await t.run("INSERT INTO conversations (id, type, name, dm_key, created_by, created_at) VALUES (?, 'dm', '', ?, ?, ?)", [id, key, userId, now]);
          await t.run("INSERT INTO members (conversation_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)", [id, userId, now]);
          await t.run("INSERT INTO members (conversation_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)", [id, otherId, now]);
        });
        created = true;
      } catch (err) {
        if (!/unique|duplicate/i.test(err.message)) throw err;
      }
      conv = await db.get('SELECT * FROM conversations WHERE dm_key = ?', [key]);
    }
    return { conversation: await getConversation(conv.id, userId), created };
  }

  async function createGroup(userId, { name, memberIds: ids = [] }) {
    const title = cleanText(name, { max: 60, min: 1, field: 'group name' });
    const wanted = [...new Set(ids.map(String))].filter((id) => id !== userId).slice(0, config.chat.maxGroupMembers - 1);
    const valid = [];
    for (const id of wanted) {
      const u = await db.get('SELECT id FROM users WHERE id = ? AND is_guest = 0', [id]);
      if (u && !(await isBlockedEitherWay(userId, id))) valid.push(id);
    }
    const id = timeId();
    const now = Date.now();
    await db.tx(async (t) => {
      await t.run("INSERT INTO conversations (id, type, name, created_by, created_at, perms_json) VALUES (?, 'group', ?, ?, ?, ?)", [id, title, userId, now, JSON.stringify(DEFAULT_PERMS)]);
      await t.run("INSERT INTO members (conversation_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)", [id, userId, now]);
      for (const m of valid) await t.run("INSERT INTO members (conversation_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)", [id, m, now]);
    });
    await systemMessage(id, userId, `created the group "${title}"`);
    return { conversation: await getConversation(id, userId), memberIds: [userId, ...valid] };
  }

  async function updateConversation(userId, conversationId, patch) {
    const m = await membership(conversationId, userId);
    if (m.type !== 'group') throw new HttpError(400, 'invalid_input', 'Only groups can be changed.');
    const sets = [];
    const params = [];
    if (patch.name !== undefined) {
      assertPerm(m, 'rename');
      sets.push('name = ?');
      params.push(cleanText(patch.name, { max: 60, min: 1, field: 'group name' }));
    }
    if (patch.perms !== undefined) {
      if (m.role !== 'owner') throw new HttpError(403, 'forbidden', 'Only the group owner can change permissions.');
      const next = { ...m.perms };
      for (const key of Object.keys(DEFAULT_PERMS)) {
        if (patch.perms[key] !== undefined) {
          if (!['all', 'admins'].includes(patch.perms[key])) throw new HttpError(400, 'invalid_input', `${key} must be "all" or "admins"`);
          next[key] = patch.perms[key];
        }
      }
      sets.push('perms_json = ?');
      params.push(JSON.stringify(next));
    }
    if (!sets.length) throw new HttpError(400, 'invalid_input', 'Nothing to update.');
    await db.run(`UPDATE conversations SET ${sets.join(', ')} WHERE id = ?`, [...params, m.conversation_id]);
    if (patch.name !== undefined) await systemMessage(m.conversation_id, userId, `renamed the group to "${patch.name.trim()}"`);
    return m.conversation_id;
  }

  async function addMembers(userId, conversationId, ids) {
    const m = await membership(conversationId, userId);
    if (m.type !== 'group') throw new HttpError(400, 'invalid_input', 'You can only add people to a group.');
    assertPerm(m, 'add');
    const current = new Set(await memberIds(m.conversation_id));
    const added = [];
    for (const id of [...new Set(ids.map(String))]) {
      if (current.size + added.length >= config.chat.maxGroupMembers) throw new HttpError(400, 'group_full', `Groups can have up to ${config.chat.maxGroupMembers} people.`);
      if (current.has(id)) continue;
      const u = await db.get('SELECT id FROM users WHERE id = ? AND is_guest = 0', [id]);
      if (!u) continue;
      if (await isBlockedEitherWay(userId, id)) continue;
      await db.run("INSERT INTO members (conversation_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)", [m.conversation_id, id, Date.now()]);
      added.push(id);
    }
    if (added.length) {
      const cards = await userCards(added);
      await systemMessage(m.conversation_id, userId, `added ${added.map((id) => cards.get(id)?.displayName || 'someone').join(', ')}`);
    }
    return { conversationId: m.conversation_id, added };
  }

  /** Remove another member (admin) or leave (self). Ownership moves on if the owner leaves. */
  async function removeMember(userId, conversationId, targetId) {
    const m = await membership(conversationId, userId);
    if (m.type !== 'group') throw new HttpError(400, 'invalid_input', 'You cannot leave a direct message. Block the person instead.');
    const target = await db.get('SELECT * FROM members WHERE conversation_id = ? AND user_id = ?', [m.conversation_id, targetId]);
    if (!target) throw new HttpError(404, 'not_found', 'That person is not in this group.');
    const self = userId === targetId;
    if (!self) {
      if (!isAdmin(m)) throw new HttpError(403, 'forbidden', 'Only group admins can remove people.');
      if (ROLE_RANK[target.role] >= ROLE_RANK[m.role]) throw new HttpError(403, 'forbidden', 'You cannot remove someone with the same or higher role.');
    }
    await db.run('DELETE FROM members WHERE conversation_id = ? AND user_id = ?', [m.conversation_id, targetId]);
    const card = (await userCards([targetId])).get(targetId);
    await systemMessage(m.conversation_id, userId, self ? 'left the group' : `removed ${card?.displayName || 'a member'}`);
    let newOwner = null;
    const remaining = await db.all('SELECT * FROM members WHERE conversation_id = ? ORDER BY joined_at', [m.conversation_id]);
    if (!remaining.length) {
      await db.run('DELETE FROM conversations WHERE id = ?', [m.conversation_id]);
      return { conversationId: m.conversation_id, removedId: targetId, deleted: true, newOwner };
    }
    if (target.role === 'owner') {
      const next = remaining.find((r) => r.role === 'admin') || remaining[0];
      await db.run("UPDATE members SET role = 'owner' WHERE conversation_id = ? AND user_id = ?", [m.conversation_id, next.user_id]);
      newOwner = next.user_id;
    }
    return { conversationId: m.conversation_id, removedId: targetId, deleted: false, newOwner };
  }

  async function setRole(userId, conversationId, targetId, role) {
    const m = await membership(conversationId, userId);
    if (m.role !== 'owner') throw new HttpError(403, 'forbidden', 'Only the group owner can change roles.');
    if (!['admin', 'member'].includes(role)) throw new HttpError(400, 'invalid_input', 'role must be admin or member.');
    if (targetId === userId) throw new HttpError(400, 'invalid_input', 'You are the owner.');
    const res = await db.run('UPDATE members SET role = ? WHERE conversation_id = ? AND user_id = ?', [role, m.conversation_id, targetId]);
    if (!res.changes) throw new HttpError(404, 'not_found', 'That person is not in this group.');
    return m.conversation_id;
  }

  async function setMuted(userId, conversationId, muted) {
    const m = await membership(conversationId, userId);
    await db.run('UPDATE members SET muted = ? WHERE conversation_id = ? AND user_id = ?', [muted ? 1 : 0, m.conversation_id, userId]);
    return m.conversation_id;
  }

  // ------------------------------------------------------------------ messages
  function checkText(body) {
    const text = cleanText(body, { max: 4000, multiline: true, field: 'message' });
    const lower = text.toLowerCase();
    if (bannedWords.some((w) => w && lower.includes(w))) throw new HttpError(422, 'message_blocked', 'That message contains words this server does not allow.');
    return text;
  }

  async function insertMessage({ conversationId, senderId, type = 'text', body = '', attachmentId = null, replyTo = null }) {
    const id = timeId();
    const now = Date.now();
    await db.tx(async (t) => {
      await t.run('INSERT INTO messages (id, conversation_id, sender_id, type, body, attachment_id, reply_to, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [id, conversationId, senderId, type, body, attachmentId, replyTo, now]);
      await t.run('UPDATE conversations SET last_message_at = ? WHERE id = ?', [now, conversationId]);
    });
    const row = await db.get('SELECT * FROM messages WHERE id = ?', [id]);
    return (await hydrateMessages([row]))[0];
  }

  async function systemMessage(conversationId, actorId, text) {
    const card = (await userCards([actorId])).get(actorId);
    return insertMessage({ conversationId, senderId: null, type: 'system', body: `${card?.displayName || 'Someone'} ${text}` });
  }

  async function sendMessage(userId, conversationId, { body = '', attachmentId = null, replyTo = null }) {
    const sender = await db.get('SELECT muted_until, role FROM users WHERE id = ?', [userId]);
    if (Number(sender?.muted_until) > Date.now() && !isStaff(sender.role)) throw new HttpError(403, 'muted', `Staff muted you in Messenger until ${new Date(Number(sender.muted_until)).toLocaleString()}.`);
    const rate = sendLimiter.hit(userId);
    if (!rate.ok) throw new HttpError(429, 'rate_limited', 'You are sending messages too fast. Slow down a little.', { retryAfter: Math.ceil(rate.retryMs / 1000) });
    const m = await membership(conversationId, userId);
    assertPerm(m, 'send');
    let text = '';
    let type = 'text';
    let attachment = null;
    if (attachmentId) {
      attachment = await db.get('SELECT * FROM attachments WHERE id = ? AND owner_id = ? AND conversation_id = ?', [String(attachmentId).slice(0, 64), userId, m.conversation_id]);
      if (!attachment) throw new HttpError(400, 'invalid_attachment', 'That attachment is not available.');
      const used = await db.get('SELECT 1 AS x FROM messages WHERE attachment_id = ?', [attachment.id]);
      if (used) throw new HttpError(400, 'invalid_attachment', 'That attachment was already sent.');
      type = attachment.kind === 'voice' ? 'voice' : attachment.mime.startsWith('image/') ? 'image' : 'file';
      text = body ? checkText(body) : '';
    } else {
      text = checkText(body);
      if (!text) throw new HttpError(400, 'invalid_input', 'Write a message first.');
    }
    if (m.type === 'dm') {
      const other = (await memberIds(m.conversation_id)).find((id) => id !== userId);
      if (other && (await isBlockedEitherWay(userId, other))) throw new HttpError(403, 'blocked', 'You cannot message this person.');
    }
    let reply = null;
    if (replyTo) {
      const target = await db.get('SELECT id FROM messages WHERE id = ? AND conversation_id = ?', [String(replyTo).slice(0, 64), m.conversation_id]);
      reply = target ? target.id : null;
    }
    const message = await insertMessage({ conversationId: m.conversation_id, senderId: userId, type, body: text, attachmentId: attachment?.id || null, replyTo: reply });
    await db.run('UPDATE members SET last_read_id = ?, last_read_at = ? WHERE conversation_id = ? AND user_id = ?', [message.id, Date.now(), m.conversation_id, userId]);
    return { message, muted: Boolean(m.muted) };
  }

  async function history(userId, conversationId, { before = '', limit = 40 } = {}) {
    const m = await membership(conversationId, userId);
    const lim = Math.min(100, Math.max(1, Number(limit) || 40));
    const rows = before
      ? await db.all('SELECT * FROM messages WHERE conversation_id = ? AND id < ? ORDER BY id DESC LIMIT ?', [m.conversation_id, String(before).slice(0, 64), lim])
      : await db.all('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT ?', [m.conversation_id, lim]);
    const views = await hydrateMessages(rows.reverse());
    return { messages: views, hasMore: rows.length === lim };
  }

  async function editMessage(userId, messageId, body) {
    const msg = await db.get('SELECT * FROM messages WHERE id = ?', [String(messageId).slice(0, 64)]);
    if (!msg || msg.sender_id !== userId || msg.deleted_at || msg.type !== 'text') throw new HttpError(404, 'not_found', 'That message cannot be edited.');
    await membership(msg.conversation_id, userId);
    if (Date.now() - msg.created_at > EDIT_WINDOW_MS) throw new HttpError(403, 'too_late', 'Messages can only be edited for 15 minutes.');
    const text = checkText(body);
    if (!text) throw new HttpError(400, 'invalid_input', 'A message cannot be empty.');
    await db.run('UPDATE messages SET body = ?, edited_at = ? WHERE id = ?', [text, Date.now(), msg.id]);
    return (await hydrateMessages([await db.get('SELECT * FROM messages WHERE id = ?', [msg.id])]))[0];
  }

  async function deleteMessage(userId, messageId) {
    const msg = await db.get('SELECT * FROM messages WHERE id = ?', [String(messageId).slice(0, 64)]);
    if (!msg || msg.deleted_at) throw new HttpError(404, 'not_found', 'That message does not exist.');
    const m = await membership(msg.conversation_id, userId);
    const own = msg.sender_id === userId;
    if (!own && !(m.type === 'group' && isAdmin(m))) throw new HttpError(403, 'forbidden', 'You cannot delete this message.');
    await db.run('UPDATE messages SET deleted_at = ?, body = ? WHERE id = ?', [Date.now(), '', msg.id]);
    return { id: msg.id, conversationId: msg.conversation_id };
  }

  async function markRead(userId, conversationId, messageId) {
    const m = await membership(conversationId, userId);
    const target = await db.get('SELECT id FROM messages WHERE id = ? AND conversation_id = ?', [String(messageId).slice(0, 64), m.conversation_id]);
    if (!target) return null;
    if ((m.last_read_id || '') >= target.id) return { conversationId: m.conversation_id, messageId: m.last_read_id };
    await db.run('UPDATE members SET last_read_id = ?, last_read_at = ? WHERE conversation_id = ? AND user_id = ?', [target.id, Date.now(), m.conversation_id, userId]);
    return { conversationId: m.conversation_id, messageId: target.id };
  }

  // ------------------------------------------------------------------ blocks and reports
  async function listBlocks(userId) {
    const rows = await db.all('SELECT blocked_id FROM blocks WHERE blocker_id = ?', [userId]);
    const cards = await userCards(rows.map((r) => r.blocked_id));
    return rows.map((r) => cards.get(r.blocked_id)).filter(Boolean);
  }

  async function block(userId, targetId) {
    if (userId === targetId) throw new HttpError(400, 'invalid_input', 'You cannot block yourself.');
    const target = await db.get('SELECT id, role FROM users WHERE id = ?', [targetId]);
    if (!target) throw new HttpError(404, 'not_found', 'That person was not found.');
    if (isStaff(target.role)) throw new HttpError(400, 'invalid_target', 'Administrators cannot be blocked.');
    try {
      await db.run('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)', [userId, targetId, Date.now()]);
    } catch (err) {
      if (!/unique|duplicate/i.test(err.message)) throw err;
    }
    return { ok: true };
  }

  async function unblock(userId, targetId) {
    await db.run('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?', [userId, targetId]);
    return { ok: true };
  }

  async function report(userId, { conversationId, messageId, userId: targetUserId, reason, details }) {
    const text = cleanText(reason, { max: 60, min: 3, field: 'reason' });
    const more = cleanText(details || '', { max: 800, multiline: true, field: 'details' });
    let snapshot = '';
    let target = targetUserId || null;
    let conv = null;
    if (messageId) {
      const msg = await db.get('SELECT * FROM messages WHERE id = ?', [String(messageId).slice(0, 64)]);
      if (!msg) throw new HttpError(404, 'not_found', 'That message does not exist.');
      await membership(msg.conversation_id, userId); // reporters must be able to see the message
      conv = msg.conversation_id;
      target = msg.sender_id || target;
      const context = await db.all('SELECT sender_id, type, body, created_at FROM messages WHERE conversation_id = ? AND id <= ? ORDER BY id DESC LIMIT 6', [msg.conversation_id, msg.id]);
      snapshot = JSON.stringify(context.reverse());
    } else if (conversationId) {
      await membership(conversationId, userId);
      conv = String(conversationId).slice(0, 64);
    }
    if (!target && !conv) throw new HttpError(400, 'invalid_input', 'Say what you are reporting.');
    if (target === userId) throw new HttpError(400, 'invalid_input', 'You cannot report yourself.');
    const id = timeId();
    await db.run('INSERT INTO reports (id, reporter_id, target_user_id, conversation_id, message_id, reason, details, snapshot, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [id, userId, target, conv, messageId || null, text, more, snapshot, Date.now()]);
    return { id };
  }

  async function listReports(status = 'open', limit = 100) {
    const rows = await db.all('SELECT * FROM reports WHERE status = ? ORDER BY created_at DESC LIMIT ?', [status, Math.min(200, limit)]);
    const cards = await userCards([...new Set(rows.flatMap((r) => [r.reporter_id, r.target_user_id]).filter(Boolean))]);
    return rows.map((r) => ({ id: r.id, status: r.status, reason: r.reason, details: r.details, createdAt: r.created_at, conversationId: r.conversation_id, messageId: r.message_id, reporter: cards.get(r.reporter_id) || null, target: cards.get(r.target_user_id) || null, snapshot: (() => { try { return JSON.parse(r.snapshot || '[]'); } catch { return []; } })(), resolution: r.resolution, resolvedAt: r.resolved_at }));
  }

  async function resolveReport(actor, reportId, { resolution = '', action = 'none' }) {
    const r = await db.get('SELECT * FROM reports WHERE id = ?', [String(reportId).slice(0, 64)]);
    if (!r) throw new HttpError(404, 'not_found', 'Unknown report.');
    const note = cleanText(resolution, { max: 300, field: 'resolution' });
    const about = r.target_user_id ? await db.get('SELECT username, role FROM users WHERE id = ?', [r.target_user_id]) : null;
    if (action === 'ban_24h' && about && rankOf(about.role) >= actor.rank) throw new HttpError(403, 'forbidden', 'You can only suspend people ranked below you.');
    if (action === 'delete_message' && r.message_id) await db.run('UPDATE messages SET deleted_at = ?, body = ? WHERE id = ? AND deleted_at = 0', [Date.now(), '', r.message_id]);
    if (action === 'ban_24h' && r.target_user_id) {
      const until = Date.now() + 86400_000;
      await db.run('UPDATE users SET banned_until = ?, ban_reason = ? WHERE id = ? AND banned_until < ?', [until, 'Reported for: ' + r.reason, r.target_user_id, until]); // a longer suspension stays
      await auth.sessions.revokeAllFor(r.target_user_id);
    }
    await db.run("UPDATE reports SET status = 'resolved', resolved_by = ?, resolved_at = ?, resolution = ? WHERE id = ?", [actor.id || 'admin-key', Date.now(), `${action === 'none' ? '' : `[${action}] `}${note}`, r.id]);
    return { ok: true, messageId: action === 'delete_message' ? r.message_id : null, conversationId: r.conversation_id, about: about?.username || '' };
  }

  return {
    parsePerms, membership, isAdmin, assertPerm, memberIds, isBlockedEitherWay,
    userCards, listConversations, getConversation, openDm, createGroup, updateConversation, addMembers, removeMember, setRole, setMuted,
    sendMessage, history, editMessage, deleteMessage, markRead, hydrateMessages, messageView,
    listBlocks, block, unblock, report, listReports, resolveReport, attachmentView,
  };
}

module.exports = { createChatService, DEFAULT_PERMS };
