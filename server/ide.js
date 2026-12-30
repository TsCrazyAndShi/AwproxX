'use strict';
/**
 * The owner's IDE (public/js/os/apps/ide.js): the files of this server, a search through AWprox's own code, a terminal and a restart.
 * It can change everything AWprox's account on this server can, so each step of the way in is checked here, never only in the page:
 *
 *   1. the owner's own sign-in. An API key, also the server's, is no person and does not count
 *   2. the owner's passcode, which is set in the server's own terminal (npm run passcode). No setting leaves it out
 *   3. websites have an address of their own (PROXY_SUBDOMAIN). Without one a website opened in AWprox is at AWprox's address, and
 *      what it runs could reach this page
 *   4. HTTPS, except on this computer itself
 *
 * Unlocking gives the page a key that only its memory holds: no cookie sends it, no other page can read it. It works in the sign-in
 * that made it, and ends after 12 hours, with a new passcode, a sign-out or a restart. After 15 minutes without use it opens nothing
 * more until the passcode is typed again; what runs in a terminal goes on meanwhile.
 */
const express = require('express');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { HttpError } = require('./util/validate');
const { token, sha256 } = require('./util/ids');
const { createLimiter } = require('./util/rate');
const { verifyPassword } = require('./auth/passwords');
const { actorOf } = require('./roles');
const envFile = require('./env-file');
const settings = require('./settings');

const IDLE_MS = 15 * 60_000;
const LONGEST_MS = 12 * 3600_000;
const TRIES = 5; // wrong passcodes, then
const TRIES_MS = 15 * 60_000; // nobody gets in for so long
const MAX_TEXT = 2 * 1024 * 1024; // what the editor opens
const MAX_HITS = 300;
const TERMINALS = 6;
const SKIP = new Set(['node_modules', '.git', 'graphify-out', '.superpowers']); // not searched
const LOCAL = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d+)?$/i;

const versionOf = (buf) => sha256(buf).slice(0, 16);
const without = (names) => { const env = { ...process.env }; for (const name of names) delete env[name]; return env; };
/** A shell needs none of AWprox's settings, such as the database's password. */
const shellEnv = () => without([...settings.KNOWN.keys(), ...settings.HIDDEN, ...settings.OTHERS, 'AWX_UNDER', 'AWX_AT']);
/** What a new server starts with: it reads .env itself, and what somebody else set (Docker, systemd) stays. */
const startEnv = () => without([...envFile.loaded, 'AWX_AT']);

function register(ctx) {
  const { app, auth, config, audit, log, io } = ctx;
  const root = ctx.overrides.ideRoot || config.root;
  const now = ctx.overrides.ideNow || Date.now;
  const open = new Map(); // hash of the key -> { session, passcode, since, used, terminals }
  const wrong = createLimiter({ windowMs: TRIES_MS, max: TRIES });

  const drop = (id) => { const found = open.get(id); open.delete(id); for (const end of found?.terminals || []) end(); };
  /** Whether what opened it still is so: the sign-in, the owner's role, the passcode, and no more than 12 hours. */
  const holds = (found, hit) => hit?.tokenId === found.session && hit.user.role === 'owner' && hit.user.passcode_hash === found.passcode && now() - found.since <= LONGEST_MS;
  /** Nobody used it for a while, so it is locked. Its terminals go on: a long job is not cut off because nobody types. */
  const asleep = (found) => now() - found.used > IDLE_MS;
  /** The open IDE a key belongs to, or null. `use`: this counts as somebody working in it. */
  function find(key, hit, use = true) {
    const id = sha256(String(key || ''));
    const found = open.get(id);
    if (!found || found.session !== hit?.tokenId) return null;
    if (!holds(found, hit)) { drop(id); return null; }
    if (asleep(found)) return null;
    if (use) found.used = now();
    return found;
  }
  // An open terminal asks for nothing, so somebody has to look whether it may stay.
  const watch = setInterval(async () => {
    for (const [id, found] of open) {
      let hit;
      try { hit = await auth.sessions.byId(found.session); } catch { continue; /* the database is away: nothing is known */ }
      if (!holds(found, hit) || (asleep(found) && !found.terminals.size)) drop(id);
    }
  }, 5000);
  watch.unref();
  ctx.onClose.push(() => { clearInterval(watch); wrong.stop(); for (const id of open.keys()) drop(id); });

  /** Why the IDE cannot open at this address, or ''. */
  function closed(req) {
    const host = String(req.headers.host || '');
    const from = req.get('origin');
    const local = LOCAL.test(host) && !req.get('x-forwarded-for') && (!from || LOCAL.test(from.replace(/^https?:\/\//, ''))); // a proxy in between brings people from elsewhere, whatever it calls them
    if (config.proxy.enabled && ctx.place(req).kind !== 'app') {
      return config.proxy.subdomain && local ? `Open AWprox as http://localhost${host.slice(host.lastIndexOf(':'))} for this: a bare number has no room for the websites' own address.`
        : 'Websites opened in AWprox share its address here, so one of them could reach into the server through this page. Give them their own first: PROXY_SUBDOMAIN=web in .env (docs/IDE.md), then restart.';
    }
    return req.secure || local ? '' : 'This connection is not encrypted, so others could read the passcode. Open AWprox over https://.';
  }

  const router = express.Router();
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  /** Runs `fn(req, found)` for the owner with an open IDE and sends what it gives. File errors become words. */
  const inside = (fn) => wrap(async (req, res) => {
    const found = find(req.get('x-awx-ide'), req.auth);
    if (!found) throw new HttpError(401, 'ide_locked', 'The IDE is locked. Enter your passcode.');
    try { res.json(await fn(req, found) || { ok: true }); } catch (err) {
      if (err instanceof HttpError || !err.code) throw err;
      const says = { ENOENT: [404, 'not_found', 'That is not there any more.'], EEXIST: [409, 'exists', 'Something with that name is already there.'], EACCES: [403, 'no_right', 'AWprox\'s account on this server may not do that.'], EPERM: [403, 'no_right', 'AWprox\'s account on this server may not do that.'], EROFS: [403, 'no_right', 'The server protects this folder from changes (ReadWritePaths in its service file, docs/IDE.md).'], ENOTDIR: [400, 'not_a_folder', 'That is not a folder.'], EISDIR: [400, 'is_a_folder', 'That is a folder.'] }[err.code];
      if (!says) throw err;
      throw new HttpError(...says);
    }
  });
  router.use('/ide', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!req.user) return next(new HttpError(401, 'unauthorized', 'Sign in to continue.'));
    return next(req.user.role === 'owner' && !req.user.is_guest ? undefined : new HttpError(403, 'forbidden', 'Only the owner can open the IDE.'));
  }, express.json({ limit: '6mb' })); // nobody else gets that much read
  const note = (req, action, target = '') => audit.record(actorOf(req), `ide.${action}`, target);

  router.get('/ide/state', (req, res) => res.json({ open: Boolean(find(req.get('x-awx-ide'), req.auth, false)), closed: closed(req), passcode: Boolean(req.user.passcode_hash) }));

  router.post('/ide/unlock', wrap(async (req, res) => {
    const why = closed(req);
    if (why) throw new HttpError(409, 'closed', why);
    if (!req.user.passcode_hash) throw new HttpError(409, 'no_passcode', `Your passcode is not set yet. In the server's own terminal: npm run passcode -- ${req.user.username}`);
    const { ok, retryMs } = wrong.hit(req.user.id); // counted before it is checked, so many at once are still five
    if (!ok) throw new HttpError(429, 'too_many', `Too many wrong passcodes. Try again in ${Math.ceil(retryMs / 60_000)} minutes.`);
    if (!(await verifyPassword(String(req.body?.passcode ?? ''), req.user.passcode_hash))) {
      await note(req, 'wrong passcode', req.ip);
      log.warn?.(`[ide] wrong passcode for ${req.user.username} from ${req.ip}`);
      throw new HttpError(403, 'wrong_passcode', 'That is not your passcode.');
    }
    wrong.reset(req.user.id);
    const before = sha256(String(req.get('x-awx-ide') || ''));
    const locked = open.get(before);
    const back = locked && holds(locked, req.auth); // it locked itself: its terminals come along
    if (back) open.delete(before);
    const key = token(32);
    open.set(sha256(key), Object.assign(back ? locked : { session: req.auth.tokenId, passcode: req.user.passcode_hash, terminals: new Set() }, { since: now(), used: now() }));
    await note(req, 'unlock', req.ip);
    res.json({ key, root, idleMinutes: IDLE_MS / 60_000, separator: path.sep });
  }));
  router.post('/ide/here', inside(async () => {})); // somebody works in it without asking for anything, such as writing
  router.post('/ide/lock', wrap(async (req, res) => {
    const id = sha256(String(req.get('x-awx-ide') || ''));
    const found = open.get(id);
    if (found && req.body?.keep) found.used = -Infinity; else drop(id); // keep: its terminals go on, as when nobody uses it for a while
    await note(req, 'lock');
    res.json({ ok: true });
  }));

  // ------------------------------------------------------------------ files. The whole server is open to its owner; a short path begins at AWprox's own folder
  const at = (p) => { const s = String(p ?? ''); if (s.includes('\0')) throw new HttpError(400, 'invalid_input', 'That is not a path.'); return path.resolve(root, s); };
  const short = (p) => { const r = path.relative(root, p); return r && !r.startsWith('..') && !path.isAbsolute(r) ? r.replaceAll('\\', '/') : p; };
  /** What is in an ordinary file. Others, such as /dev/zero, may never end. */
  const plain = async (p) => { const s = await fsp.stat(p); if (!s.isFile()) throw new HttpError(400, 'not_a_file', 'That is not an ordinary file.'); return s; };
  const absent = async (p) => { if (await fsp.lstat(p).catch(() => null)) throw new HttpError(409, 'exists', 'Something with that name is already there.'); };

  router.get('/ide/files', inside(async (req) => {
    const dir = at(req.query.path);
    const entries = await Promise.all((await fsp.readdir(dir, { withFileTypes: true })).slice(0, 5000).map(async (e) => ({ name: e.name, dir: e.isDirectory() || (e.isSymbolicLink() && Boolean((await fsp.stat(path.join(dir, e.name)).catch(() => null))?.isDirectory())) })));
    return { path: dir, up: path.dirname(dir), entries: entries.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, 'en', { numeric: true })) };
  }));

  router.get('/ide/file', inside(async (req) => {
    const file = at(req.query.path);
    const { size } = await plain(file);
    if (size > MAX_TEXT) return { path: file, size, big: true };
    const buf = await fsp.readFile(file);
    const text = buf.toString('utf8');
    if (buf.includes(0) || !Buffer.from(text).equals(buf)) return { path: file, size, binary: true }; // saving it as text would break it
    const ends = (s) => text.split(s).length - 1;
    return { path: file, size, text: text.replaceAll('\r\n', '\n'), crlf: ends('\r\n') > ends('\n') / 2, version: versionOf(buf) };
  }));

  router.put('/ide/file', inside(async (req) => {
    const { path: p, text, version = '', crlf = false } = req.body || {};
    if (typeof text !== 'string') throw new HttpError(400, 'invalid_input', 'There is no text to save.');
    const file = at(p);
    const old = await plain(file).then(() => fsp.readFile(file)).catch((err) => { if (err.code === 'ENOENT') return null; throw err; });
    if (old ? versionOf(old) !== version : version) throw new HttpError(409, 'changed', old ? 'This file was changed on the server since you opened it.' : 'This file was deleted on the server since you opened it.');
    const buf = Buffer.from(crlf ? text.replaceAll('\n', '\r\n') : text);
    await fsp.writeFile(file, buf); // in its place, so its owner, rights and links stay
    await note(req, 'save', short(file));
    return { version: versionOf(buf) };
  }));

  router.post('/ide/make', inside(async (req) => {
    const p = at(req.body?.path);
    await absent(p);
    await fsp.mkdir(req.body.dir ? p : path.dirname(p), { recursive: true });
    if (!req.body.dir) await fsp.writeFile(p, '', { flag: 'wx' });
    await note(req, 'make', short(p));
  }));
  router.post('/ide/move', inside(async (req) => {
    const [from, to] = [at(req.body?.from), at(req.body?.to)];
    await absent(to);
    await fsp.rename(from, to);
    await note(req, 'move', `${short(from)} > ${short(to)}`);
  }));
  router.post('/ide/delete', inside(async (req) => {
    const p = at(req.body?.path);
    if (`${root}${path.sep}`.startsWith(p.endsWith(path.sep) ? p : `${p}${path.sep}`)) throw new HttpError(400, 'too_much', 'That holds AWprox itself. Use the terminal if you really mean it.');
    const trash = path.join(config.dataDir, 'ide-trash', `${new Date().toISOString().replace(/[:.]/g, '-')} ${path.basename(p)}`);
    await fsp.lstat(p);
    await fsp.mkdir(path.dirname(trash), { recursive: true });
    await fsp.rename(p, trash).catch(async (err) => { if (err.code !== 'EXDEV') throw err; await fsp.cp(p, trash, { recursive: true }); await fsp.rm(p, { recursive: true }); }); // another disk
    await note(req, 'delete', short(p));
    return { trash };
  }));

  router.get('/ide/search', inside(async (req) => {
    const q = String(req.query.q || '').toLowerCase();
    if (q.length < 2) throw new HttpError(400, 'invalid_input', 'Type at least two letters.');
    const files = []; const lines = [];
    const until = Date.now() + 10_000;
    const walk = async (dir) => {
      for (const e of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
        if (lines.length >= MAX_HITS || Date.now() > until) return;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { if (!SKIP.has(e.name) && p !== config.dataDir) await walk(p); continue; }
        if (!e.isFile()) continue;
        const buf = (await fsp.stat(p)).size < 1024 * 1024 ? await fsp.readFile(p).catch(() => null) : null;
        const text = !buf || buf.includes(0) ? '' : buf.toString('utf8');
        const here = text.toLowerCase().includes(q);
        if (here || e.name.toLowerCase().includes(q)) files.push(short(p));
        if (here) for (const [i, line] of text.split('\n').entries()) if (line.toLowerCase().includes(q)) { lines.push({ file: short(p), line: i + 1, text: line.trim().slice(0, 200) }); if (lines.length >= MAX_HITS) break; }
      }
    };
    await walk(root);
    return { files: files.slice(0, 100), lines, more: lines.length >= MAX_HITS };
  }));

  // ------------------------------------------------------------------ restart
  /** Starts the server as it is now a second time, on a free port and without Tor and I2P, and stops it again (cloud-server.js --try): '' when that went well. */
  const tryOut = () => new Promise((resolve) => {
    execFile(process.execPath, [path.join(root, 'cloud-server.js'), '--try'], { cwd: process.cwd(), env: { ...startEnv(), AWX_AT: String(config.port) }, timeout: 60_000, windowsHide: true, maxBuffer: 4 << 20 }, (err, out, errOut) => resolve(err ? `${errOut || out || err.message}`.trim().slice(-1500) || 'It did not start.' : ''));
  });
  router.post('/ide/restart', inside(async (req) => {
    if (!ctx.restart) throw new HttpError(501, 'no_restart', 'This server was not started with npm start, so it cannot start itself again.');
    const why = await tryOut();
    if (why) throw new HttpError(409, 'does_not_start', `AWprox goes on as it was, because what is saved now does not start:\n${why}`);
    await note(req, 'restart');
    setTimeout(() => ctx.restart().catch((err) => log.error?.('[ide] the restart failed:', err)), 300); // the answer leaves first
  }));

  app.use('/api', router);

  // ------------------------------------------------------------------ terminals
  const shell = process.platform === 'win32' ? ['powershell.exe', ['-NoLogo']] : [[process.env.SHELL, '/bin/bash', '/bin/sh'].find((s) => s && !/nologin|false$/.test(s) && fs.existsSync(s)), ['-l']]; // a service's account often has no shell of its own
  const room = io.of('/ide');
  room.use(async (socket, next) => {
    const { headers, auth: said } = socket.handshake;
    let own = false;
    try { own = new URL(headers.origin).host === headers.host; } catch { /* not a page */ }
    if (!own) return next(new Error('bad_origin'));
    const hit = await auth.fromCookieHeader(headers.cookie).catch(() => null);
    const found = find(said?.key, hit);
    if (!found) return next(new Error('ide_locked'));
    if (found.terminals.size >= TERMINALS) return next(new Error('too_many_terminals'));
    Object.assign(socket.data, { found, user: hit.user });
    return next();
  });
  room.on('connection', (socket) => {
    const { found, user } = socket.data;
    const size = (o) => [Math.min(500, Math.max(10, Number(o?.cols) || 80)), Math.min(200, Math.max(4, Number(o?.rows) || 24))].map(Math.floor);
    let pty;
    try {
      const [cols, rows] = size(socket.handshake.auth);
      pty = require('@lydell/node-pty').spawn(...shell, { name: 'xterm-256color', cols, rows, cwd: root, env: shellEnv() });
    } catch (err) { log.error?.('[ide] the terminal did not start:', err.message); socket.emit('failed', err.message); socket.disconnect(); return; }
    audit.record(actorOf({ user }), 'ide.terminal', socket.handshake.address);
    // A program that prints faster than the page reads waits for it.
    let text = ''; let timer = null; let ahead = 0;
    const send = () => { timer = null; const part = text; text = ''; ahead += part.length; socket.emit('out', part, () => { ahead -= part.length; if (ahead < 1e5) pty.resume(); }); if (ahead > 5e5) pty.pause(); };
    pty.onData((d) => { text += d; timer ||= setTimeout(send, 10); });
    const end = () => socket.disconnect(true);
    found.terminals.add(end);
    pty.onExit(() => { clearTimeout(timer); if (text) send(); end(); });
    socket.on('in', (d) => { if (asleep(found)) return; found.used = now(); if (typeof d === 'string' && d.length <= 1e6) pty.write(d); });
    socket.on('size', (o) => { try { pty.resize(...size(o)); } catch { /* it has just ended */ } });
    socket.on('disconnect', () => { clearTimeout(timer); found.terminals.delete(end); try { pty.kill(); } catch { /* it has ended */ } });
  });
}

module.exports = { register, startEnv };
