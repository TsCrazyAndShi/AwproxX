'use strict';
/** The server's setup, seen from outside (server/system.js, server/settings.js, server/packages.js): the owner looks, nobody changes anything, and no secret is ever shown. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { staffServer } = require('./staff-helpers');
const settings = require('../server/settings');
const envFile = require('../server/env-file');
const { loadConfig } = require('../server/config');

const SECRETS = { SESSION_SECRET: 'sEcret-session-value', TURN_SECRET: 'sEcret-turn-value', SMTP_URL: 'smtps://me:sEcret-mail@mail.example.com', OPENROUTER_API_KEY: '' };

test('every setting the server reads is listed with its kind, and none twice', () => {
  const read = new Set();
  loadConfig({}, (name) => read.add(name));
  assert.deepEqual([...read].filter((n) => !settings.KNOWN.has(n) && !settings.HIDDEN.has(n)), [], 'a new setting belongs into a group of server/settings.js');
  const grouped = Object.values(settings.GROUPS).flat();
  assert.equal(grouped.length, new Set(grouped).size);
  assert.deepEqual(grouped.filter((n) => !read.has(n)), [], 'and a removed one out of it');
  for (const [name, a] of settings.KNOWN) if (/SECRET|KEY|PASSWORD|_URL$/.test(name) && !/^(?:PUBLIC_URL|MIN_PASSWORD_LENGTH|OPENROUTER_BASE_URL|TLS_KEY_FILE)$/.test(name)) assert.ok(a.secret, `${name} must not be shown`);
});

test('values are checked before they are written', () => {
  for (const [name, value, kept] of [['ALLOW_GUESTS', 'off', 'false'], ['PORT', ' 9000 ', '9000'], ['TOR_SOCKS', '127.0.0.1:9050', '127.0.0.1:9050'], ['TOR_SOCKS', '', ''], ['APP_ORIGINS', 'https://a.com, http://b.org', 'https://a.com, http://b.org'], ['TRUST_PROXY', '2', '2']]) assert.equal(settings.clean(name, value), kept);
  for (const [name, value] of [['PORT', '70000'], ['PORT', '1e3'], ['ALLOW_GUESTS', 'maybe'], ['TOR_SOCKS', 'tor'], ['PUBLIC_URL', 'example.com'], ['PUBLIC_URL', 'https://example.com/os'], ['DATABASE_URL', 'mysql://u:p@h/'], ['PQC_MODE', 'yes'], ['TRUST_PROXY', 'everyone'], ['HOST', 'a\nPORT=1'], ['PATH', 'x'], ['__proto__', 'x']]) assert.throws(() => settings.clean(name, value), undefined, `${name}=${value}`);
  assert.deepEqual(settings.problems({ PORT: '8080', TLS_CERT_FILE: 'a.pem' }).map((p) => p.name), ['TLS_KEY_FILE']);
  assert.deepEqual(settings.problems({ PROT: '8080' }).map((p) => p.name), ['PROT'], 'a typo is pointed out');
  assert.deepEqual(settings.problems({ NODE_ENV: 'production' }).map((p) => p.name), ['SESSION_SECRET', 'PUBLIC_URL']);
});

test('one line of .env changes and the rest stays', () => {
  const before = '# my server\r\nPORT=8080\r\n\r\n# PORT=1 is an example\r\nMAIL_FROM=AWprox <a@b.c>\r\nPORT=8081\r\n';
  const after = envFile.set(before, 'PORT', '9000');
  assert.equal(after, before.replace('PORT=8081', 'PORT=9000'), 'of two lines the one that counts');
  assert.equal(envFile.set('A=1', 'B', 'x'), 'A=1\nB=x\n');
  for (const value of ['', 'plain', 'a b', '#start', 'a # b', "it's", '"quoted"', 'a\\nb', '$HOME', 'x=y&z']) assert.equal(envFile.read(envFile.set('A=1\n', 'A', value)).A, value, JSON.stringify(value));
  assert.throws(() => envFile.set('', 'A', "both ' and `"));
});

test('the owner sees the setup, and only the owner', async (t) => {
  const { people, make } = await staffServer(t, {}, { ...SECRETS, TOR_SOCKS: '' });
  for (const [name, role] of [['mira', 'user'], ['adam', 'admin'], ['cora', 'coowner'], ['olive', 'owner']]) await make(name, role);
  const get = (who, p) => people[who].c.get(`/api/admin/system${p}`);
  for (const who of ['mira', 'adam', 'cora']) {
    for (const p of ['/settings', '/packages', '/packages/audit']) assert.equal((await get(who, p)).status, 403, `${who} ${p}`);
    for (const p of ['/database', '/packages/about']) assert.equal((await people[who].c.post(`/api/admin/system${p}`, { name: 'express' })).status, 403, `${who} ${p}`);
  }
  const { json, text } = await get('olive', '/settings');
  assert.doesNotMatch(text, /sEcret/);
  const by = Object.fromEntries(json.settings.map((s) => [s.name, s]));
  assert.deepEqual([by.SESSION_SECRET.set, by.SESSION_SECRET.value, by.SESSION_SECRET.secret], [true, '', true]);
  assert.equal(by.OPENROUTER_API_KEY.set, false);
  assert.equal(by.PORT.group, 'server');

  const list = (await get('olive', '/packages')).json;
  assert.match(list.packages.find((p) => p.name === 'express').version, /^\d+\.\d+/);
  assert.equal(list.node, process.version);

  const steps = (await people.olive.c.post('/api/admin/system/database')).json.steps;
  assert.deepEqual(steps.map((s) => s.ok), [true, true, true, true]);

  for (const name of ['../../etc/passwd', 'a b', 'x;ls', '', null, { a: 1 }, 'http://evil.example/x']) {
    const r = await people.olive.c.post('/api/admin/system/packages/about', { name });
    assert.equal(r.status, 424, String(name));
    assert.match(r.json.message, /not the name of a package/);
  }
  // Nothing here changes the server.
  for (const method of ['put', 'patch', 'post']) assert.equal((await people.olive.c[method]('/api/admin/system/settings', { PORT: 1 })).status, 404);
  for (const p of ['/packages', '/packages/install']) assert.equal((await people.olive.c.post(`/api/admin/system${p}`, { name: 'left-pad' })).status, 404);
});
