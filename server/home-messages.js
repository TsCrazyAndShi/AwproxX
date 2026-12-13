'use strict';
/**
 * Home screen messages from staff: short notes or photos. Visitors see one at a time and click for another at random.
 * Anyone can read them. Any staff member can post; you can edit or delete your own, and those of anyone ranked below you.
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const express = require('express');
const { HttpError, cleanText, id: validId } = require('./util/validate');
const { timeId, token: makeToken } = require('./util/ids');
const { createLimiter } = require('./util/rate');
const { ROLES, rankOf, actorOf } = require('./roles');

const MAX_MESSAGES = 500;
const MAX_PHOTO = 4 * 1024 * 1024;
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

// So the feature is visible on a new install. Staff can delete these like any other message.
const STARTERS = [
  'Welcome to AWprox X. Click this card for another message from the team.',
  'Press Alt+Space on the desktop to open the Start menu.',
  'Set a panic key in Settings, under Tab cloak and panic key.',
  'Signed in on another device? Your notes, bookmarks and AI chats follow your account.',
  'Pages you visit twice load much faster: the proxy keeps the files that sites allow it to.',
];

/** Identifies an image by its first bytes. The name and Content-Type a client sends are never trusted. */
function sniffImage(b) {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { type: 'image/png', ext: 'png' };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg' };
  if (b.toString('latin1', 0, 4) === 'GIF8') return { type: 'image/gif', ext: 'gif' };
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { type: 'image/webp', ext: 'webp' };
  return null;
}

async function register(ctx) {
  const { app, db, auth, config, audit, site } = ctx;
  const dir = path.join(config.data.uploadsDir, 'messages');
  fs.mkdirSync(dir, { recursive: true });
  const router = express.Router();
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const staff = [auth.requireAdmin, (req, _res, next) => { req.actor = actorOf(req); next(); }];
  const readLimit = createLimiter({ windowMs: 60_000, max: 240 * config.auth.rateScale });
  const postLimit = createLimiter({ windowMs: 60_000, max: 20 * config.auth.rateScale });
  ctx.onClose.push(() => { readLimit.stop(); postLimit.stop(); });
  let list = null;

  const card = (r) => ({ id: r.id, text: r.body, photo: r.image_file ? `/api/home/message/${r.id}/photo` : null, by: { name: r.author_name, role: r.author_role }, at: Number(r.created_at) });
  const rows = async () => { if (!list) list = await db.all('SELECT * FROM home_messages ORDER BY created_at DESC'); return list; };
  const changed = () => { list = null; };

  if (!(await db.get('SELECT 1 AS x FROM home_messages LIMIT 1')) && !(await db.get("SELECT 1 AS x FROM site_settings WHERE key = 'messagesSeeded'"))) {
    const now = Date.now();
    for (const [i, text] of STARTERS.entries()) await db.run("INSERT INTO home_messages (id, body, author_name, author_role, created_at) VALUES (?, ?, 'AWprox team', 'team', ?)", [timeId(), text, now - i * 1000]);
    await db.run("INSERT INTO site_settings (key, value, updated_at, updated_by) VALUES ('messagesSeeded', 'true', ?, 'system')", [now]);
  }

  router.get('/home/message', wrap(async (req, res) => {
    if (!readLimit.hit(req.ip).ok) throw new HttpError(429, 'rate_limited', 'Slow down a little.');
    res.set('Cache-Control', 'no-store');
    if (!site.effective('messages')) return res.json({ enabled: false, message: null, count: 0 });
    const all = await rows();
    const pool = all.length > 1 ? all.filter((r) => r.id !== req.query.not) : all;
    return res.json({ enabled: true, count: all.length, message: pool.length ? card(pool[Math.floor(Math.random() * pool.length)]) : null });
  }));

  router.get('/home/message/:id/photo', wrap(async (req, res) => {
    const r = await db.get('SELECT image_file, image_type FROM home_messages WHERE id = ?', [validId(req.params.id)]);
    if (!r?.image_file || !TYPES.includes(r.image_type)) throw new HttpError(404, 'not_found', 'No photo.');
    res.sendFile(path.basename(r.image_file), { root: dir, headers: { 'Content-Type': r.image_type, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
  }));

  const mayEdit = (actor, r) => r.author_id === actor.id || actor.rank > rankOf(r.author_role);
  const adminCard = (req, r) => ({ ...card(r), canEdit: mayEdit(req.actor, r) });

  router.get('/admin/messages', ...staff, wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store').json({ messages: (await rows()).map((r) => adminCard(req, r)), enabled: site.effective('messages') });
  }));

  async function create(req, text, photo) {
    if (!postLimit.hit(req.actor.id || 'server-key').ok) throw new HttpError(429, 'rate_limited', 'Too many messages this minute.');
    if ((await rows()).length >= MAX_MESSAGES) throw new HttpError(409, 'full', `There are already ${MAX_MESSAGES} messages. Delete some first.`);
    const id = timeId();
    let file = null;
    if (photo) {
      file = `${id}-${makeToken(6)}.${photo.kind.ext}`;
      await fsp.writeFile(path.join(dir, file), photo.body, { mode: 0o600 });
    }
    await db.run('INSERT INTO home_messages (id, body, image_file, image_type, author_id, author_name, author_role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [id, text, file, photo?.kind.type || null, req.actor.id, req.actor.name || 'Staff', ROLES[req.actor.rank], Date.now()]);
    changed();
    const row = await db.get('SELECT * FROM home_messages WHERE id = ?', [id]);
    ctx.live?.emit('message:new', card(row));
    await audit.record(req.actor, photo ? 'message.photo' : 'message.post', '', text || '(photo)');
    return row;
  }

  router.post('/admin/messages', ...staff, wrap(async (req, res) => {
    const text = cleanText(req.body?.text, { min: 1, max: 280, multiline: true, field: 'message' });
    res.status(201).json({ message: adminCard(req, await create(req, text, null)) });
  }));

  router.post('/admin/messages/photo', ...staff, express.raw({ type: TYPES, limit: MAX_PHOTO }), wrap(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'invalid_input', 'Send a PNG, JPEG, WebP or GIF image (4 MB maximum).');
    const kind = sniffImage(req.body);
    if (!kind) throw new HttpError(400, 'invalid_image', 'That file is not a PNG, JPEG, WebP or GIF image.');
    const text = cleanText(req.query.text ?? '', { max: 280, multiline: true, field: 'caption' });
    res.status(201).json({ message: adminCard(req, await create(req, text, { body: req.body, kind })) });
  }));

  async function editable(req) {
    const r = await db.get('SELECT * FROM home_messages WHERE id = ?', [validId(req.params.id)]);
    if (!r) throw new HttpError(404, 'not_found', 'That message is gone.');
    if (!mayEdit(req.actor, r)) throw new HttpError(403, 'forbidden', 'You can only change your own messages and those of people ranked below you.');
    return r;
  }

  router.patch('/admin/messages/:id', ...staff, wrap(async (req, res) => {
    const r = await editable(req);
    const text = cleanText(req.body?.text, { min: r.image_file ? 0 : 1, max: 280, multiline: true, field: 'message' });
    await db.run('UPDATE home_messages SET body = ? WHERE id = ?', [text, r.id]);
    changed();
    await audit.record(req.actor, 'message.edit', '', text);
    res.json({ message: adminCard(req, await db.get('SELECT * FROM home_messages WHERE id = ?', [r.id])) });
  }));

  router.delete('/admin/messages/:id', ...staff, wrap(async (req, res) => {
    const r = await editable(req);
    await db.run('DELETE FROM home_messages WHERE id = ?', [r.id]);
    if (r.image_file) fsp.unlink(path.join(dir, path.basename(r.image_file))).catch(() => {});
    changed();
    ctx.live?.emit('message:gone', { id: r.id });
    await audit.record(req.actor, 'message.delete', r.author_name, r.body || '(photo)');
    res.json({ ok: true });
  }));

  app.use('/api', router);
}

module.exports = { register, sniffImage, STARTERS };
