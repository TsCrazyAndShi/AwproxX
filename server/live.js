'use strict';
/**
 * Live channel (Socket.IO namespace /live). Pushes staff events to every open page: "admin abuse" screen effects,
 * announcements, new home messages, site switches and personal notices. Anyone can listen; only staff can send, through
 * the /api/admin routes. Every effect is time limited, and each viewer can stop it or turn events off.
 */
const express = require('express');
const { HttpError, cleanText, int } = require('./util/validate');
const { timeId } = require('./util/ids');
const { createLimiter } = require('./util/rate');
const { RANK, ROLES, rankOf, isStaff, actorOf } = require('./roles');
const { EFFECTS, LIMITS, outOfSeason, catalogFor } = require('./effects-catalog');
const { clientIp } = require('./client-ip');

const MAX_ACTIVE = 4;
const ANNOUNCE_MS = 10 * 60_000;
const TONES = ['info', 'warn', 'party'];

function createLive({ io, config, log, db, auth, site, audit, assets, now = () => new Date() }) {
  const live = io.of('/live');
  const perIp = new Map();
  const active = new Map(); // effect id -> effect
  const lastStart = new Map(); // actor key -> time
  const limiter = createLimiter({ windowMs: 60_000, max: 40 * config.auth.rateScale });
  let announcement = null;
  let announceTimer = null;

  const ipOf = (socket) => clientIp(socket.handshake.address, socket.handshake.headers['x-forwarded-for'], config.trustProxy);
  const publicSite = () => ({ messages: site.effective('messages'), effects: site.effective('effects'), maintenance: site.effective('maintenance'), maintenanceText: site.all().maintenanceText });
  const view = (e) => ({ id: e.id, type: e.type, label: e.label, text: e.text, by: e.by, remainingMs: Math.max(0, e.endsAt - Date.now()), targeted: Boolean(e.targetId) });
  const visibleTo = (e, userId) => !e.targetId || e.targetId === userId;

  live.use(async (socket, next) => {
    try {
      const origin = socket.handshake.headers.origin;
      if (origin) {
        let same = false;
        try { same = new URL(origin).host === socket.handshake.headers.host; } catch { /* invalid origin */ }
        if (!same && !config.allowedOrigins.has(origin)) return next(new Error('origin_not_allowed'));
      }
      const ip = ipOf(socket);
      const n = perIp.get(ip) || 0;
      if (n >= config.live.connectionsPerIp) return next(new Error('too_many_connections'));
      perIp.set(ip, n + 1);
      socket.data.ip = ip;
      socket.once('disconnect', () => { const left = (perIp.get(ip) || 1) - 1; if (left > 0) perIp.set(ip, left); else perIp.delete(ip); });
      const hit = await auth.fromCookieHeader(socket.handshake.headers.cookie).catch(() => null);
      if (hit) socket.data.user = { id: hit.user.id, role: hit.user.role };
      return next();
    } catch { return next(new Error('live_error')); }
  });

  async function sendWarnings(socket) {
    const rows = await db.all('SELECT id, body, author_name, created_at FROM user_warnings WHERE user_id = ? AND seen_at = 0 ORDER BY created_at LIMIT 5', [socket.data.user.id]);
    for (const w of rows) socket.emit('warning', { id: w.id, text: w.body, by: w.author_name, at: Number(w.created_at) });
  }

  live.on('connection', (socket) => {
    const u = socket.data.user;
    if (u) {
      socket.join(`user:${u.id}`);
      if (isStaff(u.role)) socket.join('staff');
      sendWarnings(socket).catch((err) => log.warn?.('[live] warnings', err.message));
      socket.on('warning:ack', (id) => {
        if (typeof id !== 'string' || id.length > 64) return;
        db.run('UPDATE user_warnings SET seen_at = ? WHERE id = ? AND user_id = ?', [Date.now(), id, u.id]).catch(() => {});
      });
    }
    // `version` is the release the server runs now, so a page left open across an update can offer to reload.
    socket.emit('state', { version: assets?.version || '', effects: [...active.values()].filter((e) => visibleTo(e, u?.id)).map(view), announcement: announcement && { ...announcement, remainingMs: Math.max(0, announcement.endsAt - Date.now()) }, site: publicSite() });
  });

  site.events.on('change', () => {
    live.emit('site', publicSite());
    if (!site.effective('effects')) stopAll();
  });

  /** People online right now: signed-in accounts count once however many tabs they have; others count per address. */
  function online() {
    const accounts = new Set();
    const visitors = new Set();
    for (const s of live.sockets.values()) { if (s.data.user) accounts.add(s.data.user.id); else visitors.add(s.data.ip); }
    return { total: accounts.size + visitors.size, accounts: accounts.size, visitors: visitors.size, tabs: live.sockets.size };
  }

  function end(id) {
    const e = active.get(id);
    if (!e) return false;
    clearTimeout(e.timer);
    active.delete(id);
    (e.targetId ? live.to(`user:${e.targetId}`) : live).emit('effect:stop', { id });
    return true;
  }
  function stopAll() { let n = 0; for (const id of [...active.keys()]) if (end(id)) n++; return n; }
  const actorKey = (a) => a.id || 'server-key';

  async function start(actor, body) {
    if (!site.effective('effects')) throw new HttpError(409, 'events_off', 'Events are turned off in Site controls.');
    const def = EFFECTS.find((x) => x.id === body?.type);
    if (!def) throw new HttpError(400, 'invalid_input', 'Unknown effect.');
    const closed = outOfSeason(def, actor.rank, now());
    if (closed) throw new HttpError(403, 'out_of_season', closed);
    const role = ROLES[actor.rank];
    const lim = LIMITS[role];
    const seconds = int(body.seconds, { min: 3, max: lim.maxSeconds, field: 'seconds', def: Math.min(15, lim.maxSeconds) });
    let text = '';
    if (def.input === 'text') text = cleanText(body.text, { min: 1, max: 80, field: 'text' });
    if (def.input === 'emoji') text = cleanText(body.text || '🎉', { min: 1, max: 12, field: 'emoji' });
    const key = actorKey(actor);
    if (!limiter.hit(key).ok) throw new HttpError(429, 'rate_limited', 'Too many effects this minute.');
    const since = Date.now() - (lastStart.get(key) || 0);
    if (since < lim.cooldownMs) throw new HttpError(429, 'cooldown', `Wait ${Math.ceil((lim.cooldownMs - since) / 1000)}s before the next effect.`);
    if ([...active.values()].filter((e) => e.byKey === key).length >= lim.maxActive) throw new HttpError(429, 'busy', `You can run ${lim.maxActive} at a time. Stop one first.`);
    if (active.size >= MAX_ACTIVE) throw new HttpError(409, 'busy', 'Too many effects are running. Stop one first.');

    let targetId = null;
    let targetName = 'everyone';
    if (body.target && body.target !== 'everyone') {
      const name = cleanText(body.target, { max: 40, field: 'target' }).replace(/^@/, '').toLowerCase();
      const user = await db.get('SELECT id, username, role FROM users WHERE username_lc = ?', [name]);
      if (!user) throw new HttpError(404, 'not_found', 'No account with that username.');
      if (user.id !== actor.id && rankOf(user.role) >= actor.rank) throw new HttpError(403, 'forbidden', 'You can only target people ranked below you.');
      if (!(await live.in(`user:${user.id}`).fetchSockets()).length) throw new HttpError(409, 'offline', `${user.username} is not online right now.`);
      targetId = user.id;
      targetName = user.username;
    }
    const id = timeId();
    const e = { id, type: def.id, label: def.label, text, by: { name: actor.name || 'Staff', role }, byKey: key, byRank: actor.rank, endsAt: Date.now() + seconds * 1000, targetId, targetName };
    e.timer = setTimeout(() => end(id), seconds * 1000);
    e.timer.unref?.();
    active.set(id, e);
    lastStart.set(key, Date.now());
    (targetId ? live.to(`user:${targetId}`) : live).emit('effect:start', view(e));
    await audit.record(actor, 'effect.start', targetName, `${def.label}, ${seconds}s${text ? `: ${text}` : ''}`);
    // How many open pages it reached, so staff can tell when nobody is connected to live events.
    const reached = targetId ? (await live.in(`user:${targetId}`).fetchSockets()).length : live.sockets.size;
    return { ...view(e), reached };
  }

  /** You can stop your own effects and anything started by someone ranked below you. */
  const mayStop = (actor, e) => e.byKey === actorKey(actor) || actor.rank > e.byRank;

  function announce(actor, body) {
    const text = cleanText(body?.text, { min: 1, max: 200, field: 'announcement' });
    const tone = TONES.includes(body?.tone) ? body.tone : 'info';
    const minutes = int(body?.minutes, { min: 1, max: 60, field: 'minutes', def: Math.round(ANNOUNCE_MS / 60_000) });
    clearTimeout(announceTimer);
    const ms = minutes * 60_000;
    announcement = { id: timeId(), text, tone, by: { name: actor.name || 'Staff', role: ROLES[actor.rank] }, endsAt: Date.now() + ms };
    announceTimer = setTimeout(() => clearAnnouncement(), ms);
    announceTimer.unref?.();
    live.emit('announce', { ...announcement, remainingMs: ms });
    return announcement;
  }
  function clearAnnouncement() {
    clearTimeout(announceTimer);
    if (!announcement) return false;
    const { id } = announcement;
    announcement = null;
    live.emit('announce:clear', { id });
    return true;
  }

  return {
    online, start, end, stopAll, mayStop, announce, clearAnnouncement, now,
    active: () => [...active.values()],
    view,
    current: () => announcement,
    emit: (event, payload) => live.emit(event, payload),
    toUser: (userId, event, payload) => live.to(`user:${userId}`).emit(event, payload),
    isOnline: async (userId) => (await live.in(`user:${userId}`).fetchSockets()).length > 0,
    disconnectUser: (userId) => live.in(`user:${userId}`).disconnectSockets(true),
    /** After a role change: move that person's open tabs to the right rooms and let the page refresh its account. */
    async refreshUser(userId, role) {
      for (const s of await live.in(`user:${userId}`).fetchSockets()) {
        s.data.user = { id: userId, role };
        if (isStaff(role)) s.join('staff'); else s.leave('staff');
      }
      live.to(`user:${userId}`).emit('me');
    },
    stop() { stopAll(); clearTimeout(announceTimer); limiter.stop(); },
  };
}

async function register(ctx) {
  const { app, io, config, log, db, auth, site, audit, assets, overrides } = ctx;
  const live = createLive({ io, config, log, db, auth, site, audit, assets, now: overrides?.now });
  ctx.live = live;
  ctx.onClose.push(() => live.stop());
  const router = express.Router();
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const staff = [auth.requireAdmin, (req, _res, next) => { req.actor = actorOf(req); next(); }];

  router.get('/admin/effects', ...staff, wrap(async (req, res) => {
    const list = live.active().map((e) => ({ ...live.view(e), target: e.targetName, canStop: live.mayStop(req.actor, e) }));
    res.set('Cache-Control', 'no-store').json({ catalog: catalogFor(req.actor.rank, live.now()), you: req.actor.id ? { online: await live.isOnline(req.actor.id) } : null, limits: LIMITS[ROLES[req.actor.rank]], active: list, enabled: site.effective('effects'), online: live.online(), announcement: live.current() });
  }));
  router.post('/admin/effects', ...staff, wrap(async (req, res) => { res.status(201).json({ effect: await live.start(req.actor, req.body) }); }));
  router.delete('/admin/effects', ...staff, wrap(async (req, res) => {
    let stopped = 0;
    for (const e of live.active()) if (live.mayStop(req.actor, e) && live.end(e.id)) stopped++;
    if (stopped) await audit.record(req.actor, 'effect.stop', 'everyone', `${stopped} stopped`);
    res.json({ ok: true, stopped });
  }));
  router.delete('/admin/effects/:id', ...staff, wrap(async (req, res) => {
    const e = live.active().find((x) => x.id === req.params.id);
    if (!e) throw new HttpError(404, 'not_found', 'That effect has already ended.');
    if (!live.mayStop(req.actor, e)) throw new HttpError(403, 'forbidden', 'Only its starter or someone ranked above them can stop it.');
    live.end(e.id);
    await audit.record(req.actor, 'effect.stop', e.targetName, e.label);
    res.json({ ok: true });
  }));
  router.post('/admin/announce', ...staff, wrap(async (req, res) => {
    const a = live.announce(req.actor, req.body);
    await audit.record(req.actor, 'announce', 'everyone', a.text);
    res.status(201).json({ announcement: a });
  }));
  router.delete('/admin/announce', ...staff, wrap(async (req, res) => {
    if (live.clearAnnouncement()) await audit.record(req.actor, 'announce.clear');
    res.json({ ok: true });
  }));
  app.use('/api', router);
}

module.exports = { register, createLive };
