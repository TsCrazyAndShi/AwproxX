'use strict';
/**
 * API keys: bots and scripts run the staff commands (/api/admin/...) with a key in the x-admin-key header instead of a
 * sign-in. The owner makes them (Owner Panel > API keys), each with a name and a rank, Admin or Co-owner. To every command a
 * key is somebody of that rank (actorOf in server/roles.js), and the audit log shows its name. Only a hash of the key is
 * stored. ADMIN_API_KEY, the server's own key, is separate: owner level, set in .env (attachKey in server/auth/index.js).
 */
const express = require('express');
const { HttpError, cleanText, oneOf, id: validId } = require('./util/validate');
const { timeId, token, sha256 } = require('./util/ids');
const { RANK, LABELS, actorOf } = require('./roles');

const NAMED_KEY = /^awx_[\w-]{43}$/;
const KEY_ROLES = ['admin', 'coowner'];
const MAX_KEYS = 20;
const TOUCH_MS = 60_000;

const SELECT = 'SELECT k.*, u.display_name AS maker, u.role AS maker_role FROM api_keys k LEFT JOIN users u ON u.id = k.created_by';
/** A key stops with its maker: someone who is not an owner any more keeps no way in. The server key's keys have no maker. */
const works = (k) => !k.created_by || k.maker_role === 'owner';

async function register(ctx) {
  const { app, db, auth, audit } = ctx;

  ctx.apiKeys = {
    /** The key as somebody who acts (id, name, role), or null. */
    async find(key) {
      const k = await db.get(`${SELECT} WHERE k.key_hash = ?`, [sha256(key)]);
      if (!k || !works(k)) return null;
      const now = Date.now();
      if (now - k.last_used_at > TOUCH_MS) db.run('UPDATE api_keys SET last_used_at = ? WHERE id = ?', [now, k.id]).catch(() => {});
      return { id: k.id, name: k.name, role: k.role };
    },
  };

  const router = express.Router();
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const owner = [auth.requireAdmin, (req, _res, next) => {
    req.actor = actorOf(req);
    next(req.actor.rank >= RANK.owner ? undefined : new HttpError(403, 'forbidden', 'Only the owner manages API keys.'));
  }];

  router.get('/admin/keys', ...owner, wrap(async (_req, res) => {
    const rows = await db.all(`${SELECT} ORDER BY k.created_at, k.id`);
    res.set('Cache-Control', 'no-store').json({
      keys: rows.map((k) => ({ id: k.id, name: k.name, role: k.role, by: k.maker || '', createdAt: Number(k.created_at), lastUsedAt: Number(k.last_used_at), works: works(k) })),
      max: MAX_KEYS,
    });
  }));

  router.post('/admin/keys', ...owner, wrap(async (req, res) => {
    const name = cleanText(req.body?.name, { min: 1, max: 40, field: 'name' });
    const role = oneOf(req.body?.role, KEY_ROLES, 'role');
    const others = await db.all('SELECT name FROM api_keys');
    if (others.length >= MAX_KEYS) throw new HttpError(409, 'too_many', `There can be up to ${MAX_KEYS} keys. Switch one off first.`);
    if (others.some((k) => k.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, 'taken', `There is already a key called ${name}.`);
    const id = `key_${timeId()}`;
    const key = `awx_${token()}`;
    await db.run('INSERT INTO api_keys (id, name, role, key_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, name, role, sha256(key), req.actor.id, Date.now()]);
    await audit.record(req.actor, 'keys.create', name, LABELS[role]);
    res.status(201).set('Cache-Control', 'no-store').json({ id, name, role, key });
  }));

  router.delete('/admin/keys/:id', ...owner, wrap(async (req, res) => {
    const k = await db.get('SELECT id, name FROM api_keys WHERE id = ?', [validId(req.params.id)]);
    if (!k) throw new HttpError(404, 'not_found', 'That key is already off.');
    await db.run('DELETE FROM api_keys WHERE id = ?', [k.id]);
    await audit.record(req.actor, 'keys.delete', k.name);
    res.json({ ok: true });
  }));

  app.use('/api', router);
}

module.exports = { register, NAMED_KEY };
