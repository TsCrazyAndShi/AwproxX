'use strict';
/** API keys for bots and scripts (server/api-keys.js): who makes them, what each rank may do, and what the audit log says. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const { pathToFileURL } = require('node:url');
const { staffServer, client, ADMIN_KEY } = require('./staff-helpers');
const { RANK } = require('../server/roles');

const commandList = import(pathToFileURL(path.join(__dirname, '..', 'public', 'js', 'admin', 'api-commands.js')).href);
/** What a bot or script is: no cookie, only a key. */
const script = (base, key) => (method, p, body) => client(base)(`/api/admin${p}`, { method, body, headers: { 'x-admin-key': key } });

test('API keys', async (t) => {
  const { srv, db, people, make } = await staffServer(t);
  for (const [n, r] of [['olive', 'owner'], ['cody', 'coowner'], ['cora', 'coowner'], ['adam', 'admin'], ['mira', 'user'], ['tess', 'user']]) await make(n, r);
  const as = (name) => (method, p, body) => people[name].c(`/api/admin${p}`, { method, body });
  const olive = as('olive');
  const server = script(srv.base, ADMIN_KEY);
  const newKey = async (name, role) => {
    const r = await olive('POST', '/keys', { name, role });
    assert.equal(r.status, 201, r.text);
    return { ...r.json, run: script(srv.base, r.json.key) };
  };
  const audit = async () => (await olive('GET', '/audit?limit=500')).json.entries;

  await t.test('only the owner makes keys; a key is shown once and only its fingerprint is kept', async () => {
    for (const who of ['mira', 'adam', 'cody']) {
      assert.equal((await as(who)('GET', '/keys')).status, 403, who);
      assert.equal((await as(who)('POST', '/keys', { name: 'Mine', role: 'admin' })).status, 403, who);
      assert.equal((await as(who)('DELETE', '/keys/key_nothing')).status, 403, who);
    }
    const made = await olive('POST', '/keys', { name: ' Discord bot ', role: 'admin' });
    assert.equal(made.status, 201, made.text);
    assert.match(made.json.key, /^awx_[\w-]{43}$/);
    assert.equal(made.headers.get('cache-control'), 'no-store');
    const list = await olive('GET', '/keys');
    assert.deepEqual(list.json.keys.map(({ name, role, by, lastUsedAt, works }) => ({ name, role, by, lastUsedAt, works })), [{ name: 'Discord bot', role: 'admin', by: 'olive', lastUsedAt: 0, works: true }]);
    for (const kept of [list.text, JSON.stringify(await db.all('SELECT * FROM api_keys')), JSON.stringify(await audit())]) assert.ok(!kept.includes(made.json.key.slice(4)));
    for (const [body, status] of [[{ role: 'admin' }, 400], [{ name: 'x'.repeat(41), role: 'admin' }, 400], [{ name: 'Boss', role: 'owner' }, 400], [{ name: 'Nobody', role: 'user' }, 400], [{ name: 'No role' }, 400], [{ name: 'DISCORD BOT', role: 'admin' }, 409]]) {
      assert.equal((await olive('POST', '/keys', body)).status, status, JSON.stringify(body));
    }
  });

  await t.test('the server key makes keys too, up to 20 in all, and each can be switched off', async () => {
    for (let i = 2; i <= 20; i++) assert.equal((await server('POST', '/keys', { name: `Key ${i}`, role: 'coowner' })).status, 201);
    assert.equal((await server('POST', '/keys', { name: 'Key 21', role: 'admin' })).status, 409);
    const { keys } = (await server('GET', '/keys')).json;
    assert.deepEqual([keys.length, keys[1].by, keys[1].works], [20, '', true]);
    for (const k of keys) assert.equal((await server('DELETE', `/keys/${k.id}`)).status, 200);
    assert.deepEqual((await server('GET', '/keys')).json.keys, []);
    assert.equal((await server('DELETE', `/keys/${keys[0].id}`)).status, 404);
    const entries = (await audit()).filter((e) => e.action.startsWith('keys.'));
    assert.deepEqual([entries.length, entries.at(-1).actorName, entries.at(-1).viaKey, entries.at(-1).action, entries.at(-1).target, entries.at(-1).detail], [40, 'olive', false, 'keys.create', 'Discord bot', 'Admin']);
  });

  await t.test('a key is somebody of its own: it has its name on the audit log and owns only what it made', async () => {
    const [bot, other] = [await newKey('Discord bot', 'admin'), await newKey('Other bot', 'admin')];
    const { updates } = (await bot.run('GET', '/updates')).json;
    assert.ok(updates.length >= 5 && updates.every((u) => !u.canEdit), 'the starter posts have no author, which must not make them everybody\'s');
    assert.equal((await bot.run('PATCH', `/updates/${updates[0].id}`, { title: 'Hijack' })).status, 403);
    const may = async (run) => (await run('GET', '/messages')).json.messages.map((m) => m.canEdit);
    assert.deepEqual(await may(bot.run), await may(as('adam')), 'the same for the starter messages');
    assert.equal((await server('POST', '/messages', { text: 'From the server key' })).status, 201);
    assert.equal((await bot.run('GET', '/messages')).json.messages.find((m) => m.text === 'From the server key').canEdit, false, 'and for what the server key posted');

    const post = (await bot.run('POST', '/updates', { title: 'From the bot', body: 'Hello' })).json.update;
    assert.equal(post.authorName, 'Discord bot');
    assert.equal((await other.run('PATCH', `/updates/${post.id}`, { title: 'Hijack' })).status, 403, 'another key of the same rank');
    assert.equal((await bot.run('PATCH', `/updates/${post.id}`, { title: 'From the bot!' })).status, 200);
    assert.equal((await bot.run('DELETE', `/updates/${post.id}`)).status, 200);

    const mine = (await bot.run('GET', '/audit')).json;
    assert.equal(mine.scope, 'mine');
    assert.deepEqual(mine.entries.map((e) => [e.actorName, e.viaKey, e.actorRole, e.action, e.target]), [
      ['Discord bot', true, 'admin', 'update.delete', 'From the bot!'], ['Discord bot', true, 'admin', 'update.edit', 'From the bot!'], ['Discord bot', true, 'admin', 'update.post', 'From the bot']]);
    assert.match((await olive('GET', '/audit.csv')).text, /"Discord bot","admin \(API key\)","update.post"/);
    assert.deepEqual((await other.run('GET', '/audit')).json.entries, [], 'an Admin key sees nothing of the others');
    assert.equal((await bot.run('GET', '/effects')).json.you, null, 'no page of its own, so no warning that it is not connected');
  });

  await t.test('the list in the panel has every command of the server, with the rank it needs', async () => {
    const list = (await commandList).COMMANDS.flatMap(([, commands]) => commands);
    const real = srv.app.ctx.app.router.stack.flatMap((l) => l.handle.stack || []).filter((l) => l.route?.path.startsWith('/admin/'))
      .flatMap((l) => Object.keys(l.route.methods).map((m) => `${m.toUpperCase()} ${l.route.path.slice(6)}`));
    assert.ok(real.length >= 43, `${real.length} commands found`);
    assert.deepEqual(list.map(([method, p]) => `${method} ${p.split('?')[0]}`).sort(), real.sort());

    const callers = [['admin', (await newKey('Admin key', 'admin')).run], ['coowner', (await newKey('Co-owner key', 'coowner')).run], ['owner', server], ['admin', as('adam')], ['coowner', as('cody')], ['owner', olive]];
    for (const [method, p, rank, , body] of list) {
      for (const [i, [role, run]] of callers.entries()) {
        const r = await run(method, p.replace(':id', 'nobody-here'), typeof body === 'string' ? undefined : body);
        assert.equal(r.status === 403, RANK[role] < RANK[rank], `${method} ${p} as ${role} (${i < 3 ? 'key' : 'account'}): ${r.status} ${r.text.slice(0, 200)}`);
        assert.ok(r.status < 500, `${method} ${p}: ${r.status}`);
      }
    }
  });

  await t.test('a key may do to people exactly what an account of its rank may', async () => {
    const list = (await commandList).COMMANDS.flatMap(([, commands]) => commands).filter(([, p]) => p.startsWith('/users/:id/'));
    for (const target of ['tess', 'cora']) {
      for (const [role, name] of [['admin', 'adam'], ['coowner', 'cody']]) {
        const key = await newKey(`${role} for ${target}`, role);
        const got = [];
        for (const [method, p, , , body] of list) {
          const at = p.replace(':id', people[target].id);
          const [byKey, byPerson] = [await key.run(method, at, body), await as(name)(method, at, body)];
          assert.equal(byKey.status, byPerson.status, `${method} ${p} on ${target} as ${role}: ${byKey.text}`);
          got.push(byKey.status);
        }
        if (target === 'cora') assert.deepEqual([...new Set(got)].sort(), [200, 201, 403], 'someone of the same or a higher rank: only notes');
        else assert.equal(got.includes(403), role === 'admin', 'a member: everything but the co-owner commands');
      }
    }
  });

  await t.test('a key stops at once: switched off, or its maker is not an owner any more', async () => {
    const off = await newKey('Short life', 'admin');
    assert.equal((await off.run('GET', '/overview')).json.you.role, 'admin');
    let used = 0; // noted in the background, so a database server may answer the next question first
    for (let i = 0; !used && i < 50; i++) { used = (await olive('GET', '/keys')).json.keys.find((k) => k.id === off.id).lastUsedAt; await new Promise((r) => setTimeout(r, 20)); }
    assert.ok(used > Date.now() - 60_000);
    await olive('DELETE', `/keys/${off.id}`);
    const refused = await off.run('GET', '/overview');
    assert.equal(refused.status, 403);
    assert.match(refused.json.message, /key does not work/);

    const kept = await newKey('Back door', 'coowner');
    const works = async () => [(await kept.run('GET', '/overview')).status, (await server('GET', '/keys')).json.keys.find((k) => k.id === kept.id).works];
    assert.deepEqual(await works(), [200, true]);
    await db.run("UPDATE users SET role = 'coowner' WHERE id = ?", [people.olive.id]); // as `npm run set-role` does
    assert.deepEqual(await works(), [403, false]);
    await db.run("UPDATE users SET role = 'owner' WHERE id = ?", [people.olive.id]);
    assert.deepEqual(await works(), [200, true]);
  });

  await t.test('a signed-in session counts before a key', async () => {
    for (const key of [(await newKey('Borrowed', 'coowner')).key, ADMIN_KEY]) {
      const refused = await people.mira.c.get('/api/admin/overview', { headers: { 'x-admin-key': key } });
      assert.equal(refused.status, 403);
      assert.match(refused.json.message, /signed in, so the key/, 'or a right key would look wrong');
      assert.equal((await people.adam.c.get('/api/admin/overview', { headers: { 'x-admin-key': key } })).json.you.role, 'admin');
    }
  });

  await t.test('a chat report suspends nobody of the same or a higher rank; closing one and deleting a note are on the audit log', async () => {
    const report = async (who) => (await people.mira.c.post('/api/chat/reports', { userId: people[who].id, reason: 'spamming' })).json.id;
    const about = await report('olive');
    assert.equal((await as('adam')('POST', `/reports/${about}/resolve`, { action: 'ban_24h' })).status, 403);
    assert.equal((await olive('GET', '/overview')).status, 200, 'the owner is still signed in');
    await make('amy', 'admin');
    assert.equal((await as('adam')('POST', `/reports/${await report('amy')}/resolve`, { action: 'ban_24h' })).status, 403, 'the same rank');
    assert.equal((await as('adam')('POST', `/reports/${about}/resolve`, { action: 'ban24h' })).status, 400, 'a typo');
    assert.ok((await olive('GET', '/reports')).json.reports.some((r) => r.id === about), 'and the report is still open');

    await make('sue');
    const again = await report('sue');
    await as('adam')('POST', `/users/${people.sue.id}/ban`, { hours: 720, reason: 'Spam' });
    assert.equal((await as('adam')('POST', `/reports/${again}/resolve`, { action: 'ban_24h' })).status, 200);
    assert.ok(Number((await db.get('SELECT banned_until FROM users WHERE id = ?', [people.sue.id])).banned_until) > Date.now() + 700 * 3600_000, 'a longer suspension is not cut short');

    await make('sam');
    const bot = await newKey('Report bot', 'admin');
    assert.equal((await bot.run('POST', `/reports/${await report('sam')}/resolve`, { action: 'ban_24h', resolution: 'Enough' })).status, 200);
    assert.equal((await people.sam.c.get('/api/auth/me')).json.user, null, 'signed out');
    const note = (await bot.run('POST', `/users/${people.sam.id}/notes`, { text: 'Suspended by the bot' })).json.id;
    assert.equal((await bot.run('DELETE', `/notes/${note}`)).status, 200);
    assert.deepEqual((await audit()).slice(0, 3).map((e) => [e.actorName, e.action, e.target, e.detail]), [
      ['Report bot', 'user.note_delete', 'sam', ''], ['Report bot', 'user.note', 'sam', ''], ['Report bot', 'report.resolve', 'sam', 'ban_24h: Enough']]);
  });

  await t.test('guessing the server key is stopped, and nobody else is', async () => {
    const [busy, old] = [await newKey('Busy bot', 'admin'), await newKey('Old bot', 'admin')];
    await olive('DELETE', `/keys/${old.id}`);
    for (let i = 0; i < 12; i++) assert.equal((await old.run('GET', '/overview')).status, 403, 'a bot nobody told');
    assert.equal((await server('GET', '/overview')).status, 200, 'that is not guessing');
    for (let i = 0; i < 8; i++) assert.equal((await script(srv.base, `guess-${i}`)('GET', '/overview')).status, 403);
    for (const run of [script(srv.base, 'guess-9'), server]) {
      const r = await run('GET', '/overview');
      assert.deepEqual([r.status, r.json.error], [429, 'key_locked'], 'the right key too, or guessing would go on');
      assert.match(r.json.message, /15 minute/);
    }
    assert.equal((await busy.run('GET', '/overview')).status, 200, 'a named key cannot be guessed, so it is never locked');
    const from = (address, key) => client(srv.base).get('/api/admin/overview', { headers: { 'x-admin-key': key, 'x-forwarded-for': address } });
    for (let i = 1; i <= 8; i++) assert.equal((await from(`2001:db8:1:2::${i}`, `guess-${i}`)).status, 403);
    assert.equal((await from('2001:db8:1:2::9', ADMIN_KEY)).status, 429, 'one IPv6 line has endless addresses: they count together');
    assert.equal((await from('2001:db8:9::1', ADMIN_KEY)).status, 200);
    assert.equal((await olive('GET', '/overview')).status, 200);
  });
});

test('the examples in the panel work when pasted', async (t) => {
  const { example, COMMANDS } = await commandList;
  const { srv } = await staffServer(t);
  const cwd = srv.dir;
  fs.writeFileSync(path.join(cwd, 'photo.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));
  const server = script(srv.base, ADMIN_KEY);
  const photo = (language) => example(language, { base: srv.base, method: 'POST', path: '/messages/photo', body: "it's.png" });
  assert.match(photo('powershell'), /InFile = 'it''s\.png'/, 'a quote in a file name stays in the name');
  assert.ok(photo('curl').includes("--data-binary '@it'\\''s.png'"), photo('curl'));
  const run = { // the first as it is, the others as they are used inside a function
    js: ([first, ...rest]) => execFile(process.execPath, ['--input-type=module', '-e', [first, ...rest.map((code) => `await (async () => {\n${code}\n})();`)].join('\n')], { cwd }),
    ...(process.platform === 'win32'
      ? { powershell: (codes) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(codes.join('\n'), 'utf16le').toString('base64')], { cwd }) }
      : { curl: (codes) => execFile('sh', ['-c', codes.join('\n')], { cwd }) }),
  };
  const [, sent, , , file] = COMMANDS.flatMap(([, commands]) => commands).find(([, p]) => p.startsWith('/messages/photo'));
  for (const [language, paste] of Object.entries(run)) {
    const text = `It's ${language}, "live" ’ 🎉 $HOME \`x\` %PATH% \\n`;
    const caption = `[${language}] {a,b}`;
    const code = (method, p, body) => example(language, { base: srv.base, method, path: p, body }).replace('YOUR_KEY', ADMIN_KEY);
    const { stdout } = await paste([code('POST', '/announce', { text, minutes: 2 }), code('GET', "/users?q=o'brien"), code('POST', `${sent.split('=')[0]}=${caption}`, file), code('GET', '/audit.csv')]);
    assert.match(stdout, /"announcement"/, language);
    assert.equal((await server('GET', '/effects')).json.announcement.text, text, language);
    assert.match(stdout, /"users"/, language);
    assert.equal((await server('GET', '/messages')).json.messages.filter((m) => m.text === caption && m.photo).length, 1, `${language}: the photo, once`);
    assert.match(stdout, /^"?\d{4}-\d\d-\d\dT[^\r\n]*"?announce"?,/m, `${language}: the lines of the CSV`);
  }
  assert.match(example('curl', { base: srv.base, method: 'GET', path: '/users?q=[x]' }), /^curl -g /, 'brackets in an address are not a list to curl');
});
