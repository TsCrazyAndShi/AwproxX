'use strict';
/**
 * Tor on the server: the AWprox engine's second address space, /axt/<base64url of the origin>/<path> (server/awx-engine.js),
 * fetches every page and opens every WebSocket through Tor's SOCKS port (server/tor.js). Signed-in accounts only; Tor
 * resolves every name (so .onion works and nothing is looked up here); the same destination rules as direct browsing;
 * nothing ever goes out directly. Uses a fake Tor (test/fake-tor.js).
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
const b64 = (s) => Buffer.from(s).toString('base64url');
/** The Tor address of a real URL. */
const axt = (url) => { const u = new URL(url); return `/axt/${b64(u.origin)}${u.pathname}${u.search}`; };

async function signedUp(base, name) {
  const c = client(base);
  const r = await c.post('/api/auth/signup', { username: name, password: PASSWORD });
  assert.equal(r.status, 201, r.text);
  return cookieOf(c);
}

/** Whether a WebSocket through the engine's Tor address opens (101), or the status it was refused with (0: hung up). */
const socketStatus = (base, path, cookie) => new Promise((resolve) => {
  const ws = new WebSocket(`${base.replace('http', 'ws')}${path}`, { headers: cookie ? { cookie } : {} });
  ws.on('open', () => { ws.close(); resolve(101); });
  ws.on('unexpected-response', (_q, res) => resolve(res.statusCode));
  ws.on('error', () => resolve(0));
});

test('Tor in the AWprox engine: /axt/ addresses only go out through Tor', { timeout: 60000 }, async (t) => {
  let targetConnections = 0;
  const upgrades = [];
  const waited = []; // for each time the big script was asked for: was it still wanted at its end?
  const target = http.createServer((q, s) => {
    if (q.url === '/huge.js') { s.writeHead(200, { 'content-type': 'text/javascript', etag: '"h1"', 'cache-control': 'public, max-age=60' }); s.write(`${'function a(b){return b/2}\n'.repeat(12000)}`); setTimeout(() => { waited.push(!s.destroyed); s.end('location.host;'); }, 80); return; }
    if (q.url === '/quiet') return;
    if (q.url === '/go') { s.writeHead(302, { location: '/page?from=go' }); s.end(); return; }
    s.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'sid=1; Path=/' });
    s.end('<!doctype html><html><head><title>Onion</title></head><body>hello from onion</body></html>');
  });
  target.on('connection', () => { targetConnections++; });
  target.on('upgrade', (q, socket) => { upgrades.push(q.headers); socket.end('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: x\r\n\r\n'); });
  await new Promise((r) => target.listen(0, '127.0.0.1', r));
  const fake = await startFakeTor({ targets: { 'hidden.onion': target.address().port, 'fresh.onion': target.address().port } });
  const srv = await startTestServer({ ALLOW_GUESTS: 'true', TOR_SOCKS: `127.0.0.1:${fake.port}` });
  t.after(async () => { await srv.stop(); await fake.close(); target.close(); });
  const cookie = await signedUp(srv.base, 'torfan');
  const onion = 'http://hidden.onion';
  const get = (path, c = cookie, init = {}) => fetch(srv.base + path, { redirect: 'manual', ...init, headers: c ? { cookie: c } : {} });

  await t.test('accounts only: no sign-in and guests are refused, before Tor is asked', async () => {
    const asked = fake.requests.length;
    assert.equal((await get(axt(`${onion}/`), '')).status, 403);
    const guest = client(srv.base);
    assert.equal((await guest.post('/api/auth/guest', {})).status, 201);
    assert.equal((await get(axt(`${onion}/`), cookieOf(guest))).status, 403);
    assert.equal(await socketStatus(srv.base, `/axt/~${b64(onion)}/ws?awx-from=${b64(onion)}`, ''), 403);
    assert.equal(fake.requests.length, asked);
  });

  await t.test('names go to Tor: a .onion page loads by name, with the engine script, and its cookie kept apart', async () => {
    const r = await get(axt(`${onion}/`));
    assert.equal(r.status, 200);
    assert.match(await r.text(), /<head><script src="\/ax\/rt\.js\?[0-9a-f]+" data-awx="full"><\/script><title>Onion<\/title>.*hello from onion/s);
    assert.deepEqual(fake.requests.find((x) => x.host === 'hidden.onion'), { atyp: 3, host: 'hidden.onion', port: 80 });
    assert.deepEqual(r.headers.getSetCookie(), [`axc_sid=1; Path=/axt/${b64(onion)}/; SameSite=Lax`]); // never sent to direct pages
  });

  await t.test('a second try goes to the same port as the first', async () => {
    const asked = fake.requests.length;
    fake.drop = 1; // the first try dies on its way
    await get(axt('https://hidden.onion/'));
    assert.deepEqual(fake.requests.slice(asked).map((r) => r.port), [443, 443]);
  });

  await t.test('a site cannot tell what was loaded here before: every download is taken to its end', async () => {
    for (let i = 0; i < 2; i++) {
      const r = await fetch(srv.base + axt(`${onion}/huge.js`).replace('/axt/', '/axt/~'), { headers: { cookie, 'x-awx-dest': 'script' } });
      assert.match(await r.text(), /\$awxL\(location\)\.host;$/);
    }
    assert.deepEqual(waited, [true, true]);
  });

  await t.test('redirects stay on Tor', async () => {
    const r = await get(axt(`${onion}/go`));
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), axt(`${onion}/page?from=go`));
  });

  await t.test('WebSockets go through Tor too, with the page origin', async () => {
    const asked = fake.requests.length;
    await socketStatus(srv.base, `/axt/~${b64(onion)}/ws?awx-from=${b64(onion)}`, cookie);
    assert.deepEqual(fake.requests.slice(asked), [{ atyp: 3, host: 'hidden.onion', port: 80 }]);
    assert.equal(upgrades.at(-1)?.origin, onion);
  });

  await t.test('a site that says nothing after a second try is given up on', async () => {
    const { setTimeout: real } = net.Socket.prototype;
    net.Socket.prototype.setTimeout = function (ms, fn) { return real.call(this, ms / 100, fn); }; // 30 seconds pass in 0.3
    fake.drop = 1; // the first try dies on its way
    try {
      const r = await Promise.race([get(axt(`${onion}/quiet`)), new Promise((done) => { setTimeout(done, 4000); })]);
      assert.equal(r?.status, 504);
    } finally { net.Socket.prototype.setTimeout = real; }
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
      assert.equal((await get(axt('http://fresh.onion/'))).status, 200); // a host not visited yet: a new connection
    } finally {
      net.Socket.prototype.connect = original;
    }
    assert.deepEqual([...new Set(ports.filter((p) => p !== srv.port))], [fake.port]); // srv.port: this test's own request
  });

  await t.test('same rules as direct browsing: a local address is refused before Tor is asked', async () => {
    const asked = fake.requests.length;
    assert.equal((await get(axt(`http://127.0.0.1:${target.address().port}/`))).status, 403);
    assert.equal((await get(axt('http://hidden.onion:25/'))).status, 403); // a mail port
    for (const name of ['localhost', 'printer.local']) assert.equal((await get(axt(`http://${name}/`))).status, 403, name); // Tor would log a warning
    assert.equal(fake.requests.length, asked);
  });

  await t.test('Tor down: an error page, and nothing goes out directly', async () => {
    const before = targetConnections;
    await fake.close();
    const r = await get(axt(`${onion}/`));
    assert.equal(r.status, 502);
    assert.equal(targetConnections, before);
  });
});

test('Tor is off when TOR_SOCKS is empty: /axt/ says so and goes nowhere', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.stop());
  const cookie = await signedUp(srv.base, 'notor');
  const r = await fetch(srv.base + axt('http://example.com/'), { headers: { cookie } });
  assert.equal(r.status, 503);
  assert.match(await r.text(), /Tor is not set up on this server/);
  const info = await client(srv.base).get('/api/proxy/info');
  assert.equal(info.json.tor, null);
});

test('through Tor a file that is no page cannot lend its window to the site', { timeout: 60000 }, async (t) => {
  const site = http.createServer((q, s) => { s.writeHead(200, { 'content-type': q.url === '/doc.pdf' ? 'application/pdf' : q.url === '/page' ? 'text/html' : 'text/plain' }); s.end('x'); });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const fake = await startFakeTor({ targets: { 'site.test': site.address().port } });
  const srv = await startTestServer({ TOR_SOCKS: `127.0.0.1:${fake.port}` });
  t.after(async () => { await srv.stop(); await fake.close(); site.closeAllConnections(); site.close(); });
  const c = client(srv.base);
  await c.post('/api/auth/signup', { username: 'fileuser', email: 'file@example.test', password: 'Tall-Kettle-93-river', displayName: 'File' });
  const get = async (path, dest = 'iframe') => (await c.get(`/axt/~${Buffer.from('http://site.test').toString('base64url')}${path}`, { headers: { 'sec-fetch-dest': dest } })).headers;
  const rule = async (path) => (await get(path)).get('content-security-policy');
  assert.match(await rule('/a.txt'), /^sandbox;/);
  for (const dest of ['iframe', 'document']) assert.equal((await get('/doc.pdf', dest)).get('content-disposition'), 'attachment', 'a PDF is saved');
  assert.doesNotMatch(await rule('/page'), /sandbox/);
});

test('"Is Tor working?" is asked through Tor', { timeout: 60000 }, async (t) => {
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
