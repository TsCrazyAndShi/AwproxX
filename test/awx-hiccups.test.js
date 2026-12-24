'use strict';
/**
 * The AWprox engine (server/awx-engine.js) when a website, the network or a crowd makes trouble: connections that close at the wrong
 * moment, files that break off, a hundred files at once and a whole school behind one address. The website is a bare TCP server, so it
 * can hang up at any point.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const crypto = require('node:crypto');
const dns = require('node:dns');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { startTestServer } = require('./helpers');
const { sleep } = require('./panic-helpers');
const { createLanes } = require('../server/awx-engine.js');

/** A website: `on(socket, { method, path, body, turn, times })` answers by hand. turn: how many requests this connection had, times: how often this one came. */
function site(on) {
  const it = { asked: [], connections: 0 };
  const open = new Set();
  const server = net.createServer((c) => {
    it.connections += 1; open.add(c);
    let turn = 0; let got = '';
    c.on('error', () => {}).on('close', () => open.delete(c));
    c.on('data', (d) => {
      got += d.toString('latin1');
      for (;;) {
        const end = got.indexOf('\r\n\r\n');
        const size = Number(/\r\ncontent-length: (\d+)/i.exec(got)?.[1] || 0);
        if (end < 0 || got.length < end + 4 + size) return;
        const [method, path] = got.split(' ');
        const body = got.slice(end + 4, end + 4 + size);
        got = got.slice(end + 4 + size);
        it.asked.push(`${method} ${path}`);
        on(c, { method, path, body, turn: ++turn, times: it.asked.filter((x) => x === `${method} ${path}`).length });
      }
    });
  });
  it.close = () => { for (const c of open) c.destroy(); server.close(); };
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => { it.port = server.address().port; it.origin = `http://127.0.0.1:${it.port}`; resolve(it); }));
}
const answer = (c, body = 'fine', type = 'text/plain') => c.write(`HTTP/1.1 200 OK\r\nContent-Type: ${type}\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);

test('awprox engine: trouble on the way', { timeout: 60000 }, async (t) => {
  const srv = await startTestServer({ PROXY_ALLOW_LOOPBACK: 'true' });
  const agent = new http.Agent({ keepAlive: true });
  const leaks = []; const warned = (w) => { if (w.name === 'MaxListenersExceededWarning') leaks.push(w.message); };
  process.on('warning', warned);
  t.after(async () => { process.off('warning', warned); agent.destroy(); await srv.stop(); });
  /** What a visitor gets: { status, text }. */
  const ask = (url, { method = 'GET', body, dest = 'empty', told = () => {} } = {}) => new Promise((resolve) => {
    const u = new URL(url);
    const req = http.request(`${srv.base}/ax/~${Buffer.from(u.origin).toString('base64url')}${u.pathname}`, { method, agent, headers: { 'x-awx-dest': dest, ...(body && { 'content-length': body.length }) } }, (res) => {
      let text = ''; told(res.headers);
      res.on('data', (d) => { text += d; }).on('end', () => resolve({ status: res.statusCode, text })).on('error', () => resolve({ status: 'cut', text }));
    });
    req.on('error', (err) => resolve({ status: err.code, text: '' }));
    req.end(body);
  });

  await t.test('a kept connection that closes just as it is used again: the request is sent once more, a form with its text too', async (t2) => {
    const s = await site((c, q) => (q.turn > 1 ? c.destroy() : answer(c, `${q.method} ${q.body}`)));
    t2.after(s.close);
    for (const [method, body] of [['GET', ''], ['POST', 'name=Sam'], ['PUT', 'x'.repeat(40000)]]) {
      await ask(`${s.origin}/before`);
      await sleep(20);
      assert.deepEqual(await ask(`${s.origin}/${method}`, { method, body }), { status: 200, text: `${method} ${body}` });
    }
  });

  await t.test('a form that a site has worked on for a while before the connection broke is not sent again: it may have arrived', async (t2) => {
    const s = await site((c, q) => (q.turn > 1 ? setTimeout(() => c.destroy(), 1200) : answer(c)));
    t2.after(s.close);
    await ask(`${s.origin}/before`);
    await sleep(20);
    assert.equal((await ask(`${s.origin}/order`, { method: 'POST', body: 'book=1' })).status, 502);
    assert.deepEqual(s.asked, ['GET /before', 'POST /order']);
  });

  await t.test('a new connection that breaks before any answer: a page is asked for once more, a form is not (it may have arrived)', async (t2) => {
    const s = await site((c, q) => (q.times === 1 || q.path === '/never' ? c.resetAndDestroy() : answer(c)));
    t2.after(s.close);
    assert.deepEqual(await ask(`${s.origin}/page`), { status: 200, text: 'fine' });
    assert.equal((await ask(`${s.origin}/never`)).status, 502);
    assert.equal((await ask(`${s.origin}/form`, { method: 'POST', body: 'pay=1' })).status, 502);
    assert.deepEqual(s.asked, ['GET /page', 'GET /page', 'GET /never', 'GET /never', 'POST /form']);
  });

  await t.test('a script that breaks off halfway is fetched once more', async (t2) => {
    const script = `/* ${'x'.repeat(60000)} */ window.at = location.href;`;
    const s = await site((c, q) => {
      if (q.times > 1 && q.path === '/ok.js') { answer(c, script, 'text/javascript'); return; }
      c.write(`HTTP/1.1 200 OK\r\nContent-Type: text/javascript\r\nContent-Length: ${script.length}\r\n\r\n${script.slice(0, 30000)}`);
      setTimeout(() => c.resetAndDestroy(), 20);
    });
    t2.after(s.close);
    const got = await ask(`${s.origin}/ok.js`, { dest: 'script' });
    assert.equal(got.status, 200);
    assert.match(got.text, /window\.at = .*href;$/, 'all of it');
    assert.notEqual((await ask(`${s.origin}/never.js`, { dest: 'script' })).status, 200);
    assert.deepEqual(s.asked, ['GET /ok.js', 'GET /ok.js', 'GET /never.js', 'GET /never.js']);
  });

  await t.test('a visitor who leaves before the answer: the site is let go at once, too', async (t2) => {
    let gone; const left = new Promise((resolve) => { gone = resolve; });
    const s = await site((c) => { c.once('close', () => gone('closed')); }); // never answers
    t2.after(s.close);
    const req = http.get(`${srv.base}/ax/~${Buffer.from(s.origin).toString('base64url')}/news`, { headers: { 'x-awx-dest': 'empty' } }).on('error', () => {});
    while (!s.asked.length) await sleep(10);
    req.destroy();
    assert.equal(await Promise.race([left, sleep(2000).then(() => 'still open')]), 'closed');
  });

  await t.test('a hundred files at once come over a few connections, and answers that never end hold nobody up', async (t2) => {
    const s = await site((c, q) => { if (q.path.startsWith('/stream')) c.write('HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\n\r\n2\r\nhi\r\n'); else setTimeout(() => answer(c), 20); });
    t2.after(s.close);
    const files = await Promise.all(Array.from({ length: 100 }, (_, i) => ask(`${s.origin}/f${i}`)));
    assert.ok(files.every((f) => f.status === 200));
    assert.ok(s.connections <= 40, `${s.connections} connections`);
    for (let i = 0; i < 60; i++) ask(`${s.origin}/stream${i}`);
    const start = Date.now();
    assert.equal((await ask(`${s.origin}/next`)).status, 200);
    assert.ok(Date.now() - start < 4000, `${Date.now() - start} ms`);
  });

  await t.test('a whole school behind one address: 400 files at once and 60 live connections', async (t2) => {
    const s = await site((c, q) => { if (q.path === '/ws') c.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: x\r\n\r\n`); else setTimeout(() => answer(c), 600); });
    t2.after(s.close);
    // Windows turns some away when many knock at the same moment. The server never hears of those, so they knock again.
    const knock = async (url) => { const r = await ask(url); if (r.status !== 'ECONNREFUSED') return r; await sleep(50); return knock(url); };
    const files = await Promise.all(Array.from({ length: 400 }, async (_, i) => { await sleep(Math.floor(i / 20) * 30); return knock(`${s.origin}/f${i}`); }));
    assert.deepEqual([...new Set(files.map((f) => f.status))], [200]);
    const live = await Promise.all(Array.from({ length: 60 }, () => new Promise((resolve) => {
      const c = net.connect(srv.port, '127.0.0.1');
      t2.after(() => c.destroy());
      c.on('error', () => resolve('error')).once('data', (d) => resolve(d.toString().split('\r\n')[0]));
      c.write(`GET /ax/~${Buffer.from(s.origin).toString('base64url')}/ws HTTP/1.1\r\nHost: 127.0.0.1:${srv.port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    })));
    assert.deepEqual([...new Set(live)], ['HTTP/1.1 101 Switching Protocols']);
  });

  await t.test('75 MB of scripts on their way to that school at the same moment: every one of them is changed', async (t2) => {
    const script = `${' '.repeat(750_000)}window.at = location.href;`; let here = [];
    const s = await site((c) => {
      c.write(`HTTP/1.1 200 OK\r\nContent-Type: text/javascript\r\nCache-Control: private, max-age=60\r\nETag: "1"\r\nContent-Length: ${script.length}\r\n\r\n${script.slice(0, -1)}`);
      here.push(c);
      if (here.length === 100) { const all = here; here = []; setTimeout(() => { for (const each of all) each.write(';'); }, 500); } // all of them end when all have arrived
    });
    const { totalmem } = os;
    t2.after(() => { os.totalmem = totalmem; s.close(); });
    /** Of 100 scripts at once: how they came, each kind once. */
    const load = async () => [...new Set(await Promise.all(Array.from({ length: 100 }, async (_, i) => {
      let heard; const { status, text } = await ask(`${s.origin}/${i}.js`, { dest: 'script', told: (h) => { heard = h; } });
      return `${status} ${/\(location\)\.href;$/.test(text) ? 'changed' : 'as it was'}, ${heard.etag ? 'kept' : heard['cache-control']}`;
    })))].sort();
    assert.deepEqual(await load(), ['200 changed, kept']);
    os.totalmem = () => 1e8; // a tiny server has no room for all of them
    assert.deepEqual(await load(), ['200 as it was, no-store', '200 changed, kept'], 'no browser keeps one that could not be changed');
  });

  await t.test("an idle connection stays open longer than Cloudflare's tunnel keeps it (90 seconds), or a request can meet a closing one", () => {
    assert.ok(srv.app.server.keepAliveTimeout > 90000);
    assert.ok(srv.app.server.headersTimeout > srv.app.server.keepAliveTimeout);
  });

  await t.test('a connection that does not come about is tried once more after a moment, a form with its text too', async (t2) => {
    const { setTimeout: real } = net.Socket.prototype; const { createConnection } = http.Agent.prototype;
    let port; let lost; let knocks;
    net.Socket.prototype.setTimeout = function (ms, fn) { return real.call(this, ms / 20, fn); }; // 4 seconds pass in 0.2
    http.Agent.prototype.createConnection = function (...args) { // the website hears nothing of the first `lost` knocks
      if (Number(args[0].port) !== port) return createConnection.apply(this, args);
      knocks += 1;
      return knocks > lost ? createConnection.apply(this, args) : Object.assign(new net.Socket(), { connecting: true });
    };
    t2.after(() => { net.Socket.prototype.setTimeout = real; http.Agent.prototype.createConnection = createConnection; });
    for (const [method, body, times] of [['GET', '', 1], ['POST', 'name=Sam', 1], ['GET', '', 9]]) {
      const s = await site((c, q) => answer(c, `${q.method} ${q.body}`));
      t2.after(s.close);
      port = s.port; lost = times; knocks = 0;
      const start = Date.now();
      const got = await ask(`${s.origin}/`, { method, body, dest: 'document' });
      if (times === 1) assert.deepEqual([got, Date.now() - start < 1000], [{ status: 200, text: `${method} ${body}` }, true]);
      else { assert.equal(got.status, 504); assert.match(got.text, /127\.0\.0\.1:\d+ did not answer/); }
      assert.equal(knocks, 2, 'twice at most');
    }
  });

  await t.test('a website that never answers is given up on, also when its name is still being looked up', async () => {
    const { setTimeout: real } = net.Socket.prototype; const { lookup } = dns;
    net.Socket.prototype.setTimeout = function (ms, fn) { return real.call(this, ms / 100, fn); }; // 30 seconds pass in 0.3
    dns.lookup = () => {};
    try {
      const got = await Promise.race([ask('http://quiet.example/', { dest: 'document' }), sleep(5000)]);
      assert.equal(got?.status, 504);
      assert.match(got.text, /did not answer/);
    } finally { net.Socket.prototype.setTimeout = real; dns.lookup = lookup; }
  });

  await t.test('none of it makes Node warn of a leak, or the log would be full of that', () => { assert.deepEqual(leaks, []); });
});

test('a request to a site waits half a second for its turn at most, and one that takes longer than that holds nobody up', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const turn = createLanes(); let went = 0;
  const ask = () => turn('https://site.test', () => { went += 1; }); // none of these ever ends
  for (let i = 0; i < 200; i++) ask();
  const atOnce = went;
  assert.ok(atOnce >= 16 && atOnce <= 48, `${atOnce} at once`);
  t.mock.timers.tick(499);
  assert.equal(went, atOnce);
  t.mock.timers.tick(1);
  assert.equal(went, 200, 'nobody waits longer');
  ask();
  assert.equal(went, 200, 'many have just set out');
  t.mock.timers.tick(500);
  ask();
  assert.equal(went, 202, 'these do not count any more');
});

test('an error nobody expected ends one request at most, never the server', { timeout: 30000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-stray-'));
  const stray = path.join(dir, 'stray.js');
  fs.writeFileSync(stray, "process.on('message', () => { Promise.reject(new Error('a stray promise')); setTimeout(() => { throw new Error('a stray error'); }, 50); });");
  // It starts in an empty folder, so it finds no .env.
  const child = fork(path.join(__dirname, '..', 'cloud-server.js'), [], { cwd: dir, execArgv: ['-r', stray], silent: true, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, PORT: '0', HOST: '127.0.0.1', DATA_DIR: dir, STATIC_PRECOMPRESS: 'false' } });
  const gone = new Promise((resolve) => { child.once('exit', resolve); });
  t.after(async () => { child.kill(); await gone; fs.rmSync(dir, { recursive: true, force: true }); });
  let said = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { said += d; });
  const until = async (find) => { for (let i = 0; i < 300; i++) { const got = find.exec(said); if (got) return got; if (child.exitCode !== null) break; await sleep(50); } throw new Error(`${find} is not in: ${said}`); };
  const [, port] = await until(/listening on http:\/\/localhost:(\d+)/);
  child.send('now');
  await until(/a stray promise/);
  await until(/a stray error/);
  await sleep(200);
  assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 200);
});
