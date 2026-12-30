'use strict';
/**
 * The owner's IDE (server/ide.js): who gets in and who does not, how long, and what files, search, terminal and restart do. It can
 * change everything on the server, so most of this is about the way in. Works on a folder of its own, never on the project.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { io: connect } = require('socket.io-client');
const { startTestServer } = require('./helpers');
const { ADMIN_KEY } = require('./staff-helpers');
const { hashPassword } = require('../server/auth/passwords');

const PASSWORD = 'Sturdy-Pass-Phrase-42';
const PASSCODE = '4711 owner';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A server with a small codebase of its own, and people on it: { srv, root, at, sign(name, role), clock }. */
async function bench(t, { env = {}, restart } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'awx-ide-')));
  const write = (name, text) => { fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); fs.writeFileSync(path.join(root, name), text); };
  write('server/hello.js', "'use strict';\nconsole.log('hello');\n");
  write('windows.txt', 'one\r\ntwo\r\n');
  write('picture.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]));
  write('node_modules/thing/index.js', 'hello from a package');
  const clock = { ahead: 0 };
  const srv = await startTestServer({ PROXY_SUBDOMAIN: 'web', ADMIN_API_KEY: ADMIN_KEY, ...env }, { ideRoot: root, ideNow: () => Date.now() + clock.ahead });
  if (restart) srv.app.ctx.restart = restart;
  t.after(async () => { await srv.stop(); for (let i = 0; i < 20; i++) { try { fs.rmSync(root, { recursive: true, force: true }); break; } catch { await sleep(200); } } });
  const { db, auth } = srv.app.ctx;

  /** One request, as a browser at http://localhost sends it. `as`: { cookie, key }. */
  const at = (p, { method = 'GET', body, as = {}, host = `localhost:${srv.port}`, headers = {} } = {}) => new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port: srv.port, path: `/api/ide${p}`, method, headers: { host, origin: `http://${host}`, ...(data && { 'content-type': 'application/json' }), ...(as.cookie && { cookie: as.cookie }), ...(as.key && { 'x-awx-ide': as.key }), ...headers } }, (res) => {
      let text = '';
      res.setEncoding('utf8').on('data', (d) => { text += d; }).on('end', () => { let json = null; try { json = JSON.parse(text); } catch { /* not json */ } resolve({ status: res.statusCode, json, text, error: json?.error }); });
    });
    req.on('error', reject).end(data);
  });
  const post = (p, body, as, more) => at(p, { method: 'POST', body, as, ...more });
  /** Signs somebody in (once more, for a second browser): { cookie }. */
  const sign = async (name, role = 'user', passcode = '') => {
    const known = await db.get('SELECT id FROM users WHERE username = ?', [name]);
    const r = await fetch(`${srv.base}/api/auth/${known ? 'login' : 'signup'}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(known ? { identifier: name, password: PASSWORD } : { username: name, password: PASSWORD }) });
    assert.ok(r.ok, `${r.status}`);
    const { user } = await r.json();
    if (!known) { await db.run('UPDATE users SET role = ?, passcode_hash = ? WHERE id = ?', [role, passcode && await hashPassword(passcode, { N: 1024 }), user.id]); auth.sessions.forget(user.id); }
    return { id: user.id, cookie: r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') };
  };
  /** The owner, unlocked. */
  const owner = async () => { const as = await sign('boss', 'owner', PASSCODE); const r = await post('/unlock', { passcode: PASSCODE }, as); assert.equal(r.status, 200, r.text); return { ...as, key: r.json.key }; };
  const audit = async () => (await db.all('SELECT action, target FROM audit_log ORDER BY created_at, id')).map((r) => `${r.action} ${r.target}`.trim());
  return { srv, root, clock, at, post, sign, owner, audit, db, auth };
}

test('the way in: the owner, the passcode, and an address no website shares', { timeout: 60_000 }, async (t) => {
  const { at, post, sign, audit, db, auth, srv } = await bench(t);
  const boss = await sign('boss', 'owner', PASSCODE);

  await t.test('nobody but the owner, however high the rank or the key', async () => {
    assert.equal((await at('/state')).status, 401);
    for (const role of ['user', 'admin', 'coowner']) assert.equal((await at('/state', { as: await sign(`a_${role}`, role, PASSCODE) })).status, 403, role);
    for (const p of ['/state', '/files?path=']) assert.ok([401, 403].includes((await at(p, { headers: { 'x-admin-key': ADMIN_KEY } })).status), 'the server key is no person with a passcode');
  });

  await t.test('nobody else gets a body read, however big or broken it is', async () => {
    const send = (as) => new Promise((resolve, reject) => { http.request({ host: '127.0.0.1', port: srv.port, path: '/api/ide/unlock', method: 'POST', headers: { host: `localhost:${srv.port}`, origin: `http://localhost:${srv.port}`, 'content-type': 'application/json', ...(as && { cookie: as.cookie }) } }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject).end('{ this is no JSON'); });
    assert.deepEqual([await send(null), await send(await sign('reader')), await send(boss)], [401, 403, 400]);
  });

  await t.test('without unlocking the owner learns nothing and changes nothing either', async () => {
    assert.deepEqual((await at('/state', { as: boss })).json, { open: false, closed: '', passcode: true });
    for (const [p, o] of [['/files?path=', {}], ['/file?path=windows.txt', {}], ['/search?q=hello', {}], ['/file', { method: 'PUT', body: { path: 'x', text: 'x' } }], ['/make', { method: 'POST', body: { path: 'x' } }], ['/move', { method: 'POST', body: { from: 'windows.txt', to: 'x' } }], ['/delete', { method: 'POST', body: { path: 'windows.txt' } }], ['/restart', { method: 'POST', body: {} }]]) {
      for (const key of [undefined, 'A'.repeat(43)]) { const r = await at(p, { ...o, as: { ...boss, key } }); assert.deepEqual([r.status, r.error], [401, 'ide_locked'], `${p} ${key}`); }
    }
  });

  await t.test('an owner without a passcode is told how to set one, and there is no way around it', async () => {
    const other = await sign('second', 'owner');
    assert.equal((await at('/state', { as: other })).json.passcode, false);
    for (const passcode of ['', undefined, null, PASSWORD]) { const r = await post('/unlock', { passcode }, other); assert.deepEqual([r.status, r.error], [409, 'no_passcode']); }
  });

  await t.test('only where websites have an address of their own, and only over HTTPS except on this computer', async () => {
    const unlock = (host, headers) => post('/unlock', { passcode: PASSCODE }, boss, { host, headers });
    const local = await unlock(`127.0.0.1:${srv.port}`);
    assert.deepEqual([local.status, local.error], [409, 'closed']);
    assert.match(local.json.message, /localhost/, 'a bare number has no other address beside it');
    assert.equal((await unlock('awprox.example')).error, 'closed', 'a public name without HTTPS');
    assert.equal((await unlock('awprox.example', { 'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.9', origin: 'https://awprox.example' })).status, 200);
    assert.equal((await unlock(`localhost:${srv.port}`, { 'x-forwarded-for': '203.0.113.9' })).error, 'closed', 'a proxy that calls everybody localhost');
    assert.equal((await unlock('web.awprox.example', { 'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.9' })).status, 404, 'the websites\' address has nothing of AWprox');
  });

  await t.test('five wrong passcodes, also all at once, and not even the right one opens', async () => {
    const tries = await Promise.all(Array.from({ length: 12 }, (_, i) => post('/unlock', { passcode: `wrong ${i}` }, boss)));
    assert.deepEqual([tries.filter((r) => r.error === 'wrong_passcode').length, tries.filter((r) => r.status === 429).length], [5, 7]);
    const right = await post('/unlock', { passcode: PASSCODE }, boss);
    assert.equal(right.status, 429);
    assert.match(right.json.message, /15 minutes/);
    assert.equal((await audit()).filter((l) => l.startsWith('ide.wrong')).length, 5);
    assert.equal(auth.publicUser(await db.get('SELECT * FROM users WHERE id = ?', [boss.id])).passcode_hash, undefined);
  });
});

test('one place for all websites (no PROXY_SUBDOMAIN): the IDE stays closed and says what to do', { timeout: 30_000 }, async (t) => {
  const { at, post, sign } = await bench(t, { env: { PROXY_SUBDOMAIN: '' } });
  const boss = await sign('boss', 'owner', PASSCODE);
  assert.match((await at('/state', { as: boss })).json.closed, /PROXY_SUBDOMAIN=web/);
  assert.deepEqual([(await post('/unlock', { passcode: PASSCODE }, boss)).error], ['closed']);
});

test('how long it stays open', { timeout: 60_000 }, async (t) => {
  const { at, post, sign, owner, clock, db, auth } = await bench(t);
  const as = await owner();
  const open = async (who = as) => (await at('/files?path=', { as: who })).status;
  assert.equal(await open(), 200);

  const phone = await sign('boss');
  assert.equal(await open({ ...phone, key: as.key }), 401, 'a key works only in the sign-in that made it');

  clock.ahead += 14 * 60_000;
  assert.equal(await open(), 200, 'still in use');
  clock.ahead += 16 * 60_000;
  assert.equal(await open(), 401, 'nobody touched it for 15 minutes');

  const unlock = async () => { const r = await post('/unlock', { passcode: PASSCODE }, as); return { ...as, key: r.json.key }; };
  let again = await unlock();
  for (let i = 0; i < 49; i++) { clock.ahead += 14.9 * 60_000; if (i % 7 === 0) assert.equal(await open(again), i < 49 ? 200 : 401); else await open(again); }
  assert.equal(await open(again), 401, 'after 12 hours even with work every few minutes');

  again = await unlock();
  assert.equal((await post('/lock', {}, again)).status, 200);
  assert.equal(await open(again), 401, 'locked by hand');

  again = await unlock();
  await db.run('UPDATE users SET passcode_hash = ? WHERE id = ?', [await hashPassword('another passcode', { N: 1024 }), as.id]);
  auth.sessions.forget(as.id);
  assert.equal(await open(again), 401, 'a new passcode ends what the old one opened');
  await db.run("UPDATE users SET role = 'admin' WHERE id = ?", [as.id]);
  auth.sessions.forget(as.id);
  assert.equal(await open(again), 403, 'no owner any more');
});

test('files: list, read, save, make, move, delete and search', { timeout: 60_000 }, async (t) => {
  const { at, post, owner, root, audit } = await bench(t);
  const as = await owner();
  const put = (body) => at('/file', { method: 'PUT', body, as });
  const list = (await at('/files?path=', { as })).json;
  assert.deepEqual(list.entries.map((e) => [e.name, e.dir]), [['node_modules', true], ['server', true], ['picture.png', false], ['windows.txt', false]]);
  assert.equal(list.path, root);

  const file = (await at('/file?path=server/hello.js', { as })).json;
  assert.match(file.text, /console\.log/);
  const saved = await put({ path: 'server/hello.js', text: `${file.text}// new\n`, version: file.version });
  assert.equal(saved.status, 200);
  assert.match(fs.readFileSync(path.join(root, 'server/hello.js'), 'utf8'), /\/\/ new\n$/);
  const late = await put({ path: 'server/hello.js', text: 'mine', version: file.version });
  assert.deepEqual([late.status, late.error], [409, 'changed'], 'somebody else saved meanwhile');
  assert.match(fs.readFileSync(path.join(root, 'server/hello.js'), 'utf8'), /\/\/ new\n$/, 'and their text is still there');

  const win = (await at('/file?path=windows.txt', { as })).json;
  assert.deepEqual([win.text, win.crlf], ['one\ntwo\n', true]);
  await put({ path: 'windows.txt', text: 'one\ntwo\nthree\n', version: win.version, crlf: true });
  assert.equal(fs.readFileSync(path.join(root, 'windows.txt'), 'utf8'), 'one\r\ntwo\r\nthree\r\n', 'line ends stay as they were');
  assert.deepEqual([(await at('/file?path=picture.png', { as })).json.binary], [true], 'a picture is not opened as text');
  fs.writeFileSync(path.join(root, 'mixed.txt'), 'one\ntwo\nthree\r\nfour\n');
  assert.equal((await at('/file?path=mixed.txt', { as })).json.crlf, false, 'one odd line does not change all the others');
  fs.unlinkSync(path.join(root, 'mixed.txt'));
  for (const p of [process.platform === 'win32' ? '\\\\.\\NUL' : '/dev/zero', 'server']) { // the first one never ends
    const got = [await at(`/file?path=${encodeURIComponent(p)}`, { as }), await put({ path: p, text: 'x', version: '' })];
    assert.deepEqual(got.map((r) => r.error), ['not_a_file', 'not_a_file'], p);
  }

  assert.equal((await post('/make', { path: 'docs/new.md' }, as)).status, 200);
  assert.equal((await post('/make', { path: 'docs/new.md' }, as)).error, 'exists');
  assert.equal((await post('/move', { from: 'docs/new.md', to: 'windows.txt' }, as)).error, 'exists', 'nothing is overwritten');
  assert.equal((await post('/move', { from: 'docs/new.md', to: 'docs/old.md' }, as)).status, 200);
  const gone = await post('/delete', { path: 'docs/old.md' }, as);
  assert.equal(fs.existsSync(path.join(root, 'docs/old.md')), false);
  assert.ok(fs.existsSync(gone.json.trash), 'it can be taken back');
  assert.equal((await post('/delete', { path: '.' }, as)).status, 400, 'not AWprox itself');
  assert.equal((await at('/file?path=nothere.js', { as })).status, 404);

  const hits = (await at('/search?q=HELLO', { as })).json;
  assert.deepEqual(hits.files, ['server/hello.js']);
  assert.deepEqual(hits.lines.map((l) => [l.file, l.line]), [['server/hello.js', 2]], 'not in packages');
  const log = await audit();
  for (const line of ['ide.unlock', 'ide.save server/hello.js', 'ide.make docs/new.md', 'ide.delete docs/old.md']) assert.ok(log.some((l) => l.startsWith(line)), `${line}: ${log.join(', ')}`);
});

test('the terminal: only with the key, without the server\'s secrets, and it ends with the IDE', { timeout: 60_000 }, async (t) => {
  const { srv, owner, sign, post, db, auth } = await bench(t, { env: { SESSION_SECRET: 'a-secret-for-this-test' } });
  Object.assign(process.env, { SESSION_SECRET: 'a-secret-for-this-test', POSTGRES_PASSWORD: 'another one' }); // as after reading .env
  t.after(() => { delete process.env.SESSION_SECRET; delete process.env.POSTGRES_PASSWORD; });
  const as = await owner();
  const dial = (who, headers = {}) => connect(`http://localhost:${srv.port}/ide`, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { key: who.key, cols: 120, rows: 30 }, extraHeaders: { cookie: who.cookie, origin: `http://localhost:${srv.port}`, ...headers } });
  const refused = (s) => new Promise((r) => { s.once('connect', () => r('connected')); s.once('connect_error', (e) => { s.close(); r(e.message); }); });
  assert.equal(await refused(dial({ ...as, key: '' })), 'ide_locked');
  assert.equal(await refused(dial({ ...await sign('member'), key: as.key })), 'ide_locked');
  assert.equal(await refused(dial(as, { origin: 'http://web.localhost' })), 'bad_origin', 'a website next door');

  const s = dial(as);
  t.after(() => s.close());
  let out = '';
  s.on('out', (text, done) => { out += text; done(); });
  await new Promise((r, no) => { s.once('connect', r); s.once('connect_error', no); });
  const until = async (re) => { for (let i = 0; i < 200 && !re.test(out); i++) await sleep(100); assert.match(out, re); };
  s.emit('in', process.platform === 'win32' ? 'echo "sum $(6*7) secret=[$env:SESSION_SECRET$env:POSTGRES_PASSWORD]"\r' : 'echo "sum $((6*7)) secret=[$SESSION_SECRET$POSTGRES_PASSWORD]"\r');
  await until(/sum 42 secret=\[\]/);
  const ended = (socket) => Promise.race([new Promise((r) => { socket.once('disconnect', () => r('ended')); }), sleep(12_000).then(() => 'still open')]);
  let end = ended(s);
  await post('/lock', {}, as);
  assert.equal(await end, 'ended');

  // What ends the IDE ends a terminal that is open too, also when its owner goes on typing.
  for (const [why, change] of [['a new passcode', async () => db.run('UPDATE users SET passcode_hash = ? WHERE id = ?', [await hashPassword('another passcode', { N: 1024 }), as.id])], ['no owner any more', () => db.run("UPDATE users SET role = 'admin' WHERE id = ?", [as.id])]]) {
    const { key } = (await post('/unlock', { passcode: why === 'a new passcode' ? PASSCODE : 'another passcode' }, as)).json;
    const open = dial({ ...as, key });
    await new Promise((r, no) => { open.once('connect', r); open.once('connect_error', no); });
    const typing = setInterval(() => open.emit('in', ' '), 500);
    end = ended(open);
    await change();
    auth.sessions.forget(as.id);
    assert.equal(await end, 'ended', why);
    clearInterval(typing);
  }
});

test('what runs in a terminal goes on behind the lock and comes back with the passcode', { timeout: 60_000 }, async (t) => {
  const { srv, owner, sign, post, at, clock } = await bench(t);
  const as = await owner();
  const s = connect(`http://localhost:${srv.port}/ide`, { transports: ['websocket'], reconnection: false, forceNew: true, auth: { key: as.key, cols: 120, rows: 30 }, extraHeaders: { cookie: as.cookie, origin: `http://localhost:${srv.port}` } });
  t.after(() => s.close());
  let out = '';
  s.on('out', (text, done) => { out += text; done(); });
  await new Promise((r, no) => { s.once('connect', r); s.once('connect_error', no); });
  const until = async (re) => { for (let i = 0; i < 200 && !re.test(out); i++) await sleep(100); assert.match(out, re); };
  const sum = (a) => (process.platform === 'win32' ? `echo "sum $(${a}*7)"\r` : `echo "sum $((${a}*7))"\r`);
  s.emit('in', sum(6));
  await until(/sum 42/);

  clock.ahead += 14 * 60_000;
  assert.equal((await post('/here', {}, as)).status, 200, 'somebody writes without saving');
  clock.ahead += 14 * 60_000;
  assert.equal((await at('/files?path=', { as })).status, 200, 'which counts as use');

  clock.ahead += 16 * 60_000;
  assert.equal((await at('/files?path=', { as })).error, 'ide_locked');
  s.emit('in', sum(100));
  await sleep(5500); // the server looks every 5 seconds at what is open
  assert.equal(s.connected, true, 'a long job is not cut off');
  assert.doesNotMatch(out, /sum 700/, 'but nobody types into it');

  const other = await sign('boss'); // the same owner, signed in elsewhere
  const elsewhere = await post('/unlock', { passcode: PASSCODE }, { ...other, key: as.key });
  assert.equal(elsewhere.status, 200);
  assert.equal((await at('/files?path=', { as: { ...other, key: as.key } })).status, 401, 'the old key opens nothing there');
  const again = { ...as, key: (await post('/unlock', { passcode: PASSCODE }, as)).json.key };
  assert.notEqual(again.key, as.key);
  assert.equal((await at('/files?path=', { as })).status, 401, 'the old key is over');
  s.emit('in', sum(9));
  await until(/sum 63/);

  const ended = new Promise((r) => { s.once('disconnect', () => r('ended')); });
  clock.ahead += 12.1 * 3600_000;
  assert.equal(await Promise.race([ended, sleep(12_000).then(() => 'still open')]), 'ended', 'after 12 hours');
});

test('a restart: only when the new code starts', { timeout: 90_000 }, async (t) => {
  let restarted = 0;
  const { post, owner, root } = await bench(t, { restart: async () => { restarted += 1; } });
  const as = await owner();
  fs.writeFileSync(path.join(root, 'cloud-server.js'), "'use strict';\nif (process.argv[2] !== '--try') process.exit(3);\nconsole.log('ok');\n");
  const good = await post('/restart', {}, as);
  assert.equal(good.status, 200, good.text);
  for (let i = 0; i < 50 && !restarted; i++) await sleep(50);
  assert.equal(restarted, 1);
  fs.writeFileSync(path.join(root, 'cloud-server.js'), "'use strict';\nconst broken = ;\n");
  const bad = await post('/restart', {}, as);
  assert.deepEqual([bad.status, bad.error], [409, 'does_not_start']);
  assert.match(bad.json.message, /SyntaxError/, 'and it says why');
  await sleep(300);
  assert.equal(restarted, 1, 'the running server goes on');
});

test('a restart for real: the trial finds what the new start would stumble over, and the new server has the new settings', { timeout: 120_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-again-')); // the settings and data of this server; its code is the project's
  const free = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
  const port = await free();
  const settings = (more = '') => fs.writeFileSync(path.join(dir, '.env'), `PORT=${port}\nHOST=127.0.0.1\nDATA_DIR=${dir.replaceAll('\\', '/')}/data\nPROXY_SUBDOMAIN=web\nSCRYPT_N=1024\nSTATIC_PRECOMPRESS=false\nTOR_SOCKS=\nI2P_SAM=\n${more}`);
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(?:DATABASE_URL|TEST_DATABASE_URL|SESSION_SECRET|POSTGRES_PASSWORD|NODE_TEST_CONTEXT)$/.test(k)));
  const main = path.join(__dirname, '..', 'cloud-server.js');
  const trial = (more) => { settings(more); const r = spawnSync(process.execPath, [main, '--try'], { cwd: dir, env: { ...env, AWX_AT: String(port) }, encoding: 'utf8' }); return [r.status, r.stderr]; };
  assert.equal(trial('')[0], 0);
  assert.match(trial('TOR_SOCKS=nmp\n')[1], /TOR_SOCKS/, 'a mistake in what the trial itself leaves out');
  const taken = net.createServer().listen(0, '127.0.0.1');
  await new Promise((r) => { taken.once('listening', r); });
  assert.match(trial(`PORT=${taken.address().port}\n`)[1], /EADDRINUSE/, 'a port somebody else has');
  taken.close();
  assert.match(trial('HOST=203.0.113.7\n')[1], /EADDRNOTAVAIL/, 'an address this computer does not have');
  const running = net.createServer().listen(port, '0.0.0.0'); // as the server that asks for the trial
  await new Promise((r) => { running.once('listening', r); });
  assert.deepEqual([trial('')[0], trial('HOST=0.0.0.0\n')[0]], [0, 0], 'its own port is free as soon as it stops, also at another address');
  await new Promise((r) => { running.close(r); });

  settings();
  const server = spawn(process.execPath, [main], { cwd: dir, env, stdio: 'ignore' });
  t.after(async () => { server.kill('SIGKILL'); await sleep(500); for (let i = 0; i < 40; i++) { try { fs.rmSync(dir, { recursive: true, force: true }); break; } catch { await sleep(250); } } });
  const base = `http://localhost:${port}`;
  const ask = (p, o = {}) => fetch(base + p, { ...o, headers: { origin: base, 'content-type': 'application/json', ...o.headers } });
  const up = async () => { for (let i = 0; i < 200; i++) { try { if ((await ask('/api/health')).ok) return; } catch { /* not yet */ } await sleep(100); } throw new Error('it did not come up'); };
  await up();
  for (const [script, args, input] of [['set-role.js', ['boss', 'owner', '--password', PASSWORD]], ['passcode.js', ['boss'], `${PASSCODE}\n${PASSCODE}\n`]]) assert.equal(spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', script), ...args], { cwd: dir, env, input }).status, 0, script);
  const login = async () => { const r = await ask('/api/auth/login', { method: 'POST', body: JSON.stringify({ identifier: 'boss', password: PASSWORD }) }); const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '); const { key } = await (await ask('/api/ide/unlock', { method: 'POST', headers: { cookie }, body: JSON.stringify({ passcode: PASSCODE }) })).json(); return { cookie, 'x-awx-ide': key }; };
  const guests = async () => (await (await ask('/api/auth/me')).json()).allowGuests ?? (await ask('/api/auth/guest', { method: 'POST', body: '{}' })).status;
  const before = await guests();
  for (const round of ['the first server starts a second', 'and that one a third']) {
    const as = await login();
    settings(`ALLOW_GUESTS=${round.startsWith('the') ? 'false' : 'true'}\n`);
    const answers = await Promise.all([1, 2].map(() => ask('/api/ide/restart', { method: 'POST', headers: as, body: '{}' }).then((r) => r.status, () => 0))); // two windows at once
    assert.ok(answers.includes(200), `${round}: ${answers}`);
    await sleep(1500);
    await up();
    assert.equal((await ask('/api/ide/files?path=', { headers: as })).status, 401, 'the key of before opens nothing');
    assert.notDeepEqual(await guests(), round.startsWith('the') ? before : null, 'the settings are read anew');
  }
  assert.equal(server.exitCode, null, 'whoever started it still has it in hand');
});

test('npm run passcode: on the server only, for an owner, long enough', { timeout: 60_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-pass-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, DATABASE_URL: '', DATA_DIR: dir, SQLITE_PATH: path.join(dir, 'a.db'), SCRYPT_N: '1024', LOG_LEVEL: 'error' };
  const run = (script, args, input) => spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', script), ...args], { cwd: dir, env, input, encoding: 'utf8' });
  assert.equal(run('set-role.js', ['boss', 'owner']).status, 0);
  assert.equal(run('set-role.js', ['helper', 'admin']).status, 0);
  assert.match(run('passcode.js', ['helper'], 'long enough\nlong enough\n').stderr, /owner/i);
  assert.match(run('passcode.js', ['boss'], '1234\n1234\n').stderr, /8/);
  assert.match(run('passcode.js', ['boss'], 'long enough\nlong enouhg\n').stderr, /not the same/i);
  const ok = run('passcode.js', ['boss'], 'long enough\nlong enough\n');
  assert.equal(ok.status, 0, ok.stderr);
  assert.doesNotMatch(ok.stdout + ok.stderr, /long enough/, 'it is never shown');
  assert.match(run('set-role.js', ['boss', 'owner']).stdout, /npm run passcode/, 'whoever makes an owner hears of it');
});
