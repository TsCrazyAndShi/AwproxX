'use strict';
const crypto = require('node:crypto');

/** URL-safe random token. */
function token(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

/** HMAC for keyed hashing (for example session cookies when a secret is configured). */
function hmac(secret, value) {
  return crypto.createHmac('sha256', secret).update(String(value)).digest('hex');
}

/** Constant-time string comparison that tolerates different lengths. */
function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  const len = Math.max(x.length, y.length, 1);
  const px = Buffer.alloc(len);
  const py = Buffer.alloc(len);
  x.copy(px);
  y.copy(py);
  return crypto.timingSafeEqual(px, py) && x.length === y.length;
}

/** Time-sortable id: 9 base36 chars of milliseconds + 8 random chars. Lexicographic order == creation order. */
function timeId(now = Date.now()) {
  return now.toString(36).padStart(9, '0') + crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, 'x').slice(0, 8).toLowerCase();
}

/** Short human-friendly code (no ambiguous characters). */
function shortCode(length = 8) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

module.exports = { token, sha256, hmac, safeEqual, timeId, shortCode };
