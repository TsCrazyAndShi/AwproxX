'use strict';
/* The address guard (server/net-guard.js) the AWprox engine uses: private, local and reserved addresses stay closed. */
const test = require('node:test');
const assert = require('node:assert/strict');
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

test('address guard: a name that looks up to a private address is refused', async () => {
  const { lookup } = createGuard();
  const err = await new Promise((resolve) => lookup('localhost', {}, (e) => resolve(e)));
  assert.equal(err?.code, 'EAWXBLOCKED');
});

