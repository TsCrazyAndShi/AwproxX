'use strict';
/**
 * Server-side sessions. The browser only holds a random token in an HttpOnly cookie; the database holds a hash of it.
 * A 10 second in-memory cache keeps hot paths (every API call, every socket) off the database.
 */
const { token: makeToken, sha256, hmac } = require('../util/ids');

const CACHE_MS = 10_000;
const TOUCH_MS = 60_000;

function createSessions({ db, config }) {
  const cache = new Map();
  const secret = config.auth.sessionSecret;
  const hashToken = (t) => (secret ? hmac(secret, t) : sha256(t));

  async function create(user, req) {
    const token = makeToken(32);
    const id = hashToken(token);
    const now = Date.now();
    const absolute = user.is_guest ? Math.min(user.expires_at || Infinity, now + config.auth.guestHours * 3600_000) : now + config.auth.sessionDays * 86400_000;
    await db.run('INSERT INTO sessions (id, user_id, created_at, last_seen_at, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      id, user.id, now, now, absolute, String(req?.ip || '').slice(0, 64), String(req?.headers?.['user-agent'] || '').slice(0, 200),
    ]);
    return { token, id, expiresAt: absolute };
  }

  /** Resolve a raw cookie token to { session, user } or null. */
  async function resolve(token) {
    if (!token || typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    return byId(hashToken(token));
  }

  /** The same for a session's id, which only the server knows how to name (server/awx-pass.js). */
  async function byId(id) {
    const now = Date.now();
    const hit = cache.get(id);
    if (hit && now - hit.at < CACHE_MS && hit.session.expires_at > now) return hit.value;
    const session = await db.get('SELECT * FROM sessions WHERE id = ?', [id]);
    if (!session) { cache.delete(id); return null; }
    const idleLimit = config.auth.sessionIdleHours * 3600_000;
    if (session.expires_at <= now || now - session.last_seen_at > idleLimit) {
      await db.run('DELETE FROM sessions WHERE id = ?', [id]);
      cache.delete(id);
      return null;
    }
    const user = await db.get('SELECT * FROM users WHERE id = ?', [session.user_id]);
    if (!user || (user.is_guest && user.expires_at && user.expires_at <= now) || (user.banned_until && user.banned_until > now)) return null;
    if (now - session.last_seen_at > TOUCH_MS) {
      session.last_seen_at = now;
      db.run('UPDATE sessions SET last_seen_at = ? WHERE id = ?', [now, id]).catch(() => {});
      db.run('UPDATE users SET last_seen_at = ? WHERE id = ?', [now, user.id]).catch(() => {});
    }
    const value = { session, user, tokenId: id };
    cache.set(id, { at: now, session, value });
    if (cache.size > 5000) for (const k of cache.keys()) { cache.delete(k); if (cache.size < 4000) break; }
    return value;
  }

  function forget(userId) {
    for (const [k, v] of cache) if (v.value.user.id === userId) cache.delete(k);
  }

  async function revoke(tokenOrId, { isId = false } = {}) {
    const id = isId ? tokenOrId : hashToken(tokenOrId);
    cache.delete(id);
    await db.run('DELETE FROM sessions WHERE id = ?', [id]);
  }

  async function revokeAllFor(userId, exceptId = '') {
    forget(userId);
    await db.run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', [userId, exceptId]);
  }

  async function list(userId) {
    return db.all('SELECT id, created_at, last_seen_at, expires_at, ip, user_agent FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC', [userId]);
  }

  async function sweep() {
    const now = Date.now();
    await db.run('DELETE FROM sessions WHERE expires_at <= ?', [now]);
    await db.run('DELETE FROM sessions WHERE last_seen_at < ?', [now - config.auth.sessionIdleHours * 3600_000]);
    await db.run('DELETE FROM password_resets WHERE expires_at <= ?', [now]);
    await db.run('DELETE FROM users WHERE is_guest = 1 AND expires_at > 0 AND expires_at <= ?', [now]);
  }

  return { create, resolve, byId, revoke, revokeAllFor, list, sweep, forget, hashToken };
}

module.exports = { createSessions };
