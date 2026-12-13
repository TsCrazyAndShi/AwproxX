'use strict';
/**
 * Chat attachments and voice messages.
 * Uploads are raw request bodies. They are size limited, checked against an allowlist and (for images) their magic
 * bytes, stored outside the web root with random names, and only ever served to members of the conversation with
 * headers that stop the browser from interpreting them as a page.
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { HttpError, cleanText, int } = require('../util/validate');
const { timeId } = require('../util/ids');
const { createLimiter } = require('../util/rate');

const IMAGE_MAGIC = {
  'image/png': (b) => b.length > 8 && b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG',
  'image/jpeg': (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/gif': (b) => b.length > 6 && /^GIF8[79]a$/.test(b.toString('ascii', 0, 6)),
  'image/webp': (b) => b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP',
};

const INLINE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/aac', 'video/mp4', 'video/webm', 'application/pdf']);
const ALLOWED = new Set([...INLINE, 'text/plain', 'application/zip', 'application/json', 'application/octet-stream']);
const VOICE_OK = new Set(['audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/aac']);

const safeName = (n) => String(n || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').slice(0, 120) || 'file';

function createUploads({ db, config, service }) {
  const dir = path.join(config.data.uploadsDir, 'chat');
  fs.mkdirSync(dir, { recursive: true });
  const limiter = createLimiter({ windowMs: 60_000, max: 20 });

  async function upload(user, { conversationId, name, kind, durationMs, mime: rawMime, body }) {
    if (!limiter.hit(user.id).ok) throw new HttpError(429, 'rate_limited', 'Too many uploads. Please wait a moment.');
    const m = await service.membership(conversationId, user.id);
    service.assertPerm(m, 'send');
    if (!Buffer.isBuffer(body) || !body.length) throw new HttpError(400, 'invalid_input', 'The file was empty.');
    if (body.length > config.chat.maxUploadBytes) throw new HttpError(413, 'payload_too_large', `Files can be up to ${Math.round(config.chat.maxUploadBytes / 1048576)} MB.`);
    const mime = String(rawMime || '').split(';')[0].trim().toLowerCase() || 'application/octet-stream';
    if (!ALLOWED.has(mime)) throw new HttpError(415, 'unsupported_type', 'That file type is not allowed.');
    if (IMAGE_MAGIC[mime] && !IMAGE_MAGIC[mime](body)) throw new HttpError(415, 'unsupported_type', 'That file is not really a valid image.');
    const k = kind === 'voice' ? 'voice' : 'file';
    let dur = 0;
    if (k === 'voice') {
      if (!VOICE_OK.has(mime)) throw new HttpError(415, 'unsupported_type', 'Voice messages must be audio recordings.');
      dur = int(durationMs, { min: 0, max: config.chat.maxVoiceSeconds * 1000, field: 'duration', def: 0 });
    }
    const used = await db.get('SELECT COALESCE(SUM(size), 0) AS n FROM attachments WHERE owner_id = ?', [user.id]);
    if (Number(used.n) + body.length > config.chat.userQuotaBytes) throw new HttpError(413, 'quota_exceeded', 'You have reached your storage limit for chat files.');

    const id = timeId();
    const file = path.join(dir, id);
    await fsp.writeFile(file, body, { mode: 0o600 });
    const fileName = k === 'voice' ? `voice-message.${mime.split('/')[1] || 'webm'}` : safeName(cleanText(name || 'file', { max: 160 }));
    await db.run('INSERT INTO attachments (id, owner_id, conversation_id, name, mime, size, kind, duration_ms, path, sha256, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      id, user.id, m.conversation_id, fileName, mime, body.length, k, dur, id, crypto.createHash('sha256').update(body).digest('hex'), Date.now(),
    ]);
    return service.attachmentView(await db.get('SELECT * FROM attachments WHERE id = ?', [id]));
  }

  async function serve(user, id, res) {
    const a = await db.get('SELECT * FROM attachments WHERE id = ?', [String(id).slice(0, 64)]);
    if (!a) throw new HttpError(404, 'not_found', 'File not found.');
    await service.membership(a.conversation_id, user.id);
    const file = path.join(dir, path.basename(a.path));
    if (!fs.existsSync(file)) throw new HttpError(404, 'not_found', 'File not found.');
    const inline = INLINE.has(a.mime);
    res.set({
      'Content-Type': inline ? a.mime : 'application/octet-stream',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'private, max-age=3600',
    });
    res.sendFile(file);
  }

  return { upload, serve };
}

module.exports = { createUploads };
