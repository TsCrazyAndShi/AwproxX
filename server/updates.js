'use strict';
/**
 * Update log: a public list of what changed, written by staff.
 * Anyone can read it (GET /api/updates). Admins and above can post. You can edit or delete your own posts;
 * co-owners and owners can edit or delete any post.
 */
const express = require('express');
const { HttpError, cleanText, oneOf, id: validId } = require('./util/validate');
const { timeId } = require('./util/ids');
const { RANK, actorOf } = require('./roles');

const KINDS = ['feature', 'improvement', 'fix', 'security', 'notice'];

// First entries, added once when the log is empty so the page is not blank on a new install.
const day = (iso) => Date.parse(`${iso}T12:00:00Z`);
const SEED = [
  { at: day('2026-11-25'), kind: 'feature', version: '1.6', title: 'Android games from now.gg', body: 'Cloud Gaming now lists Android games that stream from now.gg. Play opens the game on a screen inside the hub, through the proxy, with a fullscreen button. You can add any now.gg game by its link. Whether a game starts depends on now.gg.' },
  { at: day('2026-11-22'), kind: 'feature', version: '1.4', title: 'AWprox AI', body: 'Chat with the free AI models on OpenRouter at /ai or from the AI app in the OS. The server holds the key and only free models can be used. Messages do not go through the proxy.' },
  { at: day('2026-11-22'), kind: 'improvement', title: 'Entry phrase opens the OS', body: 'Typing the phrase into the first-name box on XDS Global now opens the desktop at /os.' },
  { at: day('2026-11-21'), kind: 'feature', version: '1.3', title: 'AWprox home', body: 'A new /home page explains what a proxy is, how AWprox works, its limits and privacy, with buttons to the proxy, the OS and Cloud Gaming.' },
  { at: day('2026-11-21'), kind: 'improvement', title: 'Cloud Gaming uses GeForce NOW and your own sites', body: 'The hub now opens GeForce NOW and game sites you add, through the proxy. Whether a given site works through a proxy is not guaranteed.' },
  { at: day('2026-11-21'), kind: 'feature', version: '1.2', title: 'A real desktop', body: 'The OS now has desktop icons, a Terminal, a Task Manager and a teal theme built around the AWprox logo.' },
  { at: day('2026-11-20'), kind: 'feature', version: '1.0', title: 'XDS Global', body: 'The landing page is an educational practice site for Pre-K to Grade 12 with reading, math, science and more.' },
];

const card = (r) => ({ id: r.id, title: r.title, body: r.body, kind: r.kind, version: r.version, pinned: Boolean(r.pinned), authorName: r.author_name, createdAt: Number(r.created_at), updatedAt: Number(r.updated_at) });

function readInput(body, { partial = false } = {}) {
  const out = {};
  const has = (k) => body?.[k] !== undefined;
  if (!partial || has('title')) out.title = cleanText(body?.title, { max: 100, min: 3, field: 'title' });
  if (!partial || has('body')) out.body = cleanText(body?.body, { max: 4000, min: 1, multiline: true, field: 'details' });
  if (!partial || has('kind')) out.kind = oneOf(body?.kind ?? 'improvement', KINDS, 'type');
  if (has('version')) out.version = cleanText(body.version, { max: 20, field: 'version' });
  if (has('pinned')) out.pinned = body.pinned ? 1 : 0;
  return out;
}

async function register(ctx) {
  const { app, db, auth, audit } = ctx;
  const router = express.Router();
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const staff = [auth.requireAdmin, (req, _res, next) => { req.actor = actorOf(req); next(); }];

  if (!(await db.get('SELECT 1 AS x FROM updates LIMIT 1'))) {
    for (const [i, s] of SEED.entries()) await db.run('INSERT INTO updates (id, title, body, kind, version, pinned, author_name, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)', [timeId(), s.title, s.body, s.kind, s.version || '', 'AWprox team', s.at - i * 1000]); // same-day entries keep the order written above
  }

  router.get('/updates', wrap(async (_req, res) => {
    const rows = await db.all('SELECT * FROM updates ORDER BY pinned DESC, created_at DESC LIMIT 100');
    res.set('Cache-Control', 'no-cache').json({ updates: rows.map(card), kinds: KINDS });
  }));

  // Same list as the public one, plus whether the signed-in staff member may edit each post.
  router.get('/admin/updates', ...staff, wrap(async (req, res) => {
    const rows = await db.all('SELECT * FROM updates ORDER BY pinned DESC, created_at DESC LIMIT 100');
    res.set('Cache-Control', 'no-store').json({ updates: rows.map((r) => ({ ...card(r), canEdit: req.actor.rank >= RANK.coowner || r.author_id === req.actor.id })), kinds: KINDS });
  }));

  router.post('/admin/updates', ...staff, wrap(async (req, res) => {
    const input = readInput(req.body);
    const id = timeId();
    await db.run('INSERT INTO updates (id, title, body, kind, version, pinned, author_id, author_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [id, input.title, input.body, input.kind, input.version || '', input.pinned || 0, req.actor.id, req.actor.name || 'Staff', Date.now()]);
    await audit.record(req.actor, 'update.post', input.title);
    res.status(201).json({ update: card(await db.get('SELECT * FROM updates WHERE id = ?', [id])) });
  }));

  /** Loads a post and checks the actor may change it: its author, or a co-owner or above. */
  async function editable(req) {
    const row = await db.get('SELECT * FROM updates WHERE id = ?', [validId(req.params.id)]);
    if (!row) throw new HttpError(404, 'not_found', 'That update does not exist.');
    if (req.actor.rank < RANK.coowner && row.author_id !== req.actor.id) throw new HttpError(403, 'forbidden', 'You can only change your own updates. Co-owners and owners can change any.');
    return row;
  }

  router.patch('/admin/updates/:id', ...staff, wrap(async (req, res) => {
    const row = await editable(req);
    const input = readInput(req.body, { partial: true });
    const keys = Object.keys(input);
    if (keys.length) await db.run(`UPDATE updates SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, [...keys.map((k) => input[k]), Date.now(), row.id]);
    await audit.record(req.actor, 'update.edit', input.title ?? row.title);
    res.json({ update: card(await db.get('SELECT * FROM updates WHERE id = ?', [row.id])) });
  }));

  router.delete('/admin/updates/:id', ...staff, wrap(async (req, res) => {
    const row = await editable(req);
    await db.run('DELETE FROM updates WHERE id = ?', [row.id]);
    await audit.record(req.actor, 'update.delete', row.title);
    res.json({ ok: true });
  }));

  app.use('/api', router);
}

module.exports = { register, KINDS };
