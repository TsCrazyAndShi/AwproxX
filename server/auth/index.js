'use strict';
/**
 * Accounts: sign up, log in, guests, password reset, profiles, avatars, settings sync.
 * Passwords are hashed with scrypt, sessions live on the server, the cookie is HttpOnly.
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const express = require('express');
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const { hashPassword, verifyPassword, needsRehash, dummyVerify } = require('./passwords');
const { createSessions } = require('./sessions');
const { createMailer } = require('./mail');
const v = require('../util/validate');
const { isStaff, OG_NOW } = require('../roles');
const { HttpError } = v;
const { token: makeToken, sha256, safeEqual, timeId, shortCode } = require('../util/ids');
const { createLimiter } = require('../util/rate');
const { NAMED_KEY } = require('../api-keys');

const LOCK_AFTER = 8;
const LOCK_MS = 15 * 60_000;

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k || k in out) continue;
    try {
      out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      out[k] = part.slice(i + 1).trim();
    }
  }
  return out;
}

function sniffImage(buf) {
  if (buf.length > 12 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { ext: 'png', mime: 'image/png' };
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  return null;
}

async function createAuth(ctx) {
  const { app, config, db, log } = ctx;
  const sessions = createSessions({ db, config });
  const mailer = createMailer(config, log);
  const events = new EventEmitter();
  const avatarDir = path.join(config.data.uploadsDir, 'avatars');
  await fsp.mkdir(avatarDir, { recursive: true });

  const secureNames = ['__Host-awx_sid', 'awx_sid'];
  // On https only the first counts: a page on a neighbouring address (websites open on one, PROXY_SUBDOMAIN) could plant the other.
  const goodNames = config.tls || config.isProd ? secureNames.slice(0, 1) : secureNames;
  const isSecure = (req) => Boolean(req.secure || config.tls || config.isProd);
  const cookieNameFor = (req) => (isSecure(req) ? '__Host-awx_sid' : 'awx_sid');

  // Failed sign-ins count per account and address: usernames are public, so nobody may lock someone out from everywhere.
  // The key holds the end of the password hash, so a new password (a reset) starts the count afresh.
  const failures = createLimiter({ windowMs: LOCK_MS, max: LOCK_AFTER });
  const failKey = (user, req) => `${user.id}|${req.ip}|${String(user.password_hash).slice(-16)}`;

  // ---------------------------------------------------------------- serialization
  const avatarUrl = (u) => (u.avatar_file ? `/api/users/${u.id}/avatar?v=${encodeURIComponent(u.avatar_file.slice(-12))}` : null);
  const publicUser = (u) => ({
    id: u.id,
    username: u.username,
    displayName: u.display_name,
    bio: u.bio,
    avatarUrl: avatarUrl(u),
    avatarColor: u.avatar_color,
    status: u.status,
    isGuest: Boolean(u.is_guest),
    role: u.role,
    og: Boolean(u.og) && !u.is_guest, // guests get no tags; an upgraded guest keeps the mark from when it arrived
    tags: u.is_guest ? [] : ctx.tags?.of(u.tags) || [], // custom name tags (server/user-tags.js)
    createdAt: u.created_at,
  });
  const selfUser = (u) => ({ ...publicUser(u), email: u.email || '', settingsUpdatedAt: u.settings_updated_at });

  // ---------------------------------------------------------------- resolution
  async function fromCookieHeader(header) {
    const cookies = parseCookies(header);
    for (const name of goodNames) {
      if (cookies[name]) {
        const hit = await sessions.resolve(cookies[name]);
        if (hit) return { ...hit, cookieName: name };
      }
    }
    return null;
  }

  function setCookie(req, res, tokenValue, expiresAt) {
    res.cookie(cookieNameFor(req), tokenValue, { httpOnly: true, sameSite: config.auth.sameSite, secure: isSecure(req) || config.auth.sameSite === 'none', path: '/', expires: new Date(expiresAt) });
  }

  function clearCookies(req, res) {
    for (const name of secureNames) res.clearCookie(name, { httpOnly: true, sameSite: 'lax', secure: name.startsWith('__Host-') || isSecure(req), path: '/' });
  }

  // ---------------------------------------------------------------- middleware
  /**
   * Bots and scripts send a key instead of a cookie: a named one (server/api-keys.js), or the server's own. A person chose that
   * one, so wrong tries count per address. A named key is 256 random bits, which nobody guesses: not counting those keeps a bot
   * with a switched-off key from locking its address.
   */
  async function attachKey(req, key) {
    const named = NAMED_KEY.test(key);
    const guesses = `key|${ipKeyGenerator(req.ip)}`; // one IPv6 line has endless addresses: they count together
    const tries = failures.hit(guesses, 0); // a look, not a try
    if (!named && !tries.remaining) throw new HttpError(429, 'key_locked', `Too many wrong keys. Try again in ${Math.ceil(tries.retryMs / 60000)} minute(s).`);
    if (config.auth.adminApiKey && safeEqual(key, config.auth.adminApiKey)) req.adminKey = true;
    else if (named) req.apiKey = await ctx.apiKeys?.find(key);
    else failures.hit(guesses);
  }

  const attachUser = async (req, _res, next) => {
    try {
      const hit = await fromCookieHeader(req.headers.cookie);
      req.auth = hit;
      req.user = hit?.user || null;
      const key = hit ? '' : req.get('x-admin-key');
      if (key) await attachKey(req, key);
    } catch (err) {
      return next(err);
    }
    return next();
  };

  const requireAuth = (req, _res, next) => (req.user ? next() : next(new HttpError(401, 'unauthorized', 'Sign in to continue.')));
  const requireAccount = (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'unauthorized', 'Sign in to continue.'));
    if (req.user.is_guest) return next(new HttpError(403, 'account_required', 'Create an account to use this feature.'));
    return next();
  };
  const requireAdmin = (req, _res, next) => {
    if (req.adminKey || isStaff((req.user || req.apiKey)?.role)) return next();
    const why = !req.get('x-admin-key') ? 'Administrator access required.'
      : req.user ? 'You are signed in, so the key is not used. Sign out first.' : 'That key does not work. It may be mistyped or switched off.';
    return next(new HttpError(403, 'forbidden', why));
  };

  /** True when the browser's Origin is this site. HTTPS usually ends at nginx, so Node itself only sees plain HTTP: an https Origin
   *  for this same host is this site, and an http one counts only if the request really arrived over http. */
  const isOwnOrigin = (req, origin) => {
    let url;
    try { url = new URL(origin); } catch { return false; }
    if (url.host !== String(req.get('host') || '').toLowerCase()) return false;
    if (url.protocol === 'https:') return true;
    const arrivedOver = String(req.headers['x-forwarded-proto'] || req.protocol).split(',')[0].trim().toLowerCase();
    return url.protocol === `${arrivedOver}:`;
  };

  /** CSRF defence for cookie-authenticated browsers: state-changing requests must come from an allowed origin. */
  const originGuard = (req, _res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
    const hasCookie = Boolean(req.headers.cookie && secureNames.some((n) => req.headers.cookie.includes(`${n}=`)));
    if (!hasCookie) return next();
    const origin = req.headers.origin;
    const sameSite = req.headers['sec-fetch-site'];
    if (origin) {
      if (isOwnOrigin(req, origin) || config.allowedOrigins.has(origin)) return next();
      return next(new HttpError(403, 'bad_origin', 'Request blocked: unexpected origin.'));
    }
    if (sameSite && sameSite !== 'same-origin' && sameSite !== 'none') return next(new HttpError(403, 'bad_origin', 'Request blocked: cross-site request.'));
    return next();
  };

  // The limiter's own notices go to the server log as one line each, not a raw stack trace.
  const limiterNote = (err, note) => `[auth] ${note || 'rate limiter'}: ${err?.message || err}${err?.code ? ` (${err.code})` : ''}`;
  const limiterLog = { warn: (err, note) => log.warn?.(limiterNote(err, note)), error: (err, note) => log.error?.(limiterNote(err, note)) };
  const limit = (windowMs, max) => rateLimit({ windowMs, limit: max * config.auth.rateScale, standardHeaders: 'draft-7', legacyHeaders: false, logger: limiterLog, message: { error: 'rate_limited', message: 'Too many attempts. Please wait a few minutes and try again.' } });
  const loginLimit = limit(60_000, 12);
  const signupLimit = limit(60_000, 6);
  const forgotLimit = limit(10 * 60_000, 5);
  const guestLimit = limit(60_000, 10);

  // ---------------------------------------------------------------- router
  const router = express.Router();
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  router.get('/auth/me', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store').json({
      user: req.user ? selfUser(req.user) : null,
      features: { signups: ctx.site.effective('signups'), guests: ctx.site.effective('guests'), mail: mailer.configured, minPasswordLength: config.auth.minPasswordLength },
    });
  }));

  router.post('/auth/signup', signupLimit, wrap(async (req, res) => {
    if (!ctx.site.effective('signups')) throw new HttpError(403, 'signups_disabled', 'Sign-ups are turned off on this server.');
    const body = req.body || {};
    const name = v.username(body.username);
    const mail = v.email(body.email);
    const pass = v.password(body.password, { min: config.auth.minPasswordLength, userHints: [name, mail.split('@')[0]] });
    const display = body.displayName ? v.cleanText(body.displayName, { max: 40, min: 1, field: 'display name' }) : name;
    const hash = await hashPassword(pass, { N: config.auth.scryptN });
    const now = Date.now();
    const guest = req.user?.is_guest ? req.user : null;
    try {
      if (guest) {
        // Upgrade the current guest in place so their chats and history are kept.
        await db.run('UPDATE users SET username = ?, username_lc = ?, email = ?, email_lc = ?, password_hash = ?, is_guest = 0, expires_at = 0, display_name = ? WHERE id = ?', [name, name.toLowerCase(), mail || null, mail ? mail.toLowerCase() : null, hash, display, guest.id]);
        sessions.forget(guest.id);
        const user = await db.get('SELECT * FROM users WHERE id = ?', [guest.id]);
        await sessions.revokeAllFor(user.id, req.auth.tokenId);
        events.emit('profile', user);
        return res.status(200).json({ user: selfUser(user), upgraded: true });
      }
      const id = timeId();
      await db.run('INSERT INTO users (id, username, username_lc, email, email_lc, password_hash, display_name, avatar_color, created_at, last_seen_at, og) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [id, name, name.toLowerCase(), mail || null, mail ? mail.toLowerCase() : null, hash, display, Math.floor(Math.random() * 360), now, now, OG_NOW]);
      const user = await db.get('SELECT * FROM users WHERE id = ?', [id]);
      const s = await sessions.create(user, req);
      setCookie(req, res, s.token, s.expiresAt);
      return res.status(201).json({ user: selfUser(user) });
    } catch (err) {
      if (db.isDuplicate(err)) {
        const takenName = await db.get('SELECT 1 AS x FROM users WHERE username_lc = ?', [name.toLowerCase()]);
        throw new HttpError(409, takenName ? 'username_taken' : 'email_taken', takenName ? 'That username is already taken.' : 'An account with that email already exists.');
      }
      throw err;
    }
  }));

  router.post('/auth/login', loginLimit, wrap(async (req, res) => {
    const ident = v.cleanText(req.body?.identifier ?? '', { max: 254, min: 1, field: 'username or email' }).toLowerCase();
    const pass = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!pass || pass.length > 200) throw new HttpError(400, 'invalid_input', 'Enter your password.');
    const user = await db.get('SELECT * FROM users WHERE (username_lc = ? OR email_lc = ?) AND is_guest = 0', [ident, ident]);
    const now = Date.now();
    if (!user) {
      await dummyVerify(pass, { N: config.auth.scryptN });
      throw new HttpError(401, 'invalid_credentials', 'Wrong username or password.');
    }
    const key = failKey(user, req);
    const tries = failures.hit(key, 0); // a look, not a try
    if (!tries.remaining) throw new HttpError(429, 'account_locked', `Too many failed attempts. Try again in ${Math.ceil(tries.retryMs / 60000)} minute(s).`);
    const ok = await verifyPassword(pass, user.password_hash);
    if (!ok) {
      failures.hit(key);
      throw new HttpError(401, 'invalid_credentials', 'Wrong username or password.');
    }
    if (user.banned_until > now) throw new HttpError(403, 'banned', user.ban_reason ? `This account is suspended: ${user.ban_reason}` : 'This account is suspended.');
    failures.reset(key);
    const updates = ['last_seen_at = ?'];
    const params = [now];
    if (needsRehash(user.password_hash, { N: config.auth.scryptN })) {
      updates.push('password_hash = ?');
      params.push(await hashPassword(pass, { N: config.auth.scryptN }));
    }
    await db.run(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, [...params, user.id]);
    // A new session on every login prevents session fixation. Any guest session being replaced is left to expire.
    const fresh = await db.get('SELECT * FROM users WHERE id = ?', [user.id]);
    const s = await sessions.create(fresh, req);
    setCookie(req, res, s.token, s.expiresAt);
    res.json({ user: selfUser(fresh) });
  }));

  router.post('/auth/guest', guestLimit, wrap(async (req, res) => {
    if (!ctx.site.effective('guests')) throw new HttpError(403, 'guests_disabled', 'Guest access is turned off on this server.');
    if (req.user) return res.json({ user: selfUser(req.user) });
    const now = Date.now();
    const id = timeId();
    const code = shortCode(6).toLowerCase();
    await db.run('INSERT INTO users (id, username, username_lc, is_guest, display_name, avatar_color, created_at, last_seen_at, expires_at, og) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?)', [id, `guest-${code}`, `guest-${code}`, `Guest ${code.slice(0, 4).toUpperCase()}`, Math.floor(Math.random() * 360), now, now, now + config.auth.guestHours * 3600_000, OG_NOW]);
    const user = await db.get('SELECT * FROM users WHERE id = ?', [id]);
    const s = await sessions.create(user, req);
    setCookie(req, res, s.token, s.expiresAt);
    return res.status(201).json({ user: selfUser(user) });
  }));

  router.post('/auth/logout', wrap(async (req, res) => {
    if (req.auth) await sessions.revoke(req.auth.tokenId, { isId: true });
    clearCookies(req, res);
    res.json({ ok: true });
  }));

  router.post('/auth/password/forgot', forgotLimit, wrap(async (req, res) => {
    const mail = v.email(req.body?.email, { required: true }).toLowerCase();
    const user = await db.get('SELECT * FROM users WHERE email_lc = ? AND is_guest = 0', [mail]);
    let delivery = mailer.configured ? 'email' : 'not_configured';
    if (user) {
      const raw = makeToken(32);
      const expiresAt = Date.now() + config.auth.resetTtlMinutes * 60_000;
      await db.run('DELETE FROM password_resets WHERE user_id = ?', [user.id]);
      await db.run('INSERT INTO password_resets (id, user_id, expires_at) VALUES (?, ?, ?)', [sha256(raw), user.id, expiresAt]);
      const link = `${config.publicUrl}/#reset=${raw}`;
      const sent = await mailer.send({ to: user.email, subject: 'Reset your AWprox X password', text: `Hi ${user.display_name},\n\nOpen this link, then open AWprox the way you usually do: it asks for your new password. The link works once and expires in ${config.auth.resetTtlMinutes} minutes:\n\n${link}\n\nIf you did not ask for this, you can ignore this message.` });
      delivery = sent.delivered ? 'email' : 'not_configured';
    }
    // Same response whether or not the address exists, so this cannot be used to find accounts.
    res.status(202).json({ ok: true, delivery, message: delivery === 'email' ? 'If that address has an account, a reset link is on its way.' : 'If that address has an account, a reset link was created. Email is not configured on this server, so ask the server operator for the link in the server log.' });
  }));

  router.post('/auth/password/reset', forgotLimit, wrap(async (req, res) => {
    const raw = typeof req.body?.token === 'string' ? req.body.token : '';
    if (raw.length < 20 || raw.length > 100) throw new HttpError(400, 'invalid_token', 'That reset link is not valid.');
    const row = await db.get('SELECT * FROM password_resets WHERE id = ?', [sha256(raw)]);
    if (!row || row.used_at || row.expires_at <= Date.now()) throw new HttpError(400, 'invalid_token', 'That reset link has expired or was already used.');
    const user = await db.get('SELECT * FROM users WHERE id = ?', [row.user_id]);
    if (!user) throw new HttpError(400, 'invalid_token', 'That reset link is not valid.');
    const pass = v.password(req.body?.password, { min: config.auth.minPasswordLength, userHints: [user.username, (user.email || '').split('@')[0]] });
    const hash = await hashPassword(pass, { N: config.auth.scryptN });
    await db.tx(async (t) => {
      await t.run('UPDATE users SET password_hash = ? WHERE id = ?', [hash, user.id]);
      await t.run('UPDATE password_resets SET used_at = ? WHERE id = ?', [Date.now(), row.id]);
    });
    await sessions.revokeAllFor(user.id);
    res.json({ ok: true, message: 'Your password was changed. Sign in with the new password.' });
  }));

  router.post('/auth/password/change', requireAccount, loginLimit, wrap(async (req, res) => {
    const current = typeof req.body?.current === 'string' ? req.body.current : '';
    if (!(await verifyPassword(current, req.user.password_hash))) throw new HttpError(403, 'invalid_credentials', 'Your current password is not right.');
    const pass = v.password(req.body?.next, { min: config.auth.minPasswordLength, userHints: [req.user.username, (req.user.email || '').split('@')[0]] });
    await db.run('UPDATE users SET password_hash = ? WHERE id = ?', [await hashPassword(pass, { N: config.auth.scryptN }), req.user.id]);
    await sessions.revokeAllFor(req.user.id, req.auth.tokenId);
    res.json({ ok: true, message: 'Password changed. Other devices were signed out.' });
  }));

  router.get('/auth/sessions', requireAuth, wrap(async (req, res) => {
    const rows = await sessions.list(req.user.id);
    res.json({ sessions: rows.map((s) => ({ id: s.id.slice(0, 16), current: s.id === req.auth.tokenId, createdAt: s.created_at, lastSeenAt: s.last_seen_at, ip: s.ip, userAgent: s.user_agent })) });
  }));

  router.post('/auth/sessions/revoke-others', requireAuth, wrap(async (req, res) => {
    await sessions.revokeAllFor(req.user.id, req.auth.tokenId);
    res.json({ ok: true });
  }));

  // ---- profile
  router.get('/me/profile', requireAuth, (req, res) => res.json({ user: selfUser(req.user) }));

  router.patch('/me/profile', requireAuth, wrap(async (req, res) => {
    const b = req.body || {};
    const sets = [];
    const params = [];
    if (b.displayName !== undefined) { sets.push('display_name = ?'); params.push(v.cleanText(b.displayName, { max: 40, min: 1, field: 'display name' })); }
    if (b.bio !== undefined) { sets.push('bio = ?'); params.push(v.cleanText(b.bio, { max: 280, multiline: true, field: 'bio' })); }
    if (b.status !== undefined) { sets.push('status = ?'); params.push(v.oneOf(b.status, ['online', 'away', 'invisible'], 'status')); }
    if (b.avatarColor !== undefined) { sets.push('avatar_color = ?'); params.push(v.int(b.avatarColor, { min: 0, max: 359, field: 'avatar colour' })); }
    if (!sets.length) throw new HttpError(400, 'invalid_input', 'Nothing to update.');
    await db.run(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, [...params, req.user.id]);
    sessions.forget(req.user.id);
    const user = await db.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
    events.emit('profile', user);
    res.json({ user: selfUser(user) });
  }));

  router.post('/me/avatar', requireAccount, express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '600kb' }), wrap(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'invalid_input', 'Send a PNG, JPEG or WebP image (600 KB maximum).');
    const kind = sniffImage(req.body);
    if (!kind) throw new HttpError(400, 'invalid_image', 'That file is not a PNG, JPEG or WebP image.');
    const file = `${req.user.id}-${makeToken(6)}.${kind.ext}`;
    await fsp.writeFile(path.join(avatarDir, file), req.body, { mode: 0o600 });
    if (req.user.avatar_file) fsp.unlink(path.join(avatarDir, path.basename(req.user.avatar_file))).catch(() => {});
    await db.run('UPDATE users SET avatar_file = ? WHERE id = ?', [file, req.user.id]);
    sessions.forget(req.user.id);
    const user = await db.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
    events.emit('profile', user);
    res.json({ user: selfUser(user) });
  }));

  router.delete('/me/avatar', requireAccount, wrap(async (req, res) => {
    if (req.user.avatar_file) fsp.unlink(path.join(avatarDir, path.basename(req.user.avatar_file))).catch(() => {});
    await db.run('UPDATE users SET avatar_file = NULL WHERE id = ?', [req.user.id]);
    sessions.forget(req.user.id);
    const user = await db.get('SELECT * FROM users WHERE id = ?', [req.user.id]);
    events.emit('profile', user);
    res.json({ user: selfUser(user) });
  }));

  router.get('/users/:id/avatar', requireAuth, wrap(async (req, res) => {
    const row = await db.get('SELECT avatar_file FROM users WHERE id = ?', [String(req.params.id).slice(0, 64)]);
    if (!row?.avatar_file) throw new HttpError(404, 'not_found', 'No avatar.');
    const file = path.join(avatarDir, path.basename(row.avatar_file));
    if (!fs.existsSync(file)) throw new HttpError(404, 'not_found', 'No avatar.');
    const ext = path.extname(file).slice(1);
    res.set({ 'Content-Type': ext === 'jpg' ? 'image/jpeg' : `image/${ext}`, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
    res.sendFile(file);
  }));

  router.get('/users/search', requireAccount, wrap(async (req, res) => {
    const q = v.cleanText(req.query.q ?? '', { max: 40, field: 'search' }).toLowerCase();
    if (q.length < 2) return res.json({ users: [] });
    const like = `${q.replace(/[!%_]/g, '!$&')}%`; // ! and not a backslash, which MySQL reads as the start of something else
    const rows = await db.all(
      `SELECT * FROM users WHERE is_guest = 0 AND id <> ? AND (username_lc LIKE ? ESCAPE '!' OR LOWER(display_name) LIKE ? ESCAPE '!')
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.blocker_id = users.id AND b.blocked_id = ?) ORDER BY username_lc LIMIT 10`,
      [req.user.id, like, like, req.user.id],
    );
    res.json({ users: rows.map(publicUser) });
  }));

  // Settings follow the account through account sync (server/sync.js, key "settings").

  // ---------------------------------------------------------------- mount
  app.use('/api', attachUser, originGuard, router);

  const sweepTimer = setInterval(() => sessions.sweep().catch((e) => log.warn('[auth] sweep failed', e.message)), 10 * 60_000);
  sweepTimer.unref();
  sessions.sweep().catch(() => {});

  return {
    sessions,
    mailer,
    events,
    publicUser,
    selfUser,
    attachUser,
    requireAuth,
    requireAccount,
    requireAdmin,
    originGuard,
    fromCookieHeader,
    parseCookies,
    close: () => { clearInterval(sweepTimer); failures.stop(); },
  };
}

module.exports = { createAuth, parseCookies };
