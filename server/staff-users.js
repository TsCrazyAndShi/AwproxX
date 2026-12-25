'use strict';
/**
 * Extra staff tools for one person: sign them out, warn them, mute them in Messenger, leave private staff notes,
 * and (co-owners and owners) make a one-time password reset link, which is the only way back in for accounts with no email.
 * The rank rule is the same everywhere: you can only act on people ranked below you.
 */
const express = require('express');
const { HttpError, cleanText, int, id: validId } = require('./util/validate');
const { timeId, token: makeToken, sha256 } = require('./util/ids');
const { RANK, rankOf, actorOf } = require('./roles');

async function register(ctx) {
  const { app, db, auth, config, audit } = ctx;
  const router = express.Router();
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const staff = [auth.requireAdmin, (req, _res, next) => { req.actor = actorOf(req); next(); }];

  async function target(req) {
    const user = await db.get('SELECT id, username, role, is_guest, muted_until FROM users WHERE id = ?', [validId(req.params.id)]);
    if (!user) throw new HttpError(404, 'not_found', 'Unknown user.');
    if (user.id === req.actor.id) throw new HttpError(400, 'invalid_target', 'You cannot do that to your own account.');
    if (rankOf(user.role) >= req.actor.rank) throw new HttpError(403, 'forbidden', 'You can only manage people ranked below you.');
    return user;
  }

  router.post('/admin/users/:id/kick', ...staff, wrap(async (req, res) => {
    const user = await target(req);
    await auth.sessions.revokeAllFor(user.id);
    ctx.live?.toUser(user.id, 'kick', { by: req.actor.name || 'Staff' });
    setTimeout(() => ctx.live?.disconnectUser(user.id), 300).unref?.();
    await audit.record(req.actor, 'user.kick', user.username);
    res.json({ ok: true });
  }));

  router.post('/admin/users/:id/warn', ...staff, wrap(async (req, res) => {
    const user = await target(req);
    const text = cleanText(req.body?.text, { min: 3, max: 300, multiline: true, field: 'warning' });
    const row = { id: timeId(), at: Date.now(), by: req.actor.name || 'Staff' };
    await db.run('INSERT INTO user_warnings (id, user_id, body, author_id, author_name, created_at, seen_at) VALUES (?, ?, ?, ?, ?, ?, 0)', [row.id, user.id, text, req.actor.id, row.by, row.at]);
    ctx.live?.toUser(user.id, 'warning', { id: row.id, text, by: row.by, at: row.at });
    await audit.record(req.actor, 'user.warn', user.username, text);
    res.status(201).json({ ok: true, delivered: Boolean(await ctx.live?.isOnline(user.id)) });
  }));

  router.post('/admin/users/:id/mute', ...staff, wrap(async (req, res) => {
    const user = await target(req);
    if (user.is_guest) throw new HttpError(400, 'invalid_target', 'Guests cannot use Messenger.');
    const minutes = int(req.body?.minutes, { min: 1, max: 60 * 24 * 30, field: 'minutes', def: 60 });
    const until = Date.now() + minutes * 60_000;
    await db.run('UPDATE users SET muted_until = ? WHERE id = ?', [until, user.id]);
    auth.sessions.forget(user.id);
    await audit.record(req.actor, 'user.mute', user.username, `${minutes} min`);
    res.json({ ok: true, until });
  }));

  router.delete('/admin/users/:id/mute', ...staff, wrap(async (req, res) => {
    const user = await target(req);
    await db.run('UPDATE users SET muted_until = 0 WHERE id = ?', [user.id]);
    auth.sessions.forget(user.id);
    await audit.record(req.actor, 'user.unmute', user.username);
    res.json({ ok: true });
  }));

  router.post('/admin/users/:id/reset-link', ...staff, wrap(async (req, res) => {
    if (req.actor.rank < RANK.coowner) throw new HttpError(403, 'forbidden', 'Only co-owners and owners can make reset links.');
    const user = await target(req);
    if (user.is_guest) throw new HttpError(400, 'invalid_target', 'Guests have no password.');
    const raw = makeToken(32);
    await db.run('DELETE FROM password_resets WHERE user_id = ?', [user.id]);
    await db.run('INSERT INTO password_resets (id, user_id, expires_at) VALUES (?, ?, ?)', [sha256(raw), user.id, Date.now() + config.auth.resetTtlMinutes * 60_000]);
    await audit.record(req.actor, 'user.reset_link', user.username);
    res.set('Cache-Control', 'no-store').json({ link: `${config.publicUrl}/#reset=${raw}`, minutes: config.auth.resetTtlMinutes });
  }));

  router.get('/admin/users/:id/notes', ...staff, wrap(async (req, res) => {
    const rows = await db.all('SELECT id, body, author_id, author_name, created_at FROM staff_notes WHERE user_id = ? ORDER BY created_at DESC LIMIT 50', [validId(req.params.id)]);
    res.set('Cache-Control', 'no-store').json({ notes: rows.map((n) => ({ id: n.id, text: n.body, by: n.author_name, at: Number(n.created_at), mine: n.author_id === req.actor.id })) });
  }));

  router.post('/admin/users/:id/notes', ...staff, wrap(async (req, res) => {
    const user = await db.get('SELECT id, username FROM users WHERE id = ?', [validId(req.params.id)]);
    if (!user) throw new HttpError(404, 'not_found', 'Unknown user.');
    const text = cleanText(req.body?.text, { min: 1, max: 500, multiline: true, field: 'note' });
    const id = timeId();
    await db.run('INSERT INTO staff_notes (id, user_id, body, author_id, author_name, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, user.id, text, req.actor.id, req.actor.name || 'Staff', Date.now()]);
    await audit.record(req.actor, 'user.note', user.username);
    res.status(201).json({ id });
  }));

  router.delete('/admin/notes/:id', ...staff, wrap(async (req, res) => {
    const n = await db.get('SELECT n.id, n.author_id, u.username FROM staff_notes n JOIN users u ON u.id = n.user_id WHERE n.id = ?', [validId(req.params.id)]);
    if (!n) throw new HttpError(404, 'not_found', 'That note is gone.');
    if (n.author_id !== req.actor.id && req.actor.rank < RANK.coowner) throw new HttpError(403, 'forbidden', 'Only its author or a co-owner can delete a note.');
    await db.run('DELETE FROM staff_notes WHERE id = ?', [n.id]);
    await audit.record(req.actor, 'user.note_delete', n.username);
    res.json({ ok: true });
  }));

  app.use('/api', router);
}

module.exports = { register };
