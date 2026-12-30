'use strict';
/**
 * Account sync: small JSON documents that follow a signed-in account from device to device.
 * Real accounts only (guest sessions are temporary). Each document has a fixed name, a size cap, and the
 * account has a total quota. Writes carry the version the device last saw; if someone else wrote since, the
 * server answers 409 with the current copy so the device can merge instead of overwriting.
 */
const express = require('express');
const { HttpError } = require('./util/validate');
const { createLimiter } = require('./util/rate');

// The documents the apps know how to merge. Anything else is refused.
const KEYS = Object.freeze(['notes', 'bookmarks', 'aichats', 'games', 'calc', 'cloak', 'settings']);

async function register(ctx) {
  const { app, db, auth, config } = ctx;
  const cfg = config.sync;
  const limiter = createLimiter({ windowMs: 60_000, max: cfg.requestsPerMinute * config.auth.rateScale });
  ctx.onClose.push(() => limiter.stop());
  const router = express.Router();
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const parse = express.json({ limit: cfg.maxItemBytes + 4096 });

  router.use('/sync', auth.requireAccount, (req, _res, next) => {
    const hit = limiter.hit(`u:${req.user.id}`);
    return hit.ok ? next() : next(new HttpError(429, 'rate_limited', 'Syncing too often. Wait a moment.'));
  });
  const keyOf = (req) => {
    if (!KEYS.includes(req.params.key)) throw new HttpError(404, 'unknown_key', 'That kind of data is not synced.');
    return req.params.key;
  };
  const used = async (userId) => Number((await db.get('SELECT COALESCE(SUM(size), 0) AS n FROM user_data WHERE user_id = ?', [userId])).n);

  router.get('/sync', wrap(async (req, res) => {
    const rows = await db.all('SELECT key, size, updated_at FROM user_data WHERE user_id = ?', [req.user.id]);
    res.set('Cache-Control', 'no-store').json({
      items: Object.fromEntries(rows.map((r) => [r.key, { updatedAt: Number(r.updated_at), size: Number(r.size) }])),
      keys: KEYS,
      usedBytes: rows.reduce((n, r) => n + Number(r.size), 0),
      quotaBytes: cfg.quotaBytes,
      maxItemBytes: cfg.maxItemBytes,
    });
  }));

  router.get('/sync/:key', wrap(async (req, res) => {
    const row = await db.get('SELECT value, updated_at FROM user_data WHERE user_id = ? AND key = ?', [req.user.id, keyOf(req)]);
    if (!row) throw new HttpError(404, 'not_found', 'Nothing saved yet.');
    res.set('Cache-Control', 'no-store').json({ value: JSON.parse(row.value), updatedAt: Number(row.updated_at) });
  }));

  router.put('/sync/:key', parse, wrap(async (req, res) => {
    const key = keyOf(req);
    if (req.body?.value === undefined) throw new HttpError(400, 'invalid_input', 'value is required.');
    const json = JSON.stringify(req.body.value);
    const size = Buffer.byteLength(json);
    if (size > cfg.maxItemBytes) throw new HttpError(413, 'payload_too_large', `This is too large to sync (limit ${Math.round(cfg.maxItemBytes / 1024)} KB).`);
    const base = Number(req.body.base) || 0;
    const now = Date.now();
    const save = () => db.tx(async (t) => {
      // PostgreSQL and MySQL run two saves at once: the row stays locked until this one is written, so the other sees it (SQLite runs one at a time).
      const row = await t.get(`SELECT value, size, updated_at FROM user_data WHERE user_id = ? AND key = ?${db.dialect === 'sqlite' ? '' : ' FOR UPDATE'}`, [req.user.id, key]);
      if (row && Number(row.updated_at) > base && !req.body.force) return { conflict: { value: JSON.parse(row.value), updatedAt: Number(row.updated_at) } };
      const total = Number((await t.get('SELECT COALESCE(SUM(size), 0) AS n FROM user_data WHERE user_id = ?', [req.user.id])).n) - Number(row?.size || 0) + size;
      if (total > cfg.quotaBytes) throw new HttpError(413, 'quota_exceeded', `Your synced data would pass the ${Math.round(cfg.quotaBytes / 1048576)} MB limit.`);
      const updatedAt = Math.max(now, Number(row?.updated_at || 0) + 1);
      if (row) await t.run('UPDATE user_data SET value = ?, size = ?, updated_at = ? WHERE user_id = ? AND key = ?', [json, size, updatedAt, req.user.id, key]);
      else await t.run('INSERT INTO user_data (user_id, key, value, size, updated_at) VALUES (?, ?, ?, ?, ?)', [req.user.id, key, json, size, updatedAt]);
      return { updatedAt };
    });
    // The first save of a document from two devices at once: there was no row to lock. The second finds it now, and merges.
    const out = await save().catch((err) => (db.isDuplicate(err) ? save() : Promise.reject(err)));
    if (out.conflict) return res.status(409).json({ error: 'conflict', message: 'Changed on another device.', current: out.conflict });
    return res.json({ ok: true, updatedAt: out.updatedAt, usedBytes: await used(req.user.id) });
  }));

  router.delete('/sync/:key', wrap(async (req, res) => {
    await db.run('DELETE FROM user_data WHERE user_id = ? AND key = ?', [req.user.id, keyOf(req)]);
    res.json({ ok: true });
  }));

  router.delete('/sync', wrap(async (req, res) => {
    await db.run('DELETE FROM user_data WHERE user_id = ?', [req.user.id]);
    res.json({ ok: true });
  }));

  app.use('/api', router);
}

module.exports = { register, KEYS };
