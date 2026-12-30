'use strict';
/**
 * AWprox's own proxy engine ("awprox": server/awx-engine.js and public/ax/): what the server sends on and what it refuses,
 * then real pages in Chrome. Uses local websites only. The same engine through Tor (/axt/) is tested in tor.test.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { startTestServer, gotoApp } = require('./helpers');
const { chrome, sleep } = require('./panic-helpers');

/** The engine's address for a real URL: /ax/<base64url of the origin><path and query>. */
const ax = (url) => { const u = new URL(url); return `/ax/${Buffer.from(u.origin).toString('base64url')}${u.pathname}${u.search}`; };

/** A local website. `routes` maps a path to (req, res, body) => void. WebSockets on any path echo each short text message. */
function site(routes) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ path: req.url, headers: req.headers, body });
      const fn = routes[req.url.split('?')[0]];
      if (fn) fn(req, res, body); else { res.writeHead(404); res.end('not found'); }
    });
  });
  server.on('upgrade', (req, socket) => {
    seen.push({ path: req.url, headers: req.headers, upgrade: true });
    const accept = crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.on('data', (f) => { // one short masked text frame from the browser: send the same text back
      const len = f[1] & 127;
      const mask = f.subarray(2, 6);
      const text = Buffer.from(f.subarray(6, 6 + len).map((b, i) => b ^ mask[i % 4]));
      socket.write(Buffer.concat([Buffer.from([0x81, text.length]), text]));
    });
    socket.on('end', () => socket.end()); // as real WebSocket servers do; a half-open socket would hold the server open
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    origin: `http://127.0.0.1:${server.address().port}`,
    seen,
    close: () => { server.closeAllConnections(); server.close(); },
  })));
}

const page = (title, body) => `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;
const html = (res, text, headers = {}) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...headers }); res.end(text); };

test('awprox engine on the server', { timeout: 60000 }, async (t) => {
  const a = await site({
    '/page': (req, res) => html(res, page('t', 'hi'), { 'content-security-policy': "script-src 'self'", 'x-frame-options': 'DENY', 'x-accel-redirect': '/admin', 'x-accel-buffering': 'yes', 'x-sendfile': '/etc/passwd', 'set-cookie': ['sid=abc; Path=/; Domain=127.0.0.1; HttpOnly; Secure; SameSite=None', 'theme=dark; Max-Age=60'] }),
    '/echo': (req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(req.headers)); },
    '/go': (req, res) => { res.writeHead(302, { location: '/page?from=go' }); res.end(); },
    '/film.mp4': (req, res) => { // served in parts, as video players ask for it
      const [, from, to] = /bytes=(\d+)-(\d+)/.exec(req.headers.range || '') || [];
      if (!from) { res.writeHead(200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes' }); res.end('0123456789'); return; }
      res.writeHead(206, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-range': `bytes ${from}-${to}/10` });
      res.end('0123456789'.slice(Number(from), Number(to) + 1));
    },
  });
  const srv = await startTestServer({ PROXY_ALLOW_LOOPBACK: 'true' });
  t.after(async () => { await srv.stop(); a.close(); });
  const o = Buffer.from(a.origin).toString('base64url');

  await t.test('a page gets the engine script and loses the headers that would stop it', async () => {
    const r = await fetch(srv.base + ax(`${a.origin}/page`));
    assert.equal(r.status, 200);
    assert.match(await r.text(), /^<!doctype html><html><head><script src="\/ax\/rt\.js\?\w+" data-awx="full"><\/script><title>t<\/title>/);
    assert.doesNotMatch(r.headers.get('content-security-policy'), /script-src/, "the engine's own rule, not the site's");
    assert.equal(r.headers.get('x-frame-options'), null);
    assert.deepEqual([...r.headers.keys()].filter((k) => /^x-(?:accel|sendfile)/.test(k)), [], 'orders for the web server in front of AWprox');
    assert.deepEqual(r.headers.getSetCookie(), [`axc_sid=abc; Path=/ax/${o}/; HttpOnly; SameSite=Lax; Priority=High`, `axc_theme=dark; Path=/ax/${o}/; Max-Age=60; SameSite=Lax`]);
  });

  await t.test("only the site's own cookies reach it, never AWprox's, and never the visitor's address", async () => {
    const r = await fetch(srv.base + ax(`${a.origin}/echo`), { headers: { cookie: 'awx_session=secret; axc_sid=abc', 'x-forwarded-for': '203.0.113.9', 'cf-connecting-ip': '203.0.113.9', referer: srv.base + ax(`${a.origin}/page`) } });
    const sent = await r.json();
    assert.equal(sent.cookie, 'sid=abc');
    assert.equal(sent['x-forwarded-for'], undefined);
    assert.equal(sent['cf-connecting-ip'], undefined);
    assert.equal(sent.referer, `${a.origin}/page`);
    assert.equal(sent.host, new URL(a.origin).host);
  });

  await t.test('an https site that cannot be reached gives an error page, and the server keeps running', async () => {
    const r = await fetch(srv.base + ax('https://127.0.0.1:9/'));
    assert.equal(r.status, 502);
    assert.equal((await fetch(srv.base + ax(`${a.origin}/page`))).status, 200);
  });

  await t.test('after Clear proxy data (a new cookie generation) older cookies stay behind and are expired', async () => {
    const r = await fetch(srv.base + ax(`${a.origin}/echo`), { headers: { cookie: 'awx_axg=k2; axc_sid=abc; axck2_theme=light' } });
    assert.equal((await r.json()).cookie, 'theme=light');
    assert.deepEqual(r.headers.getSetCookie(), [`axc_sid=; Path=/ax/${o}/; Max-Age=0`]);
  });

  await t.test('a film plays in parts: a Range request comes back as 206 with its Content-Range (the Movies app)', async () => {
    const r = await fetch(`${srv.base}/ax/${o}/film.mp4`, { headers: { range: 'bytes=2-5' } });
    assert.equal(r.status, 206);
    assert.equal(r.headers.get('content-range'), 'bytes 2-5/10');
    assert.equal(await r.text(), '2345');
  });

  await t.test('redirects stay inside the engine', async () => {
    const r = await fetch(srv.base + ax(`${a.origin}/go`), { redirect: 'manual' });
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), ax(`${a.origin}/page?from=go`));
  });
});

test('awprox cookies: one site, a domain with its subdomains, and Clear proxy data', () => {
  const { keep, visible, stale } = require('../public/ax/cookies.js').AwxCookies;
  const base = '/ax/AAA/';
  const d = Buffer.from('example.com').toString('base64url');
  // A sign-in kept for the whole domain reaches its sibling subdomain, and no other site.
  assert.equal(keep('sid=1; Domain=.example.com; Path=/; HttpOnly; Secure', { base, hostname: 'accounts.example.com', all: '' }), `axd.${d}.sid=1; Path=/ax/; HttpOnly; SameSite=Lax; Priority=High`);
  assert.equal(visible(`axd.${d}.sid=1; axc_local=2; awx_sid=secret`, 'www.example.com'), 'sid=1; local=2');
  assert.equal(visible(`axd.${d}.sid=1`, 'example.org'), '');
  assert.equal(visible(`axd.${d}.sid=1`, 'badexample.com'), '');
  // Another site's domain, a bare top-level name or an IP address: kept for this site only, as browsers do.
  for (const [line, hostname] of [['a=1; Domain=other.com', 'www.example.com'], ['a=1; Domain=com', 'www.example.com'], ['a=1; Domain=127.0.0.1', '127.0.0.1']]) {
    assert.equal(keep(line, { base, hostname, all: '' }), 'axc_a=1; Path=/ax/AAA/; SameSite=Lax', line);
  }
  // From a page script (document.cookie): never HttpOnly.
  assert.equal(keep('t=1; domain=example.com; max-age=60; httponly', { base, hostname: 'www.example.com', all: '', script: true }), `axd.${d}.t=1; Path=/ax/; max-age=60; SameSite=Lax; Priority=Low`);
  // Domain cookies share a size budget: past it a new one stays with its site, but one already kept is still updated.
  const full = `axd.${d}.big=${'x'.repeat(6200)}`;
  assert.match(keep('n=1; Domain=example.com', { base, hostname: 'www.example.com', all: full }), /^axc_n=1;/);
  assert.ok(keep('big=2; Domain=example.com', { base, hostname: 'www.example.com', all: full }).startsWith(`axd.${d}.big=2;`));
  // Clear proxy data: a new generation hides every older cookie, new ones use it, and the old ones are expired.
  const after = `awx_axg=k2; axc_old=1; axd.${d}.sid=1; axck2_new=2`;
  assert.equal(visible(after, 'www.example.com'), 'new=2');
  assert.match(keep('z=1', { base, hostname: 'www.example.com', all: after }), /^axck2_z=1;/);
  assert.deepEqual(stale(after, base), ['axc_old=; Path=/ax/AAA/; Max-Age=0', `axd.${d}.sid=; Path=/ax/; Max-Age=0`]);
  // Through Tor (/axt/): domain cookies stay under /axt/, apart from the direct pages' cookies.
  assert.equal(keep('sid=1; Domain=.example.com; Path=/; HttpOnly', { base: '/axt/AAA/', hostname: 'accounts.example.com', all: '' }), `axd.${d}.sid=1; Path=/axt/; HttpOnly; SameSite=Lax; Priority=High`);
  assert.deepEqual(stale(after, '/axt/AAA/'), ['axc_old=; Path=/axt/AAA/; Max-Age=0', `axd.${d}.sid=; Path=/axt/; Max-Age=0`]);
});

test('awprox engine refuses this machine, private networks and addresses that are not websites', { timeout: 60000 }, async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.stop());
  for (const url of ['http://127.0.0.1:9/x', 'http://localhost:9/x', 'http://169.254.169.254/latest/meta-data/', 'http://10.0.0.1/']) {
    assert.equal((await fetch(srv.base + ax(url))).status, 403, url);
  }
  assert.equal((await fetch(`${srv.base}/ax/${Buffer.from('ftp://example.com').toString('base64url')}/`)).status, 400);
  // Names only Tor and I2P know: no other name server hears that somebody asked for them.
  for (const [url, says] of [['http://hidden.onion/', /only Tor knows/], ['https://a.hidden.onion./x', /only Tor knows/], ['http://hidden.i2p/', /only I2P knows/]]) {
    const r = await fetch(srv.base + ax(url));
    assert.equal(r.status, 403, url);
    assert.match(await r.text(), says);
  }
});

test('awprox engine in Chrome', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const cdn = await site({ '/pic.svg': (req, res) => { res.writeHead(200, { 'content-type': 'image/svg+xml' }); res.end('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>'); } });
  const a = await site({
    '/': (req, res) => html(res, page('awx test', `<img id="pic" src="${cdn.origin}/pic.svg"><a id="next" href="/next?x=1">next</a><form id="f" method="post" action="/submit"><input name="q" value="hi"></form><script src="/app.js"></script>`)),
    '/app.js': (req, res) => {
      res.writeHead(200, { 'content-type': 'text/javascript' });
      res.end(`document.cookie = 'js=1; path=/';
        fetch('/api/data').then((r) => r.json()).then((d) => { document.body.dataset.api = d.ok; });
        history.pushState({}, '', '/spa/route');
        document.body.dataset.path = location.pathname;
        const ws = new WebSocket('${a.origin.replace('http', 'ws')}/ws');
        ws.onopen = () => ws.send('ping');
        ws.onmessage = (e) => { document.body.dataset.ws = e.data; };`);
    },
    '/api/data': (req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":"yes"}'); },
    '/next': (req, res) => html(res, page('next', `<p id="cookie">${req.headers.cookie || ''}</p>`)),
    // As YouTube does: a clean replaceState from a new frame (not the one rt.js hooked), and an address of the site's own.
    '/yt': (req, res) => html(res, page('yt', `<p id="loads"></p><script>
      const n = Number(sessionStorage.getItem('awx-test-loads') || 0) + 1;
      sessionStorage.setItem('awx-test-loads', n);
      const f = document.body.appendChild(document.createElement('iframe'));
      f.contentWindow.History.prototype.replaceState.call(history, { app: 1 }, '', '/yt?canonical=1');
      document.getElementById('loads').textContent = n;
    </script>`)),
    '/submit': (req, res, body) => html(res, page('posted', `<p id="posted">${req.method} ${body}</p>`)),
    // As TikTok does: the page picks its view from location.pathname and sends an address it does not know to its 404 page.
    '/explore': (req, res) => html(res, page('explore', `<a id="away" href="/next?x=3">away</a><script>
      if (location.pathname !== '/explore') location.replace('/404?fromUrl=' + encodeURIComponent(location.pathname));
      document.body.dataset.route = location.pathname;
    </script>`)),
  });
  const srv = await startTestServer({ PROXY_ALLOW_LOOPBACK: 'true' });
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); a.close(); cdn.close(); });
  const tab = await browser.newPage();
  const problems = [];
  tab.on('pageerror', (e) => problems.push(e.message));
  const engine = () => tab.evaluate(async () => { const { runtime } = await import('/js/proxy/runtime.js'); return runtime.status === 'ready' ? runtime.mode : ''; });
  const shown = (sel) => tab.evaluate((s) => document.querySelector('iframe.pb-frame:not([hidden])')?.contentDocument?.querySelector(s)?.textContent ?? null, sel);
  const until = async (fn, label) => { for (let i = 0; i < 300; i++) { if (await fn().catch(() => false)) return; await sleep(50); } assert.fail(`timed out: ${label}`); };

  await t.test("a page loads with a cross-site image, a site-root script and API call, its cookie, history and a WebSocket", async () => {
    await gotoApp(tab, srv.base, `/awprox?url=${encodeURIComponent(`${a.origin}/`)}`, { waitUntil: 'domcontentloaded' });
    await until(async () => (await engine()) === 'direct', 'AWprox engine ready');
    await until(() => tab.evaluate(() => {
      const d = document.querySelector('iframe.pb-frame:not([hidden])')?.contentDocument;
      return d?.body?.dataset.api === 'yes' && d.body.dataset.ws === 'ping' && d.getElementById('pic')?.naturalWidth === 8;
    }), 'page, API call, WebSocket and image');
    const state = await tab.evaluate(() => { const w = document.querySelector('iframe.pb-frame:not([hidden])').contentWindow; return { path: w.document.body.dataset.path, cookie: w.document.cookie }; });
    assert.equal(state.path, '/spa/route', 'the page sees its own path');
    assert.equal(state.cookie, 'js=1');
    assert.ok(cdn.seen.some((s) => s.path === '/pic.svg' && s.headers.referer === `${a.origin}/`), 'the image came through the engine, not straight from the browser');
    assert.ok(a.seen.some((s) => s.upgrade && s.headers.origin === a.origin), 'the WebSocket went through the engine with the page origin');
  });

  await t.test('links and forms stay inside the engine, and the page cookie reaches the site', async () => {
    await tab.evaluate(() => document.querySelector('iframe.pb-frame:not([hidden])').contentDocument.getElementById('next').click());
    await until(async () => (await shown('#cookie')) === 'js=1', 'next page with the cookie');
    await until(async () => (await tab.$eval('.pb-omni-input', (e) => e.value)) === `${a.origin}/next?x=1`, 'real address in the address bar');
    await gotoApp(tab, srv.base, `/awprox?url=${encodeURIComponent(`${a.origin}/`)}`, { waitUntil: 'domcontentloaded' });
    await until(async () => (await shown('#next')) === 'next', 'start page again');
    await tab.evaluate(() => document.querySelector('iframe.pb-frame:not([hidden])').contentDocument.getElementById('f').submit());
    await until(async () => (await shown('#posted')) === 'POST q=hi', 'form posted to the site');
  });

  await t.test('a page that changes its address with a clean History function (as YouTube does) is not reloaded over and over', async () => {
    await gotoApp(tab, srv.base, `/awprox?url=${encodeURIComponent(`${a.origin}/yt`)}`, { waitUntil: 'domcontentloaded' });
    await until(async () => Boolean(await shown('#loads')), 'page ran');
    await sleep(1500);
    const got = await tab.evaluate(() => { const w = document.querySelector('iframe.pb-frame:not([hidden])').contentWindow; return { loads: w.document.getElementById('loads').textContent, path: w.__awx.location.pathname + w.__awx.location.search, state: w.history.state }; });
    assert.deepEqual(got, { loads: '1', path: '/yt?canonical=1', state: { app: 1 } });
  });

  await t.test('a page that picks its view from its own path (as TikTok does) sees that path, also after Reload and Back', async () => {
    const frame = 'document.querySelector("iframe.pb-frame:not([hidden])")';
    // A new page has no "old" mark: Reload and Back must load the page again, through the engine.
    const route = () => tab.evaluate(`(() => { const b = ${frame}?.contentDocument?.body; return b && !b.dataset.old ? b.dataset.route : null; })()`);
    await gotoApp(tab, srv.base, `/awprox?url=${encodeURIComponent(`${a.origin}/explore`)}`, { waitUntil: 'domcontentloaded' });
    await until(async () => (await route()) === '/explore', 'the page sees /explore');
    await until(async () => (await tab.$eval('.pb-omni-input', (e) => e.value)) === `${a.origin}/explore`, 'real address in the address bar');
    await tab.evaluate(`${frame}.contentDocument.body.dataset.old = '1'`);
    await tab.click('[aria-label="Reload"]');
    await until(async () => (await route()) === '/explore', 'reloaded');
    await tab.evaluate(`${frame}.contentDocument.getElementById('away').click()`);
    await until(async () => (await shown('#cookie')) !== null, 'another page');
    await tab.click('[aria-label="Back"]');
    await until(async () => (await route()) === '/explore', 'Back loads the page again');
    assert.ok(!a.seen.some((s) => s.path.startsWith('/404')), 'never sent to its 404 page');
  });

  await t.test('Clear proxy data signs the visitor out of AWprox sites too', async () => {
    await tab.evaluate(async () => (await import('/js/proxy/runtime.js')).runtime.clearSiteData());
    await tab.click('.pb-omni-input', { clickCount: 3 });
    await tab.type('.pb-omni-input', `${a.origin}/next?x=2`);
    await tab.keyboard.press('Enter');
    await until(async () => (await shown('#cookie')) === '', 'next page without the old cookie');
  });

  assert.deepEqual(problems, []);
});
