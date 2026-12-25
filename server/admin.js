'use strict';
/**
 * Staff tools: overview, people, roles and suspensions. See server/roles.js for who may do what.
 * Access: a signed-in staff account (admin, coowner, owner) or the x-admin-key header (an API key, or ADMIN_API_KEY at owner level).
 * (Chat report moderation lives in server/chat/routes.js under /api/admin/reports; the update log is server/updates.js.)
 */
const express = require('express');
const { HttpError, cleanText, int, id: validId } = require('./util/validate');
const { RANK, ROLES, rankOf, grantable, actorOf, canTag } = require('./roles');

async function register(ctx) {
  const { app, db, auth, log, config, audit, site } = ctx;
  const router = express.Router();
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  router.use('/admin', auth.requireAdmin);
  router.use('/admin', (req, _res, next) => { req.actor = actorOf(req); next(); });

  /** The person being acted on must exist, must not be the actor, and must rank below them. */
  async function target(req) {
    const user = await db.get('SELECT id, role, is_guest FROM users WHERE id = ?', [validId(req.params.id)]);
    if (!user) throw new HttpError(404, 'not_found', 'Unknown user.');
    if (user.id === req.actor.id) throw new HttpError(400, 'invalid_target', 'You cannot do that to your own account.');
    if (rankOf(user.role) >= req.actor.rank) throw new HttpError(403, 'forbidden', 'You can only manage people ranked below you.');
    return user;
  }

  const nameOf = async (id) => (await db.get('SELECT username FROM users WHERE id = ?', [id]))?.username || id;

  // Owner only: flip features on and off without a restart.
  const ownerOnly = (req) => { if (req.actor.rank < RANK.owner) throw new HttpError(403, 'forbidden', 'Only the owner can change site controls.'); };
  router.get('/admin/site', wrap(async (req, res) => {
    ownerOnly(req);
    res.set('Cache-Control', 'no-store').json({ site: site.all(), locked: site.locked() });
  }));
  router.put('/admin/site', wrap(async (req, res) => {
    ownerOnly(req);
    const changed = await site.update(req.body, req.actor.name || 'Server key');
    if (changed.length) await audit.record(req.actor, 'site.change', changed.join(', '), changed.map((k) => `${k}=${JSON.stringify(site.all()[k])}`).join(' ').slice(0, 280));
    res.json({ site: site.all(), locked: site.locked(), changed });
  }));

  router.get('/admin/overview', wrap(async (req, res) => {
    const users = await db.get('SELECT COUNT(*) AS n FROM users WHERE is_guest = 0');
    const guests = await db.get('SELECT COUNT(*) AS n FROM users WHERE is_guest = 1');
    const reports = await db.get("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'").catch(() => ({ n: 0 }));
    res.set('Cache-Control', 'no-store').json({
      users: Number(users.n),
      guests: Number(guests.n),
      openReports: Number(reports.n),
      online: ctx.live?.online() || { total: 0, accounts: 0, visitors: 0, tabs: 0 },
      you: { rank: req.actor.rank, role: ROLES[req.actor.rank], canManageRoles: req.actor.rank >= RANK.coowner, grantable: grantable(req.actor.rank) },
      server: { uptimeSeconds: Math.round(process.uptime()), node: process.version, memoryMb: Math.round(process.memoryUsage().rss / 1048576), db: db.dialect },
    });
  }));

  // Owner only. Numbers, on/off flags and the name of a setting to change: no keys, secrets or addresses are ever included.
  router.get('/admin/server', wrap(async (req, res) => {
    if (req.actor.rank < RANK.owner) throw new HttpError(403, 'forbidden', 'Only the owner can see server details.');
    const n = async (sql, params = []) => Number((await db.get(sql, params).catch(() => ({ n: 0 })))?.n || 0);
    const aiModels = config.ai.apiKey && ctx.ai ? await ctx.ai.models().then((m) => m.length).catch(() => null) : null;
    res.set('Cache-Control', 'no-store').json({
      runtime: { node: process.version, platform: process.platform, uptimeSeconds: Math.round(process.uptime()), memoryMb: Math.round(process.memoryUsage().rss / 1048576), db: db.dialect, production: config.isProd },
      features: { signups: config.auth.allowSignups, guests: config.auth.allowGuests, proxy: config.proxy.enabled, https: Boolean(config.tls) || config.publicUrl.startsWith('https:'), email: Boolean(config.mail.smtpUrl), turn: config.ice.turnUrls.length > 0, adminKey: Boolean(config.auth.adminApiKey), ai: Boolean(config.ai.apiKey) },
      ai: { freeModels: aiModels, requestsPerMinute: config.ai.requestsPerMinute, maxOutputTokens: config.ai.maxOutputTokens },
      addresses: ctx.addresses?.status() || { ok: true, fix: '' },
      counts: {
        accounts: await n('SELECT COUNT(*) AS n FROM users WHERE is_guest = 0'),
        guests: await n('SELECT COUNT(*) AS n FROM users WHERE is_guest = 1'),
        owners: await n("SELECT COUNT(*) AS n FROM users WHERE role = 'owner'"),
        coowners: await n("SELECT COUNT(*) AS n FROM users WHERE role = 'coowner'"),
        admins: await n("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'"),
        suspended: await n('SELECT COUNT(*) AS n FROM users WHERE banned_until > ?', [Date.now()]),
        conversations: await n('SELECT COUNT(*) AS n FROM conversations'),
        updates: await n('SELECT COUNT(*) AS n FROM updates'),
        openReports: await n("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'"),
      },
    });
  }));

  router.get('/admin/users', wrap(async (req, res) => {
    const q = cleanText(req.query.q ?? '', { max: 40 }).toLowerCase();
    const staffOnly = req.query.staff === '1';
    const like = '%' + q.replace(/[!%_]/g, (c) => '!' + c) + '%';
    const where = [];
    const params = [];
    if (q) { where.push("(username_lc LIKE ? ESCAPE '!' OR email_lc LIKE ? ESCAPE '!')"); params.push(like, like); }
    if (staffOnly) where.push("role <> 'user'");
    const rows = await db.all(`SELECT * FROM users ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT 50`, params);
    res.json({ users: rows.map((u) => ({ ...auth.publicUser(u), email: u.email || '', bannedUntil: u.banned_until, banReason: u.ban_reason, mutedUntil: Number(u.muted_until || 0), lastSeenAt: u.last_seen_at, manageable: rankOf(u.role) < req.actor.rank && u.id !== req.actor.id, taggable: canTag(req.actor, u) })) });
  }));

  router.put('/admin/users/:id/role', wrap(async (req, res) => {
    if (req.actor.rank < RANK.coowner) throw new HttpError(403, 'forbidden', 'Only co-owners and owners can change roles.');
    const user = await target(req);
    if (user.is_guest) throw new HttpError(400, 'invalid_target', 'Guests cannot have a role. They need an account first.');
    const before = user.role;
    const role = String(req.body?.role ?? '');
    if (!grantable(req.actor.rank).includes(role)) throw new HttpError(403, 'forbidden', `You cannot give the ${role || 'selected'} role.`);
    await db.run('UPDATE users SET role = ? WHERE id = ?', [role, user.id]);
    auth.sessions.forget(user.id);
    await ctx.live?.refreshUser(user.id, role);
    await audit.record(req.actor, 'user.role', await nameOf(user.id), `${before} to ${role}`);
    log.info(`[admin] ${req.actor.id || 'admin key'} set ${user.id} to ${role}`);
    res.json({ ok: true, role });
  }));

  router.post('/admin/users/:id/ban', wrap(async (req, res) => {
    const user = await target(req);
    const hours = int(req.body?.hours, { min: 1, max: 24 * 365, field: 'hours', def: 24 });
    const reason = cleanText(req.body?.reason ?? '', { max: 200 });
    const until = Date.now() + hours * 3600_000;
    await db.run('UPDATE users SET banned_until = ?, ban_reason = ? WHERE id = ?', [until, reason, user.id]);
    await auth.sessions.revokeAllFor(user.id);
    ctx.live?.toUser(user.id, 'kick', { by: req.actor.name || 'Staff', suspended: true });
    await audit.record(req.actor, 'user.suspend', await nameOf(user.id), `${hours}h${reason ? `: ${reason}` : ''}`);
    log.info(`[admin] suspended user ${user.id} for ${hours}h`);
    res.json({ ok: true, until });
  }));

  router.delete('/admin/users/:id/ban', wrap(async (req, res) => {
    const user = await target(req);
    await db.run("UPDATE users SET banned_until = 0, ban_reason = '' WHERE id = ?", [user.id]);
    auth.sessions.forget(user.id);
    await audit.record(req.actor, 'user.unsuspend', await nameOf(user.id));
    res.json({ ok: true });
  }));

  app.use('/api', router);
}

module.exports = { register };
