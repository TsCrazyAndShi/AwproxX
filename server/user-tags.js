'use strict';
/**
 * Custom name tags. The owner keeps a list of tags, each a name and a colour from TAG_COLORS (Owner Panel > User tags).
 * Co-owners and owners give up to MAX_PER_USER of them to people ranked below them and to themselves (canTag in
 * server/roles.js). They show next to names wherever the role and OG tags do: publicUser() in server/auth adds them
 * through ctx.tags. People keep only tag ids, so a renamed tag changes for everyone who has it, and a deleted one shows
 * nowhere (ids are never used again).
 */
const express = require('express');
const { HttpError, cleanText, id: validId } = require('./util/validate');
const { timeId } = require('./util/ids');
const { RANK, actorOf, canTag } = require('./roles');

// A light shade for dark themes and a dark one for light themes, like the role tags (public/js/admin/menu.js).
const TAG_COLORS = {
  red: ['#f87171', '#b91c1c'], orange: ['#fb923c', '#c2410c'], yellow: ['#facc15', '#a16207'], green: ['#4ade80', '#15803d'],
  blue: ['#60a5fa', '#1d4ed8'], purple: ['#a78bfa', '#6d28d9'], pink: ['#f472b6', '#be185d'], gray: ['#cbd5e1', '#475569'],
};
const MAX_TAGS = 30;
const MAX_PER_USER = 3;
const KEY = 'userTags'; // the list's row in site_settings

async function register(ctx) {
  const { app, db, auth, audit, log } = ctx;
  const tags = new Map(); // id -> { id, name, color }, in the order they were made
  try {
    const row = await db.get('SELECT value FROM site_settings WHERE key = ?', [KEY]);
    for (const t of JSON.parse(row?.value || '[]')) tags.set(t.id, t);
  } catch (err) { log.warn?.('[tags] could not read the tag list', err.message); }

  /** Someone's tags column (a JSON list of ids) as the tags to show next to their name. */
  const of = (json) => {
    let ids = [];
    try { ids = JSON.parse(json || '[]'); } catch { /* shows none */ }
    return (Array.isArray(ids) ? ids : []).map((id) => tags.get(id)).filter(Boolean)
      .map((t) => ({ id: t.id, name: t.name, colors: Object.hasOwn(TAG_COLORS, t.color) ? TAG_COLORS[t.color] : TAG_COLORS.gray }));
  };
  ctx.tags = { of };

  const save = (by) => db.run(
    `INSERT INTO site_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    [KEY, JSON.stringify([...tags.values()]), Date.now(), String(by || '').slice(0, 60)],
  );
  const name = (value, except = null) => {
    const n = cleanText(value, { min: 1, max: 16, field: 'tag name' });
    if ([...tags.values()].some((t) => t.id !== except && t.name.toLowerCase() === n.toLowerCase())) throw new HttpError(409, 'taken', `There is already a tag called ${n}.`);
    return n;
  };
  const color = (value) => {
    if (!Object.hasOwn(TAG_COLORS, String(value))) throw new HttpError(400, 'invalid_input', 'Pick one of the tag colours.');
    return String(value);
  };
  const existing = (req) => {
    const tag = tags.get(String(req.params.id));
    if (!tag) throw new HttpError(404, 'not_found', 'That tag is gone.');
    return tag;
  };

  const router = express.Router();
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const atLeast = (rank, why) => [auth.requireAdmin, (req, _res, next) => {
    req.actor = actorOf(req);
    next(req.actor.rank >= rank ? undefined : new HttpError(403, 'forbidden', why));
  }];
  const givers = atLeast(RANK.coowner, 'Only co-owners and owners give tags.');
  const owner = atLeast(RANK.owner, 'Only the owner changes the tag list.');

  router.get('/admin/tags', ...givers, (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ tags: [...tags.values()], colors: TAG_COLORS, perUser: MAX_PER_USER });
  });

  router.post('/admin/tags', ...owner, wrap(async (req, res) => {
    if (tags.size >= MAX_TAGS) throw new HttpError(409, 'too_many', `The list holds up to ${MAX_TAGS} tags. Delete one first.`);
    const tag = { id: timeId(), name: name(req.body?.name), color: color(req.body?.color) };
    tags.set(tag.id, tag);
    await save(req.actor.name);
    await audit.record(req.actor, 'tags.create', tag.name);
    res.status(201).json({ tag });
  }));

  router.put('/admin/tags/:id', ...owner, wrap(async (req, res) => {
    const before = existing(req);
    const tag = { ...before, name: req.body?.name === undefined ? before.name : name(req.body.name, before.id), color: req.body?.color === undefined ? before.color : color(req.body.color) };
    tags.set(tag.id, tag);
    await save(req.actor.name);
    await audit.record(req.actor, 'tags.update', tag.name, before.name === tag.name ? '' : `was ${before.name}`);
    res.json({ tag });
  }));

  router.delete('/admin/tags/:id', ...owner, wrap(async (req, res) => {
    const tag = existing(req);
    tags.delete(tag.id);
    await save(req.actor.name);
    await audit.record(req.actor, 'tags.delete', tag.name);
    res.json({ ok: true });
  }));

  router.put('/admin/users/:id/tags', ...givers, wrap(async (req, res) => {
    const user = await db.get('SELECT id, username, role, is_guest FROM users WHERE id = ?', [validId(req.params.id)]);
    if (!user) throw new HttpError(404, 'not_found', 'Unknown user.');
    if (user.is_guest) throw new HttpError(400, 'invalid_target', 'Guests cannot have tags. They need an account first.');
    if (!canTag(req.actor, user)) throw new HttpError(403, 'forbidden', 'You can tag yourself and people ranked below you.');
    if (!Array.isArray(req.body?.tags)) throw new HttpError(400, 'invalid_input', 'tags must be a list of tag ids.');
    const ids = [...new Set(req.body.tags.map(String))];
    if (ids.length > MAX_PER_USER) throw new HttpError(400, 'invalid_input', `Someone can have up to ${MAX_PER_USER} tags.`);
    if (ids.some((id) => !tags.has(id))) throw new HttpError(400, 'invalid_input', 'That tag is not on the list.');
    await db.run('UPDATE users SET tags = ? WHERE id = ?', [JSON.stringify(ids), user.id]);
    auth.sessions.forget(user.id);
    ctx.live?.toUser(user.id, 'me'); // their own page shows the new tags without a reload
    await audit.record(req.actor, 'user.tags', user.username, ids.map((id) => tags.get(id).name).join(', ') || 'none');
    res.json({ tags: of(JSON.stringify(ids)) });
  }));

  app.use('/api', router);
}

module.exports = { register, TAG_COLORS };
