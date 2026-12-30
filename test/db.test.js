'use strict';
/**
 * The database layer (server/db): one set of checks for SQLite, PostgreSQL and MySQL/MariaDB, each on a real server
 * (test/db-servers.js). Every check is about something that really differs between them.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openDatabase } = require('../server/db');
const { MIGRATIONS } = require('../server/db/schema');
const { loadConfig } = require('../server/config');
const { explain } = require('../server/db/explain');
const { checkDatabase } = require('../server/db/check');
const { startTestServer, client } = require('./helpers');
const servers = require('./db-servers');

const quiet = { debug() {}, info() {}, warn() {}, error() {} };
const folders = [];
test.after(() => folders.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })));
const folder = () => { folders.push(fs.mkdtempSync(path.join(os.tmpdir(), 'awx-db-'))); return folders.at(-1); };
const at = (url, env = {}) => loadConfig({ DATABASE_URL: url, DATABASE_WAIT_SECONDS: '0', DATA_DIR: folder(), ...env });
const user = (db, id, name = id) => db.run('INSERT INTO users (id, username, username_lc, display_name, created_at) VALUES (?, ?, ?, ?, ?)', [id, name, name.toLowerCase(), name, 1_766_000_000_000]);

/** The checks, and then their database goes, while its server still runs. `server` is null for SQLite. */
async function suite(t, server, dialect) {
  const done = [];
  try { await checks(t, server, dialect, done); } finally { for (const f of done) await f(); }
}
async function checks(t, server, dialect, done) {
  const empty = async () => (server ? servers.freshDatabase(server.url) : { url: '', drop: async () => {} });
  const here = await empty();
  const config = at(here.url);
  let db = await openDatabase(config, quiet);
  done.push(async () => { await db.close(); await here.drop(); });

  await t.test('an empty database gets every table, and a second start changes nothing', async () => {
    assert.equal(db.dialect, dialect, 'the address decides which database is used');
    assert.match(db.label, { sqlite: /^SQLite \d/, postgres: /^PostgreSQL \d/, mysql: /^(MySQL|MariaDB) \d/ }[dialect]);
    const before = await db.all('SELECT version, applied_at FROM schema_version ORDER BY version');
    assert.deepEqual(before.map((r) => r.version), MIGRATIONS.map((m) => m.version));
    await db.close();
    db = await openDatabase(config, quiet);
    assert.deepEqual(await db.all('SELECT version, applied_at FROM schema_version ORDER BY version'), before);
  });

  await t.test('ids keep upper and lower case apart and sort like JavaScript does', async () => {
    const ids = ['a-z', 'a_b', 'aB', 'ab', 'Ab', 'a1', 'aa', 'ch', 'cz', 'h0', 'A0'];
    for (const [i, id] of ids.entries()) await db.run('INSERT INTO updates (id, title, created_at) VALUES (?, ?, ?)', [`sort-${id}`, id, i]);
    const sorted = ids.map((i) => `sort-${i}`).sort();
    assert.deepEqual((await db.all("SELECT id FROM updates WHERE id LIKE 'sort-%' ORDER BY id")).map((r) => r.id), sorted);
    assert.deepEqual((await db.all("SELECT id FROM updates WHERE id LIKE 'sort-%' AND id > ? ORDER BY id DESC", ['sort-a_b'])).map((r) => r.id), sorted.filter((i) => i > 'sort-a_b').reverse(), '"newer than" means the same as in the app');
    assert.equal((await db.get('SELECT title FROM updates WHERE id = ?', ['sort-Ab'])).title, 'Ab');
  });

  await t.test('long texts, emoji and quotes come back exactly as they were', async () => {
    await user(db, 'texts');
    const long = JSON.stringify({ note: `"quoted" 'and' \\ back\\slashes ? $1 ${'é😀漢'.repeat(60_000)}` }); // more than MySQL's 64 KB TEXT
    await db.run('INSERT INTO user_data (user_id, key, value, size, updated_at) VALUES (?, ?, ?, ?, ?)', ['texts', 'notes', long, Buffer.byteLength(long), 1]);
    assert.ok((await db.get('SELECT value FROM user_data WHERE user_id = ? AND key = ?', ['texts', 'notes'])).value === long);
    for (const nasty of ["'; DROP TABLE users; --", '\\', "\\' OR 1=1 --", '%_!', '`key`']) {
      await db.run('UPDATE users SET bio = ? WHERE id = ?', [nasty, 'texts']);
      assert.equal((await db.get('SELECT bio FROM users WHERE id = ?', ['texts'])).bio, nasty);
    }
  });

  await t.test('times, counts and sums are numbers, defaults are filled in, and run() says how many rows it matched', async () => {
    await user(db, 'numbers');
    const row = await db.get('SELECT created_at, bio, tags, settings_json, og FROM users WHERE id = ?', ['numbers']);
    assert.deepEqual({ ...row }, { created_at: 1_766_000_000_000, bio: '', tags: '[]', settings_json: '{}', og: 0 });
    for (const [i, size] of [3_000_000_000, 5].entries()) await db.run('INSERT INTO attachments (id, owner_id, conversation_id, name, mime, size, path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [`file${i}`, 'numbers', 'c', 'n', 'm', size, 'p', 1]);
    assert.deepEqual({ ...(await db.get('SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS total FROM attachments WHERE owner_id = ?', ['numbers'])) }, { n: 2, total: 3_000_000_005 });
    assert.equal((await db.run("UPDATE users SET bio = '' WHERE id = ?", ['numbers'])).changes, 1, 'also when nothing is different');
    assert.equal((await db.run("UPDATE users SET bio = '' WHERE id = ?", ['nobody'])).changes, 0);
    assert.equal((await db.all('SELECT id FROM attachments ORDER BY id LIMIT ?', [1])).length, 1);
    assert.equal(await db.get('SELECT id FROM users WHERE id = ?', ['nobody']), undefined);
  });

  await t.test('what belongs to a deleted account goes with it', async () => {
    await user(db, 'leaver');
    await db.run('INSERT INTO sessions (id, user_id, created_at, last_seen_at, expires_at) VALUES (?, ?, 1, 1, 1)', ['s1', 'leaver']);
    await db.run('INSERT INTO user_data (user_id, key, value, size, updated_at) VALUES (?, ?, ?, 2, 1)', ['leaver', 'calc', '{}']);
    await assert.rejects(db.run('INSERT INTO sessions (id, user_id, created_at, last_seen_at, expires_at) VALUES (?, ?, 1, 1, 1)', ['s2', 'nobody']), 'and nothing can belong to nobody');
    await db.run('DELETE FROM users WHERE id = ?', ['leaver']);
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', ['leaver'])).n, 0);
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM user_data WHERE user_id = ?', ['leaver'])).n, 0);
  });

  await t.test('a value that is taken is recognised, and the error holds no private values', async () => {
    await user(db, 'first', 'Samantha');
    const err = await user(db, 'second', 'samantha').then(() => null, (e) => e);
    assert.equal(db.isDuplicate(err), true);
    assert.ok(!JSON.stringify({ ...err }).includes('second'), 'the statement in the error has no values in it');
    const other = await db.get('SELECT nonsense FROM users').then(() => null, (e) => e);
    assert.equal(db.isDuplicate(other), false);
    await assert.rejects(db.get('SELECT id FROM users WHERE id = ?', [{ id: 1 }]), 'only plain values reach the database');
    await assert.rejects(db.get('SELECT id FROM users WHERE id = ?', [['first', 'second']]));
  });

  await t.test('upsert writes a row or replaces it', async () => {
    for (const value of ['"one"', '"two"']) await db.upsert('site_settings', { key: 'color', value, updated_at: 5, updated_by: 'sam' }, ['key']);
    assert.deepEqual((await db.all('SELECT key, value, updated_by FROM site_settings WHERE key = ?', ['color'])).map((r) => ({ ...r })), [{ key: 'color', value: '"two"', updated_by: 'sam' }]);
  });

  await t.test('a transaction is all or nothing, and two at once do not lose an update', async () => {
    await user(db, 'both');
    await assert.rejects(db.tx(async (tx) => { await tx.run("UPDATE users SET bio = 'half' WHERE id = ?", ['both']); throw new Error('stop'); }), /stop/);
    assert.equal((await db.get('SELECT bio FROM users WHERE id = ?', ['both'])).bio, '');
    const lock = dialect === 'sqlite' ? '' : ' FOR UPDATE';
    await Promise.all(Array.from({ length: 12 }, () => db.tx(async (tx) => {
      const { og } = await tx.get(`SELECT og FROM users WHERE id = ?${lock}`, ['both']);
      await tx.run('UPDATE users SET og = ? WHERE id = ?', [og + 1, 'both']);
    })));
    assert.equal((await db.get('SELECT og FROM users WHERE id = ?', ['both'])).og, 12);
  });

  await t.test('two transactions that wait for each other are tried again', { skip: dialect === 'sqlite' ? 'SQLite runs one at a time' : false }, async () => {
    await user(db, 'left'); await user(db, 'right');
    let both = 0;
    const cross = (a, b) => db.tx(async (tx) => {
      await tx.run('UPDATE users SET og = og + 1 WHERE id = ?', [a]);
      if (++both < 2) await new Promise((r) => { const wait = setInterval(() => { if (both >= 2) { clearInterval(wait); r(); } }, 5); });
      await tx.run('UPDATE users SET og = og + 1 WHERE id = ?', [b]);
    });
    await Promise.all([cross('left', 'right'), cross('right', 'left')]);
    assert.deepEqual((await db.all("SELECT og FROM users WHERE id IN ('left', 'right')")).map((r) => r.og), [2, 2]);
  });

  await t.test('two servers that start on an empty database at the same moment both come up', { skip: server ? false : 'one file, one server' }, async () => {
    const fresh = await empty();
    const both = await Promise.all([1, 2, 3].map(() => openDatabase(at(fresh.url), quiet)));
    assert.equal((await both[0].get('SELECT COUNT(*) AS n FROM schema_version')).n, MIGRATIONS.length);
    await Promise.all(both.map((d) => d.close()));
    await fresh.drop();
  });

  await t.test('a first start that was cut short is finished by the next one', async () => {
    const fresh = await empty();
    const cfg = at(fresh.url);
    const first = await openDatabase(cfg, quiet);
    // As after a crash between a change and its note: the columns and tables of the last changes are there, the notes are not.
    if (dialect === 'mysql') await first.run('DELETE FROM schema_version WHERE version >= ?', [7]);
    await first.close();
    const second = await openDatabase(cfg, quiet);
    assert.equal((await second.get('SELECT COUNT(*) AS n FROM schema_version')).n, MIGRATIONS.length);
    await second.close();
    await fresh.drop();
  });

  await t.test('the check only looks: an empty database stays empty, and an older one stays as it is', async () => {
    const fresh = await empty();
    const cfg = at(fresh.url);
    const said = async () => { const r = await checkDatabase(cfg, quiet); assert.equal(r.ok, true, JSON.stringify(r.steps)); return r.steps.map((s) => `${s.label}: ${s.detail}`).join('\n'); };
    for (let i = 0; i < 2; i++) assert.match(await said(), server ? /Tables: none yet[\s\S]*May make tables: yes/ : /there is no file yet/);
    if (!server) assert.equal(fs.existsSync(cfg.data.sqlitePath), false);
    const first = await openDatabase(cfg, quiet);
    assert.match(await said(), /Tables: up to date[\s\S]*Rows: users 0[\s\S]*Writes and reads: 200 KB/);
    await first.run('DELETE FROM schema_version WHERE version > ?', [7]);
    await first.close();
    assert.match(await said(), new RegExp(`Tables: version 7, ${MIGRATIONS.length - 7} more changes? at the next start`));
    const look = await openDatabase(cfg, quiet, { look: true });
    assert.equal((await look.get('SELECT COUNT(*) AS n FROM schema_version')).n, 7);
    await look.close();
    await fresh.drop();
  });

  if (server) {
    await t.test('a connection that breaks in the middle of a transaction fails that transaction, not the server', async () => {
      const cut = { postgres: 'SELECT pg_terminate_backend(pg_backend_pid())', mysql: 'KILL CONNECTION_ID()' }[dialect];
      await assert.rejects(db.tx(async (tx) => { await user(tx, 'half'); await tx.all(cut); await tx.get('SELECT 1 AS x'); }));
      await new Promise((r) => { setTimeout(r, 100); }); // an error without a listener would end the process here
      assert.equal((await db.get('SELECT COUNT(*) AS n FROM users WHERE id = ?', ['half'])).n, 0, 'nothing of it was saved, and the database still answers');
    });
  }

  if (dialect === 'mysql') {
    await t.test('a MySQL that has only just started lets AWprox in', async () => { // MySQL 8 wants more from the first sign-in than from those after it
      await servers.statement(server.url, 'FLUSH PRIVILEGES'); // it forgets who has been there, as when it starts
      await (await openDatabase(config, quiet)).close();
      if (/^MariaDB/.test(db.label)) return;
      const far = here.url.replace('127.0.0.1', '[::ffff:127.0.0.1]'); // the same server, under an address that does not look like this computer's
      await servers.statement(server.url, 'FLUSH PRIVILEGES');
      await assert.rejects(openDatabase(at(far), quiet), /only over an encrypted connection/, 'the password does not travel in the open');
      await (await openDatabase(at(`${far}?sslmode=no-verify`), quiet)).close();
    });
  }

  await t.test('the whole server runs on it: accounts, saves from several devices at once, chat', async () => {
    const fresh = await empty();
    const problems = [];
    const srv = await startTestServer({ DATABASE_URL: fresh.url }, { log: { ...quiet, warn: (...a) => problems.push(a.join(' ')), error: (...a) => problems.push(a.map((x) => x?.message || x).join(' ')) } });
    try {
      assert.equal(srv.app.ctx.db.dialect, dialect);
      const [ann, ben] = [client(srv.base), client(srv.base)];
      const pass = 'a long enough password';
      const a = await ann.post('/api/auth/signup', { username: 'Ann_1', email: 'Ann@example.test', password: pass });
      const b = await ben.post('/api/auth/signup', { username: 'ben', password: pass });
      assert.deepEqual([a.status, b.status], [201, 201]);
      assert.equal((await client(srv.base).post('/api/auth/signup', { username: 'ann_1', password: pass })).json.error, 'username_taken');
      assert.equal((await client(srv.base).post('/api/auth/signup', { username: 'other', email: 'ANN@example.test', password: pass })).json.error, 'email_taken');
      assert.equal((await client(srv.base).post('/api/auth/login', { identifier: 'ANN@EXAMPLE.TEST', password: pass })).status, 200);

      const found = async (q) => (await ben.get(`/api/users/search?q=${encodeURIComponent(q)}`)).json.users.map((x) => x.username);
      for (const [q, names] of [['ann_', ['Ann_1']], ['an%', []], ['ann!', []], ['an\\', []], ["an'", []]]) assert.deepEqual(await found(q), names, `searching for ${q}`);

      for (let i = 0; i < 5; i++) { // the first save of something, from four devices in the same moment
        await ann.del('/api/sync/notes');
        const answers = (await Promise.all([1, 2, 3, 4].map((n) => ann.put('/api/sync/notes', { value: { n }, base: 0 })))).map((r) => r.status).sort();
        assert.deepEqual(answers, [200, 409, 409, 409], 'one is saved, the others get its copy to merge with');
      }

      const dms = await Promise.all([ann.post('/api/chat/dm', { userId: b.json.user.id }), ben.post('/api/chat/dm', { userId: a.json.user.id })]);
      assert.equal(new Set(dms.map((d) => d.json.conversation.id)).size, 1, 'two people who write to each other at once share one chat');
      const { id } = dms[0].json.conversation;
      for (const body of ['one 👋', "it's \\ fine", 'three']) assert.equal((await ann.post(`/api/chat/conversations/${id}/messages`, { body })).status, 201);
      assert.deepEqual((await ben.get(`/api/chat/conversations/${id}/messages`)).json.messages.map((m) => m.body), ['one 👋', "it's \\ fine", 'three']);
      assert.equal((await ben.get('/api/chat/conversations')).json.conversations[0].unread, 3);
      assert.deepEqual(problems, []);
    } finally { await srv.stop(); await fresh.drop(); }
  });
}

test('SQLite', { timeout: 60_000 }, (t) => suite(t, null, 'sqlite'));

for (const [name, dialect] of [['PostgreSQL', 'postgres'], ['MySQL or MariaDB', 'mysql']]) {
  test(name, { timeout: 240_000 }, async (t) => {
    const server = await servers[dialect]();
    if (server.skip) return t.skip(server.skip);
    try { return await suite(t, server, dialect); } finally { await server.stop(); }
  });
}

test('an address that cannot work stops the server with a reason, and never opens another database instead', async (t) => {
  for (const [url, says] of [
    ['sqlserver://sa:secret-pw@localhost/x', /postgres:\/\/ or mysql:\/\//],
    ['mongodb://localhost/x', /postgres:\/\/ or mysql:\/\//],
    ['mysql://root:secret-pw@localhost:3306', /no database name/],
    ['postgres://user:secret-pw#1@localhost:5432/x', /%23/],
    ['just words', /postgres:\/\/ or mysql:\/\//],
    ['mysql://root:secret-pw@db.example/x?ssl-mode=REQUIRED', /ssl-mode.*sslmode=require/], // or it would connect without encryption, and nobody would know
    ['mysql://root:secret-pw@db.example/x?ssl=true', /sslmode=require/],
  ]) {
    assert.throws(() => loadConfig({ DATABASE_URL: url }), (err) => says.test(err.message) && !err.message.includes('secret-pw'), url);
  }
  for (const [kind, port] of [['postgres', 5432], ['mysql', 3306]]) {
    await t.test(`${kind}: nobody answers`, async () => {
      const cfg = at(`${kind}://sam:secret-pw@127.0.0.1:1/awprox`);
      const err = await openDatabase(cfg, quiet).then((db) => db.close(), (e) => e);
      assert.match(err.message, /127\.0\.0\.1:1/);
      assert.match(err.message, new RegExp(`${port}`), 'names the usual port');
      assert.ok(!err.message.includes('secret-pw'));
      assert.equal(fs.existsSync(cfg.data.sqlitePath), false, 'no SQLite file is made instead');
    });
  }
});

test('an encrypted MySQL connection checks the certificate and the name in it, unless told not to', () => {
  const { tlsFor } = require('../server/db/mysql');
  assert.deepEqual(['', 'disable', 'require', 'verify-full', 'no-verify'].map(tlsFor), [undefined, undefined, { rejectUnauthorized: true, verifyIdentity: true }, { rejectUnauthorized: true, verifyIdentity: true }, { rejectUnauthorized: false }]);
});

test('without encryption MySQL 8 gets a password from this computer only', () => {
  const { onThisComputer } = require('../server/db/mysql');
  for (const host of ['localhost', '127.0.0.1', '127.0.1.1', '::1']) assert.ok(onThisComputer(host), host);
  for (const host of ['mysql', 'db.example', '10.0.0.5', '192.168.1.2', '127.0.0.1.example.com', 'localhost.example.com', '::ffff:10.0.0.5', '']) assert.ok(!onThisComputer(host), host);
});

test('the usual mistakes are explained in words', () => {
  const pg = at('postgres://sam:secret-pw@db.example:5432/awprox');
  const my = at('mysql://sam:secret-pw@db.example:3306/awprox');
  for (const [cfg, err, says] of [
    [pg, { code: '42501', message: 'permission denied for schema public' }, /GRANT ALL ON SCHEMA public TO "?sam/],
    [pg, { code: '28P01', message: 'password authentication failed' }, /password/i],
    [pg, { code: '3D000', message: 'database "awprox" does not exist' }, /CREATE DATABASE awprox/],
    [pg, { code: '28000', message: 'no pg_hba.conf entry for host "1.2.3.4", user "sam", database "awprox", no encryption' }, /sslmode=require/],
    [pg, { code: 'SELF_SIGNED_CERT_IN_CHAIN', message: 'self-signed certificate in certificate chain' }, /sslmode=no-verify/],
    [my, { errno: 1045, code: 'ER_ACCESS_DENIED_ERROR', message: 'Access denied' }, /password.*REQUIRE SSL.*sslmode=/i],
    [my, { code: 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED', message: 'Server requested authentication using caching_sha2_password, which needs the RSA public key.' }, /only over an encrypted connection.*sslmode=require.*sslmode=no-verify/],
    [my, { errno: 1698, code: 'ER_ACCESS_DENIED_NO_PASSWORD_ERROR', message: 'Access denied' }, /CREATE USER/],
    [my, { errno: 1049, code: 'ER_BAD_DB_ERROR', message: "Unknown database 'awprox'" }, /CREATE DATABASE awprox CHARACTER SET utf8mb4/],
    [my, { code: 'HANDSHAKE_NO_SSL_SUPPORT', message: 'Server does not support secure connection' }, /no encryption\. Take sslmode out/],
    [my, { code: 'HANDSHAKE_SSL_ERROR', message: 'self-signed certificate in certificate chain' }, /sslmode=no-verify/],
    [my, { code: 'HANDSHAKE_SSL_ERROR', message: "Hostname/IP does not match certificate's altnames: IP: 127.0.0.1 is not in the cert's list" }, /another name/],
    [pg, { code: 'ERR_TLS_CERT_ALTNAME_INVALID', message: "Hostname/IP does not match certificate's altnames" }, /another name/],
    [my, { errno: 3159, code: 'ER_SECURE_TRANSPORT_REQUIRED', message: 'Connections using insecure transport are prohibited while --require_secure_transport=ON.' }, /sslmode=require/],
    [pg, { message: 'The server does not support SSL connections' }, /Take sslmode out/],
    [my, { errno: 1153, code: 'ER_NET_PACKET_TOO_LARGE', message: 'Got a packet bigger' }, /max_allowed_packet/],
    [my, { code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND db.example' }, /db\.example/],
    [at(''), { code: 'SQLITE_CORRUPT', message: 'database disk image is malformed' }, /backup/i],
    [at(''), { code: 'ERR_DLOPEN_FAILED', message: 'was compiled against a different Node.js version using NODE_MODULE_VERSION 115' }, /npm rebuild better-sqlite3/],
  ]) {
    const text = explain(err, cfg);
    assert.match(text, says, err.code);
    assert.ok(!text.includes('secret-pw'), err.code);
  }
});
