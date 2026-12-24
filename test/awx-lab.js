'use strict';
/**
 * A place to try websites in AWprox's own browser with a real Chrome: a local web server standing in for several websites, AWprox,
 * and the browser app open and connected. Used by awx-browser.test.js and awx-leaks.test.js.
 *   own    websites get an address of their own (PROXY_SUBDOMAIN)
 *   tor    a stand-in for Tor, and a signed-in account with a Tor tab open
 *   pages  { "/path": (req) => body of a page, or { type, body, headers } }
 * Names ending in .far.test lead the browser, and only the browser, to a trap: whatever arrives there went past the engine.
 */
const http = require('node:http');
const net = require('node:net');
const dgram = require('node:dgram');
const crypto = require('node:crypto');
const { startTestServer, gotoApp } = require('./helpers');
const { startFakeTor } = require('./fake-tor');
const { chrome, sleep } = require('./panic-helpers');

const enc = (s) => Buffer.from(s).toString('base64url');

/** A web server for `pages`; WebSockets on it echo each short text message. */
function website(pages, seen) {
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ path: req.url, method: req.method, headers: req.headers, body });
      const make = pages[req.url.split('?')[0]] || (req.headers.host === 'check.tor.test' && (() => ({ type: 'application/json', body: '{"IsTor":true}' })));
      if (!make) { res.writeHead(404, { 'content-type': 'text/html' }); res.end('<title>none</title>not found'); return; }
      const got = make(req, body);
      const { type = 'text/html; charset=utf-8', body: text = got, headers = {}, status = 200 } = typeof got === 'string' ? {} : got;
      res.writeHead(status, { ...(type && { 'content-type': type }), ...headers });
      res.end(/html/.test(type) && !/^\s*<!doctype/i.test(text) ? `<!doctype html><html><head><title>${req.url}</title></head><body>${text}</body></html>` : text);
    });
  });
  server.on('upgrade', (req, socket) => {
    seen.push({ path: req.url, headers: req.headers, upgrade: true });
    const accept = crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.on('error', () => {});
    socket.on('data', (f) => { const len = f[1] & 127; const mask = f.subarray(2, 6); const text = Buffer.from(f.subarray(6, 6 + len).map((b, i) => b ^ mask[i % 4])); socket.write(Buffer.concat([Buffer.from([0x81, text.length]), text])); });
    socket.on('end', () => socket.end());
  });
  return new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(server)); });
}

async function openLab(t, { own = false, tor = false, pages, args = [] }) {
  const puppeteer = require('puppeteer-core');
  const seen = [];
  const sites = await Promise.all([website(pages, seen), website(pages, seen)]);
  const port = (s) => s.address().port;
  const strayed = []; // what reached the trap: the name it was for and the first line, or "(connected)"
  const trap = net.createServer((sock) => {
    const entry = { text: '(connected)' }; strayed.push(entry);
    sock.on('error', () => {});
    sock.once('data', (d) => { const s = d.toString('latin1'); entry.text = `${/^host: (.+?)\.far\.test/im.exec(s)?.[1] || /([\w-]+)\.far\.test/.exec(s)?.[1] || '?'}: ${/^\w+ \S+/.exec(s)?.[0] || '(not http)'}`; sock.end('HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'); });
  });
  await new Promise((r) => { trap.listen(0, '127.0.0.1', r); });
  const stun = dgram.createSocket('udp4'); stun.on('message', () => strayed.push({ text: 'WebRTC' }));
  await new Promise((r) => { stun.bind(0, '127.0.0.1', r); });
  const fake = tor ? await startFakeTor({ targets: { 'a.site.test': port(sites[0]), 'b.site.test': port(sites[1]), 'check.tor.test': port(sites[0]) } }) : null;
  const srv = await startTestServer({ PROXY_ALLOW_LOOPBACK: 'true', ...(own && { PROXY_SUBDOMAIN: 'web' }), PROXY_CONNECTIONS_PER_IP: '200', ...(fake && { TOR_SOCKS: `127.0.0.1:${fake.port}`, TOR_CHECK_URL: 'http://check.tor.test/api/ip' }) });
  const base = own ? `http://awx.test:${srv.port}` : srv.base;
  const web = own ? `http://web.awx.test:${srv.port}` : srv.base;
  const browser = await puppeteer.launch({
    executablePath: chrome, headless: true, ignoreDefaultArgs: ['--disable-features=Translate,AcceptCHFrame,MediaRouter,OptimizationHints,PreconnectToSearch'],
    args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion', '--mute-audio', '--autoplay-policy=no-user-gesture-required', `--host-resolver-rules=MAP *.far.test 127.0.0.1:${trap.address().port}, MAP awx.test 127.0.0.1, MAP *.awx.test 127.0.0.1`, `--unsafely-treat-insecure-origin-as-secure=${base},${web}`, ...args],
  });
  const tab = await browser.newPage();
  await tab.setViewport({ width: 1200, height: 800 });
  const problems = [];
  tab.on('pageerror', (e) => problems.push(e.message));
  t.after(async () => { await browser.close(); await srv.stop(); await fake?.close(); stun.close(); trap.close(); for (const s of sites) { s.closeAllConnections(); s.close(); } });

  const until = async (fn, label, ms = 8000) => {
    const end = Date.now() + ms; let last;
    while (Date.now() < end) { try { const got = await fn(); if (got) return got; last = got; } catch (err) { last = err.message; } await sleep(40); }
    throw new Error(`timed out: ${label} (last: ${JSON.stringify(last)})`);
  };
  if (tor) {
    await tab.goto(`${base}/`);
    await tab.evaluate(async () => {
      await fetch('/api/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'labuser', email: 'lab@example.test', password: 'Tall-Kettle-93-river', displayName: 'Lab' }) });
    });
  }
  await gotoApp(tab, base, '/awprox', { waitUntil: 'domcontentloaded' });
  await until(() => tab.evaluate(async () => (await import('/js/proxy/runtime.js')).runtime.status === 'ready' && Boolean(window.__awproxBrowser)), 'AWprox connected', 15000);
  if (tor) await tab.evaluate(() => window.__awproxBrowser.newTab({ tor: true }));

  const [A, B] = tor ? ['http://a.site.test', 'http://b.site.test'] : sites.map((s) => `http://127.0.0.1:${port(s)}`);
  /** The frame that shows `url` in the engine, once it has loaded and has its size. */
  const frameOf = (url) => until(async () => {
    const u = new URL(url); const there = [];
    for (const f of tab.frames()) {
      const is = f.url().split('#')[0].endsWith(`/~${enc(u.origin)}${u.pathname}${u.search}`) ? await f.evaluate(() => [document.readyState, Boolean(window.__awx), !window.leaving, innerWidth > 0].join()) : '';
      if (is === 'complete,true,true,true') return f;
      there.push(`${f.url()} ${is}`);
    }
    throw new Error(there.join(' | ')); // what was there instead, told when the time is up
  }, `${url} is open`);
  /** Opens an address in the tab on screen and returns its frame. */
  const open = async (url) => {
    for (const f of tab.frames()) await f.evaluate(() => { window.leaving = true; }).catch(() => {}); // the page before may have the same address
    await tab.evaluate((u) => window.__awproxBrowser.navigate(u), url);
    const frame = await frameOf(url);
    if (own) await sleep(120); // Chrome sends clicks into another process only from the next picture on
    return frame;
  };
  /** What the page left in window.result, once it is there. */
  const result = (frame, label = 'the page reports') => until(() => frame.evaluate(() => window.result), label);
  return { A, B, base, web, srv, browser, tab, problems, seen, strayed, stunPort: stun.address().port, until, frameOf, open, result, fake, omni: () => tab.$eval('.pb-omni-input', (e) => e.value) };
}

module.exports = { openLab, enc };
