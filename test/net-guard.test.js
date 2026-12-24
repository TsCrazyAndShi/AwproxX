'use strict';
/* The address guard (server/net-guard.js) the AWprox engine uses: private, local and reserved addresses stay closed. */
const test = require('node:test');
const assert = require('node:assert/strict');
const dns = require('node:dns');
const { classify, createGuard } = require('../server/net-guard');

test('address guard: private, loopback and reserved addresses are refused unless allowed', () => {
  for (const [ip, kind] of [['127.0.0.1', 'loopback'], ['0.0.0.0', 'loopback'], ['::1', 'loopback'], ['10.1.2.3', 'private'], ['172.20.0.5', 'private'], ['192.168.1.1', 'private'], ['169.254.169.254', 'private'], ['100.64.0.1', 'private'], ['fd00::1', 'private'], ['fe80::1', 'private'], ['::ffff:127.0.0.1', 'loopback'], ['::ffff:10.0.0.1', 'private'], ['224.0.0.1', 'reserved'], ['8.8.8.8', 'public'], ['2606:4700:4700::1111', 'public']]) {
    assert.equal(classify(ip), kind, ip);
  }
  const strict = createGuard({ blockedPorts: [25], blockedHostnames: ['example\\.org$'] });
  assert.match(strict.refusal('127.0.0.1', 80), /private or local/);
  assert.match(strict.refusal('[::1]', 80), /private or local/);
  assert.match(strict.refusal('mail.example.com', 25), /port 25/);
  assert.match(strict.refusal('www.example.org', 443), /blocked/);
  assert.equal(strict.refusal('example.com', 443), '');
  assert.equal(strict.refusal('8.8.8.8', 443), '');
  // Local names, refused by name too: through Tor nothing is looked up here (Tor itself refuses them, with a warning).
  for (const name of ['localhost', 'LOCALHOST.', 'app.localhost', 'local', 'printer.local']) assert.match(strict.refusal(name, 80), /private or local/, name);
  for (const name of ['mylocalhost.com', 'localhost.example.com', 'nonlocal']) assert.equal(strict.refusal(name, 80), '', name);
  const open = createGuard({ allowLoopback: true, allowPrivate: true });
  assert.equal(open.refusal('localhost', 80), '');
  assert.equal(open.refusal('printer.local', 80), '');
  assert.equal(open.refusal('127.0.0.1', 80), '');
  assert.equal(open.refusal('10.0.0.1', 80), '');
  assert.match(open.refusal('224.0.0.1', 80), /private or local/, 'reserved ranges stay closed');
});

test('address guard: a local address stays closed however it is written as IPv6', () => {
  // As a web address has them: http://[::ffff:127.0.0.1]/ becomes [::ffff:7f00:1].
  for (const [ip, kind] of [['::ffff:7f00:1', 'loopback'], ['0:0:0:0:0:ffff:7f00:0001', 'loopback'], ['::ffff:a9fe:a9fe', 'private'], ['::7f00:1', 'loopback'], ['::127.0.0.1', 'loopback'], ['64:ff9b::a00:1', 'private'], ['64:ff9b:1::1', 'private'], ['2002:7f00:1::', 'loopback'], ['2002:c0a8:101::5', 'private'], ['::ffff:0:a00:1', 'private'],
    ['fe80::1', 'private'], ['fec0::1', 'private'], ['0:0:0:0:0:0:0:1', 'loopback'], ['2001:0:4136::1', 'reserved'], ['100::1', 'reserved'], ['::ffff:808:808', 'public'], ['64:ff9b::808:808', 'public'], ['2002:808:808::1', 'public'], ['2606:4700:4700::1111', 'public'], ['2a00:1450:4001:80b::200e', 'public']]) assert.equal(classify(ip), kind, ip);
  assert.match(createGuard().refusal(new URL('http://[::ffff:127.0.0.1]/').hostname, 80), /private or local/);
});

test('address guard: a name that looks up to a private address is refused', async () => {
  const { lookup } = createGuard();
  const err = await new Promise((resolve) => lookup('localhost', {}, (e) => resolve(e)));
  assert.equal(err?.code, 'EAWXBLOCKED');
});


test('address guard: many connections to one name look it up once, and a name server that fails for a moment does no harm', async (t) => {
  const { lookup: real } = dns; t.after(() => { dns.lookup = real; });
  const there = [null, [{ address: '93.184.215.14', family: 4 }]]; const no = (code) => [Object.assign(new Error(code), { code })];
  let answers = []; let asked = 0;
  dns.lookup = (_name, _options, done) => { asked += 1; setTimeout(() => done(...(answers.shift() || there)), 20); };
  const { lookup } = createGuard({ dnsTtlSeconds: 0.1 });
  const find = (name) => new Promise((resolve) => { lookup(name, { all: true }, (err, list) => resolve(err ? err.code : list[0].address)); });
  assert.deepEqual([...new Set(await Promise.all(Array.from({ length: 30 }, () => find('busy.example'))))], ['93.184.215.14']);
  assert.equal(asked, 1);
  await new Promise((r) => { setTimeout(r, 150); }); // the answer is too old now
  answers = [no('ENOTFOUND')];
  assert.equal(await find('busy.example'), '93.184.215.14', 'most likely it still is where it was');
  answers = [no('EAI_AGAIN')];
  assert.equal(await find('shaky.example'), '93.184.215.14', 'asked again');
  answers = [no('ENOTFOUND')];
  assert.equal(await find('nobody.example'), 'ENOTFOUND');
});
