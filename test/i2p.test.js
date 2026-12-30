'use strict';
/**
 * I2P in the AWprox engine: /axi/<base64url of the origin>/<path> (server/awx-engine.js) fetches every page and opens every
 * WebSocket through an I2P router's SAM bridge (server/i2p.js, @diva.exchange/i2p-sam). .i2p names go to the router as
 * names; other sites leave through an I2P out-proxy (an HTTP CONNECT tunnel) or Tor. Signed-in accounts only; nothing goes
 * out directly. The "Through I2P" switch in the AWprox browser sends every tab there. Uses a fake SAM bridge (below).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const net = require('node:net');
const WebSocket = require('ws');
const { startTestServer, client, gotoApp } = require('./helpers');
const { chrome } = require('./panic-helpers');
const { startFakeTor } = require('./fake-tor');
const { loadConfig } = require('../server/config');

const PASSWORD = 'Sturdy-Pass-Phrase-42';
const OUTPROXY = 'exit.test.i2p';
const b64 = (s) => Buffer.from(s).toString('base64url');
const axi = (url) => { const u = new URL(url); return `/axi/${b64(u.origin)}${u.pathname}${u.search}`; };
const cookieOf = (c) => [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ');

/**
 * A stand-in for an I2P router's SAM bridge: the SAM 3.1 commands @diva.exchange/i2p-sam sends, one reply each.
 * A session ends with the connection that made it; an `old` router refuses encryption types it does not know.
 * STREAM CONNECT to a name in `sites` is piped to that local port. To one of `exits` it answers one HTTP CONNECT (200 when
 * `sites` has the host, else 403) and pipes on. "reset.i2p" gets a TCP reset, like a router that crashed; any other
 * name gets CANT_REACH_PEER. Records every session line (`sessions`), STREAM CONNECT destination (`streams`) and CONNECT
 * target (`tunnels`). restart() ends every connection and session, as a router that is started again does.
 */
function startFakeSam(sites, { exits = [OUTPROXY], old = false } = {}) {
  const live = new Map(); // session id -> the connection that made it
  const fake = { port: 0, sessions: [], streams: [], tunnels: [], exits, close: null, restart: null };
  const open = new Set();
  const pipeTo = (sock, port, rest) => {
    const up = net.connect(port, '127.0.0.1');
    open.add(up);
    up.on('error', () => sock.destroy());
    sock.on('error', () => up.destroy());
    if (rest.length) up.write(rest);
    up.pipe(sock);
    sock.pipe(up);
  };
  const outproxy = (sock, first) => {
    let buf = first;
    const step = () => {
      const end = buf.indexOf('\r\n\r\n');
      if (end < 0) return;
      sock.off('data', onData);
      const target = /^CONNECT (\S+) HTTP/.exec(buf.subarray(0, end).toString())?.[1] || '';
      fake.tunnels.push(target);
      const port = sites[target.replace(/:\d+$/, '')];
      if (!port) { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
      sock.write('HTTP/1.1 200 Connection established\r\n\r\n');
      pipeTo(sock, port, buf.subarray(end + 4));
    };
    const onData = (chunk) => { buf = Buffer.concat([buf, chunk]); step(); };
    sock.on('data', onData);
    step();
  };
  const server = net.createServer((sock) => {
    open.add(sock);
    sock.on('close', () => open.delete(sock));
    sock.on('error', () => {});
    let buf = '';
    const onData = (chunk) => {
      buf += chunk.toString('latin1');
      for (let i; (i = buf.indexOf('\n')) >= 0;) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        const kv = Object.fromEntries(line.split(' ').filter((s) => s.includes('=')).map((s) => [s.slice(0, s.indexOf('=')), s.slice(s.indexOf('=') + 1)]));
        if (line.startsWith('HELLO VERSION')) { sock.version = kv.MAX || '3.3'; sock.write(`HELLO REPLY RESULT=OK VERSION=${sock.version}\n`); }
        else if (line.startsWith('DEST GENERATE')) sock.write('DEST REPLY PUB=fakepub PRIV=fakepriv\n');
        else if (line.startsWith('SESSION CREATE')) {
          fake.sessions.push(line);
          if (old && /6/.test(kv['i2cp.leaseSetEncType'])) { sock.write('SESSION STATUS RESULT=I2P_ERROR MESSAGE="unsupported encryption type"\n'); continue; }
          live.set(kv.ID, sock);
          if (sock.version > '3.1') setTimeout(() => { sock.write('PING 1\n'); setTimeout(() => sock.destroy(), 100); }, 100); // as Java I2P: from 3.2 on it asks after 3 quiet minutes, and hangs up 3 minutes later without a PONG
          sock.on('close', () => { if (live.get(kv.ID) === sock) live.delete(kv.ID); });
          sock.write('SESSION STATUS RESULT=OK DESTINATION=fakepriv\n');
        } else if (line.startsWith('STREAM CONNECT')) {
          const to = kv.DESTINATION;
          if (!live.has(kv.ID)) return sock.write('STREAM STATUS RESULT=INVALID_ID\n');
          fake.streams.push(to);
          if (to === 'reset.i2p') return sock.resetAndDestroy();
          if (to === fake.mute) return undefined;
          const exit = fake.exits.includes(to);
          if (!exit && !sites[to]) return sock.write('STREAM STATUS RESULT=CANT_REACH_PEER\n');
          sock.off('data', onData);
          sock.write('STREAM STATUS RESULT=OK\n');
          const rest = Buffer.from(buf, 'latin1');
          return exit ? outproxy(sock, rest) : pipeTo(sock, sites[to], rest);
        }
      }
      return undefined;
    };
    sock.on('data', onData);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    fake.port = server.address().port;
    fake.restart = () => { for (const s of open) s.destroy(); live.clear(); };
    fake.close = () => new Promise((r) => { fake.restart(); server.close(r); });
    resolve(fake);
  }));
}

/** Waits until the server's own "is I2P working?" check has answered. */
async function i2pChecked(base) {
  for (let i = 0; i < 200; i++) {
    const i2p = (await client(base).get('/api/proxy/info')).json.i2p;
    if (!i2p || i2p.ok !== null) return i2p;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('the I2P check never answered');
}

/** Whether a WebSocket through the engine opens (101), or the status it was refused with (0: hung up). */
const socketStatus = (base, path, cookie) => new Promise((resolve) => {
  const ws = new WebSocket(`${base.replace('http', 'ws')}${path}`, { headers: cookie ? { cookie } : {} });
  ws.on('open', () => { ws.close(); resolve(101); });
  ws.on('unexpected-response', (_q, res) => resolve(res.statusCode));
  ws.on('error', () => resolve(0));
});

test('I2P in the AWprox engine and the "Through I2P" switch', { timeout: 300000 }, async (t) => {
  const site = http.createServer((q, s) => { s.writeHead(200, { 'content-type': 'text/html' }); s.end(`<!doctype html><title>Eepsite</title><p>hello from i2p ${q.headers.host}</p>`); });
  site.on('upgrade', (q, socket) => {
    const accept = crypto.createHash('sha1').update(`${q.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.end(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const port = site.address().port;
  const fake = await startFakeSam({ 'site.i2p': port, 'chat.i2p': port, 'plain.test': port });
  const srv = await startTestServer({ ALLOW_GUESTS: 'true', I2P_SAM: `127.0.0.1:${fake.port}`, I2P_OUTPROXY: OUTPROXY, PROXY_CONNECTIONS_PER_IP: '200' });
  t.after(async () => { await srv.stop(); await fake.close(); site.close(); });
  const account = client(srv.base);
  assert.equal((await account.post('/api/auth/signup', { username: 'i2pfan', password: PASSWORD })).status, 201);
  const cookie = cookieOf(account);
  const get = (path, c = cookie) => fetch(srv.base + path, { redirect: 'manual', headers: c ? { cookie: c } : {} });

  await t.test('the server checks that I2P works, and which way leads out of it', async () => {
    const i2p = await i2pChecked(srv.base);
    assert.deepEqual([i2p.ok, i2p.out], [true, OUTPROXY], i2p.error);
    assert.ok(fake.streams.includes(OUTPROXY));
  });

  await t.test('accounts only: no sign-in and guests are refused, before the router is asked', async () => {
    const asked = fake.streams.filter((d) => d === 'site.i2p').length;
    assert.equal((await get(axi('http://site.i2p/'), '')).status, 403);
    const guest = client(srv.base);
    assert.equal((await guest.post('/api/auth/guest', {})).status, 201);
    const res = await get(axi('http://site.i2p/'), cookieOf(guest));
    assert.equal(res.status, 403);
    assert.match(await res.text(), /Sign in to use I2P/);
    assert.equal(fake.streams.filter((d) => d === 'site.i2p').length, asked);
  });

  await t.test('.i2p sites open through the router, by name', async () => {
    const res = await get(axi('http://site.i2p/'));
    assert.equal(res.status, 200);
    assert.match(await res.text(), /hello from i2p site\.i2p/);
    assert.ok(fake.streams.includes('site.i2p'));
  });

  await t.test('other sites go through the I2P outproxy, never straight out', async () => {
    const res = await get(axi('http://plain.test/page'));
    assert.equal(res.status, 200);
    assert.match(await res.text(), /hello from i2p plain\.test/);
    assert.ok(fake.tunnels.includes('plain.test:80'));
  });

  await t.test('a refusing outproxy, an unknown name and a crashed router answer 502, and the server keeps running', async () => {
    for (const url of ['http://blocked.test/', 'http://missing.i2p/', 'http://reset.i2p/']) {
      const res = await get(axi(url));
      assert.equal(res.status, 502, url);
      assert.match(await res.text(), /through I2P/, url);
    }
    assert.equal((await get(axi('http://site.i2p/'))).status, 200);
  });

  await t.test('all connections share one session, with keys and encryption of today', async () => {
    await Promise.all([1, 2, 3, 4].map((n) => get(axi(`http://plain.test/${n}`))));
    assert.equal(fake.sessions.length, 1, 'a session takes up to minutes to build');
    assert.match(fake.sessions[0], / DESTINATION=TRANSIENT /);
    assert.match(fake.sessions[0], / SIGNATURE_TYPE=7 i2cp\.leaseSetEncType=6,4 /, 'without a word SAM takes the ones of 2003');
    fake.restart();
    assert.equal((await get(axi('http://site.i2p/'))).status, 200, 'a router that was started again knows no session: a new one is made');
    assert.equal(fake.sessions.length, 2);
  });

  await t.test('WebSockets go through I2P too, for accounts only', async () => {
    const path = `/axi/~${b64('http://chat.i2p')}/live`;
    assert.equal(await socketStatus(srv.base, path, cookie), 101);
    assert.equal(await socketStatus(srv.base, path, ''), 403);
    assert.ok(fake.streams.includes('chat.i2p'));
  });

  await t.test('"Through I2P" in the browser sends every tab through /axi/', { skip: chrome ? false : 'no Chrome found' }, async () => {
    const puppeteer = require('puppeteer-core');
    const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
    try {
      const page = await browser.newPage();
      const problems = [];
      page.on('pageerror', (e) => problems.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
      page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()} ${r.url()}`); });
      await page.setViewport({ width: 1200, height: 800 });
      const [name, value] = [...account.jar][0];
      await page.setCookie({ name, value, url: srv.base });
      await gotoApp(page, srv.base, '/awprox');
      await page.waitForSelector('.pb-tab', { timeout: 20000 });
      // As in the Tor test: the panel redraws while the first (direct) connection starts, so open it once that is done.
      await page.waitForFunction(async () => { const { runtime } = await import('/js/proxy/runtime.js'); return runtime.status === 'ready'; }, { timeout: 30000, polling: 100 });
      await page.click('.pb-status');
      const SWITCH = '[role=switch][aria-label="Through I2P"]';
      await page.waitForSelector(`${SWITCH}:not([disabled])`, { timeout: 15000 });
      assert.match(await page.$eval('.cp-i2p', (e) => e.innerText), /other websites through the out-proxy exit\.test\.i2p/, 'people see how they leave I2P');
      await page.click(SWITCH);
      await page.waitForFunction(async () => { const { runtime } = await import('/js/proxy/runtime.js'); return runtime.status === 'ready' && runtime.mode === 'i2p'; }, { timeout: 30000, polling: 100 })
        .catch(async (err) => {
          const st = await page.evaluate(async () => { const { runtime } = await import('/js/proxy/runtime.js'); const { profiles } = await import('/js/proxy/profiles.js'); return { status: runtime.status, error: runtime.error, mode: runtime.mode, profile: runtime.profile?.id, active: profiles.activeId() }; });
          throw new Error(`${err.message}: ${JSON.stringify(st)} console=${JSON.stringify(problems)}`);
        });
      await page.keyboard.press('Escape');
      await page.click('.pb-omni-input', { clickCount: 3 });
      await page.type('.pb-omni-input', 'http://site.i2p/');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => [...document.querySelectorAll('iframe.pb-frame:not([hidden])')].some((f) => { try { return f.contentDocument.body.innerText.includes('hello from i2p site.i2p'); } catch { return false; } }), { timeout: 30000, polling: 100 })
        .catch(async (err) => {
          const frames = await page.$$eval('iframe.pb-frame', (fs) => fs.map((f) => { let text = ''; try { text = f.contentDocument?.body?.innerText.slice(0, 160); } catch { text = '(cross-origin)'; } return { src: f.getAttribute('src'), hidden: f.hidden, text }; }));
          throw new Error(`${err.message}: ${JSON.stringify(frames)} omnibox=${await page.$eval('.pb-omni-input', (i) => i.value)}`);
        });
      const src = await page.$eval('iframe.pb-frame:not([hidden])', (f) => new URL(f.src).pathname);
      assert.match(src, /^\/axi\//);
      assert.deepEqual(problems, []);
    } finally {
      await browser.close();
    }
  });
});

test('out of I2P: the first out-proxy that answers, then Tor, and never straight', { timeout: 60_000 }, async (t) => {
  const site = http.createServer((q, s) => { s.end(q.headers.host === 'check.tor.test' ? '{"IsTor":true}' : `hello ${q.headers.host}`); });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const port = site.address().port;
  const tor = await startFakeTor({ targets: { 'plain.test': port, 'refused.test': port, 'hidden.onion': port, 'check.tor.test': port } });
  const [first, second] = ['first.i2p', 'second.i2p'];
  const sam = await startFakeSam({ 'site.i2p': port, 'plain.test': port }, { exits: [second], old: true });
  const env = { I2P_SAM: `127.0.0.1:${sam.port}`, PROXY_CONNECTIONS_PER_IP: '200' };
  const TOR = { TOR_SOCKS: `127.0.0.1:${tor.port}`, TOR_CHECK_URL: 'http://check.tor.test/' };
  const servers = [];
  t.after(async () => { for (const s of servers) await s.stop(); await sam.close(); await tor.close(); site.close(); });
  const start = async (more) => {
    const srv = await startTestServer({ ...env, ...more });
    servers.push(srv);
    const account = client(srv.base);
    assert.equal((await account.post('/api/auth/signup', { username: 'waysout', password: PASSWORD })).status, 201);
    await i2pChecked(srv.base);
    if (more.TOR_SOCKS) for (let i = 0; i < 100 && !srv.app.ctx.tor.info().ok; i++) await new Promise((r) => setTimeout(r, 50));
    return { i2p: await i2pChecked(srv.base), get: (path) => fetch(srv.base + path, { headers: { cookie: cookieOf(account) } }) };
  };

  await t.test('one that does not answer is passed over; an older router gets encryption it knows', async () => {
    const { i2p, get } = await start({ I2P_OUTPROXY: `${first}, ${second}` });
    assert.deepEqual([i2p.ok, i2p.out], [true, second]);
    assert.deepEqual(sam.sessions.map((l) => /EncType=(\S+)/.exec(l)[1]), ['6,4', '4']);
    sam.streams.length = 0;
    assert.equal(await (await get(axi('http://plain.test/'))).text(), 'hello plain.test');
    assert.deepEqual(sam.streams, [second], 'nobody waits for the silent one again');
    const no = await get(axi('http://refused.test/'));
    assert.equal(no.status, 502);
    assert.match(await no.text(), /refused\.test/);
    assert.equal((await get(axi('http://hidden.onion/'))).status, 502, 'without Tor nobody knows that name');
  });

  await t.test('with Tor on the server it is the last way out, also for what an out-proxy refuses', async () => {
    sam.exits = [];
    const { i2p, get } = await start({ ...TOR, I2P_OUTPROXY: `${first},tor` });
    assert.deepEqual([i2p.ok, i2p.out], [true, 'tor']);
    assert.equal(await (await get(axi('http://plain.test/'))).text(), 'hello plain.test');
    assert.ok(tor.requests.some((r) => r.host === 'plain.test'));
    sam.exits = [first];
    assert.equal(await (await get(axi('http://refused.test/'))).text(), 'hello refused.test');
  });

  await t.test('each network opens the names of the other one', async () => {
    const { get } = await start({ ...TOR, I2P_OUTPROXY: 'tor' });
    assert.equal(await (await get(axi('http://hidden.onion/'))).text(), 'hello hidden.onion');
    assert.equal(await (await get(axi('http://site.i2p/').replace('/axi/', '/axt/'))).text(), 'hello site.i2p');
    assert.ok(!tor.requests.some((r) => r.host === 'site.i2p'), 'Tor is not asked for a name it cannot know');
  });

  await t.test('stopping does not wait for a connection that is still being built', async () => {
    sam.exits = [];
    sam.mute = 'slow.i2p'; // a site that never answers
    const srv = await startTestServer({ ...env, I2P_OUTPROXY: 'none' });
    await i2pChecked(srv.base);
    const waiting = srv.app.ctx.i2p.connect('slow.i2p', 80).then(() => 'open', (err) => err.message);
    while (!sam.streams.includes('slow.i2p')) await new Promise((r) => setTimeout(r, 20));
    await srv.stop();
    assert.match(await Promise.race([waiting, new Promise((r) => setTimeout(() => r('still waiting'), 3000))]), /closed/);
  });

  await t.test('without any way out .i2p sites still open', async () => {
    sam.exits = [];
    const { i2p, get } = await start({ I2P_OUTPROXY: 'none' });
    assert.deepEqual([i2p.ok, i2p.out], [true, '']);
    assert.equal((await get(axi('http://site.i2p/'))).status, 200);
    const no = await get(axi('http://plain.test/'));
    assert.equal(no.status, 502);
    assert.match(await no.text(), /no way out of I2P/);
  });
});

test('I2P_OUTPROXY: names in the order they are tried, and the usual ones by address', () => {
  const ways = (v) => loadConfig({ I2P_SAM: '127.0.0.1:7656', ...(v !== undefined && { I2P_OUTPROXY: v }) }).i2p.ways;
  const usual = ['exit.stormycloud.i2p', 'purokishi.i2p', 'tor'];
  assert.deepEqual([ways(), ways(''), ways('exit.stormycloud.i2p')], [usual, usual, usual], 'the last one was the default before and stands in many .env files');
  assert.deepEqual([ways('a.i2p, tor'), ways('none')], [['a.i2p', 'tor'], []]);
  for (const bad of ['example.com', 'a b.i2p', 'tor.example']) assert.throws(() => ways(bad), /I2P_OUTPROXY/);
  const { ADDRESS } = require('../server/i2p');
  for (const name of usual.slice(0, 2)) assert.match(ADDRESS[name], /^[a-z2-7]{52}\.b32\.i2p$/, 'a new router knows no names yet');
});
