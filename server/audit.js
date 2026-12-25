'use strict';
/**
 * Staff audit log: who did what, and when. Every staff action (suspensions, role changes, effects, broadcasts, messages,
 * updates, reports, site switches, API keys) is recorded here. Admins can read their own entries; co-owners and owners can read everyone's.
 */
const express = require('express');
const { HttpError, cleanText, int } = require('./util/validate');
const { timeId } = require('./util/ids');
const { RANK, ROLES, actorOf } = require('./roles');

const KEEP_MS = 365 * 86_400_000;
// A cell starting with one of these runs as a formula when the export is opened in a spreadsheet.
const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };

function createAudit({ db, log }) {
  let writes = 0;
  return {
    /** Never throws: a logging problem must not stop the action it describes. */
    async record(actor, action, target = '', detail = '') {
      try {
        await db.run('INSERT INTO audit_log (id, actor_id, actor_name, actor_role, action, target, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [timeId(), actor?.id || null, String(actor?.name || 'Server key').slice(0, 60), ROLES[actor?.rank ?? RANK.owner] || 'owner', String(action).slice(0, 40), String(target).slice(0, 120), String(detail).slice(0, 300), Date.now()]);
        if (++writes % 200 === 0) await db.run('DELETE FROM audit_log WHERE created_at < ?', [Date.now() - KEEP_MS]);
      } catch (err) { log.warn?.('[audit] could not record', action, err.message); }
    },
    async list({ limit = 100, before = 0, actorId = null, action = '' } = {}) {
      const where = [];
      const params = [];
      if (before) { where.push('created_at < ?'); params.push(before); }
      if (actorId) { where.push('actor_id = ?'); params.push(actorId); }
      if (action) { where.push('action = ?'); params.push(action); }
      const rows = await db.all(`SELECT * FROM audit_log ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC, id DESC LIMIT ?`, [...params, limit]);
      // Told apart by id (server/api-keys.js), not by name: people choose their own names.
      return rows.map((r) => ({ id: r.id, actorName: r.actor_name, viaKey: String(r.actor_id).startsWith('key_'), actorRole: r.actor_role, action: r.action, target: r.target, detail: r.detail, createdAt: Number(r.created_at) }));
    },
  };
}

async function register(ctx) {
  const { app, db, auth, log } = ctx;
  const audit = createAudit({ db, log });
  ctx.audit = audit;
  const router = express.Router();
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const staff = [auth.requireAdmin, (req, _res, next) => { req.actor = actorOf(req); next(); }];

  router.get('/admin/audit', ...staff, wrap(async (req, res) => {
    const limit = int(req.query.limit, { min: 1, max: 500, field: 'limit', def: 100 });
    const before = int(req.query.before, { min: 0, field: 'before', def: 0 });
    const action = cleanText(req.query.action ?? '', { max: 40, field: 'action' });
    // Admins only ever see what they did themselves.
    const actorId = req.actor.rank >= RANK.coowner ? null : req.actor.id;
    res.set('Cache-Control', 'no-store').json({ entries: await audit.list({ limit, before, action, actorId }), scope: actorId ? 'mine' : 'all' });
  }));

  router.get('/admin/audit.csv', ...staff, wrap(async (req, res) => {
    if (req.actor.rank < RANK.owner) throw new HttpError(403, 'forbidden', 'Only the owner can export the audit log.');
    const rows = await audit.list({ limit: 5000 });
    const lines = [['time', 'who', 'role', 'action', 'target', 'detail'].join(','), ...rows.map((r) => [new Date(r.createdAt).toISOString(), r.actorName, `${r.actorRole}${r.viaKey ? ' (API key)' : ''}`, r.action, r.target, r.detail].map(csvCell).join(','))];
    await audit.record(req.actor, 'audit.export', '', `${rows.length} entries`);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="awprox-audit.csv"', 'Cache-Control': 'no-store' }).send(`${lines.join('\r\n')}\r\n`);
  }));

  app.use('/api', router);
}

module.exports = { register, createAudit, csvCell };
