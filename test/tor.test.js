'use strict';
/**
 * Tor on the server (server/tor.js): a second Wisp address, /tor/, whose connections reach every destination through
 * Tor's SOCKS port. Signed-in accounts only; Tor resolves every name (so .onion works and nothing is looked up here);
 * the same destination rules as direct browsing; nothing ever goes out directly. Uses a fake Tor (test/fake-tor.js).
 * Wisp is spoken by hand (v1 framing): wisp-js's own client cannot send the sign-in cookie.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const WebSocket = require('ws');
const { startTestServer, client } = require('./helpers');
const { startFakeTor } = require('./fake-tor');

const PASSWORD = 'Sturdy-Pass-Phrase-42';
const cookieOf = (c) => [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ');
const wsUrl = (base, path) => `${base.replace('http', 'ws')}${path}`;

/** The status an upgrade to `path` gets (101 when the WebSocket opens, 0 when the server just hangs up). */
const upgradeStatus = (base, path, cookie) => new Promise((resolve) => {
  const ws = new WebSocket(wsUrl(base, path), { headers: cookie ? { cookie } : {} });
  ws.on('open', () => { ws.close(); resolve(101); });
  ws.on('unexpected-response', (_q, res) => resolve(res.statusCode));
  ws.on('error', () => resolve(0));
});

/**
 * One Wisp stream: CONNECT to host:port (TCP, or UDP), optionally DATA, optionally CLOSE after `closeAfterMs`.
 * Resolves with what came back: the stream's data, the close reason (null if none) and the first packet type.
 */
function stream(base, cookie, { path = '/tor/', host, port, udp = false, send = '', closeAfterMs = 0 }) {
  return new Promise((resolve) => {
    const ws = new WebSocket(wsUrl(base, path), { headers: { cookie } });
    const chunks = [];
    let reason = null;
    let first = null;
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try { ws.close(); } catch { /* already closed */ }
      resolve({ data: Buffer.concat(chunks).toString(), reason, first });
    };
    const timer = setTimeout(done, 5000);
    ws.on('error', done);
    ws.on('close', done);
    ws.on('message', (m) => {
      const b = Buffer.from(m);
      if (first === null) {
        first = b[0]; // Wisp's server speaks first: a CONTINUE (3) for stream 0
        const name = Buffer.from(host);
        const connect = Buffer.alloc(8 + name.length);
        connect.writeUInt8(0x01, 0);
        connect.writeUInt32LE(1, 1);
        connect.writeUInt8(udp ? 0x02 : 0x01, 5);
        connect.writeUInt16LE(port, 6);
        name.copy(connect, 8);
        ws.send(connect);
        if (send) ws.send(Buffer.concat([Buffer.from([0x02, 1, 0, 0, 0]), Buffer.from(send)]));
        if (closeAfterMs) setTimeout(() => { ws.send(Buffer.from([0x04, 1, 0, 0, 0, 0x02])); setTimeout(done, 50); }, closeAfterMs);
        return;
      }
      if (b.readUInt32LE(1) !== 1) return;
      if (b[0] === 0x02) chunks.push(b.subarray(5));
      if (b[0] === 0x04) { reason = b[5]; done(); }
    });
  });
}

async function signedUp(base, name) {
  const c = client(base);
  const r = await c.post('/api/auth/signup', { username: name, password: PASSWORD });
  assert.equal(r.status, 201, r.text);
  return cookieOf(c);
}

test('Tor on the server: a second Wisp address that only goes out through Tor', { timeout: 60000 }, async (t) => {
  let targetConnections = 0;
  const target = http.createServer((_q, s) => { s.writeHead(200, { 'content-type': 'text/plain' }); s.end('hello from onion'); });
  target.on('connection', () => { targetConnections++; });
  await new Promise((r) => target.listen(0, '127.0.0.1', r));
  const fake = await startFakeTor({ targets: { 'hidden.onion': target.address().port } });
  const srv = await startTestServer({ ALLOW_GUESTS: 'true', TOR_SOCKS: `127.0.0.1:${fake.port}` });
  t.after(async () => { await srv.stop(); await fake.close(); target.close(); });
  const cookie = await signedUp(srv.base, 'torfan');
  const GET = 'GET / HTTP/1.0\r\nHost: hidden.onion\r\n\r\n';

  await t.test('accounts only: no sign-in and guests are refused on the connection itself', async () => {
    assert.equal(await upgradeStatus(srv.base, '/tor/'), 403);
    const guest = client(srv.base);
    assert.equal((await guest.post('/api/auth/guest', {})).status, 201);
    assert.equal(await upgradeStatus(srv.base, '/tor/', cookieOf(guest)), 403);
    assert.equal(await upgradeStatus(srv.base, '/tor/', cookie), 101);
  });

  await t.test('names go to Tor: a .onion address is reached by name, through the SOCKS port', async () => {
    const r = await stream(srv.base, cookie, { host: 'hidden.onion', port: 80, send: GET });
    assert.match(r.data, /hello from onion/);
    assert.deepEqual(fake.requests.find((r) => r.host === 'hidden.onion'), { atyp: 3, host: 'hidden.onion', port: 80 }); // the server's own Tor check also asks
  });

  await t.test('only the Tor port: the server opens no connection anywhere else', async () => {
    const ports = [];
    const original = net.Socket.prototype.connect;
    net.Socket.prototype.connect = function recordConnect(...args) {
      const a = Array.isArray(args[0]) ? args[0][0] : args[0]; // net.connect() passes its arguments on as one array
      if (!this.fakeTor) ports.push(Number(typeof a === 'object' ? a.port : a));
      return original.apply(this, args);
    };
    try {
      assert.match((await stream(srv.base, cookie, { host: 'hidden.onion', port: 80, send: GET })).data, /hello from onion/);
    } finally {
      net.Socket.prototype.connect = original;
    }
    const server = ports.filter((p) => p !== srv.port); // this test's own WebSocket to the AWprox server
    assert.ok(server.length > 0, 'the server connected to Tor');
    assert.deepEqual([...new Set(server)], [fake.port]);
  });

  await t.test('closed while connecting: the SOCKS connection goes too', async () => {
    fake.hold = true;
    try {
      await stream(srv.base, cookie, { host: 'hidden.onion', port: 80, closeAfterMs: 300 });
      const until = Date.now() + 1000;
      while (fake.sockets.size && Date.now() < until) await new Promise((r) => setTimeout(r, 25));
      assert.equal(fake.sockets.size, 0);
    } finally {
      fake.hold = false;
    }
  });

  await t.test('same rules as direct browsing: a local address and UDP are refused before Tor is asked', async () => {
    const browsing = () => fake.requests.filter((r) => r.host !== 'check.torproject.org').length; // not the server's own Tor check
    const asked = browsing();
    const local = await stream(srv.base, cookie, { host: '127.0.0.1', port: target.address().port, send: GET });
    const udp = await stream(srv.base, cookie, { host: 'hidden.onion', port: 53, udp: true, send: 'x' });
    assert.equal(local.data, '');
    assert.notEqual(local.reason, null, 'the stream is closed');
    assert.equal(udp.data, '');
    assert.notEqual(udp.reason, null, 'the stream is closed');
    assert.equal(browsing(), asked);
  });

  await t.test('no side door: only /tor/ itself speaks Wisp, a query cannot switch it to raw sockets', async () => {
    assert.notEqual(await upgradeStatus(srv.base, '/tor/hidden.onion:80', cookie), 101);
    assert.notEqual(await upgradeStatus(srv.base, '/torx/', cookie), 101);
    const q = await stream(srv.base, cookie, { path: '/tor/?x=1', host: 'hidden.onion', port: 80, send: GET });
    assert.equal(q.first, 0x03, 'Wisp, which starts with a CONTINUE');
    assert.match(q.data, /hello from onion/);
  });

  await t.test('Tor down: nothing goes out directly', async () => {
    const before = targetConnections;
    await fake.close();
    const r = await stream(srv.base, cookie, { host: 'hidden.onion', port: 80, send: GET });
    assert.equal(r.data, '');
    assert.notEqual(r.reason, null, 'the stream is closed');
    assert.equal(targetConnections, before);
  });
});

test('Tor is off when TOR_SOCKS is empty', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.stop());
  const cookie = await signedUp(srv.base, 'notor');
  assert.notEqual(await upgradeStatus(srv.base, '/tor/', cookie), 101);
  const info = await client(srv.base).get('/api/proxy/info');
  assert.equal(info.json.tor, null);
});

test('"Is Tor working?" is asked through Tor, with tor-request', { timeout: 60000 }, async (t) => {
  const check = http.createServer((_q, s) => { s.writeHead(200, { 'content-type': 'application/json' }); s.end('{"IsTor":true,"IP":"203.0.113.7"}'); });
  await new Promise((r) => check.listen(0, '127.0.0.1', r));
  const fake = await startFakeTor({ targets: { 'check.tor.test': check.address().port } });
  const dead = await startFakeTor(); // a port where Tor no longer answers
  await dead.close();
  const flakyTor = await startFakeTor({ targets: { 'check.tor.test': check.address().port } });
  flakyTor.drop = 1; // the first check's circuit dies
  const up = await startTestServer({ TOR_SOCKS: `127.0.0.1:${fake.port}`, TOR_CHECK_URL: 'http://check.tor.test/api/ip' });
  const down = await startTestServer({ TOR_SOCKS: `127.0.0.1:${dead.port}`, TOR_CHECK_URL: 'http://check.tor.test/api/ip' });
  const flaky = await startTestServer({ TOR_SOCKS: `127.0.0.1:${flakyTor.port}`, TOR_CHECK_URL: 'http://check.tor.test/api/ip' });
  t.after(async () => { await up.stop(); await down.stop(); await flaky.stop(); await fake.close(); await flakyTor.close(); check.close(); });
  const checked = async (srv) => {
    let tor = null;
    for (const until = Date.now() + 20000; Date.now() < until; await new Promise((r) => setTimeout(r, 100))) { // failures are retried first
      tor = (await client(srv.base).get('/api/proxy/info')).json.tor;
      if (tor && tor.ok !== null) break;
    }
    return tor;
  };

  await t.test('check passes: asked by name through Tor, and Tor said yes', async () => {
    const tor = await checked(up);
    assert.equal(tor.ok, true, tor.error);
    assert.equal(tor.path, '/tor/');
    assert.ok(tor.checkedAt > 0);
    assert.ok(fake.requests.some((r) => r.atyp === 3 && r.host === 'check.tor.test'), 'the name went to Tor, not to a lookup here');
  });

  await t.test('one dropped request is tried again: Tor is not shown as down for every visitor', async () => {
    const tor = await checked(flaky);
    assert.equal(tor.ok, true, tor.error);
    assert.equal(flakyTor.requests.filter((r) => r.host === 'check.tor.test').length, 2);
  });

  await t.test('check fails: Tor not reachable', async () => {
    const tor = await checked(down);
    assert.equal(tor.ok, false);
    assert.ok(tor.error, 'says why');
  });
});
